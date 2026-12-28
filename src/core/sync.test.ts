import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-sync-'));
process.env.B2B_OCULTAR_TIPOS = 'K';
process.env.B2B_OCULTAR_NOMES = 'SHOPEE';
process.env.B2B_CATEGORIA_SITE = 'todas';
process.env.B2B_SO_COM_ANUNCIO = 'true';
process.env.ML_ANALYTICS_URL = 'http://analytics.test';

const lista = [
  { id: '1', codigo: 'COM-CAT', descricao: 'Com categoria, sem anuncio', tipo: 'S' },
  { id: '2', codigo: 'so-anuncio', descricao: 'Sem categoria, com anuncio', tipo: 'S' },
  { id: '3', codigo: 'NADA', descricao: 'Sem categoria e sem anuncio', tipo: 'S' },
  { id: '4', codigo: 'KIT-AD', descricao: 'Kit com anuncio proprio', tipo: 'K' },
  { id: '5', codigo: 'KIT-SEM', descricao: 'Kit sem anuncio', tipo: 'K' },
  { id: '6', codigo: 'SH-AD', descricao: 'SHOPEE - duplicado com anuncio', tipo: 'S' },
  { id: '7', codigo: 'LAMP', descricao: 'Lampada 1156', tipo: 'V' },
].map((r) => ({ ...r, situacao: 'A', gtin: null, unidade: 'UN', dataAlteracao: '2026-12-10 10:00:00' }));

const lerDetalhe = vi.fn(async (id: string) => {
  const r = lista.find((x) => x.id === id)!;
  return { ...r, ncm: null, marca: null, categoria: id === '1' ? 'Tuning' : null, categoriaId: null, preco: 50, pesoBruto: null, pesoLiquido: null, altura: null, largura: null, comprimento: null, descricaoComplementar: null, imagens: [] };
});
vi.mock('../tiny/produtos', async (orig) => ({
  ...(await orig<typeof import('../tiny/produtos')>()),
  listarProdutos: async () => lista,
  lerDetalhe: (id: string) => lerDetalhe(id),
  lerArvoreCategorias: async () => new Map(),
  lerEstoque: async () => null,
  // v34: o detalhe do pai traz as variacoes com o SKU de cada cor.
  lerProdutoBruto: async (id: string) => ({
    ...lista.find((x) => x.id === id),
    precos: { preco: 30 },
    variacoes: [
      { id: '71', sku: '1156 BRANCO', grade: [{ chave: 'Cor', valor: 'Branco' }], precos: { preco: 32 }, estoque: { quantidade: 5 } },
      { id: '72', sku: '1156 LARANJA', grade: [{ chave: 'Cor', valor: 'Laranja' }] },
    ],
  }),
}));
const anuncio = (sku: string) => ({ sku, itemId: `MLB-${sku}`, titulo: sku, categoria: 'Acessórios para Veículos > Peças', fotos: [], variacao: null, preco: 100, embalagem: null });
let anuncios = new Map(['SO-ANUNCIO', 'KIT-AD', 'SH-AD', '1156 BRANCO'].map((s) => [s, anuncio(s)]));
vi.mock('../ml/anuncios', () => ({ anunciosLigados: () => true, lerAnuncios: async () => anuncios, lerDescricao: async () => null }));
vi.mock('../oauth/tokenStore', () => ({ loadToken: () => ({ access_token: 'x' }) }));

let m: { sync: typeof import('./sync'); store: typeof import('./store'); cat: typeof import('./catalogo') };
beforeAll(async () => {
  m = { sync: await import('./sync'), store: await import('./store'), cat: await import('./catalogo') };
});
const noSite = () => m.store.todosProdutos().filter((p) => m.cat.estaVisivel(p, undefined)).map((p) => p.codigo).sort();

describe('sincronizacao: anuncio no ML ou categoria no Tiny', () => {
  it('entra quem tem anuncio (mesmo sem categoria e mesmo kit) e quem tem categoria', async () => {
    await m.sync.sincronizarCatalogo();
    expect(noSite()).toEqual(['1156 BRANCO', 'COM-CAT', 'KIT-AD', 'so-anuncio']);
    expect(lerDetalhe.mock.calls.map((c) => c[0]).sort()).toEqual(['1', '2', '3', '4', '7']);
  });

  it('variacao do produto com variacoes entra pelo SKU dela, com nome e preco da variacao (v34)', () => {
    const v = m.store.todosProdutos().find((p) => p.codigo === '1156 BRANCO')!;
    expect(v).toMatchObject({ id: '71', paiId: '7', descricao: 'Lampada 1156 - Branco', precoTiny: 32, estoque: { saldo: 5 } });
    const naLista = m.store.lerListaTiny().filter((r) => r.paiId === '7').map((r) => r.codigo);
    expect(naLista).toEqual(['1156 BRANCO', '1156 LARANJA']);
    expect(m.store.lerEstado().variacoesLidas).toBe(2);
  });

  it('produto lembrado como fora entra quando ganha anuncio; quem perde o anuncio e nao tem categoria sai', async () => {
    anuncios = new Map(['NADA', 'KIT-SEM'].map((s) => [s, anuncio(s)]));
    await m.sync.sincronizarCatalogo();
    expect(noSite()).toEqual(['COM-CAT', 'KIT-SEM', 'NADA']);
  });

  it('analytics sem anuncios: para sem mexer em nada', async () => {
    anuncios = new Map();
    await expect(m.sync.sincronizarCatalogo()).rejects.toThrow(/nenhum anuncio/);
    expect(noSite()).toEqual(['COM-CAT', 'KIT-SEM', 'NADA']);
  });
});
