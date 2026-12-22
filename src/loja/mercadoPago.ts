import { config } from '../config';
import crypto from 'node:crypto';
import { soDigitos } from '../core/cnpj';
import { comForma } from './forma';
import type { Pedido } from './tipos';

/**
 * Mercado Pago.
 * - Checkout Pro: o cliente paga na tela do proprio Mercado Pago (Pix, cartao).
 * - v33, Checkout Transparente: o cliente paga dentro do site. O formulario do cartao e do proprio
 *   Mercado Pago (Payment Brick) e devolve so um token; o site nunca ve numero de cartao.
 */

const BASE = 'https://api.mercadopago.com';

export interface PagamentoMp {
  id: string;
  status: string;
  referencia: string | null;
  valor: number;
  aprovadoEm: string | null;
  /** v44: metodo usado (pix, visa, master...). */
  metodo?: string | null;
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
  const desconto = Math.round(((p.desconto ?? 0) + (p.descontoPix ?? 0)) * 100) / 100;
  // v44: sem boleto. Com preco diferente no Pix, a tela do Mercado Pago so aceita a forma que o cliente escolheu.
  const fora = ['ticket', 'atm', ...(p.pixDisponivel ? (p.forma === 'pix' ? ['credit_card', 'debit_card', 'prepaid_card'] : ['bank_transfer']) : [])];
  return {
    payment_methods: { excluded_payment_types: fora.map((id) => ({ id })), installments: config.mpParcelasMax },
    items: [
      // Com cupom ou desconto do Pix, os produtos vao numa linha so ja com o desconto: o Checkout Pro nao aceita linha negativa.
      ...(desconto > 0
        ? [{
            id: p.numero,
            title: `Pedido ${p.numero}: ${p.itens.map((i) => `${i.quantidade} x ${i.nome}`).join(', ')}`.slice(0, 250),
            quantity: 1,
            unit_price: Math.round((p.subtotal - desconto) * 100) / 100,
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
    metodo: typeof p.payment_method_id === 'string' ? p.payment_method_id : null,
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

// ---------------- v33: Checkout Transparente ----------------

/** Pagamento dentro do site: precisa do Access Token e da Public Key. */
export function checkoutTransparente(): boolean {
  return !!(config.mpAccessToken && config.mpPublicKey);
}

export interface ResultadoPagamento extends PagamentoMp {
  detalhe: string | null;
  pix: { codigo: string; imagem: string | null; link: string | null; expiraEm: string | null } | null;
  boleto: { link: string; codigoBarras: string | null; venceEm: string | null } | null;
}

function nomeSobrenome(nome: string): [string, string] {
  const [primeiro, ...resto] = nome.trim().split(/\s+/);
  return [primeiro || nome, resto.join(' ') || primeiro || nome];
}

/**
 * Monta o corpo de POST /v1/payments a partir do que o formulario do Mercado Pago devolveu.
 * O valor SEMPRE sai do pedido guardado no servidor, nunca do navegador.
 */
export function corpoPagamento(p: Pedido, form: any) {
  const metodo = String(form?.payment_method_id ?? '').trim().slice(0, 40);
  if (!/^[a-z0-9_]+$/i.test(metodo)) throw new Error('Forma de pagamento inválida.');
  const token = typeof form?.token === 'string' ? form.token.trim().slice(0, 200) : '';
  // v44: o site aceita Pix e cartao. Boleto e outros meios sem token ficam de fora.
  if (!token && metodo !== 'pix') throw new Error('Forma de pagamento não disponível.');
  const fone = soDigitos(p.cliente.telefone);
  const [nome, sobrenome] = nomeSobrenome(p.cliente.nome);
  const tipoDoc = p.cliente.tipoPessoa === 'PJ' ? 'CNPJ' : 'CPF';
  // Para cartao, o documento e o e-mail podem ser os do dono do cartao (digitados no formulario).
  const idForm = form?.payer?.identification;
  const docForm = soDigitos(String(idForm?.number ?? ''));
  const tipoForm = String(idForm?.type ?? '').toUpperCase();
  const emailForm = String(form?.payer?.email ?? '').trim().toLowerCase().slice(0, 160);
  const identification = docForm && ['CPF', 'CNPJ'].includes(tipoForm) ? { type: tipoForm, number: docForm } : { type: tipoDoc, number: soDigitos(p.cliente.documento) };
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailForm) ? emailForm : p.cliente.email;
  const parcelas = Math.floor(Number(form?.installments));
  const cartao = !!token;
  const corpo: Record<string, unknown> = {
    transaction_amount: comForma(p, metodo === 'pix' ? 'pix' : 'cartao').total,
    description: `Pedido ${p.numero} - ${config.empresaNome}`.slice(0, 200),
    payment_method_id: metodo,
    external_reference: p.numero,
    notification_url: `${config.publicUrl}/api/mp/webhook`,
    statement_descriptor: config.empresaNome.slice(0, 13),
    payer: {
      email,
      first_name: nome,
      last_name: sobrenome,
      identification,
      address: {
        zip_code: soDigitos(p.endereco.cep),
        street_name: p.endereco.rua,
        street_number: p.endereco.numero,
        neighborhood: p.endereco.bairro,
        city: p.endereco.cidade,
        federal_unit: p.endereco.uf,
      },
    },
    // Dados extras ajudam o antifraude do Mercado Pago a aprovar mais cartoes.
    additional_info: {
      items: p.itens.map((i) => ({ id: i.codigo, title: i.nome.slice(0, 250), quantity: i.quantidade, unit_price: i.precoUnitario })),
      payer: {
        first_name: nome,
        last_name: sobrenome,
        ...(fone.length >= 10 ? { phone: { area_code: fone.slice(0, 2), number: fone.slice(2) } } : {}),
      },
      shipments: { receiver_address: { zip_code: soDigitos(p.endereco.cep), street_name: p.endereco.rua, street_number: p.endereco.numero, city_name: p.endereco.cidade, state_name: p.endereco.uf } },
    },
  };
  if (cartao) {
    corpo.token = token;
    corpo.installments = parcelas >= 1 ? Math.min(parcelas, config.mpParcelasMax) : 1;
    if (form?.issuer_id != null && /^\d{1,20}$/.test(String(form.issuer_id))) corpo.issuer_id = String(form.issuer_id);
  } else {
    // Pix vale por 30 minutos.
    corpo.date_of_expiration = new Date(Date.now() + 30 * 60 * 1000).toISOString().replace('Z', '-00:00');
  }
  return corpo;
}

/** Le a resposta do Mercado Pago: situacao, motivo da recusa e os dados do Pix ou do boleto. */
export function lerResultado(r: any): ResultadoPagamento | null {
  const base = ler(r);
  if (!base) return null;
  const td = r?.point_of_interaction?.transaction_data;
  const pix = typeof td?.qr_code === 'string' && td.qr_code
    ? {
        codigo: td.qr_code,
        imagem: typeof td.qr_code_base64 === 'string' && /^[A-Za-z0-9+/=]+$/.test(td.qr_code_base64) ? td.qr_code_base64 : null,
        link: typeof td.ticket_url === 'string' && td.ticket_url.startsWith('https://') ? td.ticket_url : null,
        expiraEm: typeof r.date_of_expiration === 'string' ? r.date_of_expiration : null,
      }
    : null;
  const linkBoleto = r?.transaction_details?.external_resource_url;
  const boleto = !pix && typeof linkBoleto === 'string' && linkBoleto.startsWith('https://')
    ? {
        link: linkBoleto,
        codigoBarras: typeof r?.barcode?.content === 'string' ? r.barcode.content : (typeof r?.transaction_details?.digitable_line === 'string' ? r.transaction_details.digitable_line : null),
        venceEm: typeof r.date_of_expiration === 'string' ? r.date_of_expiration : null,
      }
    : null;
  return { ...base, detalhe: r?.status_detail != null ? String(r.status_detail) : null, pix, boleto };
}

/** Cria o pagamento no Mercado Pago (cartao com token ou Pix). Cada tentativa tem a sua chave. */
export async function criarPagamento(p: Pedido, form: any): Promise<ResultadoPagamento> {
  const r = await chamar<any>('POST', '/v1/payments', corpoPagamento(p, form), `pg-${p.numero}-${crypto.randomUUID()}`);
  const res = lerResultado(r);
  if (!res) throw new Error('Mercado Pago não devolveu o pagamento.');
  return res;
}
