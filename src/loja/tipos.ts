/** Tipos da loja: carrinho, frete, pedido e pedido de encomenda. */

export interface ItemPedido {
  codigo: string;
  /** Id do produto no Tiny (usado para lancar o pedido). */
  idTiny: string;
  nome: string;
  quantidade: number;
  precoUnitario: number;
  /** v43: saiu com preco de atacado. */
  atacado?: boolean;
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

export type FormaPagamento = 'pix' | 'cartao';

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
  /** v26: desconto do cupom sobre os produtos (0 ou ausente = sem cupom). total = subtotal - desconto - descontoPix + frete. */
  desconto?: number;
  cupom?: string | null;
  cupomContado?: boolean;
  /** v44: forma de pagamento valendo agora (define o total). Pedidos antigos nao tem. */
  forma?: FormaPagamento;
  /** v44: quanto o pedido desconta se for pago no Pix. */
  pixDisponivel?: number;
  /** v44: desconto do Pix aplicado no total (0 quando a forma e cartao). */
  descontoPix?: number;
  total: number;
  observacao: string | null;
  mp: {
    preferenciaId: string | null;
    linkPagamento: string | null;
    /** v44: forma (e valor) com que o link do Mercado Pago foi criado. */
    formaPreferencia?: FormaPagamento;
    pagamentoId: string | null;
    status: string | null;
    pagoEm: string | null;
    conferidoEm?: string | null;
    /** v33 (pagamento no site): motivo do Mercado Pago (ex.: cc_rejected_insufficient_amount). */
    detalhe?: string | null;
    /** v33: Pix gerado no site (codigo copia e cola, imagem do QR em base64). */
    pix?: { codigo: string; imagem: string | null; link: string | null; expiraEm: string | null } | null;
    /** v33: boleto gerado no site. */
    boleto?: { link: string; codigoBarras: string | null; venceEm: string | null } | null;
  };
  /** v22: marca da equipe na aba Carrinhos abandonados, enquanto o pedido espera pagamento. */
  recuperacao?: 'aberto' | 'contatado' | 'descartado';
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

/** v22: fechamento de compra que o cliente comecou a preencher e nao concluiu. */
export interface CarrinhoAbandonado {
  id: string;
  criadoEm: string;
  atualizadoEm: string;
  situacao: 'aberto' | 'contatado' | 'descartado';
  nome: string;
  telefone: string;
  email: string;
  cep: string | null;
  itens: Array<{ codigo: string; nome: string; quantidade: number; precoUnitario: number }>;
  subtotal: number;
}

export class ErroLoja extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}
