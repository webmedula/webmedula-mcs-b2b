import { config } from '../config';
import { soDigitos } from '../core/cnpj';
import type { Pedido } from '../loja/tipos';
import { TinyApiError, tinyRequest } from './httpClient';

/** Lanca no Tiny o pedido pago no site: acha (ou cria) o cliente e cria o pedido no canal do site. */

function tipoPessoa(p: Pedido): 'F' | 'J' {
  return p.cliente.tipoPessoa === 'PJ' ? 'J' : 'F';
}

export function corpoContato(p: Pedido) {
  return {
    nome: p.cliente.nome,
    tipoPessoa: tipoPessoa(p),
    cpfCnpj: soDigitos(p.cliente.documento),
    email: p.cliente.email,
    celular: p.cliente.telefone,
    endereco: {
      endereco: p.endereco.rua,
      numero: p.endereco.numero,
      complemento: p.endereco.complemento,
      bairro: p.endereco.bairro,
      municipio: p.endereco.cidade,
      cep: soDigitos(p.endereco.cep),
      uf: p.endereco.uf,
      pais: 'Brasil',
    },
  };
}

export function corpoPedido(p: Pedido, idContato: number | string) {
  const pagamento = p.mp.pagamentoId ? `Pago pelo Mercado Pago (pagamento ${p.mp.pagamentoId}).` : 'Pagamento pelo Mercado Pago.';
  const desconto = Math.round(((p.desconto ?? 0) + (p.descontoPix ?? 0)) * 100) / 100;
  return {
    idContato: Number(idContato) || idContato,
    data: (p.mp.pagoEm ?? p.criadoEm).slice(0, 10),
    situacao: config.tinySituacaoPedido,
    valorFrete: p.frete.preco,
    ...(desconto > 0 ? { valorDesconto: desconto } : {}),
    observacoes: `Pedido ${p.numero} do site${p.itens.some((i) => i.atacado) ? ', com preço de atacado' : ''}. ${pagamento} Entrega: ${`${p.frete.empresa} ${p.frete.nome}`.trim()}.${p.desconto ? ` Cupom ${p.cupom}: desconto de R$ ${p.desconto.toFixed(2).replace('.', ',')}.` : ''}${p.descontoPix ? ` Desconto do Pix: R$ ${p.descontoPix.toFixed(2).replace('.', ',')}.` : ''}${p.observacao ? ` Recado do cliente: ${p.observacao}` : ''}`,
    ...(config.tinyEcommerceId ? { ecommerce: { id: Number(config.tinyEcommerceId), numeroPedidoEcommerce: p.numero } } : {}),
    enderecoEntrega: {
      endereco: p.endereco.rua,
      enderecoNro: p.endereco.numero,
      complemento: p.endereco.complemento,
      bairro: p.endereco.bairro,
      municipio: p.endereco.cidade,
      cep: soDigitos(p.endereco.cep),
      uf: p.endereco.uf,
      fone: p.cliente.telefone,
      nomeDestinatario: p.cliente.nome,
      cpfCnpj: soDigitos(p.cliente.documento),
      tipoPessoa: tipoPessoa(p),
    },
    itens: p.itens.map((i) => ({
      produto: { id: Number(i.idTiny) || i.idTiny, tipo: 'P' },
      quantidade: i.quantidade,
      valorUnitario: i.precoUnitario,
    })),
  };
}

/** Texto do erro do Tiny com os campos recusados, para aparecer no painel. */
export function textoErroTiny(err: unknown): string {
  if (err instanceof TinyApiError) {
    const det = Array.isArray(err.details)
      ? (err.details as any[]).map((d) => [d?.campo, d?.mensagem].filter(Boolean).join(': ')).filter(Boolean).join('; ')
      : '';
    const dica = err.status === 403 ? ' O aplicativo do site no Tiny precisa de permissão para incluir Pedidos e Contatos.' : '';
    return `Tiny recusou (HTTP ${err.status}): ${err.message}${det ? ` (${det})` : ''}.${dica}`;
  }
  return (err as Error)?.message || 'Erro desconhecido ao falar com o Tiny.';
}

/**
 * v23: o Tiny recusa criar contato com CPF/CNPJ repetido (HTTP 409) e devolve o id do que ja existe
 * em "idContatoExistente". A busca por cpfCnpj nem sempre acha o contato, entao esse id e aproveitado.
 */
export function contatoExistente(err: unknown): string | null {
  if (!(err instanceof TinyApiError)) return null;
  let bruto = '';
  try {
    bruto = `${JSON.stringify(err.details ?? '')} ${err.message}`;
  } catch {
    bruto = err.message;
  }
  const m = /idContatoExistente\W{0,12}(?:mensagem\W{0,6})?(\d{3,})/i.exec(bruto);
  return m ? m[1] : null;
}

async function buscarContato(cpfCnpj: string): Promise<string | null> {
  const r = await tinyRequest<{ itens?: Array<{ id?: number | string }> }>('GET', '/contatos', { query: { cpfCnpj, limit: 1 } });
  const achado = r?.itens?.[0]?.id;
  return achado != null ? String(achado) : null;
}

async function acharOuCriarContato(p: Pedido): Promise<string> {
  const doc = soDigitos(p.cliente.documento);
  const achado = (await buscarContato(doc)) ?? (await buscarContato(p.cliente.documento).catch(() => null));
  if (achado) return achado;
  try {
    const novo = await tinyRequest<{ id?: number | string }>('POST', '/contatos', { body: corpoContato(p) });
    if (novo?.id == null) throw new Error('O Tiny não devolveu o número do contato criado.');
    return String(novo.id);
  } catch (err) {
    const existente = contatoExistente(err);
    if (existente) return existente;
    throw err;
  }
}

export async function criarPedidoNoTiny(p: Pedido): Promise<{ id: string; numero: string | null }> {
  const idContato = await acharOuCriarContato(p);
  const r = await tinyRequest<{ id?: number | string; numeroPedido?: number | string }>('POST', '/pedidos', { body: corpoPedido(p, idContato) });
  if (r?.id == null) throw new Error('O Tiny não devolveu o número do pedido criado.');
  return { id: String(r.id), numero: r.numeroPedido != null ? String(r.numeroPedido) : null };
}
