import { config } from '../config';
import { logger } from '../logger';
import { ensureValidToken } from '../oauth/oauthClient';

export class TinyApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'TinyApiError';
    this.status = status;
    this.details = details;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Nunca deixa uma chamada de rede pendurada pra sempre. */
const REQUEST_TIMEOUT_MS = Number(process.env.TINY_TIMEOUT_MS || 60000);
/** Quantas vezes repete uma chamada que estourou o tempo ou caiu por erro de rede. */
const MAX_REDE_RETRIES = 3;
/** Teto pra qualquer espera de rate limit (preventiva ou apos 429) - nunca trava uma chamada por mais que isso de uma vez. */
const MAX_WAIT_MS = 15000;
const MAX_429_RETRIES = 3;

interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
}

function buildUrl(pathName: string, query?: RequestOptions['query']): string {
  const url = new URL(config.apiBaseUrl + pathName);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

// ---------------------------------------------------------------------------
// Fila global: serializa TODAS as chamadas a API do Tiny (de qualquer rota/endpoint do nosso
// servidor) com um intervalo minimo entre elas. Sem isso, varias partes do painel carregando ao
// mesmo tempo (pedidos pendentes + listas de preco + etiquetas + separacao) disparam rajadas
// simultaneas pro Tiny, que estouram o rate limit dele (429) e deixam o sistema lento/travado.
// ---------------------------------------------------------------------------
let queue: Promise<unknown> = Promise.resolve();
let lastCallAt = 0;

function withRateGate<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastCallAt + config.rateLimitDelayMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    return fn();
  });
  // mantem a fila andando mesmo se essa chamada falhar, sem propagar a rejeicao pra fila em si
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new TinyApiError(504, `Chamada a API do Tiny excedeu ${REQUEST_TIMEOUT_MS / 1000}s sem resposta`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Executa uma unica passagem pela API (com retentativa de 401 uma vez e de 429 ate MAX_429_RETRIES
 * vezes), ja rodando DENTRO do slot da fila global (nao reentra em withRateGate pra evitar deadlock). */
async function doRequest<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', pathName: string, options: RequestOptions): Promise<T> {
  let retried401 = false;
  let rateLimitRetries = 0;
  let redeRetries = 0;

  for (;;) {
    const token = await ensureValidToken();
    const url = buildUrl(pathName, options.query);

    let res: Response;
    try {
      res = await fetchWithTimeout(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch (err) {
      // Tempo esgotado ou queda de rede: so repete leitura (GET), que nao tem efeito no Tiny.
      if (method === 'GET' && redeRetries < MAX_REDE_RETRIES) {
        redeRetries++;
        const waitMs = 2000 * redeRetries;
        logger.warn(`[TINY] ${pathName}: ${(err as Error).message}. Tentando de novo em ${waitMs}ms (${redeRetries}/${MAX_REDE_RETRIES})...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }

    // Respeita rate limit informado pela API (preventivo, com teto pra nao travar demais)
    const remaining = res.headers.get('x-ratelimit-remaining');
    const resetSec = res.headers.get('x-ratelimit-reset');
    if (remaining !== null && Number(remaining) <= 1 && resetSec !== null) {
      const waitMs = Math.min((Number(resetSec) + 1) * 1000, MAX_WAIT_MS);
      logger.warn(`[TINY] Rate limit quase esgotado (remaining=${remaining}), aguardando ${waitMs}ms...`);
      await sleep(waitMs);
    }

    if (res.status === 401 && !retried401) {
      retried401 = true;
      logger.warn('[TINY] 401 recebido, tentando renovar token e repetir a chamada...');
      continue;
    }

    if (res.status === 429 && rateLimitRetries < MAX_429_RETRIES) {
      rateLimitRetries++;
      const retryAfter = res.headers.get('retry-after');
      const waitMs = Math.min(retryAfter ? Number(retryAfter) * 1000 : 3000 * rateLimitRetries, MAX_WAIT_MS);
      logger.warn(`[TINY] 429 (rate limit) recebido, aguardando ${waitMs}ms e tentando de novo (${rateLimitRetries}/${MAX_429_RETRIES})...`);
      await sleep(waitMs);
      continue;
    }

    // Tiny fora do ar por um instante (502/503/504): repete a leitura.
    if (method === 'GET' && res.status >= 502 && res.status <= 504 && redeRetries < MAX_REDE_RETRIES) {
      redeRetries++;
      const waitMs = 2000 * redeRetries;
      logger.warn(`[TINY] ${pathName}: HTTP ${res.status}. Tentando de novo em ${waitMs}ms (${redeRetries}/${MAX_REDE_RETRIES})...`);
      await sleep(waitMs);
      continue;
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const text = await res.text();
    let data: any;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = { mensagem: `Resposta do Tiny fora do formato esperado (HTTP ${res.status})` };
      if (res.ok) throw new TinyApiError(502, data.mensagem);
    }

    if (!res.ok) {
      const mensagem = data?.mensagem || `Erro HTTP ${res.status}`;
      throw new TinyApiError(res.status, mensagem, data?.detalhes);
    }

    return data as T;
  }
}

/**
 * Chamada generica contra a API v3 do Tiny (REST/JSON, Bearer OAuth2).
 * - Todas as chamadas passam por uma fila global com espacamento minimo entre elas (evita rajadas
 *   de varios endpoints do nosso painel ao mesmo tempo).
 * - Renova o access token automaticamente quando necessario (via ensureValidToken).
 * - Em 401, tenta renovar e repetir uma unica vez.
 * - Em 429 (rate limit), aguarda e tenta de novo, ate MAX_429_RETRIES vezes.
 * - Tem timeout de rede (REQUEST_TIMEOUT_MS) pra nunca ficar pendurada pra sempre.
 */
export async function tinyRequest<T = any>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  pathName: string,
  options: RequestOptions = {},
): Promise<T> {
  return withRateGate(() => doRequest<T>(method, pathName, options));
}

export async function delayForRateLimit(): Promise<void> {
  await sleep(config.rateLimitDelayMs);
}
