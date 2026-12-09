import { config } from '../config';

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

/** Mapa SKU (em maiusculas) -> anuncio. A primeira leitura no analytics pode levar mais de um minuto. */
export async function lerAnuncios(): Promise<Map<string, AnuncioDoSku>> {
  const r = await pedir<{ itens?: unknown[] }>('/api/vitrine-b2b/anuncios', 240_000);
  const mapa = new Map<string, AnuncioDoSku>();
  for (const bruto of Array.isArray(r.itens) ? r.itens : []) {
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
    });
  }
  return mapa;
}

export async function lerDescricao(itemId: string): Promise<string | null> {
  const r = await pedir<{ descricao?: string | null }>(`/api/vitrine-b2b/descricao/${encodeURIComponent(itemId)}`, 30_000);
  return typeof r.descricao === 'string' && r.descricao.trim() ? r.descricao.trim() : null;
}
