/** Tipos da loja: carrinho, frete, pedido e pedido de encomenda. */

export interface ItemPedido {
  codigo: string;
  /** Id do produto no Tiny (usado para lancar o pedido). */
  idTiny: string;
  nome: string;
  quantidade: number;
  precoUnitario: number;
}

export interface OpcaoFrete {
  /** Id do servico no Melhor Envio. */
  id: string;
  nome: string;
  empresa: string;
  preco: number;
  /** Prazo em dias uteis, quando informado. */
  prazoDias: number | null;
}

export interface ClientePedido {
  nome: string;
  tipoPessoa: 'PF' | 'PJ';
  /** CPF ou CNPJ formatado. */
  documento: string;
  email: string;
  telefone: string;
}

export interface EnderecoPedido {
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export type SituacaoPedido = 'aguardando_pagamento' | 'pago' | 'cancelado' | 'estornado';

export interface Pedido {
  /** Numero do pedido no site (ex.: S1001). Vai como referencia para o Mercado Pago e o Tiny. */
  numero: string;
  /** Segredo do link de acompanhamento: quem nao tem nao ve o pedido. */
  chave: string;
  criadoEm: string;
  situacao: SituacaoPedido;
  cliente: ClientePedido;
  endereco: EnderecoPedido;
  itens: ItemPedido[];
  frete: OpcaoFrete;
  subtotal: number;
  total: number;
  observacao: string | null;
  mp: {
    preferenciaId: string | null;
    linkPagamento: string | null;
    pagamentoId: string | null;
    status: string | null;
    pagoEm: string | null;
    conferidoEm?: string | null;
  };
  tiny: {
    pedidoId: string | null;
    numero: string | null;
    erro: string | null;
    enviadoEm: string | null;
  };
}

export interface Encomenda {
  id: string;
  criadoEm: string;
  situacao: 'nova' | 'atendida';
  codigo: string;
  produto: string;
  quantidade: number;
  nome: string;
  telefone: string;
  email: string | null;
  cep: string | null;
  mensagem: string | null;
}

export class ErroLoja extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}
