import { tinyRequest } from './httpClient';

/**
 * Leitura de produtos e estoque da API v3 do Tiny.
 *
 * Os normalizadores toleram nomes alternativos de campo de proposito: a documentacao do Tiny nao
 * e consistente entre lista e detalhe, e os outros sistemas da MCS (ml-analytics, mcs-backup-tiny)
 * ja mostraram variacoes. Antes de confiar 100% num campo novo, confira em /api/painel/tiny/amostra.
 */

export interface ProdutoTinyResumo {
  id: string;
  codigo: string;
  descricao: string;
  situacao: string; // A=ativo, I=inativo, E=excluido
  tipo: string;
  gtin: string | null;
  unidade: string | null;
  dataAlteracao: string | null;
}

export interface ProdutoTinyDetalhe extends ProdutoTinyResumo {
  ncm: string | null;
  marca: string | null;
  categoria: string | null;
  categoriaId: string | null;
  /** Preco de venda (o promocional quando existe e e menor). Nunca o custo. */
  preco: number | null;
  pesoBruto: number | null;
  pesoLiquido: number | null;
  altura: number | null;
  largura: number | null;
  comprimento: number | null;
  descricaoComplementar: string | null;
  imagens: string[];
}

/** v34: variacao (cor, medida) de um produto com variacoes no Tiny. Cada uma tem id e SKU proprios. */
export interface VariacaoTiny {
  id: string;
  codigo: string;
  /** Valores da grade ("Branco", "12x18"), na ordem em que vieram. */
  grade: string[];
  descricao: string | null;
  preco: number | null;
  gtin: string | null;
  estoque: EstoqueTiny | null;
}

export interface EstoqueTiny {
  saldo: number;
  reservado: number;
  disponivel: number;
}

function txt(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const x = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  return Number.isFinite(x) ? x : null;
}

export function extrairItens(resposta: any): any[] {
  const lista = resposta?.itens ?? resposta?.produtos ?? resposta?.data ?? [];
  return Array.isArray(lista) ? lista : [];
}

export function normalizarResumo(bruto: any): ProdutoTinyResumo {
  const p = bruto?.produto ?? bruto ?? {};
  return {
    id: String(p.id ?? ''),
    codigo: String(p.sku ?? p.codigo ?? '').trim(),
    descricao: String(p.descricao ?? p.nome ?? '').trim(),
    situacao: String(p.situacao ?? 'A').trim().toUpperCase(),
    tipo: String(p.tipo ?? 'S').trim().toUpperCase(),
    gtin: txt(p.gtin),
    unidade: txt(p.unidade),
    dataAlteracao: txt(p.dataAlteracao ?? p.data_alteracao),
  };
}

/**
 * Pega URLs de imagem do detalhe, sem repetir. Procura em qualquer campo cujo nome fale de
 * anexo, imagem ou foto (em qualquer nivel), porque o Tiny varia o nome e o formato desses campos.
 */
/** Figura generica de "sem foto" (a do WooCommerce, por exemplo) nao conta como foto do produto. */
export function fotoGenerica(url: string): boolean {
  return /placeholder|sem[-_ ]?(foto|imagem)|no[-_ ]?(image|photo|img)|default[-_ ]?(image|img|product)|image[-_ ]?not[-_ ]?found/i.test(url);
}

