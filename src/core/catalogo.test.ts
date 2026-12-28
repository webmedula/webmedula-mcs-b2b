import { describe, expect, it } from 'vitest';
import { estaVisivel, faixaEstoque, filtrarCatalogo, linhaDaCategoria, paraPublico, pontuar, slugify } from './catalogo';
import { produtosDemo } from './demo';
import type { ProdutoSync } from './tipos';

const base: ProdutoSync = {
  id: '1', codigo: 'LT-10', descricao: 'LANTERNA', situacao: 'A', tipo: 'S', gtin: null, unidade: 'UN', ncm: null,
  marca: null, categoria: 'Sinalização > Lanternas traseiras', pesoBruto: null, altura: null, largura: null, comprimento: null,
  descricaoComplementar: null, dataAlteracao: null, imagensTiny: [], imagens: ['lt-10-1.jpg'],
  estoque: { saldo: 5, reservado: 0, disponivel: 5 }, estoqueEm: new Date().toISOString(), detalheEm: null, criadoEm: '2020-01-01T00:00:00Z',
};

describe('catalogo', () => {
  it('slug e linha', () => {
    expect(slugify('Lanternas Laterais Âmbar')).toBe('lanternas-laterais-ambar');
    expect(linhaDaCategoria('Sinalização > Delimitadoras')).toBe('Delimitadoras');
    expect(linhaDaCategoria(null)).toBe('Outros');
  });

  it('visibilidade: inativo e ocultado no painel saem do site', () => {
    expect(estaVisivel(base, undefined)).toBe(true);
    expect(estaVisivel({ ...base, situacao: 'I' }, undefined)).toBe(false);
    expect(estaVisivel(base, { visivel: false })).toBe(false);
  });

  it('faixas de estoque', () => {
    expect(faixaEstoque(null)).toBe('consulta');
    expect(faixaEstoque(0)).toBe('consulta');
    expect(faixaEstoque(3)).toBe('ultimas');
    expect(faixaEstoque(500)).toBe('disponivel');
  });

  it('projecao publica nao expoe id, custo nem estoque exato por padrao', () => {
    const pub = paraPublico(base, { aplicacoes: ['Volvo FH'] });
    expect(pub).not.toHaveProperty('id');
    expect(JSON.stringify(pub)).not.toMatch(/custo|fornecedor|maximo/i);
    expect(pub.disponibilidade).toMatchObject({ faixa: 'ultimas', quantidade: null, desatualizado: false });
    expect(pub.imagens).toEqual(['/media/lt-10-1.jpg']);
    expect(pub.linha).toBe('Lanternas traseiras');
  });

  it('estoque velho vira aviso', () => {
    const pub = paraPublico({ ...base, estoqueEm: '2020-01-01T00:00:00Z' }, undefined);
    expect(pub.disponibilidade.desatualizado).toBe(true);
  });

  it('busca prioriza codigo exato e referencia original', () => {
    const pub = paraPublico(base, { codigosOriginais: ['A0001234'] });
    expect(pontuar(pub, 'lt-10')).toBe(100);
    expect(pontuar(pub, 'a0001234')).toBe(90);
    expect(pontuar(pub, 'xyz')).toBe(0);
  });

  it('filtra, conta facetas e pagina', () => {
    const d = produtosDemo();
    const todos = d.produtos.map((p) => ({ pub: paraPublico(p, d.conteudo[p.codigo]), criadoEm: p.criadoEm }));
    const r = filtrarCatalogo(todos, { linha: 'lanternas-laterais', porPagina: 2 });
    expect(r.total).toBe(4);
    expect(r.itens).toHaveLength(2);
    expect(r.paginas).toBe(2);
    // a faceta de linha ignora o proprio filtro, para poder trocar
    expect(r.facetas.linhas.length).toBeGreaterThan(1);
    const comEstoque = filtrarCatalogo(todos, { estoque: true });
    expect(comEstoque.itens.every((p) => p.disponibilidade.faixa !== 'consulta')).toBe(true);
    const ap = filtrarCatalogo(todos, { aplicacao: 'volvo-fh' });
    expect(ap.itens.every((p) => p.aplicacoes.includes('Volvo FH'))).toBe(true);
  });
});

