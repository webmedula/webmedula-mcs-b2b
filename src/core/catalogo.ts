import { config } from '../config';
import { lerEscolhas } from './store';
import { calcularAtacado, calcularPreco, lerRegras, precoNoPix, type PrecoCalculado } from './precos';
import type { ConteudoProduto, FaixaEstoque, ItemFicha, ProdutoPublico, ProdutoSync } from './tipos';

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Departamento do produto a partir da arvore de categoria.
 *  - arvore curta (ate 2 niveis, como "Sinalizacao > Delimitadoras"): o ultimo nivel;
 *  - arvore longa (como as do Mercado Livre): o primeiro nivel, ou o segundo quando o primeiro e
 *    uma das categorias de B2B_CATEGORIAS_ABRIR (ex.: "Acessorios para Veiculos > Tuning > ..." -> "Tuning").
 */
export function linhaDaCategoria(categoria: string | null | undefined): string {
  if (!categoria) return 'Outros';
  const partes = categoria.split(/\s*-?>+\s*/).map((s) => s.trim()).filter(Boolean);
  if (!partes.length) return 'Outros';
  if (partes.length <= 2) return partes[partes.length - 1];
  const abrir = config.categoriasAbrir.map(semAcento);
  return abrir.includes(semAcento(partes[0])) ? partes[1] : partes[0];
}

/** Arquivos de foto do produto: os do anuncio e, na falta deles, os do cadastro do Tiny. */
export function fotosDoProduto(p: ProdutoSync): string[] {
  return p.imagensMl?.length ? p.imagensMl : p.imagens;
}

/** Categoria do produto: a do Tiny e, na falta dela, a do anuncio. */
export function categoriaDoProduto(p: ProdutoSync): string | null {
  // A categoria que escolhe os produtos do site ("Site MCS") nao e departamento: sai da frente do caminho.
  // v25: departamento escolhido no painel vale mais que a categoria do Tiny e a do anuncio.
  const escolhido = lerEscolhas()[p.id];
  if (escolhido?.entra && escolhido.departamento) return escolhido.departamento;
  const tiny = config.categoriaSite ? dentroDaCategoriaSite(p.categoria)?.resto ?? p.categoria : p.categoria;
  return tiny || p.ml?.categoria || null;
}

const niveis = (categoria: string | null | undefined) =>
  (categoria || '').split(/\s*-?>+\s*/).map((s) => s.trim()).filter(Boolean);

/**
 * B2B_CATEGORIA_SITE lida: uma categoria, varias separadas por ";" (o nome pode ter virgula,
 * como "Casa, Moveis e Decoracao"), ou "*" / "todas" para qualquer produto que tenha categoria no Tiny.
 */
export function categoriasDoSite(): { todas: boolean; nomes: string[] } {
  const nomes = config.categoriaSite.split(';').map((n) => semAcento(n).trim()).filter(Boolean);
  const todas = nomes.some((n) => n === '*' || n === 'todas');
  return { todas, nomes: todas ? [] : nomes };
}

/**
 * O produto esta numa das categorias do site (B2B_CATEGORIA_SITE) ou numa subcategoria delas?
 * Devolve o caminho que vira departamento, ou null se esta fora.
 * - Uma categoria so ("Site MCS"): ela sai da frente ("Site MCS > Pet > Tapetes" -> "Pet > Tapetes").
 * - Varias, ou "todas": a categoria fica, porque ela mesma e o departamento.
 */
export function dentroDaCategoriaSite(categoria: string | null | undefined): { resto: string } | null {
  const { todas, nomes } = categoriasDoSite();
  if (!todas && !nomes.length) return { resto: categoria || '' };
  const partes = niveis(categoria);
  if (todas) return partes.length ? { resto: partes.join(' > ') } : null;
  const i = partes.findIndex((n) => nomes.includes(semAcento(n)));
  if (i < 0) return null;
  return { resto: partes.slice(nomes.length === 1 ? i + 1 : i).join(' > ') };
}

/**
 * v31: o titulo do anuncio do Mercado Livre e melhor que o nome do Tiny. Quando o produto e uma variacao
 * (cor, tamanho), a opcao vai no fim: "Abracadeira de Nylon 2,5 x 100 mm - Branco". Nome dado no painel vale mais.
 */
