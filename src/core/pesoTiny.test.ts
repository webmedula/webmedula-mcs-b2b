import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-peso-'));

const { camposAlterados, corpoDoPut, diferencasDePeso, explicarErro, gravarUm, historicoPeso, mudancasDe, paiDoBruto } = await import('./pesoTiny');
const { salvarProdutos, todosProdutos } = await import('./store');

const produto = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, codigo: `C${id}`, descricao: `Produto ${id}`, situacao: 'A', tipo: 'S', gtin: null, unidade: 'UN', ncm: null, marca: null, categoria: null, pesoBruto: null, altura: 10, largura: 20, comprimento: 30, descricaoComplementar: null, dataAlteracao: null, imagensTiny: [], imagens: [], estoque: null, estoqueEm: null, detalheEm: null, criadoEm: '', ml: { itemId: `MLB${id}`, titulo: `Anuncio ${id}`, categoria: null, fotosUrl: [], variacao: null, embalagem: { pesoKg: 0.5, alturaCm: 10, larguraCm: 25, comprimentoCm: null } }, ...extra }) as any;

describe('mudancasDe', () => {
  it('preenche vazio, corrige diferente, ignora igual e o que o anuncio nao tem', () => {
    expect(mudancasDe({ pesoBruto: null, altura: 10, largura: 20, comprimento: 30 }, produto('1').ml)).toEqual([
      { campo: 'pesoBruto', tiny: null, ml: 0.5, acao: 'preencher' },
      { campo: 'largura', tiny: 20, ml: 25, acao: 'corrigir' },
    ]);
  });
  it('diferenca abaixo de 1 g ou 1 mm conta como igual', () => {
    const ml = { ...produto('1').ml, embalagem: { pesoKg: 0.5004, alturaCm: 10.04, larguraCm: null, comprimentoCm: null } };
    expect(mudancasDe({ pesoBruto: 0.5, altura: 10 }, ml)).toEqual([]);
  });
});

describe('corpoDoPut', () => {
  it('manda sku, descricao e as dimensoes completas, trocando so o que muda', () => {
    const bruto = { sku: 'C1', descricao: 'Produto 1', ncm: '123', dimensoes: { pesoBruto: 0, pesoLiquido: 0.4, altura: 10, largura: 20, comprimento: 30, diametro: null, embalagem: { id: 7, tipo: 2, descricao: 'Caixa' } } };
    expect(corpoDoPut(bruto, [{ campo: 'pesoBruto', tiny: null, ml: 0.5, acao: 'preencher' }])).toEqual({
      sku: 'C1',
      descricao: 'Produto 1',
      dimensoes: { pesoBruto: 0.5, pesoLiquido: 0.4, altura: 10, largura: 20, comprimento: 30, embalagem: { id: 7, tipo: 2 } },
    });
  });
});

describe('camposAlterados', () => {
  it('acusa quando o Tiny apaga ou muda outro campo', () => {
    const antes = { descricao: 'X', sku: 'C1', ncm: '123', precos: { preco: 10 }, dimensoes: { pesoLiquido: 0.4 } };
    expect(camposAlterados(antes, { ...antes, dimensoes: { pesoLiquido: 0.4, pesoBruto: 0.5 } })).toEqual([]);
    expect(camposAlterados(antes, { descricao: 'X', sku: 'C1', ncm: null, precos: {}, dimensoes: {} })).toEqual(['NCM', 'preço de venda']);
  });
});