import { formatoImagem } from './sync';

describe('formatoImagem', () => {
  it('reconhece pelos primeiros bytes, sem depender do tipo informado', () => {
    const resto = Buffer.alloc(12);
    expect(formatoImagem(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), resto]))).toBe('jpg');
    expect(formatoImagem(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), resto]))).toBe('png');
    expect(formatoImagem(Buffer.concat([Buffer.from('RIFF0000WEBP', 'latin1'), resto]))).toBe('webp');
    expect(formatoImagem(Buffer.from('<html>erro de acesso</html>'))).toBeNull();
  });
});

import { inicioDoNome, raioX } from './catalogo';

describe('raioX', () => {
  it('agrupa pelo começo do nome', () => {
    expect(inicioDoNome('SH - KIT CATRACA DIVERSOS - 1')).toBe('SH -');
    expect(inicioDoNome('ml - LANTERNA DIAMOND')).toBe('ML -');
    expect(inicioDoNome('KIT FAROL COLORIDO - AZUL')).toBe('KIT');
  });
  it('conta só os ativos', () => {
    const r = raioX(produtosDemo().produtos);
    expect(r.ativos).toBeGreaterThan(0);
    expect(r.tipos.reduce((a, t) => a + t.total, 0)).toBe(r.ativos);
  });
});

import { config } from '../config';
import { foraDoPortal } from './catalogo';

describe('foraDoPortal', () => {
  it('aplica as regras de tipo e de começo do nome', () => {
    const antes = { tipos: config.tiposOcultos, nomes: config.nomesOcultos };
    config.tiposOcultos = ['K'];
    config.nomesOcultos = ['SH -', 'SHOPEE'];
    try {
      expect(foraDoPortal('K', 'Kit qualquer')).toBe(true);
      expect(foraDoPortal('S', 'sh - Escova sanitária')).toBe(true);
      expect(foraDoPortal('S', 'SHOPEE - KIT TAPETE')).toBe(true);
      expect(foraDoPortal('S', 'Lanterna traseira')).toBe(false);
      expect(foraDoPortal('V', 'SHLANTERNA')).toBe(false);
      // v28: kit com anuncio so entra quando B2B_SO_COM_ANUNCIO esta ligado; nome oculto continua valendo.
      expect(foraDoPortal('K', 'Kit qualquer', 'X', true)).toBe(true);
      config.soComAnuncio = true;
      try {
        expect(foraDoPortal('K', 'Kit qualquer', 'X', true)).toBe(false);
        expect(foraDoPortal('K', 'Kit qualquer', 'X', false)).toBe(true);
        expect(foraDoPortal('K', 'SHOPEE - KIT TAPETE', 'X', true)).toBe(true);
      } finally {
        config.soComAnuncio = false;
      }
    } finally {
      config.tiposOcultos = antes.tipos;
      config.nomesOcultos = antes.nomes;
    }
  });
});

import { aplicarAnuncios } from './sync';
import { fotosDoProduto } from './catalogo';

