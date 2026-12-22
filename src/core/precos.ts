import { config } from '../config';
import { gravarJson, lerJson } from './jsonFile';

/**
 * v26: regras de preco do site, definidas no painel (aba "Precos e descontos").
 * - Base: preco de venda do Tiny, ou o do anuncio do Mercado Livre menos um desconto (como era ate a v25).
 * - Desconto por departamento e promocao com data: vale o MAIOR dos dois (nao somam).
 * - Atacado (v43): desconto por departamento para CNPJ, a partir de uma quantidade do mesmo produto. E calculado
 *   sobre o preco cheio e nao soma com promocao: vale o menor preco.
 * - Pix (v44): desconto para quem paga no Pix, em cima do preco final do produto (soma com promocao e atacado).
 *   Nao soma com cupom: com cupom no pedido, o Pix nao desconta.
 * - Cupom: digitado no carrinho, vale sobre os produtos (nao sobre o frete), por cima do preco ja com desconto.
 */

export interface Promocao {
  id: string;
  nome: string;
  pct: number;
  /** AAAA-MM-DD, no horario de Brasilia, as duas datas inclusive. */
  inicio: string;
  fim: string;
  /** Departamentos (slug) em que vale; vazio = todos. */
  departamentos: string[];
  ativa: boolean;
}

export interface Cupom {
  codigo: string;
  tipo: 'pct' | 'valor';
  valor: number;
  inicio: string | null;
  fim: string | null;
  /** Valor minimo em produtos para o cupom valer. */
  minimo: number;
  /** Quantas vezes pode ser usado no total (null = sem limite). */
  limite: number | null;
  usos: number;
  ativo: boolean;
}

export interface RegrasAtacado {
  /** Unidades do MESMO produto para o preco de atacado valer. */
  minimo: number;
  /** slug do departamento -> % de desconto no atacado. Departamento fora da lista nao tem atacado. */
  departamentos: Record<string, number>;
}

export interface RegrasPreco {
  base: 'ml' | 'tiny';
  /** % abaixo do anuncio do Mercado Livre quando a base e 'ml'. */
  descontoMl: number;
  /** slug do departamento -> % de desconto. */
  departamentos: Record<string, number>;
  promocoes: Promocao[];
  cupons: Cupom[];
  atacado: RegrasAtacado;
  /** v44: % de desconto por forma de pagamento. */
  pagamento: { pix: number };
}

let regras: RegrasPreco | null = null;

const pct = (v: unknown, max = 90) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n * 100) / 100) : 0;
};
const dataOk = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const dinheiro = (v: number) => Math.round(v * 100) / 100;

