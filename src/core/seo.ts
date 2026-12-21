import { config } from '../config';
import type { ProdutoPublico } from './tipos';

/**
 * v36: etiquetas de SEO montadas no servidor (o Google e o WhatsApp leem o HTML antes do JavaScript rodar).
 * Titulo, descricao, canonical, Open Graph/Twitter e dados estruturados (JSON-LD) de cada pagina publica.
 */

export interface MetaPagina {
  titulo: string;
  descricao: string;
  /** Caminho a partir da raiz, ex.: /produto/ABC. */
  caminho: string;
  imagem?: string | null;
  tipo?: 'website' | 'product';
  jsonLd?: object[];
  /** Paginas que nao devem aparecer no Google (carrinho, pedido, painel...). */
  naoIndexar?: boolean;
}

const LOGO = '/img/logo-mcs.png';

export function escaparHtml(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Tira HTML e espacos repetidos e corta no limite sem partir palavra. */
export function textoCurto(t: string | null | undefined, max = 160): string {
  const limpo = String(t ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (limpo.length <= max) return limpo;
  return `${limpo.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[,.;:\-–\s]+$/, '')}…`;
}

export function urlAbsoluta(caminho: string): string {
  return /^https?:\/\//i.test(caminho) ? caminho : `${config.publicUrl}${caminho.startsWith('/') ? '' : '/'}${caminho}`;
}

/** JSON dentro de <script>: "<" vira \u003c para o texto nunca fechar a etiqueta. */
function jsonSeguro(o: object): string {
  return JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function etiquetasHead(m: MetaPagina): string {
  const e = escaparHtml;
  const url = urlAbsoluta(m.caminho);
  const imagem = urlAbsoluta(m.imagem || LOGO);
  const linhas = [
    `<title>${e(m.titulo)}</title>`,
    `<meta name="description" content="${e(m.descricao)}">`,
  ];
  if (m.naoIndexar) {
    linhas.push('<meta name="robots" content="noindex, nofollow">');
    return linhas.join('\n  ');
  }
  linhas.push(
    `<link rel="canonical" href="${e(url)}">`,
    `<meta property="og:type" content="${m.tipo === 'product' ? 'product' : 'website'}">`,
    `<meta property="og:site_name" content="${e(config.empresaNome)}">`,
    '<meta property="og:locale" content="pt_BR">',
    `<meta property="og:title" content="${e(m.titulo)}">`,
    `<meta property="og:description" content="${e(m.descricao)}">`,
    `<meta property="og:url" content="${e(url)}">`,
    `<meta property="og:image" content="${e(imagem)}">`,
    `<meta name="twitter:card" content="${m.imagem ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${e(m.titulo)}">`,
    `<meta name="twitter:description" content="${e(m.descricao)}">`,
    `<meta name="twitter:image" content="${e(imagem)}">`,
  );
  for (const j of m.jsonLd ?? []) linhas.push(`<script type="application/ld+json">${jsonSeguro(j)}</script>`);
  return linhas.join('\n  ');
}

/** Troca o <title> do arquivo (e a meta description, se houver) pelas etiquetas montadas. */
export function aplicarMeta(html: string, m: MetaPagina): string {
  const semDescricao = html.replace(/\s*<meta name="description"[^>]*>/i, '');
  return semDescricao.replace(/<title>[\s\S]*?<\/title>/i, () => etiquetasHead(m));
}

function organizacao(): object {
  const contato: Record<string, unknown> = { '@type': 'ContactPoint', contactType: 'customer service', areaServed: 'BR', availableLanguage: 'Portuguese' };
  if (config.telefone || config.whatsapp) {
    const d = (config.telefone || config.whatsapp).replace(/\D/g, '');
    contato.telephone = `+${d.length <= 11 ? `55${d}` : d}`;
  }
  if (config.emailComercial) contato.email = config.emailComercial;
  const org: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${config.publicUrl}/#organizacao`,
    name: config.empresaNome,
    url: `${config.publicUrl}/`,
    logo: urlAbsoluta(LOGO),
    contactPoint: [contato],
  };
  if (config.empresaCnpj) org.taxID = config.empresaCnpj;
  if (config.empresaEndereco) org.address = config.empresaEndereco;
  return org;
}

export function metaInicio(): MetaPagina {
  return {
    titulo: `${config.empresaNome} | Direto da fábrica para você e para a sua empresa`,
    descricao:
      'Loja da MCS: sinalização automotiva, iluminação, pet e mais. Catálogo aberto com estoque atualizado, venda para pessoas físicas e condições de atacado para empresas.',
    caminho: '/',
    jsonLd: [
      organizacao(),
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: config.empresaNome,
        url: `${config.publicUrl}/`,
        publisher: { '@id': `${config.publicUrl}/#organizacao` },
        potentialAction: {
          '@type': 'SearchAction',
          target: { '@type': 'EntryPoint', urlTemplate: `${config.publicUrl}/catalogo?q={busca}` },
          'query-input': 'required name=busca',
        },
      },
    ],
  };
}

export function metaCatalogo(linha: { nome: string; slug: string } | null, total: number, imagem?: string | null): MetaPagina {
  if (!linha) {
    return {
      titulo: `Catálogo completo · ${config.empresaNome}`,
      descricao: `Veja os ${total} produtos da ${config.empresaNome} com estoque atualizado. Compre no site ou fale com a gente para condições de atacado.`,
      caminho: '/catalogo',
      imagem,
    };
  }
  const caminho = `/catalogo?linha=${encodeURIComponent(linha.slug)}`;
  return {
    titulo: `${linha.nome} · ${config.empresaNome}`,
    descricao: `${linha.nome}: ${total} ${total === 1 ? 'produto' : 'produtos'} da ${config.empresaNome} com estoque atualizado, para você e para a sua empresa.`,
    caminho,
    imagem,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Início', item: `${config.publicUrl}/` },
          { '@type': 'ListItem', position: 2, name: 'Catálogo', item: `${config.publicUrl}/catalogo` },
          { '@type': 'ListItem', position: 3, name: linha.nome, item: urlAbsoluta(caminho) },
        ],
      },
    ],
  };
}

