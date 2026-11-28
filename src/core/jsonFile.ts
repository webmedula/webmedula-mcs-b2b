import fs from 'node:fs';
import path from 'node:path';

/** Le um JSON do disco; devolve `padrao` se nao existir ou estiver corrompido. */
export function lerJson<T>(arquivo: string, padrao: T): T {
  try {
    if (!fs.existsSync(arquivo)) return padrao;
    return JSON.parse(fs.readFileSync(arquivo, 'utf-8')) as T;
  } catch {
    return padrao;
  }
}

/** Grava de forma atomica (arquivo temporario + rename) para nao corromper se o processo cair no meio. */
export function gravarJson(arquivo: string, dados: unknown): void {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const tmp = `${arquivo}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 2), 'utf-8');
  fs.renameSync(tmp, arquivo);
}
