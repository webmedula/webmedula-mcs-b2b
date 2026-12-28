import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ProdutoSync } from './tipos';
import type { AnuncioDoSku } from '../ml/anuncios';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-anfora-'));
process.env.B2B_OCULTAR_TIPOS = 'K';
process.env.B2B_OCULTAR_NOMES = 'SHOPEE';
process.env.B2B_SO_COM_ANUNCIO = 'true';

let m: { f: typeof import('./anunciosFora'); store: typeof import('./store') };
beforeAll(async () => {
  m = { f: await import('./anunciosFora'), store: await import('./store') };
});

const prod = (id: string, codigo: string, extra: Partial<ProdutoSync> = {}): ProdutoSync => ({
  id, codigo, descricao: `Produto ${codigo}`, situacao: 'A', tipo: 'S', gtin: null, unidade: 'UN', ncm: null, marca: null,
  categoria: null, pesoBruto: null, altura: null, largura: null, comprimento: null, descricaoComplementar: null, dataAlteracao: null,
  imagensTiny: [], imagens: [], estoque: null, estoqueEm: null, detalheEm: '2026-12-01T00:00:00Z', criadoEm: '2020-01-01T00:00:00Z', ...extra,
} as ProdutoSync);
const ad = (sku: string, itemId: string): [string, AnuncioDoSku] => [sku.toUpperCase(), { sku, itemId, titulo: `Anuncio ${itemId}`, categoria: null, fotos: [], variacao: null, preco: 10, embalagem: null }];

describe('anuncios do ML que nao entraram no site', () => {
  it('conta quem entrou e explica cada um que ficou de fora', () => {
    m.store.salvarProdutos([prod('1', 'NO-SITE', { ml: { itemId: 'MLB1' } as ProdutoSync['ml'] }), prod('2', 'MCSFI20', { ml: { itemId: 'MLB2' } as ProdutoSync['ml'] })]);
    m.store.salvarListaTiny([
      { id: '1', codigo: 'NO-SITE', descricao: 'Produto', tipo: 'S', situacao: 'A' },
      { id: '2', codigo: 'MCSFI20', descricao: 'Fita', tipo: 'K', situacao: 'A' },
      { id: '3', codigo: 'INATIVO', descricao: 'Velho', tipo: 'S', situacao: 'I' },
      { id: '4', codigo: 'DUP', descricao: 'SHOPEE - duplicado', tipo: 'S', situacao: 'A' },
      { id: '5', codigo: 'TIRADO', descricao: 'Tirado', tipo: 'S', situacao: 'A' },
    ]);
    m.store.salvarEscolhas({ '5': { entra: false, departamento: '', em: '2026-12-10T00:00:00Z' } });
    const mapa = new Map([ad('no-site', 'MLB1'), ad('MCS-FI20', 'MLB2'), ad('MCSFI20', 'MLB2'), ad('NAO-EXISTE', 'MLB3'), ad('INATIVO', 'MLB4'), ad('DUP', 'MLB5'), ad('TIRADO', 'MLB6')]);
    const r = m.f.anunciosFora({ mapa, anuncios: 9, semSku: [{ itemId: 'MLB7', titulo: 'Sem SKU' }], repetidos: 1 });
    expect(r.entraram).toBe(2); // MLB2 entrou pelo codigo do Tiny, mesmo com o SKU do anuncio diferente
    const motivo = (id: string) => r.fora.find((a) => a.itemId === id)?.motivo ?? '';
    expect(r.fora.map((a) => a.itemId).sort()).toEqual(['MLB3', 'MLB4', 'MLB5', 'MLB6', 'MLB7']);
    expect(motivo('MLB3')).toMatch(/Não existe produto no Tiny com o código NAO-EXISTE/);
    expect(motivo('MLB4')).toMatch(/inativo/);
    expect(motivo('MLB5')).toMatch(/B2B_OCULTAR_NOMES/);
    expect(motivo('MLB6')).toMatch(/Escolher produtos/);
    expect(motivo('MLB7')).toMatch(/sem SKU/);
    expect(r.semSkuInformado).toBe(true);
  });
});
