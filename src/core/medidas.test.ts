import { describe, expect, it } from 'vitest';
import { medidasDoProduto } from './catalogo';
import { lerEmbalagem } from '../ml/anuncios';
import type { ProdutoSync } from './tipos';

const base = (extra: Partial<ProdutoSync> = {}): ProdutoSync =>
  ({ id: '1', codigo: 'X', descricao: 'X', situacao: 'A', tipo: 'S', gtin: null, unidade: null, ncm: null, marca: null, categoria: null, pesoBruto: 2, altura: 10, largura: 20, comprimento: 30, descricaoComplementar: null, dataAlteracao: null, imagensTiny: [], imagens: [], estoque: null, estoqueEm: null, detalheEm: null, criadoEm: '', ...extra }) as ProdutoSync;
const ml = (embalagem: any) => ({ itemId: 'MLB1', titulo: 'X', categoria: null, fotosUrl: [], variacao: null, embalagem });

describe('medidasDoProduto (v49)', () => {
  it('sem anuncio: tudo do Tiny', () => {
    expect(medidasDoProduto(base(), true)).toEqual({ peso: 2, altura: 10, largura: 20, comprimento: 30, origemPeso: 'tiny', origemMedidas: 'tiny' });
  });

  it('anuncio completo vale mais que o Tiny', () => {
    const p = base({ ml: ml({ pesoKg: 0.8, alturaCm: 5, larguraCm: 6, comprimentoCm: 7 }) });
    expect(medidasDoProduto(p, true)).toEqual({ peso: 0.8, altura: 5, largura: 6, comprimento: 7, origemPeso: 'ml', origemMedidas: 'ml' });
  });

  it('anuncio so com peso: medidas do Tiny', () => {
    const p = base({ ml: ml({ pesoKg: 0.8, alturaCm: null, larguraCm: null, comprimentoCm: null }) });
    expect(medidasDoProduto(p, true)).toMatchObject({ peso: 0.8, altura: 10, origemPeso: 'ml', origemMedidas: 'tiny' });
  });

  it('parte das medidas do anuncio: misto', () => {
    const p = base({ ml: ml({ pesoKg: null, alturaCm: 5, larguraCm: null, comprimentoCm: null }) });
    expect(medidasDoProduto(p, true)).toMatchObject({ peso: 2, altura: 5, largura: 20, origemPeso: 'tiny', origemMedidas: 'misto' });
  });

  it('B2B_MEDIDAS_ML=false: ignora o anuncio', () => {
    const p = base({ ml: ml({ pesoKg: 0.8, alturaCm: 5, larguraCm: 6, comprimentoCm: 7 }) });
    expect(medidasDoProduto(p, false).peso).toBe(2);
  });

  it('nada em lugar nenhum: null', () => {
    expect(medidasDoProduto(base({ pesoBruto: null, altura: null, largura: null, comprimento: null }), true)).toMatchObject({ peso: null, origemPeso: null, origemMedidas: null });
  });
});

describe('lerEmbalagem', () => {
  it('aceita so numeros positivos', () => {
    expect(lerEmbalagem({ pesoKg: 0.5, alturaCm: 0, larguraCm: '3', comprimentoCm: 9 })).toEqual({ pesoKg: 0.5, alturaCm: null, larguraCm: null, comprimentoCm: 9 });
    expect(lerEmbalagem({})).toBeNull();
    expect(lerEmbalagem(undefined)).toBeNull();
  });
});
