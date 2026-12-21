import crypto from 'node:crypto';
import { config } from '../config';
import { avisarEquipe } from '../loja/aviso';
import { gravarJson, lerJson } from './jsonFile';

/**
 * v42: CONTATOS DO CHAT.
 *
 * Depois da primeira resposta da IA, o chat oferece um cartao opcional (nome, WhatsApp e e-mail).
 * Pessoa fisica vira um contato aqui (aba "Contatos do chat" do painel), com as ultimas mensagens da
 * conversa. Empresa (com CNPJ) nao passa por aqui: entra como cadastro pendente, igual ao /cadastro.
 */

export type SituacaoContato = 'novo' | 'contatado' | 'descartado';

export interface ContatoChat {
  id: string;
  criadoEm: string;
  atualizadoEm: string;
  nome: string;
  email: string;
  telefone: string;
  pagina: string;
  conversa: { de: 'cliente' | 'ia'; texto: string }[];
  situacao: SituacaoContato;
}

export class ErroContato extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

/** Contatos parados ha mais que isto sao apagados sozinhos (o mesmo prazo da politica de privacidade). */
export const DIAS_GUARDA_CONTATO = 365;

const limpa = (v: unknown, max = 200) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const digitos = (v: string) => v.replace(/\D/g, '');

function ler(): ContatoChat[] {
  const lista = lerJson<ContatoChat[]>(config.contatosChatPath, []);
  const limite = Date.now() - DIAS_GUARDA_CONTATO * 86400_000;
  const vivos = lista.filter((c) => new Date(c.atualizadoEm).getTime() >= limite);
  if (vivos.length !== lista.length) gravarJson(config.contatosChatPath, vivos);
  return vivos;
}

export function listarContatosChat(): ContatoChat[] {
  return ler();
}

export function validarContato(e: { nome: unknown; email: unknown; telefone: unknown }) {
  const nome = limpa(e.nome, 120);
  const email = limpa(e.email, 160).toLowerCase();
  const telefone = limpa(e.telefone, 40);
  if (nome.length < 2) throw new ErroContato('Informe o seu nome.');
  if (digitos(telefone).length < 10 || digitos(telefone).length > 13) throw new ErroContato('Informe um WhatsApp com DDD.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroContato('E-mail inválido.');
  return { nome, email, telefone };
}

export function registrarContatoChat(e: {
  nome: unknown;
  email: unknown;
  telefone: unknown;
  pagina?: unknown;
  conversa?: unknown;
}): ContatoChat {
  const { nome, email, telefone } = validarContato(e);
  const conversa = (Array.isArray(e.conversa) ? e.conversa : [])
    .slice(-12)
    .map((m: any) => ({ de: m?.de === 'ia' ? ('ia' as const) : ('cliente' as const), texto: limpa(m?.texto, 800) }))
    .filter((m) => m.texto);
  const agora = new Date().toISOString();
  const lista = ler();
  // A mesma pessoa voltando (mesmo WhatsApp ou e-mail) atualiza o contato que ja existe.
  const atual = lista.find((c) => digitos(c.telefone) === digitos(telefone) || c.email === email);
  let contato: ContatoChat;
  if (atual) {
    Object.assign(atual, { nome, email, telefone, atualizadoEm: agora, pagina: limpa(e.pagina, 200) || atual.pagina });
    if (conversa.length) atual.conversa = conversa;
    if (atual.situacao === 'descartado') atual.situacao = 'novo';
    contato = atual;
  } else {
    contato = {
      id: crypto.randomUUID(),
      criadoEm: agora,
      atualizadoEm: agora,
      nome,
      email,
      telefone,
      pagina: limpa(e.pagina, 200),
      conversa,
      situacao: 'novo',
    };
    lista.unshift(contato);
  }
  gravarJson(config.contatosChatPath, lista.slice(0, 5000));
  const pergunta = conversa.filter((m) => m.de === 'cliente').slice(-1)[0]?.texto;
  avisarEquipe(
    `Novo contato pelo chat do site\n${nome} · ${telefone}\n${email}${pergunta ? `\nPerguntou: ${pergunta.slice(0, 200)}` : ''}\n${config.publicUrl}/painel#contatos`,
  ).catch(() => undefined);
  return contato;
}

export function marcarContatoChat(id: string, situacao: SituacaoContato): void {
  const lista = ler();
  const c = lista.find((x) => x.id === id);
  if (!c) throw new ErroContato('Contato não encontrado.', 404);
  c.situacao = situacao;
  gravarJson(config.contatosChatPath, lista);
}

export function apagarContatoChat(id: string): void {
  const lista = ler();
  const resto = lista.filter((x) => x.id !== id);
  if (resto.length === lista.length) throw new ErroContato('Contato não encontrado.', 404);
  gravarJson(config.contatosChatPath, resto);
}
