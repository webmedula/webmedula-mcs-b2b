import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-atac-'));
process.env.DATA_DIR = dir;
process.env.DEMO = 'true';
process.env.ADMIN_PASSWORD = 'segredo';

const ATIVO = '11.222.333/0001-81';
const cliente = { nome: 'Loja Teste Ltda', documento: ATIVO, email: 'a@b.com', telefone: '(62) 99999-0000' };
const endereco = { cep: '74000-000', rua: 'Rua 1', numero: '10', bairro: 'Centro', cidade: 'Goiânia', uf: 'GO' };
let app: any;
let precos: typeof import('../core/precos');
let store: typeof import('../core/store');
let atac: typeof import('./atacado');
let situacao: string | null = 'ATIVA';
let consultas = 0;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (!String(url).includes('/cnpj/')) throw new Error('sem rede');
    consultas++;
    if (situacao === null) throw new Error('fora do ar');
    return new Response(JSON.stringify({ cnpj: ATIVO, razao_social: 'LOJA TESTE LTDA', descricao_situacao_cadastral: situacao }), { status: 200 });
  });
  precos = await import('../core/precos');
  store = await import('../core/store');
  atac = await import('./atacado');
  app = await (await import('../server')).buildServer();
});
beforeEach(() => {
  situacao = 'ATIVA';
  consultas = 0;
  atac._zerarConsultas();
  store.salvarCadastros([]);
  precos._zerarRegras({ atacado: { minimo: 5, departamentos: { 'Lanternas traseiras': 20 } } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await app?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const carrinho = async (quantidade: number, documento?: string, codigo = 'DEMO-1001') =>
  (await app.inject({ method: 'POST', url: '/api/carrinho', payload: { itens: [{ codigo, quantidade }], documento } })).json();

describe('regras do atacado (v43)', () => {
  it('sobre o preco cheio, sem somar com promocao: vale o menor', () => {
    const r = precos.normalizarRegras({ atacado: { minimo: '5', departamentos: { Pet: 20, Luz: 0 } } });
    expect(r.atacado).toEqual({ minimo: 5, departamentos: { pet: 20 } });
    expect(precos.calcularAtacado({ preco: 100, precoDe: null, selo: null }, 'Pet', r)).toBe(80);
    expect(precos.calcularAtacado({ preco: 90, precoDe: 100, selo: 'x' }, 'Pet', r)).toBe(80);
    expect(precos.calcularAtacado({ preco: 70, precoDe: 100, selo: 'x' }, 'Pet', r)).toBeNull();
    expect(precos.calcularAtacado({ preco: 100, precoDe: null, selo: null }, 'Luz', r)).toBeNull();
    expect(precos.calcularAtacado(null, 'Pet', r)).toBeNull();
  });

  it('painel antigo, sem o campo, nao apaga o atacado salvo', () => {
    const r = precos.normalizarRegras({ atacado: { minimo: 6, departamentos: { Pet: 20 } } });
    expect(precos.normalizarRegras({ base: 'ml' }, r).atacado).toEqual(r.atacado);
    expect(precos.normalizarRegras({ atacado: { minimo: 0, departamentos: {} } }, r).atacado).toEqual({ minimo: 5, departamentos: {} });
  });
});

describe('atacado no carrinho e no pedido (v43)', () => {
  it('so CNPJ ativo, so a partir de 5 do mesmo produto e so no departamento com desconto', async () => {
    const varejo = await carrinho(5);
    expect(varejo).toMatchObject({ atacado: null, economia: 0 });
    expect(varejo.itens[0]).toMatchObject({ atacado: false, temAtacado: true });
    const cheio = varejo.itens[0].precoUnitario;
    expect((await carrinho(5, '529.982.247-25')).itens[0].precoUnitario).toBe(cheio);
    expect((await carrinho(4, ATIVO)).itens[0]).toMatchObject({ precoUnitario: cheio, atacado: false });
    const a = await carrinho(5, ATIVO);
    expect(a.atacado).toMatchObject({ liberado: true, razaoSocial: 'LOJA TESTE LTDA' });
    expect(a.itens[0].precoUnitario).toBeCloseTo(cheio * 0.8, 2);
    expect(a.economia).toBeCloseTo(varejo.subtotal - a.subtotal, 2);
    expect((await carrinho(10, ATIVO, 'DEMO-2001')).itens[0]).toMatchObject({ atacado: false, temAtacado: false });
    expect(consultas).toBe(1); // depois da primeira, usa a consulta guardada
  });

  it('5 unidades somando produtos diferentes nao liberam', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/carrinho', payload: { documento: ATIVO, itens: [{ codigo: 'DEMO-1001', quantidade: 3 }, { codigo: 'DEMO-1002', quantidade: 2 }] } })).json();
    expect(r.itens.some((i: any) => i.atacado)).toBe(false);
  });

  it('CNPJ baixado, consulta fora do ar e cadastro recusado ficam no varejo; aprovado passa sem consulta', async () => {
    situacao = 'BAIXADA';
    expect(await carrinho(5, ATIVO)).toMatchObject({ atacado: { liberado: false }, economia: 0 });
    atac._zerarConsultas();
    situacao = null;
    expect((await carrinho(5, ATIVO)).atacado).toMatchObject({ liberado: false });
    const cad = (s: string) => store.salvarCadastros([{ id: '1', cnpj: ATIVO, situacao: s, razaoSocial: 'LOJA' } as any]);
    cad('aprovado');
    expect((await carrinho(5, ATIVO)).economia).toBeGreaterThan(0);
    situacao = 'ATIVA';
    cad('recusado');
    expect((await carrinho(5, ATIVO)).atacado.liberado).toBe(false);
  });

  it('sem desconto no painel, nem consulta a Receita', async () => {
    precos._zerarRegras({});
    expect(await carrinho(5, ATIVO)).toMatchObject({ atacado: null, economia: 0 });
    expect(consultas).toBe(0);
  });

  it('o pedido sai com o preco de atacado e recusa valor diferente do que o cliente viu', async () => {
    const visto = await carrinho(5, ATIVO);
    const pedir = (extra: object) => app.inject({ method: 'POST', url: '/api/pedidos', payload: { cliente, endereco, itens: [{ codigo: 'DEMO-1001', quantidade: 5 }], freteId: 'demo-1', ...extra } });
    const ok = await pedir({ subtotal: visto.subtotal });
    expect(ok.statusCode).toBe(200);
    const p = store.listarPedidos().find((x) => x.numero === ok.json().numero)!;
    expect(p.subtotal).toBe(visto.subtotal);
    expect(p.itens[0].atacado).toBe(true);
    // a Receita caiu entre o resumo e o envio: nao cobra varejo sem avisar
    atac._zerarConsultas();
    situacao = null;
    const mudou = await pedir({ subtotal: visto.subtotal });
    expect(mudou.statusCode).toBe(409);
    expect(mudou.json().erro).toMatch(/mudou/);
    // CPF nunca leva atacado, mesmo mandando o valor de atacado
    expect((await pedir({ cliente: { ...cliente, nome: 'Maria da Silva', documento: '529.982.247-25' }, subtotal: visto.subtotal })).statusCode).toBe(409);
  });

  it('catalogo online traz tudo por departamento, sem revelar o preco de atacado', async () => {
    const r = await app.inject('/api/catalogo-online');
    const d = r.json();
    const total = (await app.inject('/api/catalogo')).json().total;
    expect(d.departamentos.flatMap((x: any) => x.itens)).toHaveLength(total);
    expect(d.atacado).toEqual({ ligado: true, minimo: 5 });
    const lt = d.departamentos.find((x: any) => x.nome === 'Lanternas traseiras').itens;
    expect(lt.find((x: any) => x.codigo === 'DEMO-1001')).toMatchObject({ atacado: true, compravel: true });
    expect(lt.find((x: any) => x.codigo === 'DEMO-1004')).toMatchObject({ compravel: false, preco: null });
    expect(r.body).not.toMatch(/"departamentos":\{/);
    expect((await app.inject('/catalogo-online')).statusCode).toBe(200);
    expect((await app.inject('/sitemap.xml')).body).toContain('/catalogo-online');
  });
});