export function nomeDoProduto(p: ProdutoSync): string {
  const titulo = config.tituloMl ? (p.ml?.titulo ?? '').trim() : '';
  if (!titulo) return p.descricao;
  const opcoes = (p.ml?.variacao ?? '')
    .split(',')
    .map((parte) => parte.split(':').slice(1).join(':').trim() || parte.trim())
    .filter((v) => v && !semAcento(titulo).includes(semAcento(v)));
  return opcoes.length ? `${titulo} - ${opcoes.join(' ')}` : titulo;
}

const LINK_MARKETPLACE = /(?:https?:\/\/|www\.)?(?:[\w-]+\.)*(?:mercadoli[vb]re\.com|mercadolivre\.com|meli\.la|shopee\.com|shp\.ee)[^\s]*/i;
const FALA_DO_MARKETPLACE = /mercado\s*li[vb]re|\bshopee\b|\b(?:estoque|no|pelo|envio|entrega) full\b(?! (?:led|hd))|campo de perguntas/i;
const CHAMADA_DE_LINK = /\blinks?\b|\b(?:clique|acesse)\b/i;

/**
 * v45: tira da descricao o que so vale no anuncio: links para Mercado Livre e Shopee (com a frase que chama o link),
 * "disponivel no FULL", "pergunte no campo de perguntas". O resto do texto fica como esta.
 */
export function semMarketplace(texto: string): string {
  if (!LINK_MARKETPLACE.test(texto) && !FALA_DO_MARKETPLACE.test(texto)) return texto;
  const saida: string[] = [];
  for (const linha of texto.split(/\r?\n/)) {
    const frases = linha.split(/(?<=[.!?])\s+/);
    const cai = frases.map((f) => LINK_MARKETPLACE.test(f) || FALA_DO_MARKETPLACE.test(f));
    // "Duvidas? Pergunte no campo de perguntas": a pergunta que so introduz a frase tirada sai junto.
    const ficam = frases.filter((f, i) => !cai[i] && !(cai[i + 1] && /\?$/.test(f)));
    if (ficam.length === frases.length) { saida.push(linha); continue; }
    // Link no comeco da linha: a frase que o anuncia ("segue o link:") esta logo antes.
    if (LINK_MARKETPLACE.test(frases[0])) {
      let i = saida.length - 1;
      while (i >= 0 && !saida[i].trim()) i--;
      if (i >= 0) {
        const antes = saida[i].split(/(?<=[.!?])\s+/);
        if (CHAMADA_DE_LINK.test(antes[antes.length - 1])) saida[i] = antes.slice(0, -1).join(' ');
      }
    }
    if (ficam.join('').replace(/[^\p{L}\p{N}]/gu, '')) saida.push(ficam.join(' '));
  }
  return saida.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** v45: anuncios do Mercado Livre citados por link na descricao ("MLB123"), para sugerir o mesmo produto no site. */
export function anunciosCitados(p: ProdutoSync): string[] {
  const links = (p.ml?.descricao ?? '').match(new RegExp(LINK_MARKETPLACE.source, 'gi')) ?? [];
  return [...new Set(links.flatMap((l) => [...l.matchAll(/MLB-?(\d{6,})/gi)].map((m) => `MLB${m[1]}`)))];
}

/** Descricao do anuncio, quando o uso esta ligado. */
export function descricaoDoAnuncio(p: ProdutoSync): string {
  return config.mlDescricao ? semMarketplace((p.ml?.descricao ?? '').trim()) : '';
}

function primeiroParagrafo(texto: string, max = 220): string {
  const linha = texto.split(/\n+/).map((l) => l.trim()).find((l) => l.length > 30) ?? texto.split(/\n+/)[0]?.trim() ?? '';
  return linha.length > max ? `${linha.slice(0, max).replace(/\s+\S*$/, '')}...` : linha;
}

/**
 * Regras de B2B_OCULTAR_TIPOS e B2B_OCULTAR_NOMES. Produto que cai aqui nem e sincronizado:
 * o portal nao le o detalhe, nao baixa foto e nao guarda o cadastro.
 */
export function foraDoPortal(
  tipo: string | null | undefined,
  descricao: string | null | undefined,
  codigo?: string | null,
  temAnuncio = false,
): boolean {
  if (config.codigosPermitidos.length) {
    const c = (codigo || '').trim().toUpperCase();
    if (!config.codigosPermitidos.some((n) => c.startsWith(n.trim().toUpperCase()))) return true;
  }
  // v28: com B2B_SO_COM_ANUNCIO, kit que tem anuncio proprio no Mercado Livre entra mesmo com o tipo oculto.
  if (!(temAnuncio && config.soComAnuncio) && config.tiposOcultos.includes((tipo || '').toUpperCase())) return true;
  if (config.nomesOcultos.length) {
    const nome = semAcento(descricao || '').trim();
    if (config.nomesOcultos.some((n) => nome.startsWith(semAcento(n).trim()))) return true;
  }
  return false;
}

export function estaVisivel(p: ProdutoSync, c: ConteudoProduto | undefined): boolean {
  if (p.situacao !== 'A') return false;
  if (!p.codigo) return false;
  if (c?.visivel === false) return false;
  // v25: escolha do painel. "Tirar do site" vale na hora; "colocar no site" passa por cima das regras de tipo, nome e categoria.
  const escolha = lerEscolhas()[p.id];
  if (escolha && !escolha.entra) return false;
  if (!escolha && foraDoPortal(p.tipo, p.descricao, p.codigo, !!p.ml)) return false;
  if (!escolha && config.categoriasPermitidas.length) {
    const cat = semAcento(categoriaDoProduto(p) || '');
    if (!config.categoriasPermitidas.some((n) => cat.includes(semAcento(n)))) return false;
  }
  if (config.soComFoto && !c?.imagens?.length && !fotosDoProduto(p).length) return false;
  if (config.visibilidade === 'manual') return c?.visivel === true;
  return true;
}

export function faixaEstoque(disponivel: number | null): FaixaEstoque {
  if (disponivel == null || disponivel <= 0) return 'consulta';
  if (disponivel <= config.estoqueUltimas) return 'ultimas';
  return 'disponivel';
}

const ROTULO_FAIXA: Record<FaixaEstoque, string> = {
  disponivel: 'Em estoque',
  ultimas: 'Últimas unidades',
  consulta: 'Sob consulta',
};

function fmtNum(n: number, casas = 2): string {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: casas });
}

