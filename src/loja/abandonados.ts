import crypto from 'node:crypto';
import { config } from '../config';
import { listarAbandonados, listarPedidos, salvarAbandonados, salvarPedidos } from '../core/store';
import { atacadoConhecido, atacadoLigado } from './atacado';
import { montarCarrinho } from './carrinho';
import { ErroLoja, type CarrinhoAbandonado, type Pedido } from './tipos';

/**
 * v22: carrinhos abandonados. Quem comeca a preencher o fechamento da compra e desiste deixa o contato
 * e o carrinho guardados para a equipe chamar. Junto entram os pedidos que pararam no pagamento.
 * Quem so poe produto no carrinho nao deixa contato: nao ha o que guardar.
 * LGPD: o cliente e avisado na tela, e o rascunho de quem nao comprou e apagado sozinho depois do prazo.
 */

const MAX_RASCUNHOS = 2000;
const dia = 24 * 60 * 60 * 1000;
const soDigitos = (s: string) => s.replace(/\D/g, '');
const limpa = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Tira os rascunhos vencidos (prazo de guarda). Funcao pura. */
export function semVencidos(lista: CarrinhoAbandonado[], agora = Date.now()): CarrinhoAbandonado[] {
  const limite = agora - config.abandonoDias * dia;
  return lista.filter((r) => Date.parse(r.atualizadoEm) >= limite);
}

/**
 * Guarda (ou atualiza) o rascunho do fechamento. So guarda com telefone ou e-mail valido e carrinho com
 * produto: preco e nome saem sempre do catalogo, nunca do navegador. Devolve o id, ou null se nao guardou.
 */
export function registrarRascunho(b: any, agora = Date.now()): string | null {
  const telefone = limpa(b?.telefone, 40);
  const email = limpa(b?.email, 160).toLowerCase();
  const temTelefone = soDigitos(telefone).length >= 10;
  const temEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!temTelefone && !temEmail) return null;
  const carrinho = montarCarrinho(b?.itens, !!b?.documento && atacadoLigado() && !!atacadoConhecido(b.documento)?.liberado);
  if (!carrinho.linhas.length) return null;

  const lista = semVencidos(listarAbandonados(), agora);
  const pedido = /^[a-f0-9]{24}$/.test(String(b?.id ?? '')) ? String(b.id) : '';
  const tel = soDigitos(telefone);
  // Mesma pessoa voltando (mesmo navegador, telefone ou e-mail): atualiza o que ja existe.
  const atual = lista.find((r) => (pedido && r.id === pedido) || (temTelefone && soDigitos(r.telefone) === tel) || (temEmail && r.email === email));
  const agoraIso = new Date(agora).toISOString();
  const dados = {
    atualizadoEm: agoraIso,
    nome: limpa(b?.nome, 120),
    telefone: temTelefone ? telefone : '',
    email: temEmail ? email : '',
    cep: soDigitos(String(b?.cep ?? '')).length === 8 ? soDigitos(String(b.cep)) : null,
    itens: carrinho.linhas.map((l) => ({ codigo: l.codigo, nome: l.nome, quantidade: l.quantidade, precoUnitario: l.precoUnitario })),
    subtotal: carrinho.subtotal,
  };
  if (atual) {
    Object.assign(atual, dados, { nome: dados.nome || atual.nome, telefone: dados.telefone || atual.telefone, email: dados.email || atual.email });
    // Voltou a mexer depois de descartado/contatado: continua com a marca que a equipe deu.
    salvarAbandonados(lista);
    return atual.id;
  }
  const novo: CarrinhoAbandonado = { id: crypto.randomBytes(12).toString('hex'), criadoEm: agoraIso, situacao: 'aberto', ...dados };
  salvarAbandonados([novo, ...lista].slice(0, MAX_RASCUNHOS));
  return novo.id;
}

