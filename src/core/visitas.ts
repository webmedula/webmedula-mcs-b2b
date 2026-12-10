import crypto from 'node:crypto';
import { config } from '../config';
import { gravarJson, lerJson } from './jsonFile';

/**
 * v24: visitas do site, contadas aqui mesmo, sem cookies e sem servico de fora.
 *
 * O visitante e reconhecido so dentro do mesmo dia, por um codigo curto feito de IP + navegador + um
 * segredo sorteado no dia. O IP nao e guardado, e o segredo e apagado quando o dia vira, entao os
 * codigos antigos nao podem ser ligados a ninguem. Por isso o site nao precisa de aviso de cookies.
 * Ficam so somas por dia (paginas, produtos, origem, aparelho e etapas da compra), por 90 dias.
 */

interface Dia {
  paginas: number;
  visitantes: string[];
  porPagina: Record<string, number>;
  porProduto: Record<string, number>;
  origens: Record<string, number>;
  celular: number;
  computador: number;
  /** Visitantes que chegaram a cada etapa: viu produto, pos no carrinho, abriu o fechamento. */
  viuProduto: string[];
  carrinho: string[];
  fechamento: string[];
}

interface Arquivo {
  dias: Record<string, Dia>;
  segredo: { dia: string; valor: string } | null;
}

const MAX_DIAS = 90;
const MAX_VISITANTES = 50000;
const MAX_CHAVES = 400;
const ROBO = /bot|crawl|spider|slurp|preview|monitor|uptime|headless|lighthouse|facebookexternalhit|whatsapp\/|curl|wget|python|axios|node-fetch|go-http|scrapy/i;

let dados: Arquivo | null = null;
let conjuntos = new Map<string, { visitantes: Set<string>; viuProduto: Set<string>; carrinho: Set<string>; fechamento: Set<string> }>();
let sujo = false;
let temporizador: NodeJS.Timeout | null = null;

const diaVazio = (): Dia => ({ paginas: 0, visitantes: [], porPagina: {}, porProduto: {}, origens: {}, celular: 0, computador: 0, viuProduto: [], carrinho: [], fechamento: [] });