export function slugDep(nome: string): string {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Dia de hoje no horario de Brasilia (AAAA-MM-DD). */
export function hojeBr(agora = Date.now()): string {
  return new Date(agora - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Limpa o que veio do painel (ou do arquivo): nada fora de faixa chega a virar preco. Funcao pura. */
export function normalizarRegras(b: any, anteriores?: RegrasPreco): RegrasPreco {
  const usosAntes = new Map((anteriores?.cupons ?? []).map((c) => [c.codigo, c.usos]));
  const departamentos: Record<string, number> = {};
  for (const [k, v] of Object.entries(b?.departamentos ?? {})) {
    const s = slugDep(String(k));
    if (s && pct(v)) departamentos[s] = pct(v);
  }
  // Painel antigo aberto em outra aba nao manda "atacado": fica o que ja estava salvo.
  const atacado: RegrasAtacado = { minimo: 5, departamentos: {} };
  const at = b?.atacado ?? anteriores?.atacado;
  if (at) {
    const min = Math.floor(Number(at.minimo));
    if (min > 0) atacado.minimo = Math.min(min, 10000);
    for (const [k, v] of Object.entries(at.departamentos ?? {})) {
      const s = slugDep(String(k));
      if (s && pct(v)) atacado.departamentos[s] = pct(v);
    }
  }
  // v44: 3% no Pix enquanto ninguem mudar no painel; 0 desliga.
  const pg = b?.pagamento ?? anteriores?.pagamento;
  const pagamento = { pix: pg ? pct(pg.pix, 50) : 3 };
  const promocoes: Promocao[] = [];
  for (const p of Array.isArray(b?.promocoes) ? b.promocoes.slice(0, 50) : []) {
    const inicio = dataOk(p?.inicio);
    const fim = dataOk(p?.fim);
    const nome = String(p?.nome ?? '').replace(/[<>]/g, '').trim().slice(0, 40);
    if (!inicio || !fim || fim < inicio || !pct(p?.pct) || !nome) continue;
    promocoes.push({
      id: /^[a-z0-9]{6,20}$/.test(String(p?.id ?? '')) ? String(p.id) : Math.random().toString(36).slice(2, 10),
      nome, pct: pct(p.pct), inicio, fim,
      departamentos: (Array.isArray(p?.departamentos) ? p.departamentos : []).map((d: unknown) => slugDep(String(d))).filter(Boolean).slice(0, 60),
      ativa: p?.ativa !== false,
    });
  }
  const cupons: Cupom[] = [];
  const vistos = new Set<string>();
  for (const c of Array.isArray(b?.cupons) ? b.cupons.slice(0, 200) : []) {
    const codigo = String(c?.codigo ?? '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    const tipo = c?.tipo === 'valor' ? 'valor' : 'pct';
    const valor = tipo === 'pct' ? pct(c?.valor) : dinheiro(Math.max(0, Number(c?.valor) || 0));
    if (codigo.length < 3 || !valor || vistos.has(codigo)) continue;
    vistos.add(codigo);
    const limite = Math.floor(Number(c?.limite));
    cupons.push({
      codigo, tipo, valor, inicio: dataOk(c?.inicio), fim: dataOk(c?.fim),
      minimo: dinheiro(Math.max(0, Number(c?.minimo) || 0)),
      limite: limite > 0 ? limite : null,
      // Os usos sao contados pelo servidor: o painel nao consegue zerar sem querer.
      usos: usosAntes.get(codigo) ?? (anteriores ? 0 : Math.max(0, Math.floor(Number(c?.usos) || 0))),
      ativo: c?.ativo !== false,
    });
  }
  return {
    base: b?.base === 'tiny' ? 'tiny' : 'ml',
    descontoMl: b?.descontoMl === undefined || b?.descontoMl === null || b?.descontoMl === '' ? config.descontoMl : Math.min(90, Math.max(0, Number(b.descontoMl) || 0)),
    departamentos, promocoes, cupons, atacado, pagamento,
  };
}

export function lerRegras(): RegrasPreco {
  if (!regras) regras = normalizarRegras(lerJson<any>(config.precosPath, {}));
  return regras;
}

export function salvarRegras(novas: RegrasPreco): RegrasPreco {
  regras = novas;
  gravarJson(config.precosPath, novas);
  return novas;
}

export function _zerarRegras(r?: Partial<RegrasPreco>): void {
  regras = normalizarRegras(r ?? {});
}

export interface PrecoCalculado {
  preco: number;
  /** Preco cheio, quando ha desconto de departamento ou promocao. */
  precoDe: number | null;
  /** Texto do selo: nome da promocao ou "10% OFF". */
  selo: string | null;
}

/**
 * Preco do site para um produto. `ml` e o preco do anuncio, `tiny` o preco de venda do cadastro,
 * `departamento` o nome do departamento em que ele aparece. Funcao pura.
 */
export function calcularPreco(ml: number | null | undefined, tiny: number | null | undefined, departamento: string, r: RegrasPreco, agora = Date.now()): PrecoCalculado | null {
  const doMl = typeof ml === 'number' && ml > 0 ? dinheiro((ml * (100 - r.descontoMl)) / 100) : null;
  const doTiny = typeof tiny === 'number' && tiny > 0 ? dinheiro(tiny) : null;
  // A base escolhida vem primeiro; se o produto nao tem esse preco, usa o outro para nao ficar sem preco.
  const base = r.base === 'tiny' ? doTiny ?? doMl : doMl ?? doTiny;
  if (base == null) return null;
  const slug = slugDep(departamento);
  const hoje = hojeBr(agora);
  let melhor = r.departamentos[slug] ?? 0;
  let selo: string | null = null;
  for (const p of r.promocoes) {
    if (!p.ativa || hoje < p.inicio || hoje > p.fim) continue;
    if (p.departamentos.length && !p.departamentos.includes(slug)) continue;
    if (p.pct > melhor) {
      melhor = p.pct;
      selo = p.nome;
    }
  }
  if (!(melhor > 0)) return { preco: base, precoDe: null, selo: null };
  const preco = Math.max(0.01, dinheiro((base * (100 - melhor)) / 100));
  return { preco, precoDe: base, selo: selo ?? `${String(melhor).replace('.', ',')}% OFF` };
}

/** v43: preco de atacado do produto, ou null quando nao ha atacado ou o preco do site ja e igual ou menor. Funcao pura. */
export function calcularAtacado(c: PrecoCalculado | null, departamento: string, r: RegrasPreco): number | null {
  const desconto = r.atacado.departamentos[slugDep(departamento)] ?? 0;
  if (!c || !(desconto > 0)) return null;
  const v = Math.max(0.01, dinheiro(((c.precoDe ?? c.preco) * (100 - desconto)) / 100));
  return v < c.preco ? v : null;
}

/** v44: preco da unidade no Pix, ou null quando nao ha desconto. Funcao pura. */
export function precoNoPix(preco: number | null, r: RegrasPreco): number | null {
  if (preco == null || !(r.pagamento.pix > 0)) return null;
  const v = Math.max(0.01, dinheiro((preco * (100 - r.pagamento.pix)) / 100));
  return v < preco ? v : null;
}

export interface CupomAplicado {
  ok: boolean;
  codigo: string;
  desconto: number;
  mensagem: string;
}

/** Confere o cupom contra o valor dos produtos. Funcao pura (so le as regras passadas). */
export function aplicarCupom(codigoBruto: unknown, subtotal: number, r: RegrasPreco, agora = Date.now()): CupomAplicado | null {
  const codigo = String(codigoBruto ?? '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  if (!codigo) return null;
  const nao = (mensagem: string): CupomAplicado => ({ ok: false, codigo, desconto: 0, mensagem });
  const c = r.cupons.find((x) => x.codigo === codigo);
  const hoje = hojeBr(agora);
  if (!c || !c.ativo) return nao('Cupom não encontrado.');
  if (c.inicio && hoje < c.inicio) return nao('Este cupom ainda não começou a valer.');
  if (c.fim && hoje > c.fim) return nao('Este cupom já venceu.');
  if (c.limite != null && c.usos >= c.limite) return nao('Este cupom já foi usado o número máximo de vezes.');
  if (subtotal < c.minimo) return nao(`Este cupom vale para compras a partir de ${c.minimo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} em produtos.`);
  const bruto = c.tipo === 'pct' ? (subtotal * c.valor) / 100 : c.valor;
  // Os produtos nunca saem de graca: sobra pelo menos R$ 1,00 para o pagamento existir.
  const desconto = dinheiro(Math.max(0, Math.min(bruto, subtotal - 1)));
  if (!(desconto > 0)) return nao('Este cupom não se aplica a este carrinho.');
  return { ok: true, codigo, desconto, mensagem: c.tipo === 'pct' ? `Cupom ${codigo}: ${String(c.valor).replace('.', ',')}% de desconto nos produtos.` : `Cupom ${codigo} aplicado.` };
}

/** Conta um uso do cupom (quando o pedido e pago). */
export function contarUsoDoCupom(codigo: string): void {
  const r = lerRegras();
  const c = r.cupons.find((x) => x.codigo === codigo);
  if (!c) return;
  c.usos++;
  salvarRegras(r);
}