describe('diferencasDePeso e gravarUm', () => {
  it('lista so produto ativo, sem variacao, com diferenca', () => {
    const lista = diferencasDePeso([produto('1'), produto('2', { paiId: '9' }), produto('3', { situacao: 'I' }), produto('4', { pesoBruto: 0.5, largura: 25 })]);
    expect(lista.map((x) => x.id)).toEqual(['1']);
  });

  it('rele o Tiny, grava so o que ainda difere e atualiza a copia local', async () => {
    salvarProdutos([produto('1')]);
    const puts: any[] = [];
    const tiny = { sku: 'C1', descricao: 'Produto 1', dimensoes: { pesoBruto: null, altura: 10, largura: 25, comprimento: 30 } };
    const r = await gravarUm('1', 'Teste', {
      ler: async () => (puts.length ? { ...tiny, dimensoes: { ...tiny.dimensoes, pesoBruto: 0.5, pesoLiquido: 0.5 } } : tiny),
      put: async (caminho, corpo) => puts.push({ caminho, corpo }),
    });
    expect(r.ok).toBe(true);
    expect(r.campos?.map((c) => c.campo)).toEqual(['pesoBruto', 'pesoLiquido']);
    expect(puts).toHaveLength(1);
    expect(puts[0].caminho).toBe('/produtos/1');
    expect((puts[0].corpo as any).dimensoes).toEqual({ pesoBruto: 0.5, pesoLiquido: 0.5, altura: 10, largura: 25, comprimento: 30 });
    expect(todosProdutos().find((p) => p.id === '1')?.pesoBruto).toBe(0.5);
    expect(historicoPeso()[0].codigo).toBe('C1');
  });

  it('para e avisa quando o Tiny muda outro campo junto', async () => {
    salvarProdutos([produto('1')]);
    let gravou = false;
    const tiny = { sku: 'C1', descricao: 'Produto 1', ncm: '123', dimensoes: { pesoBruto: null, altura: 10, largura: 20, comprimento: 30 } };
    const r = await gravarUm('1', 'Teste', {
      ler: async () => (gravou ? { sku: 'C1', descricao: 'Produto 1', ncm: null, dimensoes: {} } : tiny),
      put: async () => (gravou = true),
    });
    expect(r.ok).toBe(false);
    expect(r.alterados).toContain('NCM');
  });

  it('variacao nao e gravada', async () => {
    salvarProdutos([produto('2', { paiId: '9' })]);
    const r = await gravarUm('2', 'Teste', { ler: async () => ({}), put: async () => { throw new Error('nao devia gravar'); } });
    expect(r.ok).toBe(false);
  });
});

describe('v51: variacao pelo pai e erro explicado', () => {
  it('cadastro com pai grava em /produtos/{pai}/variacoes/{id}, sem descricao', async () => {
    salvarProdutos([produto('5')]);
    const puts: any[] = [];
    const tiny = { sku: 'C5', descricao: 'Produto 5 Preto', produtoPai: { id: 99 }, dimensoes: { pesoBruto: null, altura: 10, largura: 25, comprimento: 30 } };
    const r = await gravarUm('5', 'Teste', { ler: async () => (puts.length ? { ...tiny, dimensoes: puts[0].corpo.dimensoes } : tiny), put: async (caminho, corpo) => puts.push({ caminho, corpo }) });
    expect(r.ok).toBe(true);
    expect(puts[0].caminho).toBe('/produtos/99/variacoes/5');
    expect(puts[0].corpo.descricao).toBeUndefined();
    expect(paiDoBruto({ idProdutoPai: 7 })).toBe('7');
    expect(paiDoBruto({ sku: 'X' })).toBeNull();
  });

  it('erro diz o passo e o HTTP', async () => {
    salvarProdutos([produto('6')]);
    const e404 = Object.assign(new Error('Produto não encontrado'), { status: 404 });
    const r = await gravarUm('6', 'Teste', { ler: async () => ({ sku: 'C6', descricao: 'P6', dimensoes: {} }), put: async () => { throw e404; } });
    expect(r.erro).toContain('ao gravar no Tiny');
    expect(r.erro).toContain('HTTP 404');
    expect(explicarErro('ler', Object.assign(new Error('x'), { status: 403 }))).toContain('reconectar');
  });
});

describe('v52: confere se o Tiny aplicou', () => {
  it('Tiny responde 204 mas o peso continua igual: avisa e a copia local fica com o valor real', async () => {
    salvarProdutos([produto('7')]);
    const tiny = { sku: 'C7', descricao: 'P7', tipo: 'K', dimensoes: { pesoBruto: 0.028, altura: 10, largura: 20, comprimento: 30 } };
    const r = await gravarUm('7', 'Teste', { ler: async () => tiny, put: async () => undefined });
    expect(r.ok).toBe(false);
    expect(r.naoAplicados).toEqual(['pesoBruto', 'pesoLiquido', 'largura']);
    expect(r.erro).toContain('tipo do produto no Tiny: K');
    expect(todosProdutos().find((p) => p.id === '7')?.pesoBruto).toBe(0.028);
  });
});
