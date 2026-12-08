import crypto from 'node:crypto';
import { config } from '../config';
import { logger } from '../logger';
import { cnpjValido, consultarReceita, cpfValido, formatarCnpj, formatarCpf, soDigitos } from './cnpj';
import { listarCadastros, salvarCadastros } from './store';
import type { Cadastro } from './tipos';

export const TIPOS_CLIENTE = ['Loja / revenda', 'Distribuidor / atacadista', 'Autopeças / oficina', 'Pet shop / agropecuária', 'Transportadora / frotista', 'Indústria', 'Outro'];

export const TIPO_PESSOA_FISICA = 'Pessoa física';

export class ErroCadastro extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

function limpa(v: unknown, max = 200): string {
  return String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

export interface EntradaCadastro {
  cnpj: string;
  contatoNome: string;
  email: string;
  telefone: string;
  tipoCliente: string;
  mensagem?: string;
}

export async function criarCadastro(e: EntradaCadastro, consultar = consultarReceita): Promise<Cadastro> {
  // Pessoa fisica entra com CPF (11 digitos); empresa, com CNPJ (14).
  const pf = soDigitos(e.cnpj).length === 11;
  if (pf && !cpfValido(e.cnpj)) throw new ErroCadastro('CPF inválido. Confira os números.');
  if (!pf && !cnpjValido(e.cnpj)) throw new ErroCadastro('CPF ou CNPJ inválido. Confira os números.');
  const cnpj = pf ? formatarCpf(e.cnpj) : formatarCnpj(e.cnpj);
  const doc = pf ? 'CPF' : 'CNPJ';
  const contatoNome = limpa(e.contatoNome, 120);
  const email = limpa(e.email, 160).toLowerCase();
  const telefone = limpa(e.telefone, 40);
  const tipoCliente = pf ? TIPO_PESSOA_FISICA : TIPOS_CLIENTE.includes(e.tipoCliente) ? e.tipoCliente : 'Outro';
  if (contatoNome.length < 2) throw new ErroCadastro('Informe o nome de quem vai comprar.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroCadastro('E-mail inválido.');
  if (telefone.replace(/\D/g, '').length < 10) throw new ErroCadastro('Informe um telefone ou WhatsApp com DDD.');

  const existentes = listarCadastros();
  const repetido = existentes.find((c) => c.cnpj === cnpj && c.situacao !== 'recusado');
  if (repetido) {
    throw new ErroCadastro(
      repetido.situacao === 'aprovado'
        ? `Este ${doc} já tem cadastro aprovado. Fale com o nosso atendimento.`
        : `Já recebemos um cadastro deste ${doc}. Ele está em análise.`,
      409,
    );
  }

  let receita: Awaited<ReturnType<typeof consultar>> | undefined;
  try {
    if (!pf) receita = await consultar(cnpj);
  } catch (err) {
    logger.warn('[CADASTRO] Receita indisponivel, segue sem os dados:', (err as Error).message);
  }
  // A Receita respondeu que o CNPJ nao existe (erro de servico cai no catch e segue sem dados).
  if (receita === null) throw new ErroCadastro('Não encontramos este CNPJ na Receita Federal. Confira os números.');

  const novo: Cadastro = {
    id: crypto.randomUUID(),
    criadoEm: new Date().toISOString(),
    situacao: 'pendente',
    tipoPessoa: pf ? 'PF' : 'PJ',
    cnpj,
    razaoSocial: pf ? contatoNome : receita?.razaoSocial || limpa((e as any).razaoSocial, 160) || '(não consultado)',
    nomeFantasia: receita?.nomeFantasia ?? null,
    situacaoReceita: receita?.situacao ?? null,
    cnae: receita?.cnae ?? null,
    endereco: receita?.endereco ?? null,
    cidade: receita?.cidade ?? null,
    uf: receita?.uf ?? null,
    contatoNome,
    email,
    telefone,
    tipoCliente,
    mensagem: limpa(e.mensagem, 1000) || null,
  };
  salvarCadastros([novo, ...existentes]);
  avisarTelegram(novo).catch(() => undefined);
  return novo;
}

export function decidirCadastro(id: string, situacao: 'aprovado' | 'recusado' | 'pendente', observacao?: string): Cadastro {
  const lista = listarCadastros();
  const c = lista.find((x) => x.id === id);
  if (!c) throw new ErroCadastro('Cadastro não encontrado.', 404);
  c.situacao = situacao;
  c.decididoEm = new Date().toISOString();
  if (observacao !== undefined) c.observacaoInterna = limpa(observacao, 1000);
  salvarCadastros(lista);
  return c;
}

async function avisarTelegram(c: Cadastro): Promise<void> {
  if (!config.telegramBotToken || !config.telegramChatId) return;
  const texto =
    `Novo cadastro no site\n${c.razaoSocial}\n${c.tipoPessoa === 'PF' ? 'CPF' : 'CNPJ'} ${c.cnpj}${c.cidade ? ` · ${c.cidade}/${c.uf ?? ''}` : ''}\n` +
    `${c.tipoCliente}\nContato: ${c.contatoNome} · ${c.telefone}\n${config.publicUrl}/painel#cadastros`;
  await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: config.telegramChatId, text: texto }),
    signal: AbortSignal.timeout(10000),
  });
}
