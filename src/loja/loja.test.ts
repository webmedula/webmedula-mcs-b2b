import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-loja-'));
process.env.DATA_DIR = dir;
process.env.DEMO = 'true';
process.env.ADMIN_PASSWORD = 'segredo';
process.env.PUBLIC_URL = 'https://loja.teste';
process.env.TINY_ECOMMERCE_ID = '77';

let app: any;
let m: {
  carrinho: typeof import('./carrinho');
  frete: typeof import('./frete');
  mp: typeof import('./mercadoPago');
  pedidos: typeof import('./pedidos');
  tiny: typeof import('../tiny/pedidos');
  catalogo: typeof import('../core/catalogo');
  vitrine: typeof import('../core/vitrine');
};

beforeAll(async () => {
  m = {
    carrinho: await import('./carrinho'),
    frete: await import('./frete'),
    mp: await import('./mercadoPago'),
    pedidos: await import('./pedidos'),
    tiny: await import('../tiny/pedidos'),
    catalogo: await import('../core/catalogo'),
    vitrine: await import('../core/vitrine'),
  };
  app = await (await import('../server')).buildServer();
});
afterAll(async () => {
  await app?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const cliente = { nome: 'Maria da Silva', documento: '529.982.247-25', email: 'maria@exemplo.com', telefone: '(62) 99999-0000' };
const endereco = { cep: '74000-000', rua: 'Rua 1', numero: '10', complemento: '', bairro: 'Centro', cidade: 'Goiânia', uf: 'go' };

async function novoPedido(itens = [{ codigo: 'DEMO-1001', quantidade: 2 }]) {
  const linhas = m.carrinho.montarCarrinho(itens).linhas;
  const [frete] = await m.frete.cotarFrete('74000000', linhas);
  return m.pedidos.criarPedido({ cliente, endereco, itens, freteId: frete.id });
}

describe('preco do site', () => {
  it('fica 10% abaixo do preco do Mercado Livre', () => {
    const p = m.vitrine.fonte().produtos[0];
    expect(m.catalogo.precoDoSite({ ...p, ml: { ...p.ml!, preco: 100 } })).toBe(90);
    expect(m.catalogo.precoDoSite({ ...p, ml: { ...p.ml!, preco: 59.9 } })).toBe(53.91);
    expect(m.catalogo.precoDoSite({ ...p, ml: null })).toBeNull();
  });

  it('produto sem estoque ou sem preco nao e compravel', async () => {
    const semEstoque = (await app.inject('/api/produtos/DEMO-1004')).json().produto;
    expect(semEstoque).toMatchObject({ compravel: false });
    const comEstoque = (await app.inject('/api/produtos/DEMO-1001')).json().produto;
    expect(comEstoque.compravel).toBe(true);
    expect(comEstoque.preco).toBeGreaterThan(0);
  });
});

describe('carrinho', () => {
  it('usa o preco do servidor, respeita multiplo e estoque e tira o esgotado', () => {
    const c = m.carrinho.montarCarrinho([
      { codigo: 'demo-1001', quantidade: 2, precoUnitario: 0.01 },
      { codigo: 'DEMO-2001', quantidade: 13 }, // multiplo de 10
      { codigo: 'DEMO-1003', quantidade: 50 }, // so 8 em estoque
      { codigo: 'DEMO-1004', quantidade: 1 }, // sem estoque
      { codigo: 'NAO-EXISTE', quantidade: 1 },
    ]);
    const por = Object.fromEntries(c.linhas.map((l) => [l.codigo, l]));
    expect(por['DEMO-1001'].precoUnitario).toBeGreaterThan(1);
    expect(por['DEMO-2001'].quantidade).toBe(10);
    expect(por['DEMO-1003'].quantidade).toBe(8);
    expect(por['DEMO-1004']).toBeUndefined();
    expect(c.avisos).toHaveLength(4);
    expect(c.subtotal).toBeCloseTo(c.linhas.reduce((s, l) => s + l.precoUnitario * l.quantidade, 0), 2);
  });
});

describe('frete', () => {
  it('le a resposta do Melhor Envio e ignora servico indisponivel', () => {
    const o = m.frete.lerCotacao([
      { id: 1, name: 'PAC', price: '30.00', custom_price: '25.50', delivery_time: 8, custom_delivery_time: 9, company: { name: 'Correios' } },
      { id: 2, name: 'SEDEX', error: 'Serviço indisponível para o trecho.', company: { name: 'Correios' } },
      { id: 3, name: '.Package', price: '19.90', delivery_time: 5, company: { name: 'Jadlog' } },
    ]);
    expect(o.map((x) => x.id)).toEqual(['3', '1']);
    expect(o[1]).toMatchObject({ preco: 25.5, prazoDias: 9, empresa: 'Correios' });
    expect(m.frete.lerCotacao({ message: 'x' })).toEqual([]);
  });
});

describe('pedido', () => {
  it('recusa dados invalidos e frete que nao foi cotado', async () => {
    const itens = [{ codigo: 'DEMO-1001', quantidade: 1 }];
    await expect(m.pedidos.criarPedido({ cliente: { ...cliente, documento: '111.111.111-11' }, endereco, itens, freteId: 'demo-1' })).rejects.toThrow(/CPF/);
    await expect(m.pedidos.criarPedido({ cliente, endereco: { ...endereco, uf: 'XX' }, itens, freteId: 'demo-1' })).rejects.toThrow(/estado/);
    await expect(m.pedidos.criarPedido({ cliente, endereco, itens, freteId: 'inventado' })).rejects.toThrow(/entrega/);
    await expect(m.pedidos.criarPedido({ cliente, endereco, itens: [{ codigo: 'DEMO-1003', quantidade: 99 }], freteId: 'demo-1' })).rejects.toThrow(/estoque/);
  });

  it('cria o pedido com total recalculado e so mostra com a chave', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/pedidos', payload: { cliente, endereco, itens: [{ codigo: 'DEMO-1001', quantidade: 2, precoUnitario: 0.01 }], freteId: 'demo-1' } });
    expect(r.statusCode).toBe(200);
    const { numero, chave, total } = r.json();
    expect(numero).toMatch(/^S\d+$/);
    const p = m.pedidos.acharPedido(numero)!;
    expect(total).toBe(Math.round((p.subtotal + p.frete.preco) * 100) / 100);
    expect(p.itens[0].precoUnitario).toBeGreaterThan(1);
    expect((await app.inject(`/api/pedidos/${numero}?chave=errada`)).statusCode).toBe(404);
    expect((await app.inject(`/api/pedidos/S9999?chave=${chave}`)).statusCode).toBe(404);
    const visto = (await app.inject(`/api/pedidos/${numero}?chave=${chave}`)).json();
    expect(visto).toMatchObject({ numero, situacao: 'aguardando_pagamento' });
    expect(JSON.stringify(visto)).not.toContain('529.982');
  });

  it('preferencia do Mercado Pago leva o frete como item e a referencia do pedido', async () => {
    const p = await novoPedido();
    const c = m.mp.corpoPreferencia(p);
    expect(c.external_reference).toBe(p.numero);
    expect(c.items.at(-1)).toMatchObject({ id: 'FRETE', unit_price: p.frete.preco });
    expect(c.items.reduce((s, i) => s + i.unit_price * i.quantity, 0)).toBeCloseTo(p.total, 2);
    expect(c.notification_url).toBe('https://loja.teste/api/mp/webhook');
    expect(c.payer.identification).toEqual({ type: 'CPF', number: '52998224725' });
  });

  it('pagamento aprovado marca como pago; valor menor nao marca; estorno desfaz', async () => {
    const p = await novoPedido();
    const base = { id: '555', referencia: p.numero, aprovadoEm: '2026-12-09T12:00:00Z' };
    await m.pedidos.aplicarPagamento({ ...base, status: 'pending', valor: p.total });
    expect(m.pedidos.acharPedido(p.numero)!.situacao).toBe('aguardando_pagamento');
    await m.pedidos.aplicarPagamento({ ...base, status: 'approved', valor: p.total - 5 });
    expect(m.pedidos.acharPedido(p.numero)!).toMatchObject({ situacao: 'aguardando_pagamento', mp: { status: 'valor_divergente' } });
    await m.pedidos.aplicarPagamento({ ...base, status: 'approved', valor: p.total });
    expect(m.pedidos.acharPedido(p.numero)!).toMatchObject({ situacao: 'pago', mp: { pagamentoId: '555', status: 'approved' } });
    await m.pedidos.aplicarPagamento({ ...base, status: 'refunded', valor: p.total });
    expect(m.pedidos.acharPedido(p.numero)!.situacao).toBe('estornado');
    expect(await m.pedidos.aplicarPagamento({ ...base, referencia: 'S0', status: 'approved', valor: 1 })).toBeNull();
  });

  it('pedido pago vai para o Tiny uma unica vez; erro fica guardado para repetir', async () => {
    const p = await novoPedido();
    await expect(m.pedidos.enviarAoTiny(p.numero)).rejects.toThrow(/pago/);
    await m.pedidos.aplicarPagamento({ id: '777', referencia: p.numero, status: 'approved', valor: p.total, aprovadoEm: null });
    let chamadas = 0;
    const falha = await m.pedidos.enviarAoTiny(p.numero, async () => { chamadas++; throw new Error('sem permissão'); });
    expect(falha.tiny).toMatchObject({ pedidoId: null, erro: 'sem permissão' });
    const ok = await m.pedidos.enviarAoTiny(p.numero, async () => { chamadas++; return { id: '9001', numero: '321' }; });
    expect(ok.tiny).toMatchObject({ pedidoId: '9001', numero: '321', erro: null });
    await m.pedidos.enviarAoTiny(p.numero, async () => { chamadas++; return { id: 'x', numero: null }; });
    expect(chamadas).toBe(2);
  });

  it('corpo do pedido no Tiny leva canal, itens pelo id do Tiny e endereco', async () => {
    const p = await novoPedido();
    const c = m.tiny.corpoPedido({ ...p, mp: { ...p.mp, pagamentoId: '42', pagoEm: '2026-12-09T15:00:00Z' } }, '123');
    expect(c).toMatchObject({ idContato: 123, data: '2026-12-09', situacao: 0, valorFrete: p.frete.preco, ecommerce: { id: 77, numeroPedidoEcommerce: p.numero } });
    expect(c.itens[0]).toMatchObject({ produto: { tipo: 'P' }, quantidade: 2, valorUnitario: p.itens[0].precoUnitario });
    expect(c.enderecoEntrega).toMatchObject({ cep: '74000000', uf: 'GO', tipoPessoa: 'F', cpfCnpj: '52998224725' });
    expect(m.tiny.corpoContato(p)).toMatchObject({ tipoPessoa: 'F', cpfCnpj: '52998224725', endereco: { municipio: 'Goiânia' } });
  });

  it('aviso do Mercado Pago responde 200 mesmo com corpo estranho', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/mp/webhook', payload: { type: 'payment', data: { id: 'abc; drop' } } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/mp/webhook?topic=merchant_order&id=1' })).statusCode).toBe(200);
  });
});

