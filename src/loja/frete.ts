import { config } from '../config';
import { logger } from '../logger';
import { fonte } from '../core/vitrine';
import type { LinhaCarrinho } from './carrinho';
import { ErroLoja, type OpcaoFrete } from './tipos';

const numero = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Le a resposta do Melhor Envio. Servico indisponivel vem com "error" ou sem preco e fica de fora. */
export function lerCotacao(resposta: unknown): OpcaoFrete[] {
  const lista = Array.isArray(resposta) ? resposta : [];
  const opcoes: OpcaoFrete[] = [];
  for (const s of lista as any[]) {
    if (!s || s.error) continue;
    const preco = numero(s.custom_price) ?? numero(s.price);
    if (preco == null || s.id == null) continue;
    opcoes.push({
      id: String(s.id),
      nome: String(s.name ?? 'Entrega'),
      empresa: String(s.company?.name ?? ''),
      preco: Math.round(preco * 100) / 100,
      prazoDias: numero(s.custom_delivery_time) ?? numero(s.delivery_time),
    });
  }
  return opcoes.sort((a, b) => a.preco - b.preco);
}

function freteDemo(linhas: LinhaCarrinho[]): OpcaoFrete[] {
  const peso = linhas.reduce((s, l) => s + l.peso * l.quantidade, 0);
  const base = Math.round((18 + peso * 4) * 100) / 100;
  return [
    { id: 'demo-1', nome: 'Econômico', empresa: 'Transportadora de exemplo', preco: base, prazoDias: 7 },
    { id: 'demo-2', nome: 'Expresso', empresa: 'Transportadora de exemplo', preco: Math.round(base * 1.6 * 100) / 100, prazoDias: 3 },
  ];
}

/** Cota o frete do carrinho no Melhor Envio para o CEP do cliente. */
export async function cotarFrete(cepDestino: string, linhas: LinhaCarrinho[]): Promise<OpcaoFrete[]> {
  const cep = cepDestino.replace(/\D/g, '');
  if (cep.length !== 8) throw new ErroLoja('CEP inválido. Digite os 8 números.');
  if (!linhas.length) throw new ErroLoja('O carrinho está vazio.');
  if (fonte().demo && !config.melhorEnvioToken) return freteDemo(linhas);
  if (!config.melhorEnvioToken || config.cepOrigem.length !== 8) throw new ErroLoja('O cálculo de frete ainda não está ligado.', 503);

  let res: Response;
  try {
    res = await fetch(`${config.melhorEnvioUrl}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.melhorEnvioToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': `Site ${config.empresaNome} (${config.emailComercial})`,
      },
      body: JSON.stringify({
        from: { postal_code: config.cepOrigem },
        to: { postal_code: cep },
        products: linhas.map((l) => ({
          id: l.codigo,
          width: l.largura,
          height: l.altura,
          length: l.comprimento,
          weight: l.peso,
          insurance_value: l.precoUnitario,
          quantity: l.quantidade,
        })),
        options: { receipt: false, own_hand: false },
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ErroLoja('Não conseguimos calcular o frete agora. Tente de novo em instantes.', 503);
  }
  const corpo = await res.json().catch(() => null);
  if (!res.ok) {
    logger.warn(`[FRETE] Melhor Envio respondeu HTTP ${res.status}: ${JSON.stringify(corpo)?.slice(0, 300)}`);
    if (res.status === 422) throw new ErroLoja('Não foi possível calcular o frete para este CEP. Confira os números.');
    throw new ErroLoja('Não conseguimos calcular o frete agora. Tente de novo em instantes.', 503);
  }
  const opcoes = lerCotacao(corpo);
  if (!opcoes.length) throw new ErroLoja('Nenhuma transportadora atende este CEP com estes produtos. Fale com o nosso atendimento.');
  return opcoes;
}
