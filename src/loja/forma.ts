import type { FormaPagamento, Pedido } from './tipos';

/**
 * v44: PRECO POR FORMA DE PAGAMENTO.
 * O pedido guarda quanto o Pix desconta (pixDisponivel) e qual forma esta valendo. O valor cobrado sai sempre
 * do metodo usado de verdade no Mercado Pago, nunca da opcao marcada no navegador.
 */

const c2 = (v: number) => Math.round(v * 100) / 100;

/** Metodo do Mercado Pago -> forma. null quando nao da para saber (ex.: saldo da conta Mercado Pago). */
export function formaDoMetodo(metodo: string | null | undefined): FormaPagamento | null {
  if (!metodo || metodo === 'account_money') return null;
  return metodo === 'pix' ? 'pix' : 'cartao';
}

/** O mesmo pedido com o total da forma pedida. Funcao pura. */
export function comForma(p: Pedido, forma: FormaPagamento): Pedido {
  const descontoPix = forma === 'pix' ? p.pixDisponivel ?? 0 : 0;
  return { ...p, forma, descontoPix, total: c2(p.subtotal - (p.desconto ?? 0) - descontoPix + p.frete.preco) };
}
