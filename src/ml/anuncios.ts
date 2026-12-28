import { config } from '../config';
import type { EmbalagemMl } from '../core/tipos';

/**
 * Anuncios do Mercado Livre, lidos pelo analytics da MCS (que ja esta conectado ao ML).
 * No Tiny da MCS as fotos, a arvore de categoria e a descricao ficam no anuncio, nao no produto.
 */

export interface AnuncioDoSku {
  sku: string;
  itemId: string;
  titulo: string;
  categoria: string | null;
  fotos: string[];
  variacao: string | null;
  preco: number | null;
  /** v49: peso e medidas da embalagem do anuncio (analytics v123+). null quando o anuncio nao informa. */
  embalagem: EmbalagemMl | null;
}

const medidaOk = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** Aceita so numeros positivos; sem nenhum, null. */
export function lerEmbalagem(bruto: unknown): EmbalagemMl | null {
  if (!bruto || typeof bruto !== 'object') return null;
  const b = bruto as Record<string, unknown>;
  const e: EmbalagemMl = { pesoKg: medidaOk(b.pesoKg), alturaCm: medidaOk(b.alturaCm), larguraCm: medidaOk(b.larguraCm), comprimentoCm: medidaOk(b.comprimentoCm) };
  return Object.values(e).some((v) => v != null) ? e : null;
}

export function anunciosLigados(): boolean {
  return !!config.mlAnalyticsUrl;
}

async function pedir<T>(caminho: string, tempoMs: number): Promise<T> {
  const res = await fetch(`${config.mlAnalyticsUrl}${caminho}`, {
    headers: { Accept: 'application/json', ...(config.mlAnalyticsKey ? { 'x-api-key': config.mlAnalyticsKey } : {}) },
    signal: AbortSignal.timeout(tempoMs),
  });
  const texto = await res.text();
  let dados: any;
  try {
    dados = texto ? JSON.parse(texto) : {};
  } catch {
    throw new Error(`analytics respondeu fora do formato (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(dados?.mensagem || `analytics HTTP ${res.status}`);
  return dados as T;
}

export interface AnuncioSemSku {
  itemId: string;
  titulo: string;
}

/** v29: tudo o que o analytics informa, para a lista "anuncios que nao entraram" do painel. */
export async function lerAnunciosCompleto(): Promise<{ mapa: Map<string, AnuncioDoSku>; anuncios: number | null; semSku: AnuncioSemSku[] | null; repetidos: number | null }> {
  const r = await pedir<{ itens?: unknown[]; anuncios?: unknown; semSkuItens?: unknown; repetidos?: unknown }>('/api/vitrine-b2b/anuncios', 240_000);
  const semSku = Array.isArray(r.semSkuItens)
    ? (r.semSkuItens as any[]).filter((x) => typeof x?.itemId === 'string').map((x) => ({ itemId: x.itemId as string, titulo: typeof x.titulo === 'string' ? x.titulo : '' }))
    : null;
  return { mapa: mapaDosItens(r.itens), anuncios: typeof r.anuncios === 'number' ? r.anuncios : null, semSku, repetidos: typeof r.repetidos === 'number' ? r.repetidos : null };
}

/** Mapa SKU (em maiusculas) -> anuncio. A primeira leitura no analytics pode levar mais de um minuto. */
export async function lerAnuncios(): Promise<Map<string, AnuncioDoSku>> {
  const r = await pedir<{ itens?: unknown[] }>('/api/vitrine-b2b/anuncios', 240_000);
  return mapaDosItens(r.itens);
}

function mapaDosItens(itens: unknown): Map<string, AnuncioDoSku> {
  const mapa = new Map<string, AnuncioDoSku>();
  for (const bruto of Array.isArray(itens) ? itens : []) {
    const a = bruto as Partial<AnuncioDoSku>;
    if (typeof a?.sku !== 'string' || typeof a?.itemId !== 'string') continue;
    mapa.set(a.sku.trim().toUpperCase(), {
      sku: a.sku.trim(),
      itemId: a.itemId,
      titulo: typeof a.titulo === 'string' ? a.titulo : '',
      categoria: typeof a.categoria === 'string' && a.categoria.trim() ? a.categoria.trim() : null,
      fotos: Array.isArray(a.fotos) ? a.fotos.filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u)) : [],
      variacao: typeof a.variacao === 'string' && a.variacao.trim() ? a.variacao.trim() : null,
      preco: typeof a.preco === 'number' && Number.isFinite(a.preco) && a.preco > 0 ? a.preco : null,
      embalagem: lerEmbalagem((bruto as any).embalagem),
    });
  }
  return mapa;
}

export async function lerDescricao(itemId: string): Promise<string | null> {
  const r = await pedir<{ descricao?: string | null }>(`/api/vitrine-b2b/descricao/${encodeURIComponent(itemId)}`, 30_000);
  return typeof r.descricao === 'string' && r.descricao.trim() ? r.descricao.trim() : null;
}