describe('categoria e anuncios do Mercado Livre', () => {
  it('departamento: arvore curta usa o ultimo nivel, arvore longa usa o primeiro (ou o segundo nas abertas)', () => {
    expect(linhaDaCategoria('Sinalização > Delimitadoras')).toBe('Delimitadoras');
    expect(linhaDaCategoria('Eletrodomésticos -> Ar e Ventilação -> Climatizador Portátil')).toBe('Eletrodomésticos');
    expect(linhaDaCategoria('Acessórios para Veículos > Peças de Linha Pesada > Iluminação > Faróis Dianteiros')).toBe('Peças de Linha Pesada');
    expect(linhaDaCategoria('Acessórios para Veículos > Tuning')).toBe('Tuning');
    expect(linhaDaCategoria('Peças de Carros e Caminhonetes')).toBe('Peças de Carros e Caminhonetes');
  });

  it('casa pelo SKU sem diferenciar maiusculas e usa a categoria do anuncio quando o Tiny nao tem', async () => {
    const antes = config.mlDescricao;
    config.mlDescricao = false;
    try {
      const p: ProdutoSync = { ...base, id: '9', codigo: 'ar24v', categoria: null };
      const outro: ProdutoSync = { ...base, id: '10', codigo: 'SEM-ANUNCIO', ml: { itemId: 'MLB0', titulo: '', categoria: null, fotosUrl: [], variacao: null } };
      const atuais = new Map([[p.id, p], [outro.id, outro]]);
      const anuncios = new Map([['AR24V', { sku: 'AR24V', itemId: 'MLB1', titulo: 'Ar 24V', categoria: 'Acessórios para Veículos > Peças de Carros e Caminhonetes > Climatização', fotos: ['https://x/a.jpg'], variacao: null, preco: 100, embalagem: null }]]);
      const fetchOrig = global.fetch;
      global.fetch = (async () => { throw new Error('sem rede no teste'); }) as any;
      let r;
      try {
        r = await aplicarAnuncios(atuais, ['9', '10'], () => undefined, async () => anuncios);
      } finally {
        global.fetch = fetchOrig;
      }
      expect(r.casados).toBe(1);
      const novo = atuais.get('9')!;
      expect(novo.ml?.itemId).toBe('MLB1');
      // a foto do anuncio nao baixou (sem rede): continua valendo a do cadastro do Tiny
      expect(novo.imagensMl).toBeUndefined();
      expect(fotosDoProduto(novo)).toEqual(['lt-10-1.jpg']);
      // quando existe, a foto do anuncio vale mais que a do Tiny
      expect(fotosDoProduto({ ...novo, imagensMl: ['ml-ar24v-1.jpg'] })).toEqual(['ml-ar24v-1.jpg']);
      expect(paraPublico(novo, undefined).linha).toBe('Peças de Carros e Caminhonetes');
      // produto que perdeu o anuncio deixa de apontar para ele
      expect(atuais.get('10')!.ml).toBeNull();
    } finally {
      config.mlDescricao = antes;
    }
  });
});

import { config as cfg } from '../config';
import { categoriaDoProduto as catDo, dentroDaCategoriaSite, linhaDaCategoria as linhaDa, precoDoSite } from './catalogo';

describe('categoria do site no Tiny', () => {
  const p0: any = { categoria: null, ml: null, precoTiny: null };
  it('so entra quem esta na categoria ou numa subcategoria dela', () => {
    cfg.categoriaSite = 'Site MCS';
    try {
      expect(dentroDaCategoriaSite('Site MCS > Pet > Tapetes')).toEqual({ resto: 'Pet > Tapetes' });
      expect(dentroDaCategoriaSite('site mcs')).toEqual({ resto: '' });
      expect(dentroDaCategoriaSite('Site MCS >> Iluminação')).toEqual({ resto: 'Iluminação' });
      expect(dentroDaCategoriaSite('Interno > Site MCS antigo')).toBeNull();
      expect(dentroDaCategoriaSite(null)).toBeNull();
      // A subcategoria vira o departamento; direto na raiz, vale a categoria do anuncio.
      expect(linhaDa(catDo({ ...p0, categoria: 'Site MCS > Iluminação' }))).toBe('Iluminação');
      expect(linhaDa(catDo({ ...p0, categoria: 'Site MCS > Pet > Tapetes' }))).toBe('Tapetes');
      expect(catDo({ ...p0, categoria: 'Site MCS', ml: { categoria: 'Pet Shop > Cães' } })).toBe('Pet Shop > Cães');
    } finally {
      cfg.categoriaSite = '';
    }
    expect(dentroDaCategoriaSite('Qualquer')).toEqual({ resto: 'Qualquer' });
  });

  it('varias categorias (separadas por ;): a propria categoria e o departamento', () => {
    cfg.categoriaSite = 'Casa, Móveis e Decoração; Peças de Linha Pesada';
    try {
      expect(dentroDaCategoriaSite('Casa, Móveis e Decoração > Cozinha')).toEqual({ resto: 'Casa, Móveis e Decoração > Cozinha' });
      expect(dentroDaCategoriaSite('pecas de linha pesada')).toEqual({ resto: 'pecas de linha pesada' });
      expect(dentroDaCategoriaSite('Tuning')).toBeNull();
      expect(dentroDaCategoriaSite(null)).toBeNull();
      expect(linhaDa(catDo({ ...p0, categoria: 'Peças de Linha Pesada' }))).toBe('Peças de Linha Pesada');
    } finally {
      cfg.categoriaSite = '';
    }
  });

  it('"todas": entra qualquer produto que tenha categoria no Tiny', () => {
    cfg.categoriaSite = 'todas';
    try {
      expect(dentroDaCategoriaSite('Tuning')).toEqual({ resto: 'Tuning' });
      expect(dentroDaCategoriaSite('Saúde > Massagem')).toEqual({ resto: 'Saúde > Massagem' });
      expect(dentroDaCategoriaSite('')).toBeNull();
      expect(dentroDaCategoriaSite(null)).toBeNull();
    } finally {
      cfg.categoriaSite = '';
    }
  });

  it('sem anuncio, o preco e o de venda do Tiny, sem desconto', () => {
    expect(precoDoSite({ ...p0, precoTiny: 50 })).toBe(50);
    expect(precoDoSite({ ...p0, precoTiny: 50, ml: { preco: 100 } })).toBe(90);
    expect(precoDoSite(p0)).toBeNull();
  });
});