describe('encomenda', () => {
  it('registra o pedido de encomenda e aparece no painel', async () => {
    const ruim = await app.inject({ method: 'POST', url: '/api/encomendas', payload: { codigo: 'DEMO-1004', nome: 'João', telefone: '123', quantidade: 5 } });
    expect(ruim.statusCode).toBe(400);
    const r = await app.inject({ method: 'POST', url: '/api/encomendas', payload: { codigo: 'DEMO-1004', nome: 'João', telefone: '62 99999-0000', quantidade: 5, mensagem: 'Preciso para janeiro' } });
    expect(r.statusCode).toBe(200);
    const lista = (await app.inject({ url: '/api/painel/encomendas', headers: { 'x-admin-key': 'segredo' } })).json().itens;
    expect(lista[0]).toMatchObject({ codigo: 'DEMO-1004', quantidade: 5, situacao: 'nova' });
    const feito = await app.inject({ method: 'POST', url: `/api/painel/encomendas/${lista[0].id}`, headers: { 'x-admin-key': 'segredo' }, payload: { situacao: 'atendida' } });
    expect(feito.json().encomenda.situacao).toBe('atendida');
    expect((await app.inject('/api/painel/pedidos')).statusCode).toBe(401);
  });
});

describe('carrinhos abandonados (v22)', () => {
  it('guarda com contato valido, atualiza a mesma pessoa, lista so depois de parado e some ao virar pedido', async () => {
    const ab = await import('./abandonados');
    const store = await import('../core/store');
    const { config } = await import('../config');
    const { produtosDemo } = await import('../core/demo');
    const codigo = m.carrinho.montarCarrinho(produtosDemo().produtos.map((p: any) => ({ codigo: p.codigo, quantidade: 1 }))).linhas[0].codigo;
    const itens = [{ codigo, quantidade: 1 }];
    const t0 = Date.parse('2026-12-10T12:00:00Z');
    store.salvarAbandonados([]);

    // sem contato valido ou sem produto: nada guardado
    expect(ab.registrarRascunho({ nome: 'Ana', telefone: '123', email: 'x', itens }, t0)).toBeNull();
    expect(ab.registrarRascunho({ telefone: '(62) 99999-0000', itens: [] }, t0)).toBeNull();

    const id = ab.registrarRascunho({ nome: 'Ana Lima', telefone: '(62) 99999-0000', itens: [{ codigo, quantidade: 1, precoUnitario: 0.01 }] }, t0);
    expect(id).toMatch(/^[a-f0-9]{24}$/);
    // mesma pessoa (pelo telefone) completa o e-mail: continua um so
    expect(ab.registrarRascunho({ telefone: '62999990000', email: 'Ana@Teste.com', itens }, t0 + 60_000)).toBe(id);
    const [r] = store.listarAbandonados();
    expect(store.listarAbandonados()).toHaveLength(1);
    expect(r).toMatchObject({ nome: 'Ana Lima', email: 'ana@teste.com', situacao: 'aberto' });
    expect(r.itens[0].precoUnitario).toBeGreaterThan(1); // preco do catalogo, nao o do navegador

    // ainda mexendo: nao aparece; parado ha mais que o prazo: aparece
    expect(ab.montarLista(store.listarAbandonados(), [], t0 + 5 * 60_000)).toHaveLength(0);
    const depois = t0 + (config.abandonoMinutos + 2) * 60_000;
    const lista = ab.montarLista(store.listarAbandonados(), [], depois);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ id: `R:${id}`, parou: 'preenchimento', situacao: 'aberto' });

    ab.marcarAbandonado(`R:${id}`, 'contatado');
    expect(store.listarAbandonados()[0].situacao).toBe('contatado');

    // vencido: sai sozinho
    expect(ab.semVencidos(store.listarAbandonados(), t0 + (config.abandonoDias + 1) * 86_400_000)).toHaveLength(0);

    // virou pedido (mesmo telefone): o rascunho sai
    ab.fecharRascunho('outro-id', { telefone: '(62) 99999-0000', email: '' });
    expect(store.listarAbandonados()).toHaveLength(0);
  });

  it('pedido parado no pagamento entra na lista; pago nao', async () => {
    const ab = await import('./abandonados');
    const base: any = { chave: 'k', criadoEm: '2026-12-10T10:00:00Z', cliente: { nome: 'Bia', telefone: '62988887777', email: 'b@b.com' }, itens: [{ codigo: 'X', nome: 'Produto', quantidade: 2 }], total: 120 };
    const lista = ab.montarLista([], [{ ...base, numero: 'S1001', situacao: 'aguardando_pagamento' }, { ...base, numero: 'S1002', situacao: 'pago' }, { ...base, numero: 'S1003', situacao: 'aguardando_pagamento', recuperacao: 'contatado' }], Date.parse('2026-12-10T12:00:00Z'));
    expect(lista.map((l) => [l.id, l.parou, l.situacao])).toEqual([['P:S1001', 'pagamento', 'aberto'], ['P:S1003', 'pagamento', 'contatado']]);
    expect(lista[0].link).toBe('https://loja.teste/pedido/S1001?chave=k');
  });
});

