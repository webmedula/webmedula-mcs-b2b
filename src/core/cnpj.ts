/** Utilitarios de CNPJ: validacao dos digitos e consulta publica na Receita (via BrasilAPI). */

export function soDigitos(s: string): string {
  return (s || '').replace(/\D/g, '');
}

export function cnpjValido(entrada: string): boolean {
  const c = soDigitos(entrada);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (base: string, pesos: number[]) => {
    const soma = base.split('').reduce((a, d, i) => a + Number(d) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(c.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(c.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return c.endsWith(`${d1}${d2}`);
}

export function cpfValido(entrada: string): boolean {
  const c = soDigitos(entrada);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const calc = (n: number) => {
    const soma = c.slice(0, n).split('').reduce((a, d, i) => a + Number(d) * (n + 1 - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
}

export function formatarCpf(entrada: string): string {
  const c = soDigitos(entrada).padStart(11, '0');
  return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
}

export function formatarCnpj(entrada: string): string {
  const c = soDigitos(entrada).padStart(14, '0');
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
}

export interface DadosReceita {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  situacao: string | null;
  cnae: string | null;
  endereco: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
}

export function normalizarReceita(d: any): DadosReceita {
  const t = (v: unknown) => (v == null || String(v).trim() === '' ? null : String(v).trim());
  const endereco = [t(d.descricao_tipo_de_logradouro), t(d.logradouro)].filter(Boolean).join(' ');
  return {
    cnpj: formatarCnpj(String(d.cnpj ?? '')),
    razaoSocial: t(d.razao_social) ?? '',
    nomeFantasia: t(d.nome_fantasia),
    situacao: t(d.descricao_situacao_cadastral),
    cnae: t(d.cnae_fiscal_descricao),
    endereco: endereco ? [endereco, t(d.numero), t(d.complemento), t(d.bairro)].filter(Boolean).join(', ') : null,
    cidade: t(d.municipio),
    uf: t(d.uf),
    cep: t(d.cep),
  };
}

/** Consulta a Receita. Devolve null quando o CNPJ nao existe; lanca erro quando o servico falha. */
export async function consultarReceita(cnpj: string): Promise<DadosReceita | null> {
  const c = soDigitos(cnpj);
  const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${c}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'portal-b2b' },
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Consulta do CNPJ indisponivel (HTTP ${res.status}).`);
  return normalizarReceita(await res.json());
}
