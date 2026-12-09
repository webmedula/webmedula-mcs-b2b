import { config } from '../config';
import { soDigitos } from '../core/cnpj';
import type { Pedido } from '../loja/tipos';
import { TinyApiError, tinyRequest } from './httpClient';

/** Lanca no Tiny o pedido pago no site: acha (ou cria) o cliente e cria o pedido no canal do site. */

function tipoPessoa(p: Pedido): 'F' | 'J' {
  return p.cliente.tipoPessoa === 'PJ' ? 'J' : 'F';
}

export function corpoContato(p: Pedido) {
  return {
    nome: p.cliente.nome,
    tipoPessoa: tipoPessoa(p),
    cpfCnpj: soDigitos(p.cliente.documento),
    email: p.cliente.email,
    celular: p.cliente.telefone,
    endereco: {
      endereco: p.endereco.rua,
      numero: p.endereco.numero,
      complemento: p.endereco.complemento,
      bairro: p.endereco.bairro,
      municipio: p.endereco.cidade,
      cep: soDigitos(p.endereco.cep),
      uf: p.endereco.uf,
      pais: 'Brasil',
    },
  };
}

export function corpoPedido(p: Pedido, idContato: number | string) {
  const pagamento = p.mp.pagamentoId ? `Pago pelo Mercado Pago (pagamento ${p.mp.pagamentoId}).` : 'Pagamento pelo Mercado Pago.';
  return {
    idContato: Number(idContato) || idContato,
    data: (p.mp.pagoEm ?? p.criadoEm).slice(0, 10),
    situacao: config.tinySituacaoPedido,
    valorFrete: p.frete.preco,
    observacoes: `Pedido ${p.numero} do site. ${pagamento} Entrega: ${`${p.frete.empresa} ${p.frete.nome}`.trim()}.${p.observacao ? ` Recado do cliente: ${p.observacao}` : ''}`,
    ...(config.tinyEcommerceId ? { ecommerce: { id: Number(config.tinyEcommerceId), numeroPedidoEcommerce: p.numero } } : {}),
    enderecoEntrega: {
      endereco: p.endereco.rua,
      enderecoNro: p.endereco.numero,
      complemento: p.endereco.complemento,
      bairro: p.endereco.bairro,
      municipio: p.endereco.cidade,
      cep: soDigitos(p.endereco.cep),
      uf: p.endereco.uf,
      fone: p.cliente.telefone,
      nomeDestinatario: p.cliente.nome,
      cpfCnpj: soDigitos(p.cliente.documento),
      tipoPessoa: tipoPessoa(p),
    },
    itens: p.itens.map((i) => ({
      produto: { id: Number(i.idTiny) || i.idTiny, tipo: 'P' },
      quantidade: i.quantidade,
      valorUnitario: i.precoUnitario,
    })),
  };
}

/** Texto do erro do Tiny com os campos recusados, para aparecer no painel. */
export function textoErroTiny(err: unknown): string {
  if (err instanceof TinyApiError) {
    const det = Array.isArray(err.details)
      ? (err.details as any[]).map((d) => [d?.campo, d?.mensagem].filter(Boolean).join(': ')).filter(Boolean).join('; ')
      : '';
    const dica = err.status === 403 ? ' O aplicativo do site no Tiny precisa de permissão para incluir Pedidos e Contatos.' : '';
    return `Tiny recusou (HTTP ${err.status}): ${err.message}${det ? ` (${det})` : ''}.${dica}`;
  }
  return (err as Error)?.message || 'Erro desconhecido ao falar com o Tiny.';
}

async function acharOuCriarContato(p: Pedido): Promise<string> {
  const doc = soDigitos(p.cliente.documento);
  const r = await tinyRequest<{ itens?: Array<{ id?: number | string }> }>('GET', '/contatos', { query: { cpfCnpj: doc, limit: 1 } });
  const achado = r?.itens?.[0]?.id;
  if (achado != null) return String(achado);
  const novo = await tinyRequest<{ id?: number | string }>('POST', '/contatos', { body: corpoContato(p) });
  if (novo?.id == null) throw new Error('O Tiny não devolveu o número do contato criado.');
  return String(novo.id);
}

export async function criarPedidoNoTiny(p: Pedido): Promise<{ id: string; numero: string | null }> {
  const idContato = await acharOuCriarContato(p);
  const r = await tinyRequest<{ id?: number | string; numeroPedido?: number | string }>('POST', '/pedidos', { body: corpoPedido(p, idContato) });
  if (r?.id == null) throw new Error('O Tiny não devolveu o número do pedido criado.');
  return { id: String(r.id), numero: r.numeroPedido != null ? String(r.numeroPedido) : null };
}