describe('nome do produto (v31)', () => {
  it('usa o titulo do anuncio com a opcao da variacao; sem anuncio, o nome do Tiny', async () => {
    const { nomeDoProduto } = await import('./catalogo');
    const base = { descricao: '2,5 x 100 Abracadeira de Nylon - Branco' } as any;
    expect(nomeDoProduto(base)).toBe('2,5 x 100 Abracadeira de Nylon - Branco');
    expect(nomeDoProduto({ ...base, ml: { titulo: 'Abraçadeira Nylon 2,5x100mm 100 Unidades', variacao: 'Cor: Branco' } })).toBe('Abraçadeira Nylon 2,5x100mm 100 Unidades - Branco');
    expect(nomeDoProduto({ ...base, ml: { titulo: 'Fita Isolante Preta', variacao: 'Cor: Preto' } })).toBe('Fita Isolante Preta - Preto');
    expect(nomeDoProduto({ ...base, ml: { titulo: 'Lanterna LED', variacao: 'Cor: Âmbar, Lado: Direito' } })).toBe('Lanterna LED - Âmbar Direito');
    expect(nomeDoProduto({ ...base, ml: { titulo: 'Kit Lanterna Ambar', variacao: 'Cor: Âmbar' } })).toBe('Kit Lanterna Ambar');
    expect(nomeDoProduto({ ...base, ml: { titulo: '  ', variacao: null } })).toBe(base.descricao);
  });
});

describe('descricao sem marketplace (v45)', () => {
  it('tira o link e a frase que chama o link, e guarda o anuncio citado', async () => {
    const { semMarketplace, anunciosCitados } = await import('./catalogo');
    const t = 'Bivolt 12V- 24V\n\nProduto acompanha nota fiscal\n\n\nTem interesse em comprar o PAR (LADO DIREITO E ESQUERDO), segue o link:\n\nhttps://produto.mercadolivre.com.br/MLB-3596816759-par-lanterna-_JM';
    expect(semMarketplace(t)).toBe('Bivolt 12V- 24V\n\nProduto acompanha nota fiscal');
    expect(anunciosCitados({ ...base, ml: { itemId: 'MLB1', descricao: t } } as any)).toEqual(['MLB3596816759']);
  });
  it('tira FULL e campo de perguntas sem perder as outras linhas', async () => {
    const { semMarketplace } = await import('./catalogo');
    expect(semMarketplace('PRONTA ENTREGA COM ESTOQUE FULL\n- Produto disponível no FULL Mercado Livre\n- Garantia de 3 meses\n- Dúvidas? Pergunte no campo de perguntas (resposta rápida)')).toBe('- Garantia de 3 meses');
    const limpo = 'Farol Full LED 12V.\n\n\nMonitor no Full HD. Link: ver manual.';
    expect(semMarketplace(limpo)).toBe(limpo);
    expect(semMarketplace('Serve no Uno. Compre o par em www.mercadolivre.com.br/x')).toBe('Serve no Uno.');
  });
});