/** A compra virou pedido: o rascunho sai (o pedido passa a contar a historia). */
export function fecharRascunho(id: unknown, cliente?: { telefone: string; email: string }): void {
  const lista = listarAbandonados();
  const tel = cliente ? soDigitos(cliente.telefone) : '';
  const resto = lista.filter((r) => r.id !== id && !(tel && soDigitos(r.telefone) === tel) && !(cliente?.email && r.email === cliente.email));
  if (resto.length !== lista.length) salvarAbandonados(resto);
}

export interface LinhaAbandono {
  /** "R:<id>" (parou no preenchimento) ou "P:<numero>" (parou no pagamento). */
  id: string;
  parou: 'preenchimento' | 'pagamento';
  quando: string;
  situacao: 'aberto' | 'contatado' | 'descartado';
  nome: string;
  telefone: string;
  email: string;
  itens: Array<{ codigo: string; nome: string; quantidade: number }>;
  valor: number;
  /** Link para o cliente terminar: o pedido (pagamento) ou o carrinho. */
  link: string;
}

/**
 * O que a equipe ve: rascunhos e pedidos sem pagamento parados ha mais de ABANDONO_MINUTOS,
 * dentro do prazo de guarda, do mais novo para o mais antigo. Funcao pura.
 */
export function montarLista(rascunhos: CarrinhoAbandonado[], pedidos: Pedido[], agora = Date.now()): LinhaAbandono[] {
  const parado = agora - config.abandonoMinutos * 60 * 1000;
  const limite = agora - config.abandonoDias * dia;
  const out: LinhaAbandono[] = [];
  for (const r of rascunhos) {
    const t = Date.parse(r.atualizadoEm);
    if (!(t <= parado && t >= limite)) continue;
    out.push({
      id: `R:${r.id}`, parou: 'preenchimento', quando: r.atualizadoEm, situacao: r.situacao, nome: r.nome, telefone: r.telefone, email: r.email,
      itens: r.itens.map(({ codigo, nome, quantidade }) => ({ codigo, nome, quantidade })), valor: r.subtotal, link: `${config.publicUrl}/carrinho`,
    });
  }
  for (const p of pedidos) {
    const t = Date.parse(p.criadoEm);
    if (p.situacao !== 'aguardando_pagamento' || !(t <= parado && t >= limite)) continue;
    out.push({
      id: `P:${p.numero}`, parou: 'pagamento', quando: p.criadoEm, situacao: p.recuperacao ?? 'aberto', nome: p.cliente.nome, telefone: p.cliente.telefone, email: p.cliente.email,
      itens: p.itens.map(({ codigo, nome, quantidade }) => ({ codigo, nome, quantidade })), valor: p.total, link: `${config.publicUrl}/pedido/${p.numero}?chave=${p.chave}`,
    });
  }
  return out.sort((a, b) => b.quando.localeCompare(a.quando));
}

export function listaDeAbandonados(): LinhaAbandono[] {
  const todos = listarAbandonados();
  const validos = semVencidos(todos);
  if (validos.length !== todos.length) salvarAbandonados(validos);
  return montarLista(validos, listarPedidos());
}

export function marcarAbandonado(id: string, situacao: 'aberto' | 'contatado' | 'descartado'): void {
  if (id.startsWith('P:')) {
    const lista = listarPedidos();
    const p = lista.find((x) => x.numero === id.slice(2));
    if (!p) throw new ErroLoja('Pedido não encontrado.', 404);
    p.recuperacao = situacao;
    salvarPedidos(lista);
    return;
  }
  const lista = listarAbandonados();
  const r = lista.find((x) => x.id === id.slice(2));
  if (!r) throw new ErroLoja('Carrinho não encontrado.', 404);
  r.situacao = situacao;
  salvarAbandonados(lista);
}

/** Apaga de vez um rascunho (pedido do cliente para apagar os dados, por exemplo). */
export function apagarAbandonado(id: string): void {
  if (!id.startsWith('R:')) throw new ErroLoja('Só o carrinho sem pedido pode ser apagado aqui. O pedido se cancela na aba Pedidos.');
  salvarAbandonados(listarAbandonados().filter((x) => x.id !== id.slice(2)));
}