export function metaProduto(p: ProdutoPublico): MetaPagina {
  const caminho = `/produto/${encodeURIComponent(p.codigo)}`;
  const base = textoCurto(p.resumo || p.descricao || '', 155);
  const descricao = base || textoCurto(`${p.nome}. Código ${p.codigo}. ${p.linha} na ${config.empresaNome}, para você e para a sua empresa.`, 155);
  const imagens = p.imagens.slice(0, 6).map(urlAbsoluta);
  const produto: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.nome,
    sku: p.codigo,
    description: textoCurto(p.descricao || p.resumo || p.nome, 5000),
    brand: { '@type': 'Brand', name: config.empresaNome },
    category: p.linha,
    url: urlAbsoluta(caminho),
  };
  if (imagens.length) produto.image = imagens;
  if (p.cor) produto.color = p.cor;
  if (p.preco != null && p.preco > 0) {
    produto.offers = {
      '@type': 'Offer',
      url: urlAbsoluta(caminho),
      priceCurrency: 'BRL',
      price: p.preco.toFixed(2),
      itemCondition: 'https://schema.org/NewCondition',
      availability: p.disponibilidade.faixa === 'consulta' ? 'https://schema.org/BackOrder' : 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: config.empresaNome, url: `${config.publicUrl}/` },
    };
  }
  return {
    titulo: textoCurto(`${p.nome} · ${config.empresaNome}`, 70),
    descricao,
    caminho,
    imagem: imagens[0] ?? null,
    tipo: 'product',
    jsonLd: [
      produto,
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Início', item: `${config.publicUrl}/` },
          { '@type': 'ListItem', position: 2, name: p.linha, item: urlAbsoluta(`/catalogo?linha=${encodeURIComponent(p.linhaSlug)}`) },
          { '@type': 'ListItem', position: 3, name: p.nome, item: urlAbsoluta(caminho) },
        ],
      },
    ],
  };
}
