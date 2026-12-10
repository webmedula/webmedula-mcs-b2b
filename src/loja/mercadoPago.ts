import { config } from '../config';
import { soDigitos } from '../core/cnpj';
import type { Pedido } from './tipos';

/**
 * Mercado Pago, Checkout Pro: o cliente paga na tela do proprio Mercado Pago (Pix, cartao, boleto).
 * O site nunca ve dado de cartao.
 */

const BASE = 'https://api.mercadopago.com';

export interface PagamentoMp {
  id: string;
  status: string;
  referencia: string | null;
  valor: number;
  aprovadoEm: string | null;
}

async function chamar<T>(metodo: 'GET' | 'POST', caminho: string, corpo?: unknown, idempotencia?: string): Promise<T> {
  const res = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${config.mpAccessToken}`,
      Accept: 'application/json',
      ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {}),
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const texto = await res.text();
  let dados: any = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    /* resposta fora do formato */
  }
  if (!res.ok) throw new Error(`Mercado Pago HTTP ${res.status}: ${dados?.message || texto.slice(0, 200)}`);
  return dados as T;
}

/** Monta o corpo da preferencia de pagamento. O frete entra como um item, porque o Checkout Pro nao aceita frete proprio. */
export function corpoPreferencia(p: Pedido) {
  const doc = soDigitos(p.cliente.documento);
  const fone = soDigitos(p.cliente.telefone);
  const [nome, ...resto] = p.cliente.nome.split(/\s+/);
  const volta = `${config.publicUrl}/pedido/${p.numero}?chave=${p.chave}`;
  return {
    items: [
      // Com cupom, os produtos vao numa linha so ja com o desconto: o Checkout Pro nao aceita linha negativa.
      ...(p.desconto && p.desconto > 0
        ? [{
            id: p.numero,
            title: `Pedido ${p.numero}: ${p.itens.map((i) => `${i.quantidade} x ${i.nome}`).join(', ')}`.slice(0, 250),
            quantity: 1,
            unit_price: Math.round((p.subtotal - p.desconto) * 100) / 100,
            currency_id: 'BRL',
          }]
        : p.itens.map((i) => ({
            id: i.codigo,
            title: i.nome.slice(0, 250),
            quantity: i.quantidade,
            unit_price: i.precoUnitario,
            currency_id: 'BRL',
          }))),
      ...(p.frete.preco > 0
        ? [{ id: 'FRETE', title: `Frete ${p.frete.empresa} ${p.frete.nome}`.trim().slice(0, 250), quantity: 1, unit_price: p.frete.preco, currency_id: 'BRL' }]
        : []),
    ],
    payer: {
      name: nome,
      surname: resto.join(' '),
      email: p.cliente.email,
      identification: { type: p.cliente.tipoPessoa === 'PJ' ? 'CNPJ' : 'CPF', number: doc },
      ...(fone.length >= 10 ? { phone: { area_code: fone.slice(0, 2), number: fone.slice(2) } } : {}),
      address: { zip_code: soDigitos(p.endereco.cep), street_name: p.endereco.rua, street_number: p.endereco.numero },
    },
    back_urls: { success: volta, pending: volta, failure: volta },
    auto_return: 'approved',
    notification_url: `${config.publicUrl}/api/mp/webhook`,
    external_reference: p.numero,
    statement_descriptor: config.empresaNome.slice(0, 13),
  };
}

export async function criarPreferencia(p: Pedido): Promise<{ id: string; link: string }> {
  const r = await chamar<{ id?: string; init_point?: string }>('POST', '/checkout/preferences', corpoPreferencia(p), `pref-${p.numero}`);
  if (!r?.id || !r.init_point) throw new Error('Mercado Pago não devolveu o link de pagamento.');
  return { id: r.id, link: r.init_point };
}

function ler(p: any): PagamentoMp | null {
  if (!p || p.id == null) return null;
  return {
    id: String(p.id),
    status: String(p.status ?? ''),
    referencia: p.external_reference != null ? String(p.external_reference) : null,
    valor: Number(p.transaction_amount) || 0,
    aprovadoEm: typeof p.date_approved === 'string' ? p.date_approved : null,
  };
}

/** Le um pagamento direto no Mercado Pago. O aviso (webhook) nunca e aceito sem esta conferencia. */
export async function lerPagamento(id: string): Promise<PagamentoMp | null> {
  if (!/^\d{1,30}$/.test(id)) return null;
  return ler(await chamar<any>('GET', `/v1/payments/${id}`));
}

/** Procura os pagamentos de um pedido pela referencia (para quando o aviso atrasa ou se perde). */
export async function pagamentosDoPedido(numero: string): Promise<PagamentoMp[]> {
  const r = await chamar<{ results?: unknown[] }>('GET', `/v1/payments/search?external_reference=${encodeURIComponent(numero)}&sort=date_created&criteria=desc`);
  return (Array.isArray(r?.results) ? r.results : []).map(ler).filter((x): x is PagamentoMp => !!x);
}