export interface MedidasDoProduto {
  peso: number | null;
  altura: number | null;
  largura: number | null;
  comprimento: number | null;
  /** De onde veio o peso: anuncio do ML, Tiny ou nenhum. */
  origemPeso: 'ml' | 'tiny' | null;
  /** De onde vieram as medidas: 'ml' so quando as tres vieram do anuncio. */
  origemMedidas: 'ml' | 'tiny' | 'misto' | null;
}

const positivo = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * v49: peso (kg) e medidas (cm) do produto para o frete e a ficha. Vale o que esta no anuncio do Mercado
 * Livre (o mesmo que o ML usa no frete dele); o que o anuncio nao informa sai do cadastro do Tiny.
 */
export function medidasDoProduto(p: ProdutoSync, usarMl = config.medidasMl): MedidasDoProduto {
  const e = usarMl ? p.ml?.embalagem ?? null : null;
  const um = (doMl: number | null | undefined, doTiny: number | null) => {
    const ml = positivo(doMl);
    if (ml != null) return { v: ml, o: 'ml' as const };
    const t = positivo(doTiny);
    return t != null ? { v: t, o: 'tiny' as const } : { v: null, o: null };
  };
  const peso = um(e?.pesoKg, p.pesoBruto);
  const dims = [um(e?.alturaCm, p.altura), um(e?.larguraCm, p.largura), um(e?.comprimentoCm, p.comprimento)];
  const origens = new Set(dims.map((d) => d.o).filter(Boolean));
  return {
    peso: peso.v,
    altura: dims[0].v,
    largura: dims[1].v,
    comprimento: dims[2].v,
    origemPeso: peso.o,
    origemMedidas: !origens.size ? null : dims.every((d) => d.o === 'ml') ? 'ml' : origens.has('ml') ? 'misto' : 'tiny',
  };
}