describe('contato repetido no Tiny (v23)', () => {
  it('aproveita o id que o Tiny devolve no erro 409', async () => {
    const { TinyApiError } = await import('../tiny/httpClient');
    const { contatoExistente } = await import('../tiny/pedidos');
    const msg = "Contato com CPF '751.726.581-49' já existe";
    expect(contatoExistente(new TinyApiError(409, msg, [{ campo: 'cpfCnpj', mensagem: msg }, { campo: 'idContatoExistente', mensagem: '752410812' }]))).toBe('752410812');
    expect(contatoExistente(new TinyApiError(409, msg, { idContatoExistente: 752410812 }))).toBe('752410812');
    expect(contatoExistente(new TinyApiError(409, `${msg} (idContatoExistente: 752410812)`))).toBe('752410812');
    expect(contatoExistente(new TinyApiError(409, msg, [{ campo: 'cpfCnpj', mensagem: msg }]))).toBeNull();
    expect(contatoExistente(new Error('idContatoExistente: 123456'))).toBeNull();
  });
});

describe('cupom e promocao no pedido (v26)', () => {
  it('cupom reduz o total, vai para o Mercado Pago e o Tiny, e o uso so conta quando o pedido e pago', async () => {
    const precos = await import('../core/precos');
    const itens = [{ codigo: 'DEMO-1001', quantidade: 2 }];
    const semCupom = m.carrinho.montarCarrinho(itens);
    precos.salvarRegras(precos.normalizarRegras({ cupons: [{ codigo: 'DEZ', tipo: 'pct', valor: 10, limite: 1 }] }));
    try {
      const linhas = semCupom.linhas;
      const [frete] = await m.frete.cotarFrete('74000000', linhas);
      await expect(m.pedidos.criarPedido({ cliente, endereco, itens, freteId: frete.id, cupom: 'NAOEXISTE' })).rejects.toThrow(/Cupom/);
      const p = await m.pedidos.criarPedido({ cliente, endereco, itens, freteId: frete.id, cupom: 'dez' });
      const desconto = Math.round(semCupom.subtotal * 10) / 100;
      expect(p).toMatchObject({ cupom: 'DEZ', desconto, subtotal: semCupom.subtotal });
      expect(p.total).toBeCloseTo(semCupom.subtotal - desconto + frete.preco, 2);
      // Mercado Pago: produtos numa linha so, ja com o desconto; a soma bate com o total
      const pref = m.mp.corpoPreferencia(p);
      expect(pref.items).toHaveLength(frete.preco > 0 ? 2 : 1);
      expect(pref.items.reduce((s: number, i: any) => s + i.unit_price * i.quantity, 0)).toBeCloseTo(p.total, 2);
      expect(m.tiny.corpoPedido(p, '1')).toMatchObject({ valorDesconto: desconto });
      expect(m.pedidos.pedidoParaCliente(p)).toMatchObject({ desconto, cupom: 'DEZ' });
      // uso contado so no pagamento, e uma vez
      expect(precos.lerRegras().cupons[0].usos).toBe(0);
      await m.pedidos.aplicarPagamento({ id: '900', referencia: p.numero, status: 'approved', valor: p.total, aprovadoEm: null }, async () => ({ id: '1', numero: '1' }));
      await m.pedidos.aplicarPagamento({ id: '900', referencia: p.numero, status: 'approved', valor: p.total, aprovadoEm: null }, async () => ({ id: '1', numero: '1' }));
      expect(precos.lerRegras().cupons[0].usos).toBe(1);
      // limite de 1 uso atingido
      await expect(m.pedidos.criarPedido({ cliente, endereco, itens, freteId: frete.id, cupom: 'DEZ' })).rejects.toThrow(/máximo/);
    } finally {
      precos.salvarRegras(precos.normalizarRegras({}));
    }
  });

  it('promocao muda o preco do carrinho e a vitrine mostra o preco cheio riscado', async () => {
    const precos = await import('../core/precos');
    const antes = m.carrinho.montarCarrinho([{ codigo: 'DEMO-1001', quantidade: 1 }]).linhas[0].precoUnitario;
    precos.salvarRegras(precos.normalizarRegras({ promocoes: [{ nome: 'Queima', pct: 20, inicio: '2020-01-01', fim: '2099-12-31' }] }));
    try {
      const depois = m.carrinho.montarCarrinho([{ codigo: 'DEMO-1001', quantidade: 1 }]).linhas[0].precoUnitario;
      expect(depois).toBeCloseTo(antes * 0.8, 2);
      const r = await app.inject({ method: 'GET', url: '/api/produtos/DEMO-1001' });
      expect(r.json().produto).toMatchObject({ preco: depois, precoDe: antes, seloPreco: 'Queima' });
    } finally {
      precos.salvarRegras(precos.normalizarRegras({}));
    }
  });
});