export function extrairImagens(p: any): string[] {
  const urls: string[] = [];
  const guardar = (u: unknown) => {
    if (typeof u === 'string' && /^https?:\/\//.test(u.trim()) && !fotoGenerica(u) && !urls.includes(u.trim())) urls.push(u.trim());
  };
  const colher = (v: any, fundo: number) => {
    if (v == null || fundo > 4) return;
    if (typeof v === 'string') return guardar(v);
    if (Array.isArray(v)) return v.forEach((x) => colher(x, fundo + 1));
    if (typeof v === 'object') for (const x of Object.values(v)) colher(x, fundo + 1);
  };
  const varrer = (obj: any, fundo: number) => {
    if (!obj || typeof obj !== 'object' || fundo > 3) return;
    for (const [chave, valor] of Object.entries(obj)) {
      if (/anexo|imagem|imagens|foto/i.test(chave)) colher(valor, 0);
      else if (valor && typeof valor === 'object' && !Array.isArray(valor)) varrer(valor, fundo + 1);
    }
  };
  varrer(p, 0);
  return urls;
}

/** Preco de venda do cadastro: o promocional quando existe e e menor que o normal. */
export function precoDeVenda(p: any): number | null {
  const pr = p?.precos ?? p ?? {};
  const normal = num(pr.preco ?? pr.precoVenda);
  const promo = num(pr.precoPromocional ?? pr.preco_promocional);
  const v = promo != null && promo > 0 && (normal == null || promo < normal) ? promo : normal;
  return v != null && v > 0 ? v : null;
}

/**
 * Arvore de categorias do Tiny como mapa id -> caminho ("Site MCS > Iluminacao"). Serve para saber em que
 * categoria-mae o produto esta quando o detalhe do produto so traz o nome da ultima categoria.
 */
export function caminhosDaArvore(resposta: any): Map<string, string> {
  const mapa = new Map<string, string>();
  const raiz = Array.isArray(resposta) ? resposta : resposta?.itens ?? resposta?.categorias ?? resposta?.data ?? [];
  const andar = (nos: any, pai: string, fundo: number) => {
    if (!Array.isArray(nos) || fundo > 8) return;
    for (const n of nos) {
      const nome = txt(n?.descricao ?? n?.nome);
      if (!nome) continue;
      const caminho = pai ? `${pai} > ${nome}` : nome;
      if (n.id != null) mapa.set(String(n.id), caminho);
      andar(n.filhas ?? n.filhos ?? n.nodes ?? n.children, caminho, fundo + 1);
    }
  };
  andar(raiz, '', 0);
  return mapa;
}

export async function lerArvoreCategorias(): Promise<Map<string, string>> {
  return caminhosDaArvore(await tinyRequest<any>('GET', '/categorias/todas'));
}

export function normalizarDetalhe(bruto: any): ProdutoTinyDetalhe {
  const p = bruto?.produto ?? bruto ?? {};
  const base = normalizarResumo(p);
  const dims = p.dimensoes ?? p.dimensao ?? {};
  const cat = p.categoria;
  const categoria =
    typeof cat === 'string'
      ? txt(cat)
      : txt(cat?.caminhoCompleto ?? cat?.caminho_completo ?? cat?.nome ?? cat?.descricao);
  const marca = typeof p.marca === 'string' ? txt(p.marca) : txt(p.marca?.nome ?? p.marca?.descricao);
  return {
    ...base,
    ncm: txt(p.ncm ?? p.tributacao?.ncm),
    marca,
    categoria,
    categoriaId: cat && typeof cat === 'object' ? txt(cat.id) : null,
    preco: precoDeVenda(p),
    pesoBruto: num(dims.pesoBruto ?? p.pesoBruto ?? p.peso_bruto),
    pesoLiquido: num(dims.pesoLiquido ?? p.pesoLiquido ?? p.peso_liquido),
    altura: num(dims.altura ?? p.altura),
    largura: num(dims.largura ?? p.largura),
    comprimento: num(dims.comprimento ?? p.comprimento ?? p.profundidade),
    descricaoComplementar: txt(p.descricaoComplementar ?? p.descricao_complementar),
    imagens: extrairImagens(p),
  };
}

/** Estoque de um produto (todos os depositos considerados somados). null quando o Tiny nao traz numero. */
export function normalizarEstoque(bruto: any): EstoqueTiny | null {
  const e = bruto?.estoque ?? bruto?.produto ?? bruto ?? {};
  let saldo = num(e.saldo) ?? num(e.saldoFisico) ?? num(e.quantidade);
  if (saldo == null && Array.isArray(e.depositos)) {
    const ds = e.depositos.filter((d: any) => d && d.desconsiderar !== true && d.desconsiderar !== 'S');
    if (ds.length) saldo = ds.reduce((a: number, d: any) => a + (num(d.saldo) ?? 0), 0);
  }
  if (saldo == null) return null;
  const reservado = num(e.reservado) ?? 0;
  const disponivel = num(e.disponivel) ?? saldo - reservado;
  return { saldo, reservado, disponivel };
}

/** Lista resumida de produtos, paginando ate `limite`. So leitura. */
export async function listarProdutos(limite: number, aoAvancar?: (lidos: number) => void): Promise<ProdutoTinyResumo[]> {
  const out: ProdutoTinyResumo[] = [];
  let pagina = 100;
  let offset = 0;
  for (;;) {
    let r: any;
    try {
      r = await tinyRequest<any>('GET', '/produtos', { query: { limit: pagina, offset } });
    } catch (err) {
      // Pagina grande demorou demais mesmo repetindo: tenta paginas menores antes de desistir.
      if (pagina > 25 && (err as any)?.status === 504) {
        pagina = pagina === 100 ? 50 : 25;
        continue;
      }
      throw err;
    }
    const itens = extrairItens(r);
    if (itens.length === 0) break;
    for (const it of itens) out.push(normalizarResumo(it));
    aoAvancar?.(out.length);
    offset += itens.length;
    if (out.length >= limite || itens.length < pagina) break;
  }
  return out.slice(0, limite);
}

export async function lerProdutoBruto(id: string): Promise<any> {
  return tinyRequest<any>('GET', `/produtos/${encodeURIComponent(id)}`);
}

export async function lerDetalhe(id: string): Promise<ProdutoTinyDetalhe> {
  return normalizarDetalhe(await lerProdutoBruto(id));
}

export async function lerEstoque(id: string): Promise<EstoqueTiny | null> {
  return normalizarEstoque(await tinyRequest<any>('GET', `/estoque/${encodeURIComponent(id)}`));
}

/**
 * v34: variacoes que vem no detalhe de um produto com variacoes (tipo V). A LISTA do Tiny so traz o produto
 * pai; o SKU de cada cor/medida (o que esta no anuncio do Mercado Livre) so aparece aqui.
 * Tolera nomes alternativos de campo, como o resto deste arquivo.
 */
export function extrairVariacoes(bruto: any): VariacaoTiny[] {
  const p = bruto?.produto ?? bruto ?? {};
  const lista = p.variacoes ?? p.variacao ?? p.grade?.variacoes ?? [];
  if (!Array.isArray(lista)) return [];
  const out: VariacaoTiny[] = [];
  for (const bru of lista) {
    const v = bru?.variacao ?? bru ?? {};
    const id = txt(v.id ?? v.idProduto ?? v.idVariacao);
    const codigo = txt(v.sku ?? v.codigo);
    if (!id || !codigo) continue;
    const g = v.grade ?? v.atributos ?? v.caracteristicas ?? [];
    const grade = (Array.isArray(g) ? g : typeof g === 'object' && g ? Object.entries(g).map(([chave, valor]) => ({ chave, valor })) : [])
      .map((x: any) => txt(x?.valor ?? x?.value ?? x?.opcao))
      .filter((x: string | null): x is string => !!x);
    out.push({
      id,
      codigo,
      grade,
      descricao: txt(v.descricao ?? v.nome),
      preco: precoDeVenda(v),
      gtin: txt(v.gtin),
      estoque: v.estoque != null ? normalizarEstoque(v.estoque) : null,
    });
  }
  return out;
}

/** v34: detalhe "de produto" para uma variacao: dados do pai com o id, o SKU, o preco e o nome da variacao. */
export function detalheDaVariacao(pai: ProdutoTinyDetalhe, v: VariacaoTiny): ProdutoTinyDetalhe {
  const nome = v.descricao && v.descricao !== pai.descricao ? v.descricao : v.grade.length ? `${pai.descricao} - ${v.grade.join(' ')}` : pai.descricao;
  return { ...pai, id: v.id, codigo: v.codigo, descricao: nome, gtin: v.gtin ?? pai.gtin, preco: v.preco ?? pai.preco };
}
