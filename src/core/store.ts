import { config } from '../config';
import { gravarJson, lerJson } from './jsonFile';
import type { Cadastro, ConteudoProduto, ProdutoSync } from './tipos';
import type { CarrinhoAbandonado, Encomenda, Pedido } from '../loja/tipos';

/**
 * Dados do portal em arquivos JSON dentro de data/ (precisa de volume no deploy, como os outros
 * sistemas da MCS). Mantidos em memoria e gravados a cada mudanca. Suficiente para alguns
 * milhares de produtos; se crescer muito, troca-se por SQLite sem mudar as rotas.
 */

export interface EstadoSync {
  ultimoCatalogo: string | null;
  ultimoEstoque: string | null;
  rodando: string | null;
  ultimoErro: string | null;
  lidosNoTiny: number;
  detalhesLidos: number;
  imagensBaixadas: number;
  /** Ativos do Tiny deixados de fora pelas regras de tipo e nome na ultima sincronizacao. */
  ignorados: number;
  /** Regras em vigor quando `foraIds` foi montado; se mudarem, a memoria e descartada. */
  foraRegra: string;
  /** Produtos ja conferidos como fora das regras (id -> data de alteracao), para nao reler o detalhe a cada rodada. */
  foraIds: Record<string, string>;
  /** Etapa atual da sincronizacao do catalogo ('anuncios' enquanto le o Mercado Livre). */
  fase?: string | null;
  anunciosCasados?: number;
  /** Ativos do Tiny deixados de fora por nao terem anuncio (B2B_SO_COM_ANUNCIO). */
  semAnuncio?: number;
  /** Ativos do Tiny deixados de fora por nao estarem na categoria do site (B2B_CATEGORIA_SITE). */
  foraCategoria?: number;
  /** Quando a memoria de quem esta fora da categoria foi montada do zero (refeita uma vez por dia). */
  foraCategoriaEm?: string | null;
  anunciosErro?: string | null;
  /** v34: quantas variacoes (cor, medida) dos produtos com variacoes foram lidas na ultima sincronizacao. */
  variacoesLidas?: number;
}

const estadoPadrao: EstadoSync = {
  ultimoCatalogo: null,
  ultimoEstoque: null,
  rodando: null,
  ultimoErro: null,
  lidosNoTiny: 0,
  detalhesLidos: 0,
  imagensBaixadas: 0,
  ignorados: 0,
  foraRegra: '',
  foraIds: {},
};

let produtos: Record<string, ProdutoSync> | null = null; // chave: id do Tiny
let conteudo: Record<string, ConteudoProduto> | null = null; // chave: codigo (SKU)
let cadastros: Cadastro[] | null = null;
let estado: EstadoSync | null = null;
let pedidos: Pedido[] | null = null;
let encomendas: Encomenda[] | null = null;
let abandonados: CarrinhoAbandonado[] | null = null;

/** v25: linha da lista completa do Tiny, guardada para a tela "Escolher produtos" do painel. */
export interface ItemListaTiny {
  id: string;
  codigo: string;
  descricao: string;
  tipo: string;
  situacao: string;
  /** v34: variacao de um produto com variacoes (id do pai). */
  paiId?: string | null;
}

/**
 * v25: escolha feita no painel para um produto do Tiny (chave: id do Tiny).
 * entra=true poe no site mesmo fora das regras; entra=false tira do site mesmo dentro delas.
 */
export interface Escolha {
  entra: boolean;
  departamento: string;
  em: string;
}
let listaTiny: ItemListaTiny[] | null = null;
let escolhas: Record<string, Escolha> | null = null;

export function todosProdutos(): ProdutoSync[] {
  if (!produtos) produtos = lerJson(config.produtosPath, {});
  return Object.values(produtos);
}

export function produtoPorCodigo(codigo: string): ProdutoSync | undefined {
  const alvo = codigo.trim().toUpperCase();
  return todosProdutos().find((p) => p.codigo.toUpperCase() === alvo);
}

export function salvarProdutos(lista: ProdutoSync[]): void {
  produtos = Object.fromEntries(lista.map((p) => [p.id, p]));
  gravarJson(config.produtosPath, produtos);
}

export function atualizarProduto(p: ProdutoSync): void {
  todosProdutos();
  produtos![p.id] = p;
  gravarJson(config.produtosPath, produtos);
}

export function todoConteudo(): Record<string, ConteudoProduto> {
  if (!conteudo) conteudo = lerJson(config.conteudoPath, {});
  return conteudo;
}

export function conteudoDe(codigo: string): ConteudoProduto | undefined {
  return todoConteudo()[codigo.toUpperCase()];
}

export function salvarConteudo(codigo: string, dados: ConteudoProduto): ConteudoProduto {
  const c = todoConteudo();
  const chave = codigo.toUpperCase();
  c[chave] = { ...c[chave], ...dados };
  gravarJson(config.conteudoPath, c);
  return c[chave];
}

export function listarCadastros(): Cadastro[] {
  if (!cadastros) cadastros = lerJson(config.cadastrosPath, []);
  return cadastros;
}

export function salvarCadastros(lista: Cadastro[]): void {
  cadastros = lista;
  gravarJson(config.cadastrosPath, lista);
}

/** Pedidos feitos no site, do mais novo para o mais antigo. */
export function listarPedidos(): Pedido[] {
  if (!pedidos) pedidos = lerJson(config.pedidosPath, []);
  return pedidos;
}

export function salvarPedidos(lista: Pedido[]): void {
  pedidos = lista;
  gravarJson(config.pedidosPath, lista);
}

export function listarEncomendas(): Encomenda[] {
  if (!encomendas) encomendas = lerJson(config.encomendasPath, []);
  return encomendas;
}

export function salvarEncomendas(lista: Encomenda[]): void {
  encomendas = lista;
  gravarJson(config.encomendasPath, lista);
}

/** Fechamentos de compra nao concluidos, do mais novo para o mais antigo. */
export function listarAbandonados(): CarrinhoAbandonado[] {
  if (!abandonados) abandonados = lerJson(config.abandonadosPath, []);
  return abandonados;
}

export function salvarAbandonados(lista: CarrinhoAbandonado[]): void {
  abandonados = lista;
  gravarJson(config.abandonadosPath, lista);
}

export function lerListaTiny(): ItemListaTiny[] {
  if (!listaTiny) listaTiny = lerJson(config.listaTinyPath, []);
  return listaTiny;
}

export function salvarListaTiny(lista: ItemListaTiny[]): void {
  listaTiny = lista;
  gravarJson(config.listaTinyPath, lista);
}

export function lerEscolhas(): Record<string, Escolha> {
  if (!escolhas) escolhas = lerJson(config.escolhasPath, {});
  return escolhas;
}

export function salvarEscolhas(mapa: Record<string, Escolha>): void {
  escolhas = mapa;
  gravarJson(config.escolhasPath, mapa);
}

export function lerEstado(): EstadoSync {
  if (!estado) estado = { ...estadoPadrao, ...lerJson(config.syncStatePath, {}) };
  return estado;
}

export function salvarEstado(parcial: Partial<EstadoSync>): EstadoSync {
  estado = { ...lerEstado(), ...parcial };
  gravarJson(config.syncStatePath, estado);
  return estado;
}

/** Para testes: esquece o que esta em memoria. */
export function _resetarMemoria(): void {
  produtos = null;
  conteudo = null;
  cadastros = null;
  estado = null;
  pedidos = null;
  encomendas = null;
  abandonados = null;
  listaTiny = null;
  escolhas = null;
}