/** Dia no horario de Brasilia (AAAA-MM-DD). */
export function diaDe(ms: number): string {
  return new Date(ms - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function carregar(): Arquivo {
  if (!dados) {
    const lido = lerJson<Partial<Arquivo>>(config.visitasPath, {});
    dados = { dias: lido.dias ?? {}, segredo: lido.segredo ?? null };
    conjuntos = new Map();
  }
  return dados;
}

function gravar(): void {
  if (!dados || !sujo) return;
  sujo = false;
  for (const [dia, c] of conjuntos) {
    const d = dados.dias[dia];
    if (!d) continue;
    d.visitantes = [...c.visitantes];
    d.viuProduto = [...c.viuProduto];
    d.carrinho = [...c.carrinho];
    d.fechamento = [...c.fechamento];
  }
  try {
    gravarJson(config.visitasPath, dados);
  } catch {
    /* disco cheio ou sem volume: as visitas seguem em memoria */
  }
}

function marcarSujo(): void {
  sujo = true;
  if (temporizador) return;
  temporizador = setTimeout(() => {
    temporizador = null;
    gravar();
  }, 20000);
  temporizador.unref?.();
}

function doDia(dia: string) {
  const a = carregar();
  if (!a.dias[dia]) {
    a.dias[dia] = diaVazio();
    // Dia novo: sai o que passou do prazo, e os conjuntos dos dias fechados saem da memoria.
    const chaves = Object.keys(a.dias).sort();
    for (const k of chaves.slice(0, Math.max(0, chaves.length - MAX_DIAS))) delete a.dias[k];
    for (const [k, c] of [...conjuntos]) {
      if (k === dia) continue;
      const fechado = a.dias[k];
      if (fechado) {
        fechado.visitantes = [...c.visitantes];
        fechado.viuProduto = [...c.viuProduto];
        fechado.carrinho = [...c.carrinho];
        fechado.fechamento = [...c.fechamento];
      }
      conjuntos.delete(k);
    }
  }
  let c = conjuntos.get(dia);
  if (!c) {
    const d = a.dias[dia];
    c = { visitantes: new Set(d.visitantes), viuProduto: new Set(d.viuProduto), carrinho: new Set(d.carrinho), fechamento: new Set(d.fechamento) };
    conjuntos.set(dia, c);
  }
  return { d: a.dias[dia], c };
}

function codigoDoVisitante(dia: string, ip: string, navegador: string): string {
  const a = carregar();
  if (!a.segredo || a.segredo.dia !== dia) a.segredo = { dia, valor: crypto.randomBytes(16).toString('hex') };
  return crypto.createHash('sha256').update(`${a.segredo.valor}|${ip}|${navegador}`).digest('hex').slice(0, 12);
}

function somar(mapa: Record<string, number>, chave: string): void {
  if (!(chave in mapa) && Object.keys(mapa).length >= MAX_CHAVES) return;
  mapa[chave] = (mapa[chave] ?? 0) + 1;
}

/** De onde o visitante veio, em nome simples. null quando veio de dentro do proprio site. Funcao pura. */
export function origemDe(referencia: string, campanha: string, hostDoSite: string): string | null {
  const c = campanha.trim().toLowerCase();
  let host = '';
  try {
    host = referencia ? new URL(referencia).hostname.toLowerCase().replace(/^www\./, '') : '';
  } catch {
    host = '';
  }
  if (host && hostDoSite && host === hostDoSite.toLowerCase().replace(/^www\./, '')) return null;
  const alvo = `${c} ${host}`;
  if (/google|gclid/.test(alvo)) return 'Google';
  if (/instagram|\big\b/.test(alvo)) return 'Instagram';
  if (/facebook|\bfb\b|fb\.com|messenger/.test(alvo)) return 'Facebook';
  if (/whatsapp|wa\.me/.test(alvo)) return 'WhatsApp';
  if (/mercadoli[vb]re|mercadolivre/.test(alvo)) return 'Mercado Livre';
  if (/youtube|youtu\.be/.test(alvo)) return 'YouTube';
  if (/tiktok/.test(alvo)) return 'TikTok';
  if (/bing|yahoo|duckduckgo/.test(alvo)) return 'Outros buscadores';
  if (c) return c.slice(0, 40);
  return host ? host.slice(0, 60) : 'Direto (digitou o endereço ou link sem origem)';
}

/** Caminho da pagina sem parametros; fora do site publico devolve null. Funcao pura. */
export function caminhoLimpo(bruto: string): string | null {
  const c = String(bruto || '').split(/[?#]/)[0].slice(0, 120);
  if (!c.startsWith('/') || /^\/(painel|api|oauth|health|pedido\/)/.test(c)) return null;
  return c.replace(/\/+$/, '') || '/';
}

export interface Visita {
  tipo: 'pagina' | 'carrinho';
  caminho?: string;
  referencia?: string;
  campanha?: string;
  codigo?: string;
  ip: string;
  navegador: string;
  hostDoSite: string;
}

/** Registra uma visita. Devolve false quando nao conta (robo, pagina interna). */
export function registrarVisita(v: Visita, agora = Date.now()): boolean {
  if (!v.navegador || ROBO.test(v.navegador)) return false;
  const dia = diaDe(agora);
  const quem = codigoDoVisitante(dia, v.ip, v.navegador);
  if (v.tipo === 'carrinho') {
    const { c } = doDia(dia);
    c.carrinho.add(quem);
    marcarSujo();
    return true;
  }
  const caminho = caminhoLimpo(v.caminho ?? '');
  if (!caminho) return false;
  const { d, c } = doDia(dia);
  d.paginas++;
  somar(d.porPagina, caminho.startsWith('/produto/') ? '/produto (página de produto)' : caminho);
  if (!c.visitantes.has(quem) && c.visitantes.size < MAX_VISITANTES) {
    c.visitantes.add(quem);
    if (/mobi|android|iphone|ipad/i.test(v.navegador)) d.celular++;
    else d.computador++;
    const origem = origemDe(v.referencia ?? '', v.campanha ?? '', v.hostDoSite);
    somar(d.origens, origem ?? 'Direto (digitou o endereço ou link sem origem)');
  }
  if (caminho.startsWith('/produto/')) {
    c.viuProduto.add(quem);
    let codigo = caminho.slice('/produto/'.length);
    try {
      codigo = decodeURIComponent(codigo);
    } catch {
      /* fica como veio */
    }
    if (codigo) somar(d.porProduto, codigo.toUpperCase().slice(0, 60));
  }
  if (caminho === '/finalizar') c.fechamento.add(quem);
  marcarSujo();
  return true;
}

export interface ResumoVisitas {
  dias: number;
  visitantes: number;
  paginas: number;
  celular: number;
  computador: number;
  porDia: Array<{ dia: string; visitantes: number; paginas: number }>;
  paginasMaisVistas: Array<{ nome: string; total: number }>;
  produtosMaisVistos: Array<{ nome: string; total: number }>;
  origens: Array<{ nome: string; total: number }>;
  funil: { visitantes: number; viuProduto: number; carrinho: number; fechamento: number; pedidos: number; pagos: number };
}

const maiores = (m: Record<string, number>, n: number) =>
  Object.entries(m).map(([nome, total]) => ({ nome, total })).sort((a, b) => b.total - a.total).slice(0, n);

/**
 * Soma dos ultimos N dias. Visitantes sao somados dia a dia (quem volta em outro dia conta de novo).
 * Pedidos e pagos vem da lista de pedidos do site.
 */
export function resumoVisitas(dias: number, pedidos: Array<{ criadoEm: string; situacao: string; mp?: { pagoEm?: string | null } }>, agora = Date.now()): ResumoVisitas {
  gravar();
  const a = carregar();
  const n = Math.min(MAX_DIAS, Math.max(1, Math.floor(dias) || 7));
  const lista: string[] = [];
  for (let i = n - 1; i >= 0; i--) lista.push(diaDe(agora - i * 86400000));
  const dentro = new Set(lista);
  const r: ResumoVisitas = {
    dias: n, visitantes: 0, paginas: 0, celular: 0, computador: 0, porDia: [], paginasMaisVistas: [], produtosMaisVistos: [], origens: [],
    funil: { visitantes: 0, viuProduto: 0, carrinho: 0, fechamento: 0, pedidos: 0, pagos: 0 },
  };
  const pag: Record<string, number> = {};
  const prod: Record<string, number> = {};
  const ori: Record<string, number> = {};
  for (const dia of lista) {
    const d = a.dias[dia];
    const c = conjuntos.get(dia);
    const tam = (campo: 'visitantes' | 'viuProduto' | 'carrinho' | 'fechamento') => (c ? c[campo].size : d ? d[campo].length : 0);
    r.porDia.push({ dia, visitantes: tam('visitantes'), paginas: d?.paginas ?? 0 });
    if (!d) continue;
    r.visitantes += tam('visitantes');
    r.paginas += d.paginas;
    r.celular += d.celular;
    r.computador += d.computador;
    r.funil.viuProduto += tam('viuProduto');
    r.funil.carrinho += tam('carrinho');
    r.funil.fechamento += tam('fechamento');
    for (const [k, v] of Object.entries(d.porPagina)) pag[k] = (pag[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.porProduto)) prod[k] = (prod[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.origens)) ori[k] = (ori[k] ?? 0) + v;
  }
  r.funil.visitantes = r.visitantes;
  for (const p of pedidos) {
    if (dentro.has(diaDe(Date.parse(p.criadoEm)))) r.funil.pedidos++;
    const pago = p.mp?.pagoEm;
    if ((p.situacao === 'pago' || p.situacao === 'estornado') && pago && dentro.has(diaDe(Date.parse(pago)))) r.funil.pagos++;
  }
  r.paginasMaisVistas = maiores(pag, 10);
  r.produtosMaisVistos = maiores(prod, 15);
  r.origens = maiores(ori, 10);
  return r;
}

/** Grava o que esta pendente (ao desligar). */
export function gravarVisitas(): void {
  gravar();
}

/** Para testes. */
export function _zerarVisitas(): void {
  dados = { dias: {}, segredo: null };
  conjuntos = new Map();
  sujo = false;
}
