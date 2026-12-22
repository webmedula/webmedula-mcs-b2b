import crypto from 'node:crypto';
import { config } from '../config';
import { logger } from '../logger';
import { cnpjValido, cpfValido, formatarCnpj, formatarCpf, soDigitos } from '../core/cnpj';
import { listarEncomendas, listarPedidos, salvarEncomendas, salvarPedidos } from '../core/store';
import { tinyConectado } from '../core/sync';
import { fonte, produtoPublico } from '../core/vitrine';
import { criarPedidoNoTiny, textoErroTiny } from '../tiny/pedidos';
import { atacadoLigado, verificarAtacado } from './atacado';
import { avisarEquipe, reais } from './aviso';
import { lojaLigada, montarCarrinho } from './carrinho';
import { comForma, formaDoMetodo } from './forma';
import { cotarFrete } from './frete';
import { checkoutTransparente, criarPagamento, criarPreferencia, lerPagamento, pagamentosDoPedido, type PagamentoMp } from './mercadoPago';
import { aplicarCupom, contarUsoDoCupom, lerRegras } from '../core/precos';
import { ErroLoja, type ClientePedido, type Encomenda, type EnderecoPedido, type Pedido } from './tipos';

function limpa(v: unknown, max = 200): string {
  return String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

export function lerCliente(b: any): ClientePedido {
  const doc = soDigitos(String(b?.documento ?? ''));
  const pj = doc.length === 14;
  if (pj ? !cnpjValido(doc) : !cpfValido(doc)) throw new ErroLoja('CPF ou CNPJ inválido. Confira os números.');
  const nome = limpa(b?.nome, 120);
  const email = limpa(b?.email, 160).toLowerCase();
  const telefone = limpa(b?.telefone, 40);
  if (nome.split(/\s+/).length < 2 && !pj) throw new ErroLoja('Informe o nome completo.');
  if (nome.length < 3) throw new ErroLoja(pj ? 'Informe a razão social.' : 'Informe o nome completo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroLoja('E-mail inválido.');
  if (soDigitos(telefone).length < 10) throw new ErroLoja('Informe um telefone ou WhatsApp com DDD.');
  return { nome, tipoPessoa: pj ? 'PJ' : 'PF', documento: pj ? formatarCnpj(doc) : formatarCpf(doc), email, telefone };
}

export function lerEndereco(b: any): EnderecoPedido {
  const cep = soDigitos(String(b?.cep ?? ''));
  if (cep.length !== 8) throw new ErroLoja('CEP inválido. Digite os 8 números.');
  const e: EnderecoPedido = {
    cep: `${cep.slice(0, 5)}-${cep.slice(5)}`,
    rua: limpa(b?.rua, 120),
    numero: limpa(b?.numero, 20),
    complemento: limpa(b?.complemento, 80),
    bairro: limpa(b?.bairro, 80),
    cidade: limpa(b?.cidade, 80),
    uf: limpa(b?.uf, 2).toUpperCase(),
  };
  if (e.rua.length < 2) throw new ErroLoja('Informe a rua do endereço de entrega.');
  if (!e.numero) throw new ErroLoja('Informe o número do endereço (ou "s/n").');
  if (e.bairro.length < 2) throw new ErroLoja('Informe o bairro.');
  if (e.cidade.length < 2) throw new ErroLoja('Informe a cidade.');
  if (!UFS.includes(e.uf)) throw new ErroLoja('Informe o estado (UF) com duas letras.');
  return e;
}

function proximoNumero(lista: Pedido[]): string {
  const maior = lista.reduce((m, p) => Math.max(m, Number(p.numero.replace(/\D/g, '')) || 0), 1000);
  return `S${maior + 1}`;
}

/** Cria o pedido (aguardando pagamento) e devolve o link para pagar no Mercado Pago. */
export async function criarPedido(b: any): Promise<Pedido> {
  if (!lojaLigada()) throw new ErroLoja('A compra pelo site ainda não está ligada. Fale com o nosso atendimento.', 503);
  const cliente = lerCliente(b?.cliente);
  const endereco = lerEndereco(b?.endereco);
  // v43: CNPJ ativo compra no atacado. Conferido aqui de novo, nunca pelo que o navegador diz.
  const atacado = cliente.tipoPessoa === 'PJ' && atacadoLigado() ? await verificarAtacado(cliente.documento) : null;
  const carrinho = montarCarrinho(b?.itens, !!atacado?.liberado);
  if (!carrinho.linhas.length) throw new ErroLoja(carrinho.avisos[0] || 'O carrinho está vazio.');
  // Se algo mudou (estoque, quantidade), o cliente precisa ver antes de pagar.
  if (carrinho.avisos.length) throw new ErroLoja(`${carrinho.avisos.join(' ')} Confira o carrinho e tente de novo.`, 409);

  // O cliente nunca paga um valor de produtos diferente do que viu (promocao que acabou, atacado que nao foi liberado...).
  if (typeof b?.subtotal === 'number' && Math.abs(b.subtotal - carrinho.subtotal) > 0.009) {
    throw new ErroLoja(`O valor dos produtos mudou para ${reais(carrinho.subtotal)}. Confira o resumo e tente de novo.${atacado && !atacado.liberado ? ` ${atacado.mensagem}` : ''}`, 409);
  }

  const opcoes = await cotarFrete(endereco.cep, carrinho.linhas);
  const frete = opcoes.find((o) => o.id === String(b?.freteId ?? ''));
  if (!frete) throw new ErroLoja('Escolha uma forma de entrega. Se o frete mudou, calcule de novo.', 409);

  // Cupom: conferido de novo aqui; se deixou de valer, o cliente ve antes de pagar.
  const cupom = aplicarCupom(b?.cupom, carrinho.subtotal, lerRegras());
  if (cupom && !cupom.ok) throw new ErroLoja(`${cupom.mensagem} Tire o cupom no carrinho e tente de novo.`, 409);
  const desconto = cupom?.desconto ?? 0;

  // v44: desconto do Pix. Nao soma com cupom.
  const pixDisponivel = cupom ? 0 : carrinho.descontoPix;
  if (b?.forma === 'pix' && typeof b?.descontoPix === 'number' && Math.abs(b.descontoPix - pixDisponivel) > 0.009) {
    throw new ErroLoja('O desconto do Pix mudou. Confira o resumo e tente de novo.', 409);
  }

  const lista = listarPedidos();
  const base: Pedido = {
    numero: proximoNumero(lista),
    chave: crypto.randomBytes(16).toString('hex'),
    criadoEm: new Date().toISOString(),
    situacao: 'aguardando_pagamento',
    cliente,
    endereco,
    itens: carrinho.linhas.map(({ codigo, idTiny, nome, quantidade, precoUnitario, atacado: a }) => ({ codigo, idTiny, nome, quantidade, precoUnitario, ...(a ? { atacado: true } : {}) })),
    frete,
    subtotal: carrinho.subtotal,
    desconto,
    cupom: cupom?.codigo ?? null,
    total: Math.round((carrinho.subtotal - desconto + frete.preco) * 100) / 100,
    observacao: limpa(b?.observacao, 500) || null,
    mp: { preferenciaId: null, linkPagamento: null, pagamentoId: null, status: null, pagoEm: null },
    tiny: { pedidoId: null, numero: null, erro: null, enviadoEm: null },
    pixDisponivel,
  };
  const pedido = comForma(base, b?.forma === 'pix' ? 'pix' : 'cartao');
  pedido.mp.formaPreferencia = pedido.forma;

  if (config.mpAccessToken) {
    try {
      const pref = await criarPreferencia(pedido);
      pedido.mp.preferenciaId = pref.id;
      pedido.mp.linkPagamento = pref.link;
    } catch (err) {
      logger.error('[LOJA] Mercado Pago recusou a preferencia:', (err as Error).message);
      throw new ErroLoja('Não conseguimos abrir o pagamento agora. Tente de novo em instantes.', 503);
    }
  } else {
    // Modo demonstracao: nao ha pagamento de verdade.
    pedido.mp.linkPagamento = `/pedido/${pedido.numero}?chave=${pedido.chave}`;
  }
  salvarPedidos([pedido, ...listarPedidos()]);
  return pedido;
}

export function acharPedido(numero: string): Pedido | undefined {
  const alvo = numero.trim().toUpperCase();
  return listarPedidos().find((p) => p.numero === alvo);
}

function gravar(p: Pedido): void {
  salvarPedidos(listarPedidos().map((x) => (x.numero === p.numero ? p : x)));
}

/** O que o cliente ve do proprio pedido (so com a chave do link). */
export function pedidoParaCliente(p: Pedido) {
  return {
    numero: p.numero,
    criadoEm: p.criadoEm,
    situacao: p.situacao,
    itens: p.itens.map(({ codigo, nome, quantidade, precoUnitario, atacado }) => ({ codigo, nome, quantidade, precoUnitario, atacado: !!atacado })),
    frete: p.frete,
    subtotal: p.subtotal,
    desconto: p.desconto ?? 0,
    cupom: p.cupom ?? null,
    descontoPix: p.descontoPix ?? 0,
    total: p.total,
    // v44: quanto fica em cada forma, para o cliente poder trocar antes de pagar.
    forma: p.forma ?? 'cartao',
    formas: { pix: comForma(p, 'pix').total, cartao: comForma(p, 'cartao').total },
    formaPreferencia: p.mp.formaPreferencia ?? null,
    nome: p.cliente.nome,
    cidade: `${p.endereco.cidade}/${p.endereco.uf}`,
    linkPagamento: p.situacao === 'aguardando_pagamento' ? p.mp.linkPagamento : null,
    statusPagamento: p.mp.status,
    demo: fonte().demo && !config.mpAccessToken,
    ...dadosParaPagarNoSite(p),
  };
}

/** v33: o que a pagina do pedido precisa para mostrar o formulario de pagamento do Mercado Pago. */
function dadosParaPagarNoSite(p: Pedido) {
  if (!checkoutTransparente()) return { transparente: false };
  const aguardando = p.situacao === 'aguardando_pagamento';
  const [nome, ...resto] = p.cliente.nome.trim().split(/\s+/);
  return {
    transparente: true,
    mpPublicKey: config.mpPublicKey,
    parcelasMax: config.mpParcelasMax,
    preferenciaId: aguardando ? p.mp.preferenciaId : null,
    detalhePagamento: p.mp.detalhe ?? null,
    pix: aguardando ? p.mp.pix ?? null : null,
    boleto: aguardando ? p.mp.boleto ?? null : null,
    // Preenche o formulario (o boleto pede nome, documento e endereco).
    pagador: aguardando
      ? {
          email: p.cliente.email,
          nome,
          sobrenome: resto.join(' ') || nome,
          tipoDocumento: p.cliente.tipoPessoa === 'PJ' ? 'CNPJ' : 'CPF',
          documento: soDigitos(p.cliente.documento),
          cep: soDigitos(p.endereco.cep),
          uf: p.endereco.uf,
          cidade: p.endereco.cidade,
          bairro: p.endereco.bairro,
          rua: p.endereco.rua,
          numero: p.endereco.numero,
          complemento: p.endereco.complemento,
        }
      : null,
  };
}

const pagando = new Set<string>();

/**
 * v33: pagamento dentro do site. Recebe o que o formulario do Mercado Pago devolveu (token do cartao,
 * ou Pix), cria o pagamento com o valor do pedido guardado e aplica o resultado.
 */
export async function pagarNoSite(numero: string, form: unknown, criar = criarPagamento): Promise<Pedido> {
  const p = acharPedido(numero);
  if (!p) throw new ErroLoja('Pedido não encontrado.', 404);
  if (p.situacao !== 'aguardando_pagamento') throw new ErroLoja(p.situacao === 'pago' ? 'Este pedido já está pago.' : 'Este pedido não aceita mais pagamento.', 409);
  if (pagando.has(p.numero)) throw new ErroLoja('O pagamento deste pedido já está sendo processado. Aguarde um instante.', 409);
  pagando.add(p.numero);
  try {
    let r;
    try {
      r = await criar(p, form);
    } catch (err) {
      logger.warn(`[LOJA] Pagamento no site do pedido ${p.numero} falhou: ${(err as Error).message}`);
      throw new ErroLoja('Não conseguimos processar o pagamento. Confira os dados ou tente outra forma de pagamento.', 502);
    }
    let atual = acharPedido(p.numero) ?? p;
    // O total mostrado acompanha a forma da ultima tentativa.
    const forma = formaDoMetodo(String((form as any)?.payment_method_id ?? ''));
    if (forma && atual.situacao === 'aguardando_pagamento') atual = comForma(atual, forma);
    atual.mp = {
      ...atual.mp,
      detalhe: r.detalhe,
      pix: r.pix ?? (r.boleto ? null : atual.mp.pix ?? null),
      boleto: r.boleto ?? (r.pix ? null : atual.mp.boleto ?? null),
    };
    gravar(atual);
    await aplicarPagamento({ ...r, referencia: r.referencia ?? atual.numero });
    return acharPedido(p.numero) ?? atual;
  } finally {
    pagando.delete(p.numero);
  }
}

const enviando = new Set<string>();

/** Lanca o pedido pago no Tiny. Guarda o erro no pedido para o painel mostrar e permitir repetir. */
export async function enviarAoTiny(numero: string, criar = criarPedidoNoTiny): Promise<Pedido> {
  const p = acharPedido(numero);
  if (!p) throw new ErroLoja('Pedido não encontrado.', 404);
  if (p.tiny.pedidoId) return p;
  if (p.situacao !== 'pago') throw new ErroLoja('Só pedido pago vai para o Tiny.');
  if (enviando.has(p.numero)) throw new ErroLoja('Este pedido já está sendo enviado ao Tiny.', 409);
  enviando.add(p.numero);
  try {
    const r = await criar(p);
    p.tiny = { pedidoId: r.id, numero: r.numero, erro: null, enviadoEm: new Date().toISOString() };
  } catch (err) {
    p.tiny = { ...p.tiny, erro: textoErroTiny(err), enviadoEm: new Date().toISOString() };
    logger.warn(`[LOJA] Pedido ${p.numero} nao entrou no Tiny: ${p.tiny.erro}`);
  } finally {
    enviando.delete(p.numero);
  }
  gravar(p);
  return p;
}

/**
 * Aplica no pedido o que o Mercado Pago diz sobre um pagamento. Sempre chamado com o pagamento
 * LIDO do Mercado Pago, nunca com o que chegou no aviso.
 */
export async function aplicarPagamento(pg: PagamentoMp, criar = criarPedidoNoTiny): Promise<Pedido | null> {
  const p = pg.referencia ? acharPedido(pg.referencia) : undefined;
  if (!p) return null;
  const antes = p.situacao;
  if (pg.status === 'approved') {
    // v44: o valor esperado e o da forma usada de verdade; saldo do Mercado Pago vem do link, com a forma dele.
    const pagoCom = comForma(p, formaDoMetodo(pg.metodo) ?? p.mp.formaPreferencia ?? p.forma ?? 'cartao');
    if (pg.valor + 0.01 < pagoCom.total) {
      p.mp = { ...p.mp, pagamentoId: pg.id, status: 'valor_divergente' };
      gravar(p);
      await avisarEquipe(`Atenção: pagamento ${pg.id} do pedido ${p.numero} veio com valor ${reais(pg.valor)}, menor que o total ${reais(pagoCom.total)}. O pedido NÃO foi marcado como pago.`);
      return p;
    }
    if (p.situacao === 'aguardando_pagamento' || p.situacao === 'cancelado') {
      p.situacao = 'pago';
      Object.assign(p, { forma: pagoCom.forma, descontoPix: pagoCom.descontoPix, total: pagoCom.total });
      p.mp = { ...p.mp, pagamentoId: pg.id, status: pg.status, pagoEm: pg.aprovadoEm ?? new Date().toISOString() };
      gravar(p);
    }
  } else if (['refunded', 'charged_back'].includes(pg.status) && p.mp.pagamentoId === pg.id && p.situacao === 'pago') {
    p.situacao = 'estornado';
    p.mp = { ...p.mp, status: pg.status };
    gravar(p);
    await avisarEquipe(`Pagamento do pedido ${p.numero} foi devolvido (${pg.status}).${p.tiny.pedidoId ? ` Confira o pedido ${p.tiny.numero ?? p.tiny.pedidoId} no Tiny.` : ''}`);
  } else if (p.situacao === 'aguardando_pagamento') {
    // pendente, em analise, recusado: so registra para o cliente e o painel verem.
    p.mp = { ...p.mp, pagamentoId: pg.id, status: pg.status };
    gravar(p);
  }

  if (antes !== 'pago' && p.situacao === 'pago' && p.cupom && !p.cupomContado) {
    p.cupomContado = true;
    gravar(p);
    contarUsoDoCupom(p.cupom);
  }
  if (antes !== 'pago' && p.situacao === 'pago') {
    const itens = p.itens.map((i) => `${i.quantidade} x ${i.codigo}`).join(', ');
    let tiny = '';
    if (config.tinyPedidos && tinyConectado()) {
      const depois = await enviarAoTiny(p.numero, criar);
      tiny = depois.tiny.pedidoId ? `\nNo Tiny: pedido ${depois.tiny.numero ?? depois.tiny.pedidoId}` : `\nNÃO entrou no Tiny: ${depois.tiny.erro}`;
    }
    await avisarEquipe(`Pedido pago no site: ${p.numero}${p.itens.some((i) => i.atacado) ? ' (ATACADO)' : ''}\n${p.cliente.nome} · ${p.endereco.cidade}/${p.endereco.uf}\n${itens}\nTotal ${reais(p.total)}${p.desconto ? ` (cupom ${p.cupom}: -${reais(p.desconto)})` : ''}${p.descontoPix ? ` (desconto Pix: -${reais(p.descontoPix)})` : ''} (frete ${reais(p.frete.preco)}, ${`${p.frete.empresa} ${p.frete.nome}`.trim()})${tiny}\n${config.publicUrl}/painel#pedidos`);
  }
  return acharPedido(p.numero) ?? p;
}

/** Aviso do Mercado Pago: so traz o numero do pagamento, que e conferido na fonte. */
export async function receberAvisoMp(idPagamento: string): Promise<void> {
  if (!config.mpAccessToken) return;
  const pg = await lerPagamento(idPagamento);
  if (pg) await aplicarPagamento(pg);
}

/** Pergunta ao Mercado Pago se o pedido ja foi pago (quando o aviso atrasa). No maximo uma vez a cada 20 s por pedido. */
export async function conferirPagamento(numero: string, forcar = false): Promise<Pedido | undefined> {
  const p = acharPedido(numero);
  if (!p || !config.mpAccessToken || p.situacao !== 'aguardando_pagamento') return p;
  const ultima = p.mp.conferidoEm ? new Date(p.mp.conferidoEm).getTime() : 0;
  if (!forcar && Date.now() - ultima < 20000) return p;
  p.mp.conferidoEm = new Date().toISOString();
  gravar(p);
  try {
    const lista = await pagamentosDoPedido(p.numero);
    const pg = lista.find((x) => x.status === 'approved') ?? lista[0];
    if (pg) await aplicarPagamento(pg);
  } catch (err) {
    logger.warn(`[LOJA] Conferencia do pagamento ${p.numero} falhou: ${(err as Error).message}`);
  }
  return acharPedido(numero);
}

export function cancelarPedido(numero: string): Pedido {
  const p = acharPedido(numero);
  if (!p) throw new ErroLoja('Pedido não encontrado.', 404);
  if (p.situacao !== 'aguardando_pagamento') throw new ErroLoja('Só dá para cancelar pedido que ainda não foi pago.');
  p.situacao = 'cancelado';
  gravar(p);
  return p;
}

// ---------------- Pedido de encomenda (produto sem estoque) ----------------

export async function criarEncomenda(b: any): Promise<Encomenda> {
  const r = produtoPublico(String(b?.codigo ?? ''));
  if (!r) throw new ErroLoja('Produto não encontrado.', 404);
  const nome = limpa(b?.nome, 120);
  const telefone = limpa(b?.telefone, 40);
  const email = limpa(b?.email, 160).toLowerCase();
  const quantidade = Math.floor(Number(b?.quantidade));
  if (nome.length < 2) throw new ErroLoja('Informe o seu nome.');
  if (soDigitos(telefone).length < 10) throw new ErroLoja('Informe um telefone ou WhatsApp com DDD.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroLoja('E-mail inválido.');
  if (!(quantidade > 0) || quantidade > 100000) throw new ErroLoja('Informe a quantidade que você precisa.');
  const cep = soDigitos(String(b?.cep ?? ''));
  const nova: Encomenda = {
    id: crypto.randomUUID(),
    criadoEm: new Date().toISOString(),
    situacao: 'nova',
    codigo: r.produto.codigo,
    produto: r.produto.nome,
    quantidade,
    nome,
    telefone,
    email: email || null,
    cep: cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : null,
    mensagem: limpa(b?.mensagem, 800) || null,
  };
  salvarEncomendas([nova, ...listarEncomendas()]);
  avisarEquipe(`Pedido de encomenda no site\n${nova.quantidade} x ${nova.codigo} (${nova.produto})\n${nova.nome} · ${nova.telefone}${nova.mensagem ? `\n"${nova.mensagem}"` : ''}\n${config.publicUrl}/painel#encomendas`).catch(() => undefined);
  return nova;
}

export function marcarEncomenda(id: string, situacao: 'nova' | 'atendida'): Encomenda {
  const lista = listarEncomendas();
  const e = lista.find((x) => x.id === id);
  if (!e) throw new ErroLoja('Pedido de encomenda não encontrado.', 404);
  e.situacao = situacao;
  salvarEncomendas(lista);
  return e;
}