describe('pagamento dentro do site (v33)', () => {
  it('corpo do pagamento usa o total do servidor, o token do cartao e o endereco do pedido', async () => {
    const p = await novoPedido();
    const c: any = m.mp.corpoPagamento(p, { token: 'tok123', payment_method_id: 'master', installments: 40, issuer_id: '24', transaction_amount: 0.01, payer: { email: 'Dono@Cartao.com', identification: { type: 'CPF', number: '111.444.777-35' } } });
    expect(c.transaction_amount).toBe(p.total);
    expect(c).toMatchObject({ token: 'tok123', payment_method_id: 'master', installments: 12, issuer_id: '24', external_reference: p.numero });
    expect(c.payer).toMatchObject({ email: 'dono@cartao.com', identification: { type: 'CPF', number: '11144477735' }, first_name: 'Maria', last_name: 'da Silva', address: { zip_code: '74000000', federal_unit: 'GO' } });
    const pix: any = m.mp.corpoPagamento(p, { payment_method_id: 'pix', payer: { email: 'x' } });
    expect(pix.token).toBeUndefined();
    expect(pix.payer).toMatchObject({ email: 'maria@exemplo.com', identification: { type: 'CPF', number: '52998224725' } });
    expect(pix.date_of_expiration).toMatch(/-00:00$/);
    expect(() => m.mp.corpoPagamento(p, { payment_method_id: 'pix"; x' })).toThrow();
  });

  it('le o Pix e o boleto da resposta do Mercado Pago', () => {
    const pix = m.mp.lerResultado({ id: 9, status: 'pending', status_detail: 'pending_waiting_transfer', external_reference: 'S1', transaction_amount: 10, date_of_expiration: '2026-12-17T12:30:00.000-03:00', point_of_interaction: { transaction_data: { qr_code: '000201pix', qr_code_base64: 'iVBORw0KGgo=', ticket_url: 'https://www.mercadopago.com.br/payments/9/ticket' } } });
    expect(pix).toMatchObject({ id: '9', status: 'pending', detalhe: 'pending_waiting_transfer', pix: { codigo: '000201pix', imagem: 'iVBORw0KGgo=' }, boleto: null });
    const bol = m.mp.lerResultado({ id: 10, status: 'pending', transaction_amount: 10, transaction_details: { external_resource_url: 'https://www.mercadopago.com.br/boleto/10' }, barcode: { content: '2379' } });
    expect(bol).toMatchObject({ pix: null, boleto: { link: 'https://www.mercadopago.com.br/boleto/10', codigoBarras: '2379' } });
    expect(m.mp.lerResultado({ id: 11, status: 'pending', point_of_interaction: { transaction_data: { qr_code: 'x', qr_code_base64: '<script>' } } })!.pix!.imagem).toBeNull();
  });

  it('cartao recusado guarda o motivo; Pix fica na tela; aprovado marca pago; pago nao aceita de novo', async () => {
    const p = await novoPedido();
    const resp = (extra: object) => async () => ({ id: '1', referencia: p.numero, valor: p.total, aprovadoEm: null, detalhe: null, pix: null, boleto: null, status: 'pending', ...extra });
    let d = await m.pedidos.pagarNoSite(p.numero, {}, resp({ status: 'rejected', detalhe: 'cc_rejected_insufficient_amount' }));
    expect(d).toMatchObject({ situacao: 'aguardando_pagamento', mp: { status: 'rejected', detalhe: 'cc_rejected_insufficient_amount' } });
    d = await m.pedidos.pagarNoSite(p.numero, {}, resp({ id: '2', pix: { codigo: 'pix', imagem: null, link: null, expiraEm: null } }));
    expect(d.mp.pix).toMatchObject({ codigo: 'pix' });
    await expect(m.pedidos.pagarNoSite(p.numero, {}, async () => { throw new Error('400 bad'); })).rejects.toThrow(/processar/);
    d = await m.pedidos.pagarNoSite(p.numero, {}, resp({ id: '3', status: 'approved', aprovadoEm: '2026-12-17T10:00:00Z' }));
    expect(d).toMatchObject({ situacao: 'pago', mp: { pagamentoId: '3' } });
    await expect(m.pedidos.pagarNoSite(p.numero, {}, resp({ status: 'approved' }))).rejects.toThrow(/já está pago/);
  });

  it('rota de pagar: so com a chave e com o pagamento no site ligado; com as chaves o cliente fica no site', async () => {
    const { config } = await import('../config');
    const p = await novoPedido();
    const url = `/api/pedidos/${p.numero}/pagar?chave=${p.chave}`;
    expect((await app.inject({ method: 'POST', url: `/api/pedidos/${p.numero}/pagar?chave=errada`, payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url, payload: {} })).statusCode).toBe(503);
    const antes = { token: config.mpAccessToken, chave: config.mpPublicKey };
    const fetchOriginal = globalThis.fetch;
    const enviados: any[] = [];
    globalThis.fetch = (async (alvo: any, op: any) => {
      const u = String(alvo);
      if (u.includes('/v1/payments/search')) return new Response(JSON.stringify({ results: [] }), { status: 200 });
      if (u.endsWith('/v1/payments')) {
        enviados.push({ corpo: JSON.parse(op.body), idem: op.headers['X-Idempotency-Key'] });
        return new Response(JSON.stringify({ id: 88, status: 'approved', external_reference: p.numero, transaction_amount: p.total, date_approved: '2026-12-17T10:00:00Z' }), { status: 201 });
      }
      return fetchOriginal(alvo, op);
    }) as typeof fetch;
    try {
      config.mpAccessToken = 'TEST-token';
      config.mpPublicKey = 'TEST-public';
      const visto = (await app.inject(`/api/pedidos/${p.numero}?chave=${p.chave}`)).json();
      expect(visto).toMatchObject({ transparente: true, mpPublicKey: 'TEST-public', pagador: { documento: '52998224725', uf: 'GO' } });
      const r = await app.inject({ method: 'POST', url, payload: { formData: { token: 'tok', payment_method_id: 'visa', installments: 1, transaction_amount: 1 } } });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toMatchObject({ situacao: 'pago' });
      expect(enviados[0].corpo.transaction_amount).toBe(p.total);
      expect(enviados[0].idem).toMatch(new RegExp(`^pg-${p.numero}-`));
    } finally {
      config.mpAccessToken = antes.token;
      config.mpPublicKey = antes.chave;
      globalThis.fetch = fetchOriginal;
    }
  });
});

