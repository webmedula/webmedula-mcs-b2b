import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';

export interface StoredToken {
  accessToken: string;
  refreshToken: string;
  /** epoch ms em que o access token expira */
  accessExpiresAt: number;
  /** epoch ms estimado em que o refresh token expira (se a API informar) */
  refreshExpiresAt?: number;
  obtainedAt: number;
}

let cached: StoredToken | null = null;

function ensureDir(): void {
  const dir = path.dirname(config.tokenStorePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function loadToken(): StoredToken | null {
  if (cached) return cached;
  try {
    if (!fs.existsSync(config.tokenStorePath)) return null;
    const raw = fs.readFileSync(config.tokenStorePath, 'utf-8');
    cached = JSON.parse(raw) as StoredToken;
    return cached;
  } catch {
    return null;
  }
}

export function saveToken(token: StoredToken): void {
  ensureDir();
  cached = token;
  fs.writeFileSync(config.tokenStorePath, JSON.stringify(token, null, 2), 'utf-8');
}

export function clearToken(): void {
  cached = null;
  try {
    if (fs.existsSync(config.tokenStorePath)) fs.unlinkSync(config.tokenStorePath);
  } catch {
    // ignore
  }
}
