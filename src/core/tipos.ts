import type { EstoqueTiny } from '../tiny/produtos';

/** Produto como veio do Tiny (copia local, atualizada pela sincronizacao). */
export interface ProdutoSync {
  id: string;
  codigo: string;
  descricao: string;
  situacao: string;
  tipo: string;
  gtin: string | null;
  unidade: string | null;
  ncm: string | null;
  marca: string | null;
  categoria: string | null;
  /** Preco de venda do cadastro do Tiny. Usado no site quando o produto nao tem anuncio no Mercado Livre. */
  precoTiny?: number | null;
  pesoBruto: number | null;
  /** v53: peso liquido do cadastro do Tiny (so para levar o peso do ML ao Tiny; o frete usa o bruto). */
  pesoLiquido?: number | null;
  altura: number | null;
  largura: number | null;
  comprimento: number | null;
  descricaoComplementar: string | null;
  dataAlteracao: string | null;
  /** URLs de imagem no Tiny (podem expirar). */
  imagensTiny: string[];
  /** Arquivos baixados em data/media (o que o site serve). */
  imagens: string[];
  estoque: EstoqueTiny | null;
  estoqueEm: string | null;
  detalheEm: string | null;
  /** Data de alteracao como veio na LISTA do Tiny (o formato pode diferir do detalhe). */
  listaAlteracao?: string | null;
  /** Versao do leitor de detalhe que gravou este produto; quando o leitor muda, o detalhe e lido de novo. */
  detalheVersao?: number;
  /** Dados do anuncio do Mercado Livre com o mesmo SKU (vem pelo analytics). */
  ml?: AnuncioMl | null;
  /** Fotos do anuncio baixadas em data/media. Usadas quando o cadastro do Tiny nao tem foto. */
  imagensMl?: string[];
  /** v34: id do produto pai quando este produto e uma variacao (cor, medida) de um produto com variacoes no Tiny. */
  paiId?: string | null;
  /** Primeira vez que o produto apareceu no portal (para "lancamentos"). */
  criadoEm: string;
}

export interface AnuncioMl {
  itemId: string;
  titulo: string;
  /** Arvore de categoria do ML ("A > B > C"). */
  categoria: string | null;
  fotosUrl: string[];
  variacao: string | null;
  /** Preco do anuncio no Mercado Livre. O preco do site sai dele, com o desconto configurado. */
  preco?: number | null;
  /** undefined = ainda nao lida; null = o anuncio nao tem descricao. */
  descricao?: string | null;
  /** v49: peso (kg) e medidas (cm) da embalagem no anuncio, os mesmos que o ML usa no frete dele. */
  embalagem?: EmbalagemMl | null;
}

export interface EmbalagemMl {
  pesoKg: number | null;
  alturaCm: number | null;
  larguraCm: number | null;
  comprimentoCm: number | null;
}

export interface ItemFicha {
  rotulo: string;
  valor: string;
}

/**
 * O que a equipe preenche no painel e o Tiny nao guarda bem: aplicacoes, dados tecnicos,
 * nome comercial, destaque. Chaveado pelo codigo (SKU) do Tiny.
 */
export interface ConteudoProduto {
  visivel?: boolean;
  destaque?: boolean;
  lancamento?: boolean;
  nome?: string;
  resumo?: string;
  linha?: string;
  aplicacoes?: string[];
  tensao?: string;
  tecnologia?: string;
  cor?: string;
  lado?: string;
  codigosOriginais?: string[];
  ficha?: ItemFicha[];
  multiploVenda?: number;
  relacionados?: string[];
  /** Imagens enviadas pelo painel (arquivos em data/media), usadas antes das do Tiny. */
  imagens?: string[];
}

export type FaixaEstoque = 'disponivel' | 'ultimas' | 'consulta';

/** O que vai para o navegador. Nunca inclui custo, fornecedor ou id interno do Tiny. */
export interface ProdutoPublico {
  codigo: string;
  nome: string;
  linha: string;
  linhaSlug: string;
  resumo: string;
  imagens: string[];
  aplicacoes: string[];
  tensao: string | null;
  tecnologia: string | null;
  cor: string | null;
  lado: string | null;
  codigosOriginais: string[];
  ficha: ItemFicha[];
  disponibilidade: {
    faixa: FaixaEstoque;
    rotulo: string;
    quantidade: number | null;
    desatualizado: boolean;
  };
  destaque: boolean;
  lancamento: boolean;
  multiploVenda: number;
  /** Preco de venda no site (ja com o desconto sobre o Mercado Livre). null = sob consulta. */
  preco: number | null;
  /** v26: preco cheio (riscado) e texto do selo, quando ha desconto de departamento ou promocao. */
  precoDe: number | null;
  seloPreco: string | null;
  /** v44: preco da unidade pagando no Pix. null = sem desconto. */
  precoPix: number | null;
  /** Pode ir para o carrinho: tem preco e estoque. */
  compravel: boolean;
  /** v43: tem preco de atacado para CNPJ (o valor so aparece depois do CNPJ). */
  atacado: boolean;
  /** Texto completo (so na pagina do produto). */
  descricao?: string;
}

export interface Cadastro {
  id: string;
  criadoEm: string;
  situacao: 'pendente' | 'aprovado' | 'recusado';
  /** PF = pessoa fisica (CPF), PJ = empresa (CNPJ). Cadastros antigos, sem o campo, sao PJ. */
  tipoPessoa?: 'PF' | 'PJ';
  /** Documento formatado: CNPJ da empresa ou CPF da pessoa. */
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  situacaoReceita: string | null;
  cnae: string | null;
  endereco: string | null;
  cidade: string | null;
  uf: string | null;
  contatoNome: string;
  email: string;
  telefone: string;
  tipoCliente: string;
  mensagem: string | null;
  decididoEm?: string;
  observacaoInterna?: string;
}
