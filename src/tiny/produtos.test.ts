import { describe, expect, it } from 'vitest';
import { normalizarDetalhe, normalizarEstoque, normalizarResumo } from './produtos';

describe('normalizadores do Tiny', () => {
  it('resumo aceita sku ou codigo', () => {
    expect(normalizarResumo({ id: 7, sku: ' A1 ', descricao: 'X', situacao: 'a' })).toMatchObject({ id: '7', codigo: 'A1', situacao: 'A' });
    expect(normalizarResumo({ produto: { id: 8, codigo: 'B2' } }).codigo).toBe('B2');
  });
  it('detalhe pega categoria, marca, dimensoes e anexos', () => {
    const d = normalizarDetalhe({
      id: 1, sku: 'C3', descricao: 'Y', categoria: { id: 2, nome: 'Laterais', caminhoCompleto: 'Sinalização > Laterais' },
      marca: { nome: 'MCS' }, dimensoes: { pesoBruto: '0,5', altura: 10 }, anexos: [{ url: 'https://x/1.jpg' }, { url: 'https://x/1.jpg' }, { url: 'ftp://no' }],
    });
    expect(d).toMatchObject({ categoria: 'Sinalização > Laterais', marca: 'MCS', pesoBruto: 0.5, altura: 10, imagens: ['https://x/1.jpg'] });
  });
  it('estoque soma depositos considerados', () => {
    expect(normalizarEstoque({ saldo: 10, reservado: 2 })).toEqual({ saldo: 10, reservado: 2, disponivel: 8 });
    expect(normalizarEstoque({ depositos: [{ saldo: 4 }, { saldo: 6, desconsiderar: true }] })).toEqual({ saldo: 4, reservado: 0, disponivel: 4 });
    expect(normalizarEstoque({})).toBeNull();
  });
});

import { extrairImagens } from './produtos';

describe('extrairImagens', () => {
  it('acha fotos em formatos diferentes de campo', () => {
    expect(extrairImagens({ anexos: [{ url: 'https://a/1.jpg', externo: false }] })).toEqual(['https://a/1.jpg']);
    expect(extrairImagens({ imagensExternas: ['https://a/2.png'], seo: { imagemPrincipal: 'https://a/3.jpg' } })).toEqual([
      'https://a/2.png',
      'https://a/3.jpg',
    ]);
    expect(extrairImagens({ anexos: [{ anexo: { url: 'https://a/4.jpg' } }], descricao: 'https://nao-e-foto' })).toEqual(['https://a/4.jpg']);
    expect(extrairImagens({ anexos: [] })).toEqual([]);
    expect(extrairImagens({ anexos: [{ url: 'https://loja/wp-content/uploads/woocommerce-placeholder.png' }, { url: 'https://a/5.jpg' }] })).toEqual(['https://a/5.jpg']);
  });
});

import { caminhosDaArvore, normalizarDetalhe as nd, precoDeVenda } from './produtos';
import { describe as d2, expect as e2, it as i2 } from 'vitest';

d2('categoria e preco do cadastro', () => {
  i2('monta o caminho de cada categoria da arvore', () => {
    const m = caminhosDaArvore([
      { id: 1, descricao: 'Site MCS', filhas: [{ id: 2, descricao: 'Pet', filhas: [{ id: 3, descricao: 'Tapetes' }] }, { id: 4, descricao: 'Iluminação' }] },
      { id: 9, descricao: 'Interno' },
    ]);
    e2(m.get('3')).toBe('Site MCS > Pet > Tapetes');
    e2(m.get('4')).toBe('Site MCS > Iluminação');
    e2(m.get('9')).toBe('Interno');
    e2(caminhosDaArvore({ erro: 'x' }).size).toBe(0);
  });

  i2('le id da categoria e preco de venda, nunca o custo', () => {
    const p = nd({ id: 7, sku: 'X1', descricao: 'Produto', categoria: { id: 4, nome: 'Iluminação' }, precos: { preco: 100, precoPromocional: 0, precoCusto: 40 } });
    e2(p.categoriaId).toBe('4');
    e2(p.preco).toBe(100);
    e2(precoDeVenda({ precos: { preco: 100, precoPromocional: 89.9 } })).toBe(89.9);
    e2(precoDeVenda({ precos: { precoCusto: 40 } })).toBeNull();
  });
});

describe('variacoes (v34)', () => {
  it('le id, SKU, grade, preco e estoque de cada variacao e monta o detalhe dela a partir do pai', async () => {
    const { extrairVariacoes, detalheDaVariacao, normalizarDetalhe } = await import('./produtos');
    const bruto = { id: 9, sku: 'PAI', descricao: 'Garrafa 500ml', tipo: 'V', precos: { preco: 40 }, variacoes: [
      { id: 91, sku: '0776-PINK', grade: [{ chave: 'Cor', valor: 'Rosa-chiclete' }], precos: { preco: 42 }, estoque: { quantidade: 3 } },
      { variacao: { id: 92, codigo: '0776-PRETO', grade: { Cor: 'Preto' } } },
      { id: 93 },
    ] };
    const vs = extrairVariacoes(bruto);
    expect(vs.map((v) => v.codigo)).toEqual(['0776-PINK', '0776-PRETO']);
    expect(vs[0]).toMatchObject({ id: '91', grade: ['Rosa-chiclete'], preco: 42, estoque: { saldo: 3 } });
    const d = detalheDaVariacao(normalizarDetalhe(bruto), vs[1]);
    expect(d).toMatchObject({ id: '92', codigo: '0776-PRETO', descricao: 'Garrafa 500ml - Preto', preco: 40 });
    expect(extrairVariacoes({ id: 1 })).toEqual([]);
  });
});