export function montarFicha(p: ProdutoSync, c: ConteudoProduto | undefined): ItemFicha[] {
  const f: ItemFicha[] = [{ rotulo: 'Código MCS', valor: p.codigo }];
  if (c?.codigosOriginais?.length) f.push({ rotulo: 'Referência original', valor: c.codigosOriginais.join(', ') });
  if (c?.tensao) f.push({ rotulo: 'Tensão', valor: c.tensao });
  if (c?.tecnologia) f.push({ rotulo: 'Tecnologia', valor: c.tecnologia });
  if (c?.cor) f.push({ rotulo: 'Cor', valor: c.cor });
  if (c?.lado) f.push({ rotulo: 'Lado', valor: c.lado });
  for (const item of c?.ficha ?? []) {
    if (item.rotulo?.trim() && item.valor?.trim()) f.push({ rotulo: item.rotulo.trim(), valor: item.valor.trim() });
  }
  const m = medidasDoProduto(p);
  if (m.altura || m.largura || m.comprimento) {
    const d = [m.comprimento, m.largura, m.altura].map((x) => (x ? fmtNum(x, 1) : '–')).join(' × ');
    f.push({ rotulo: 'Dimensões (C × L × A, cm)', valor: d });
  }
  if (m.peso) f.push({ rotulo: 'Peso bruto', valor: `${fmtNum(m.peso, 3)} kg` });
  if (p.gtin) f.push({ rotulo: 'EAN', valor: p.gtin });
  if (p.ncm) f.push({ rotulo: 'NCM', valor: p.ncm });
  if (p.unidade) f.push({ rotulo: 'Unidade', valor: p.unidade });
  const mult = c?.multiploVenda ?? 1;
  if (mult > 1) f.push({ rotulo: 'Venda em múltiplos de', valor: `${mult} ${p.unidade || 'un'}` });
  return f;
}

/** Departamento em que o produto aparece no site. */
export function departamentoDe(p: ProdutoSync, c?: ConteudoProduto): string {
  return c?.linha?.trim() || linhaDaCategoria(categoriaDoProduto(p));
}

/** v26: preco do site com as regras do painel (base, desconto por departamento e promocao com data). */
export function precoCompleto(p: ProdutoSync, c?: ConteudoProduto, agora = Date.now()): PrecoCalculado | null {
  return calcularPreco(p.ml?.preco, p.precoTiny, departamentoDe(p, c), lerRegras(), agora);
}

/** Preco de venda no site (ja com desconto de departamento ou promocao). null = sem preco. */
export function precoDoSite(p: ProdutoSync, c?: ConteudoProduto): number | null {
  return precoCompleto(p, c)?.preco ?? null;
}

/** v43: preco de atacado (so para CNPJ liberado, a partir da quantidade minima). Fica so no servidor. */
export function precoAtacado(p: ProdutoSync, c?: ConteudoProduto, agora = Date.now()): number | null {
  return calcularAtacado(precoCompleto(p, c, agora), departamentoDe(p, c), lerRegras());
}

/** Quantas unidades podem ser compradas agora (0 = sem preco ou sem estoque). Fica so no servidor. */
export function maximoCompravel(p: ProdutoSync, c: ConteudoProduto | undefined): number {
  const disponivel = p.estoque?.disponivel ?? 0;
  const multiplo = Math.max(1, c?.multiploVenda ?? 1);
  return precoDoSite(p, c) != null && disponivel > 0 ? Math.floor(disponivel / multiplo) * multiplo : 0;
}

export function paraPublico(p: ProdutoSync, c: ConteudoProduto | undefined, agora = Date.now()): ProdutoPublico {
  const linha = departamentoDe(p, c);
  const disponivel = p.estoque?.disponivel ?? null;
  const faixa = faixaEstoque(disponivel);
  const velho =
    !p.estoqueEm || agora - new Date(p.estoqueEm).getTime() > config.estoqueVelhoMinutos * 60 * 1000;
  const imagens = (c?.imagens?.length ? c.imagens : fotosDoProduto(p)).map((f) => (f.startsWith('/') ? f : `/media/${f}`));
  const trintaDias = 30 * 24 * 60 * 60 * 1000;
  const calculado = precoCompleto(p, c, agora);
  const preco = calculado?.preco ?? null;
  const multiplo = Math.max(1, c?.multiploVenda ?? 1);
  return {
    codigo: p.codigo,
    nome: c?.nome?.trim() || nomeDoProduto(p),
    linha,
    linhaSlug: slugify(linha),
    resumo: c?.resumo?.trim() || p.descricaoComplementar?.replace(/<[^>]+>/g, '').trim() || primeiroParagrafo(descricaoDoAnuncio(p)),
    imagens,
    aplicacoes: c?.aplicacoes ?? [],
    tensao: c?.tensao || null,
    tecnologia: c?.tecnologia || null,
    cor: c?.cor || null,
    lado: c?.lado || null,
    codigosOriginais: c?.codigosOriginais ?? [],
    ficha: montarFicha(p, c),
    disponibilidade: {
      faixa,
      rotulo: ROTULO_FAIXA[faixa],
      quantidade: config.estoqueExibicao === 'numero' && disponivel != null ? Math.max(0, disponivel) : null,
      desatualizado: velho,
    },
    destaque: !!c?.destaque,
    lancamento: c?.lancamento ?? agora - new Date(p.criadoEm).getTime() < trintaDias,
    multiploVenda: multiplo,
    preco,
    precoPix: precoNoPix(preco, lerRegras()),
    precoDe: calculado?.precoDe ?? null,
    seloPreco: calculado?.selo ?? null,
    compravel: maximoCompravel(p, c) > 0,
    atacado: calcularAtacado(calculado, linha, lerRegras()) != null,
  };
}