describe('desconto no Pix (v44)', () => {
  const itens = [{ codigo: 'DEMO-1001', quantidade: 3 }];
  const criar = async (extra: object = {}) => {
    const [frete] = await m.frete.cotarFrete('74000000', m.carrinho.montarCarrinho(itens).linhas);
    return m.pedidos.criarPedido({ cliente, endereco, itens, freteId: frete.id, ...extra });
  };
  const c2 = (v: number) => Math.round(v * 100) / 100;

  it('3% por padrao, por unidade, igual ao preco mostrado no produto; 0 desliga e painel antigo nao apaga', async () => {
    const precos = await import('../core/precos');
    expect(precos.normalizarRegras({}).pagamento.pix).toBe(3);
    expect(precos.normalizarRegras({ pagamento: { pix: 0 } }).pagamento.pix).toBe(0);
    expect(precos.normalizarRegras({ base: 'ml' }, precos.normalizarRegras({ pagamento: { pix: 5 } })).pagamento.pix).toBe(5);
    const { produto } = (await app.inject('/api/produtos/DEMO-1001')).json();
    expect(produto.precoPix).toBe(c2(produto.preco * 0.97));
    const c = (await app.inject({ method: 'POST', url: '/api/carrinho', payload: { itens } })).json();
    expect(c.descontoPix).toBe(c2((produto.preco - produto.precoPix) * 3));
  });

  it('o valor cobrado sai do metodo usado, nao da opcao marcada', async () => {
    const p = await criar({ forma: 'pix' });
    expect(p.descontoPix).toBeGreaterThan(0);
    expect(p.total).toBe(c2(p.subtotal - p.descontoPix! + p.frete.preco));
    const cheio = c2(p.subtotal + p.frete.preco);
    expect((m.mp.corpoPagamento(p, { payment_method_id: 'pix' }) as any).transaction_amount).toBe(p.total);
    expect((m.mp.corpoPagamento(p, { payment_method_id: 'visa', token: 't', installments: 1 }) as any).transaction_amount).toBe(cheio);
    expect(() => m.mp.corpoPagamento(p, { payment_method_id: 'bolbradesco' })).toThrow(/disponível/);
    expect(m.tiny.corpoPedido(p, '1')).toMatchObject({ valorDesconto: p.descontoPix });
    const pref = m.mp.corpoPreferencia(p);
    expect(pref.items.reduce((s: number, i: any) => s + i.unit_price * i.quantity, 0)).toBeCloseTo(p.total, 2);
    expect(pref.payment_methods.excluded_payment_types.map((x: any) => x.id)).toEqual(expect.arrayContaining(['ticket', 'credit_card']));
    expect(m.pedidos.pedidoParaCliente(p).formas).toEqual({ pix: p.total, cartao: cheio });
  });

  it('cartao com valor de Pix nao quita; Pix quita mesmo depois de trocar para cartao', async () => {
    const p = await criar({ forma: 'cartao' });
    const pix = m.pedidos.pedidoParaCliente(p).formas.pix;
    expect(pix).toBeLessThan(p.total);
    const base = { referencia: p.numero, status: 'approved', aprovadoEm: null };
    await m.pedidos.aplicarPagamento({ ...base, id: '1', valor: pix, metodo: 'visa' });
    expect(m.pedidos.acharPedido(p.numero)!).toMatchObject({ situacao: 'aguardando_pagamento', mp: { status: 'valor_divergente' } });
    await m.pedidos.aplicarPagamento({ ...base, id: '2', valor: pix, metodo: 'pix' });
    expect(m.pedidos.acharPedido(p.numero)!).toMatchObject({ situacao: 'pago', forma: 'pix', total: pix });
    const q = await criar({ forma: 'pix' });
    await m.pedidos.aplicarPagamento({ ...base, referencia: q.numero, id: '3', valor: c2(q.subtotal + q.frete.preco), metodo: 'master' });
    expect(m.pedidos.acharPedido(q.numero)!).toMatchObject({ situacao: 'pago', forma: 'cartao', descontoPix: 0, total: c2(q.subtotal + q.frete.preco) });
  });

  it('nao soma com cupom, e pedido antigo segue com o total de antes', async () => {
    const precos = await import('../core/precos');
    precos.salvarRegras(precos.normalizarRegras({ cupons: [{ codigo: 'DEZ', tipo: 'pct', valor: 10 }] }));
    try {
      const p = await criar({ forma: 'pix', cupom: 'DEZ' });
      expect(p.descontoPix).toBe(0);
      expect(p.total).toBe(c2(p.subtotal - p.desconto! + p.frete.preco));
      expect((await app.inject({ method: 'POST', url: '/api/carrinho', payload: { itens, cupom: 'DEZ' } })).json().descontoPix).toBe(0);
      const { pixDisponivel, forma, descontoPix, ...antigo } = p;
      expect(m.pedidos.pedidoParaCliente(antigo as any).formas).toEqual({ pix: p.total, cartao: p.total });
    } finally {
      precos.salvarRegras(precos.normalizarRegras({}));
    }
  });
});
