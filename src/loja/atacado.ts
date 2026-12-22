import { logger } from '../logger';
import { cnpjValido, consultarReceita, formatarCnpj, soDigitos } from '../core/cnpj';
import { lerRegras } from '../core/precos';
import { listarCadastros } from '../core/store';

/**
 * v43: ATACADO PARA CNPJ.
 * O preco de atacado e liberado na hora para CNPJ ativo na Receita. O desconto e a quantidade minima
 * ficam no painel (aba "Precos e descontos"). A equipe continua no controle pela aba Cadastros:
 * cadastro recusado nunca recebe atacado; aprovado recebe mesmo com a consulta fora do ar.
 */

export interface ResultadoAtacado {
  liberado: boolean;
  razaoSocial: string | null;
  mensagem: string;
}

const HORA = 60 * 60 * 1000;
const consultados = new Map<string, { ativo: boolean; razaoSocial: string | null; vence: number }>();

/** Ha algum departamento com desconto de atacado? Sem isso, nada muda no site. */
export function atacadoLigado(): boolean {
  return Object.keys(lerRegras().atacado.departamentos).length > 0;
}

/** O que ja se sabe do CNPJ sem consultar a Receita. null = precisa consultar. */
export function atacadoConhecido(documento: unknown, agora = Date.now()): ResultadoAtacado | null {
  const doc = soDigitos(String(documento ?? ''));
  if (doc.length !== 14 || !cnpjValido(doc)) return { liberado: false, razaoSocial: null, mensagem: 'CNPJ inválido. Confira os números.' };
  // O cadastro mais recente vem primeiro na lista.
  const cadastro = listarCadastros().find((c) => c.cnpj === formatarCnpj(doc) && c.situacao !== 'pendente');
  if (cadastro?.situacao === 'recusado') {
    return { liberado: false, razaoSocial: cadastro.razaoSocial, mensagem: 'O preço de atacado não está liberado para este CNPJ. Fale com o nosso atendimento.' };
  }
  if (cadastro?.situacao === 'aprovado') return { liberado: true, razaoSocial: cadastro.razaoSocial, mensagem: 'Preço de atacado liberado.' };
  const c = consultados.get(doc);
  if (!c || c.vence < agora) return null;
  return c.ativo
    ? { liberado: true, razaoSocial: c.razaoSocial, mensagem: 'Empresa ativa na Receita Federal. Preço de atacado liberado.' }
    : { liberado: false, razaoSocial: c.razaoSocial, mensagem: 'Este CNPJ não aparece como ativo na Receita Federal. O pedido segue com o preço de varejo.' };
}

export async function verificarAtacado(documento: unknown, consultar = consultarReceita): Promise<ResultadoAtacado> {
  const conhecido = atacadoConhecido(documento);
  if (conhecido) return conhecido;
  const doc = soDigitos(String(documento));
  try {
    const r = await consultar(doc);
    const ativo = /^ativa$/i.test(r?.situacao ?? '');
    if (consultados.size > 5000) consultados.clear();
    consultados.set(doc, { ativo, razaoSocial: r?.razaoSocial || null, vence: Date.now() + (ativo ? 24 * HORA : HORA) });
    return atacadoConhecido(doc)!;
  } catch (err) {
    logger.warn('[ATACADO] Receita indisponivel:', (err as Error).message);
    return { liberado: false, razaoSocial: null, mensagem: 'A consulta à Receita Federal está fora do ar e não conseguimos liberar o atacado agora. Tente de novo em alguns minutos ou fale com o nosso atendimento.' };
  }
}

export function _zerarConsultas(): void {
  consultados.clear();
}
