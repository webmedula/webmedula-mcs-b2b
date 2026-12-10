import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ProdutoSync } from './tipos';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-escolher-'));
process.env.B2B_OCULTAR_TIPOS = 'K';

let m: { e: typeof import('./escolher'); store: typeof import('./store'); cat: typeof import('./catalogo') };
beforeAll(async () => {
  m = { e: await import('./escolher'), store: await import('./store'), cat: await import('./catalogo') };
});

const prod = (id: string, codigo: string, extra: Partial<ProdutoSync> = {}): ProdutoSync => ({
  id, codigo, descricao: `Produto ${codigo}`, situacao: 'A', tipo: 'S', gtin: null, unidade: 'UN', ncm: null, marca: null,
  categoria: 'Tuning', pesoBruto: null, altura: null, largura: null, comprimento: null, descricaoComplementar: null, dataAlteracao: null,
  imagensTiny: [], imagens: [], estoque: null, estoqueEm: null, detalheEm: '2026-12-01T00:00:00Z', criadoEm: '2020-01-01T00:00:00Z', ...extra,
} as ProdutoSync);

describe('escolher produtos no painel (v25)', () => {
  it('colocar, tirar e voltar ao automatico', () => {
    m.store.salvarListaTiny([
      { id: '1', codigo: 'A1', descricao: 'Lanterna A1', tipo: 'S', situacao: 'A' },
      { id: '2', codigo: 'B2', descricao: 'Bomba B2', tipo: 'S', situacao: 'A' },
      { id: '3', codigo: 'K3', descricao: 'Kit K3', tipo: 'K', situacao: 'A' },
      { id: '4', codigo: 'I4', descricao: 'Inativo', tipo: 'S', situacao: 'I' },
    ]);
    m.store.salvarProdutos([prod('1', 'A1')]);
    m.store.salvarEstado({ foraIds: { '2': 'C|x', '3': '' } });

    // lista: inativo nunca aparece; kit fica escondido ate pedir
    let r = m.e.listaParaEscolher({});
    expect(r.itens.map((i) => [i.codigo, i.estado])).toEqual([['B2', 'fora'], ['A1', 'no_site']]);
    expect(r.escondidosPelasRegras).toBe(1);
    expect(m.e.listaParaEscolher({ ocultos: true }).total).toBe(3);
    expect(m.e.listaParaEscolher({ busca: 'bomba' }).itens.map((i) => i.codigo)).toEqual(['B2']);

    // colocar: guarda o departamento e esquece a memoria de "fora" para o produto ser lido
    expect(m.e.escolher(['2', '3', 'nao-existe'], 'colocar', '  Climatização  ')).toBe(2);
    expect(m.store.lerEscolhas()['2']).toMatchObject({ entra: true, departamento: 'Climatização' });
    expect(m.store.lerEstado().foraIds).toEqual({});
    r = m.e.listaParaEscolher({ filtro: 'escolhidos' });
    expect(r.itens.map((i) => [i.codigo, i.estado, i.departamento])).toEqual([['B2', 'entra_na_proxima', 'Climatização'], ['K3', 'entra_na_proxima', 'Climatização']]);
    expect(r.departamentos).toEqual(['Climatização', 'Tuning']);

    // depois de sincronizado: o escolhido aparece mesmo sendo kit, no departamento escolhido
    const kit = prod('3', 'K3', { tipo: 'K', categoria: null });
    expect(m.cat.estaVisivel(kit, undefined)).toBe(true);
    expect(m.cat.categoriaDoProduto(kit)).toBe('Climatização');

    // tirar vale na hora, mesmo para quem entrou pelas regras
    m.e.escolher(['1'], 'tirar', '');
    expect(m.cat.estaVisivel(prod('1', 'A1'), undefined)).toBe(false);
    expect(m.e.listaParaEscolher({ busca: 'a1' }).itens[0].estado).toBe('tirado');

    // automatico: apaga a escolha e forca a releitura
    m.e.escolher(['1', '3'], 'automatico', '');
    expect(m.store.lerEscolhas()).toEqual({ '2': expect.any(Object) });
    expect(m.cat.estaVisivel(kit, undefined)).toBe(false);
    expect(m.store.todosProdutos().find((p) => p.id === '1')?.detalheEm).toBeNull();
  });
});
