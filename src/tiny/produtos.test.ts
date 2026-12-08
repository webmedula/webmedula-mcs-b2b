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