export interface FiltrosCatalogo {
  q?: string;
  linha?: string;
  aplicacao?: string;
  tensao?: string;
  tecnologia?: string;
  cor?: string;
  lado?: string;
  estoque?: boolean;
  ordenar?: 'relevancia' | 'nome' | 'codigo' | 'novidades';
  pagina?: number;
  porPagina?: number;
}

export interface Faceta {
  valor: string;
  slug: string;
  total: number;
}

export function textoBusca(p: ProdutoPublico): string {
  return semAcento(
    [p.codigo, p.nome, p.linha, p.resumo, ...p.aplicacoes, ...p.codigosOriginais, p.cor, p.tensao, p.tecnologia]
      .filter(Boolean)
      .join(' '),
  );
}

/** Pontua a busca: codigo exato > codigo que comeca > todas as palavras presentes. */
export function pontuar(p: ProdutoPublico, q: string): number {
  const termo = semAcento(q.trim());
  if (!termo) return 1;
  const cod = semAcento(p.codigo);
  if (cod === termo) return 100;
  if (p.codigosOriginais.some((c) => semAcento(c) === termo)) return 90;
  if (cod.startsWith(termo)) return 60;
  const alvo = textoBusca(p);
  const palavras = termo.split(/\s+/).filter(Boolean);
  if (!palavras.every((w) => alvo.includes(w))) return 0;
  return semAcento(p.nome).includes(termo) ? 30 : 10;
}

function contar(lista: ProdutoPublico[], pegar: (p: ProdutoPublico) => string[]): Faceta[] {
  const m = new Map<string, number>();
  for (const p of lista) for (const v of new Set(pegar(p))) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()]
    .map(([valor, total]) => ({ valor, slug: slugify(valor), total }))
    .sort((a, b) => a.valor.localeCompare(b.valor, 'pt-BR'));
}

const igual = (a: string | null | undefined, b: string | undefined) =>
  !b || (!!a && slugify(a) === slugify(b));

export function filtrarCatalogo(todos: Array<{ pub: ProdutoPublico; criadoEm: string }>, f: FiltrosCatalogo) {
  const q = f.q?.trim() || '';
  const comNota = todos
    .map((x) => ({ ...x, nota: pontuar(x.pub, q) }))
    .filter((x) => x.nota > 0);

  const aplica = (x: { pub: ProdutoPublico }, ignorar?: keyof FiltrosCatalogo) => {
    const p = x.pub;
    if (ignorar !== 'linha' && !igual(p.linha, f.linha)) return false;
    if (ignorar !== 'aplicacao' && f.aplicacao && !p.aplicacoes.some((a) => slugify(a) === slugify(f.aplicacao!))) return false;
    if (ignorar !== 'tensao' && !igual(p.tensao, f.tensao)) return false;
    if (ignorar !== 'tecnologia' && !igual(p.tecnologia, f.tecnologia)) return false;
    if (ignorar !== 'cor' && !igual(p.cor, f.cor)) return false;
    if (ignorar !== 'lado' && !igual(p.lado, f.lado)) return false;
    if (ignorar !== 'estoque' && f.estoque && p.disponibilidade.faixa === 'consulta') return false;
    return true;
  };

  const filtrados = comNota.filter((x) => aplica(x));
  const ord = f.ordenar || (q ? 'relevancia' : 'nome');
  filtrados.sort((a, b) => {
    if (ord === 'relevancia' && b.nota !== a.nota) return b.nota - a.nota;
    if (ord === 'codigo') return a.pub.codigo.localeCompare(b.pub.codigo, 'pt-BR', { numeric: true });
    if (ord === 'novidades') return b.criadoEm.localeCompare(a.criadoEm);
    return a.pub.nome.localeCompare(b.pub.nome, 'pt-BR');
  });

  const porPagina = Math.min(Math.max(f.porPagina || 24, 1), 96);
  const total = filtrados.length;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(Math.max(f.pagina || 1, 1), paginas);
  const itens = filtrados.slice((pagina - 1) * porPagina, pagina * porPagina).map((x) => x.pub);

  // Facetas contam ignorando o proprio filtro, para o cliente poder trocar de opcao.
  const base = (campo: keyof FiltrosCatalogo) => comNota.filter((x) => aplica(x, campo)).map((x) => x.pub);
  const facetas = {
    linhas: contar(base('linha'), (p) => [p.linha]),
    aplicacoes: contar(base('aplicacao'), (p) => p.aplicacoes),
    tensoes: contar(base('tensao'), (p) => (p.tensao ? [p.tensao] : [])),
    tecnologias: contar(base('tecnologia'), (p) => (p.tecnologia ? [p.tecnologia] : [])),
    cores: contar(base('cor'), (p) => (p.cor ? [p.cor] : [])),
    lados: contar(base('lado'), (p) => (p.lado ? [p.lado] : [])),
  };

  return { total, pagina, paginas, porPagina, itens, facetas };
}


