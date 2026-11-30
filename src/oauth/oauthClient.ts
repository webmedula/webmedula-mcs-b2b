import crypto from 'node:crypto';
import { config } from '../config';
import { logger } from '../logger';
import { clearToken, loadToken, saveToken, StoredToken } from './tokenStore';

export class NotAuthenticatedError extends Error {
  constructor() {
    super('Aplicativo ainda nao autenticado no Tiny. Acesse /oauth/login para conectar.');
    this.name = 'NotAuthenticatedError';
  }
}

// Estados pendentes de autorizacao (protege o callback contra CSRF). Em memoria: ok para um unico servidor.
const pendingStates = new Set<string>();

export function buildAuthorizationUrl(): string {
  const state = crypto.randomBytes(16).toString('hex');
  pendingStates.add(state);
  // Limpa o state depois de 10 minutos se ninguem completar o login
  setTimeout(() => pendingStates.delete(state), 10 * 60 * 1000).unref();

  const url = new URL(config.authUrl);
  url.searchParams.set('client_id', config.tinyClientId);
  url.searchParams.set('redirect_uri', config.tinyRedirectUri);
  url.searchParams.set('scope', 'openid');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  return url.toString();
}

export function isValidState(state: string | undefined): boolean {
  if (!state) return false;
  const ok = pendingStates.has(state);
  if (ok) pendingStates.delete(state);
  return ok;
}

function persistFromTokenResponse(data: any): StoredToken {
  const now = Date.now();
  const expiresInSec = Number(data.expires_in ?? 4 * 60 * 60);
  const refreshExpiresInSec = data.refresh_expires_in ? Number(data.refresh_expires_in) : undefined;

  const token: StoredToken = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    accessExpiresAt: now + expiresInSec * 1000,
    refreshExpiresAt: refreshExpiresInSec ? now + refreshExpiresInSec * 1000 : undefined,
    obtainedAt: now,
  };
  saveToken(token);
  return token;
}

export async function exchangeCodeForToken(code: string): Promise<StoredToken> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.tinyClientId,
    client_secret: config.tinyClientSecret,
    redirect_uri: config.tinyRedirectUri,
    code,
  });

  const res = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Falha ao trocar codigo por token: ${res.status} ${JSON.stringify(data)}`);
  }
  logger.info('OAuth2: novo token obtido via authorization_code');
  return persistFromTokenResponse(data);
}

async function doRefresh(): Promise<StoredToken> {
  const current = loadToken();
  if (!current) throw new NotAuthenticatedError();

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: config.tinyClientId,
    client_secret: config.tinyClientSecret,
    refresh_token: current.refreshToken,
  });

  const res = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    logger.error('OAuth2: falha ao renovar token (refresh token pode ter expirado):', res.status, data);
    clearToken();
    throw new NotAuthenticatedError();
  }
  logger.info('OAuth2: token renovado com sucesso');
  return persistFromTokenResponse(data);
}

let refreshPromise: Promise<StoredToken> | null = null;

/**
 * Renova o access token. Se ja houver uma renovacao em andamento (chamadas concorrentes de
 * varios endpoints do painel ao mesmo tempo), reaproveita a MESMA promise em vez de disparar
 * duas trocas de refresh_token simultaneas -- o Tiny invalida o refresh_token anterior a cada
 * troca, entao duas chamadas ao mesmo tempo fariam uma delas falhar e derrubar a sessao inteira
 * (clearToken) sem necessidade. Foi uma das causas do sistema "travar" apos varias telas do
 * painel carregarem junto e precisarem renovar o token ao mesmo tempo.
 */
export function refreshAccessToken(): Promise<StoredToken> {
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** Garante um access token valido, renovando com antecedencia se necessario. */
export async function ensureValidToken(): Promise<string> {
  const current = loadToken();
  if (!current) throw new NotAuthenticatedError();

  const marginMs = 60 * 1000; // renova 1 minuto antes de expirar
  if (Date.now() >= current.accessExpiresAt - marginMs) {
    const renewed = await refreshAccessToken();
    return renewed.accessToken;
  }
  return current.accessToken;
}

export function getAuthStatus(): {
  authenticated: boolean;
  accessExpiresAt?: number;
  refreshExpiresAt?: number;
} {
  const current = loadToken();
  if (!current) return { authenticated: false };
  return {
    authenticated: true,
    accessExpiresAt: current.accessExpiresAt,
    refreshExpiresAt: current.refreshExpiresAt,
  };
}

/**
 * Mantem a sessao viva renovando o token periodicamente, mesmo sem chamadas de API.
 * Evita que o refresh token (validade curta, ~1 dia) expire por inatividade.
 */
export function startKeepAlive(intervalMs = 3 * 60 * 60 * 1000): void {
  setInterval(async () => {
    try {
      if (!loadToken()) return; // ainda nao autenticado, nada a renovar
      await refreshAccessToken();
    } catch (err) {
      logger.warn('OAuth2 keep-alive: nao foi possivel renovar token automaticamente:', (err as Error).message);
    }
  }, intervalMs).unref();
}