const ROTULO_TIPO: Record<string, string> = {
  S: 'Simples',
  K: 'Kit',
  V: 'Com variações',
  F: 'Fabricado',
  M: 'Matéria-prima',
};

function contarNomes(valores: string[], limite: number): { nome: string; total: number }[] {
  const m = new Map<string, number>();
  for (const v of valores) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()]
    .map(([nome, total]) => ({ nome, total }))
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'))
    .slice(0, limite);
}

/** Conta por grupo e guarda alguns exemplos (codigo e nome) de cada um. */
function contarComExemplos(ativos: ProdutoSync[], grupo: (p: ProdutoSync) => string, limite: number) {
  const m = new Map<string, { total: number; exemplos: string[] }>();
  for (const p of ativos) {
    const g = grupo(p);
    const e = m.get(g) ?? { total: 0, exemplos: [] };
    e.total++;
    if (e.exemplos.length < 4) e.exemplos.push(`${p.codigo || '(sem código)'}: ${p.descricao}`);
    m.set(g, e);
  }
  return [...m.entries()]
    .map(([nome, e]) => ({ nome, total: e.total, exemplos: e.exemplos }))
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'))
    .slice(0, limite);
}

/** Como o codigo comeca: as letras antes do primeiro numero ou traco ("MCS-ABR2.5" -> "MCS"). */
export function inicioDoCodigo(codigo: string): string {
  const c = codigo.trim().toUpperCase();
  if (!c) return '(sem código)';
  if (/^\d+(_\d+)?$/.test(c)) return '(só números)';
  const m = c.match(/^[A-Z]+/);
  return m ? m[0] : c.slice(0, 3);
}

/** Como o nome comeca: o trecho antes do primeiro " - " quando e curto, senao a primeira palavra. */
export function inicioDoNome(descricao: string): string {
  const nome = descricao.trim().toUpperCase();
  const antes = nome.split(' - ')[0].trim();
  if (antes !== nome && antes.length <= 8) return `${antes} -`;
  return nome.split(/\s+/)[0] || '(vazio)';
}

/** Retrato do que veio do Tiny (so ativos), para decidir o filtro do site. */
export function raioX(produtos: ProdutoSync[]) {
  const ativos = produtos.filter((p) => p.situacao === 'A');
  return {
    ativos: ativos.length,
    semCodigo: ativos.filter((p) => !p.codigo).length,
    semCategoria: ativos.filter((p) => !categoriaDoProduto(p)).length,
    comAnuncio: ativos.filter((p) => !!p.ml).length,
    comFoto: ativos.filter((p) => fotosDoProduto(p).length > 0).length,
    comFotoNoTiny: ativos.filter((p) => p.imagensTiny.length > 0).length,
    comTracoNoNome: ativos.filter((p) => p.descricao.includes(' - ')).length,
    tipos: contarNomes(ativos.map((p) => `${ROTULO_TIPO[p.tipo] ?? 'Outro'} (${p.tipo || '?'})`), 10),
    categorias: contarNomes(ativos.map((p) => categoriaDoProduto(p) || '(sem categoria)'), 25),
    departamentos: contarNomes(ativos.map((p) => linhaDaCategoria(categoriaDoProduto(p))), 25),
    inicios: contarComExemplos(ativos, (p) => inicioDoNome(p.descricao), 25),
    codigos: contarComExemplos(ativos, (p) => inicioDoCodigo(p.codigo), 25),
  };
}
