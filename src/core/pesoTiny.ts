import { config } from '../config';
import { logger } from '../logger';
import { lerProdutoBruto } from '../tiny/produtos';
import { tinyRequest } from '../tiny/httpClient';
import { gravarJson, lerJson } from './jsonFile';
import { atualizarProduto, lerEstado, todosProdutos } from './store';
import { nomeDoProduto } from './catalogo';
import type { ProdutoSync } from './tipos';

/**
 * v50: leva para o cadastro do Tiny o peso e as medidas da embalagem informados no anuncio do Mercado Livre.
 * Escolha dele (2026-12-28): preenche o que esta vazio no Tiny E corrige o que esta diferente.
 * So grava o que ele marcar na previa do painel. Variacoes (cor, medida) ficam de fora nesta versao.
 */

export type CampoMedida = 'pesoBruto' | 'pesoLiquido' | 'altura' | 'largura' | 'comprimento';
/** v53: o peso liquido recebe o mesmo peso do anuncio (o ML so informa um peso); desliga com B2B_PESO_LIQUIDO_TINY=false. */
export const camposAtivos = (): CampoMedida[] => (config.pesoLiquidoTiny ? ['pesoBruto', 'pesoLiquido', 'altura', 'largura', 'comprimento'] : ['pesoBruto', 'altura', 'largura', 'comprimento']);
const DO_ML: Record<CampoMedida, 'pesoKg' | 'alturaCm' | 'larguraCm' | 'comprimentoCm'> = {
  pesoBruto: 'pesoKg',
  pesoLiquido: 'pesoKg',
  altura: 'alturaCm',
  largura: 'larguraCm',
  comprimento: 'comprimentoCm',
};

export interface MudancaCampo {
  campo: CampoMedida;
  tiny: number | null;
  ml: number;
  acao: 'preencher' | 'corrigir';
}

export interface DiferencaPeso {
  id: string;
  codigo: string;
  nome: string;
  itemId: string;
  campos: MudancaCampo[];
}

const positivo = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
};

/** Peso com 3 casas (gramas), medidas com 1 casa (milimetros): diferenca menor que isso e igual. */
function iguais(campo: CampoMedida, a: number, b: number): boolean {
  const casas = campo === 'pesoBruto' || campo === 'pesoLiquido' ? 1000 : 10;
  return Math.round(a * casas) === Math.round(b * casas);
}

/** O que muda num produto: cada campo que o anuncio tem e que no Tiny esta vazio ou diferente. Funcao pura. */
export function mudancasDe(tiny: Partial<Record<CampoMedida, number | null>>, ml: ProdutoSync['ml']): MudancaCampo[] {
  const e = ml?.embalagem;
  if (!e) return [];
  const out: MudancaCampo[] = [];
  for (const campo of camposAtivos()) {
    // Copia local antiga (antes da v53) nao tem o peso liquido: so a releitura no Tiny decide.
    if (!(campo in tiny)) continue;
    const doMl = positivo(e[DO_ML[campo]]);
    if (doMl == null) continue;
    const doTiny = positivo(tiny[campo]);
    if (doTiny == null) out.push({ campo, tiny: null, ml: doMl, acao: 'preencher' });
    else if (!iguais(campo, doTiny, doMl)) out.push({ campo, tiny: doTiny, ml: doMl, acao: 'corrigir' });
  }
  return out;
}

/** Produtos simples ou kits (nao variacoes) com anuncio cujo peso ou medida falta ou difere no Tiny. */
export function diferencasDePeso(produtos: ProdutoSync[] = todosProdutos()): DiferencaPeso[] {
  const out: DiferencaPeso[] = [];
  for (const p of produtos) {
    if (p.situacao !== 'A' || p.paiId || !p.ml?.embalagem) continue;
    const campos = mudancasDe(p, p.ml);
    if (campos.length) out.push({ id: p.id, codigo: p.codigo, nome: nomeDoProduto(p), itemId: p.ml.itemId, campos });
  }
  return out.sort((a, b) => a.codigo.localeCompare(b.codigo));
}

/** Quantas variacoes tem diferenca (nao sao gravadas nesta versao, so contadas para o aviso). */
export function variacoesComDiferenca(produtos: ProdutoSync[] = todosProdutos()): number {
  return produtos.filter((p) => p.situacao === 'A' && p.paiId && p.ml?.embalagem && mudancasDe(p, p.ml).length).length;
}

/**
 * Corpo do PUT /produtos/{id}. A API v3 pede sku e descricao; as dimensoes vao completas (o que o Tiny ja
 * tinha + o que muda), para nao apagar diametro, peso liquido, embalagem ou volumes. Funcao pura.
 */
export function corpoDoPut(bruto: any, mudancas: MudancaCampo[]): Record<string, unknown> {
  const p = bruto?.produto ?? bruto ?? {};
  const atual = p.dimensoes ?? p.dimensao ?? {};
  const dimensoes: Record<string, unknown> = {};
  for (const k of ['largura', 'altura', 'comprimento', 'diametro', 'pesoLiquido', 'pesoBruto', 'quantidadeVolumes']) {
    if (atual[k] != null) dimensoes[k] = atual[k];
  }
  if (atual.embalagem && (atual.embalagem.id != null || atual.embalagem.tipo != null)) {
    dimensoes.embalagem = { ...(atual.embalagem.id != null ? { id: atual.embalagem.id } : {}), ...(atual.embalagem.tipo != null ? { tipo: atual.embalagem.tipo } : {}) };
  }
  for (const m of mudancas) dimensoes[m.campo] = m.ml;
  return { sku: p.sku ?? p.codigo, descricao: p.descricao ?? p.nome, dimensoes };
}

/** Campos do cadastro que nao podem mudar com a gravacao: se algum sumir ou mudar, a gravacao para. */
const VIGIADOS: Array<[string, (p: any) => unknown]> = [
  ['descrição', (p) => p.descricao],
  ['código (SKU)', (p) => p.sku ?? p.codigo],
  ['NCM', (p) => p.ncm],
  ['GTIN', (p) => p.gtin],
  ['unidade', (p) => p.unidade],
  ['preço de venda', (p) => p.precos?.preco ?? p.preco],
  ['preço de custo', (p) => p.precos?.precoCusto],
  ['categoria', (p) => p.categoria?.id],
  ['marca', (p) => p.marca?.id ?? p.marca?.nome],
  ['descrição complementar', (p) => p.descricaoComplementar],
];

/** O que o PUT mudou alem do peso e das medidas. Vazio = tudo certo. Funcao pura. */
export function camposAlterados(antes: any, depois: any): string[] {
  const a = antes?.produto ?? antes ?? {};
  const d = depois?.produto ?? depois ?? {};
  const norm = (v: unknown) => (v == null || v === '' ? null : typeof v === 'number' ? Math.round(v * 1000) / 1000 : String(v).trim());
  return VIGIADOS.filter(([, f]) => norm(f(a)) !== norm(f(d))).map(([nome]) => nome);
}

/** v51: id do produto pai quando o cadastro lido e de uma variacao (o Tiny so aceita gravar a variacao pelo pai). */
export function paiDoBruto(bruto: any): string | null {
  const p = bruto?.produto ?? bruto ?? {};
  const v = p.produtoPai?.id ?? p.pai?.id ?? p.idProdutoPai ?? p.idPai ?? p.produtoPaiId ?? null;
  return v != null && String(v).trim() ? String(v) : null;
}

/** v51: diz em que passo falhou e o codigo HTTP, para entender recusas como "Produto nao encontrado". */
export function explicarErro(passo: 'ler' | 'gravar', err: unknown): string {
  const status = (err as { status?: number })?.status;
  const msg = (err as Error)?.message ?? String(err);
  const onde = passo === 'ler' ? 'ao ler o produto no Tiny' : 'ao gravar no Tiny';
  if (status === 403 || /permiss/i.test(msg)) return `O Tiny recusou ${onde} (HTTP 403: ${msg}). Falta a permissão de escrita em Produtos no app do site no Tiny, ou falta reconectar o Tiny no painel depois de dar a permissão.`;
  if (status === 404) return `O Tiny respondeu "${msg}" ${onde} (HTTP 404). Use "Raio-x" na linha do produto para ver o cadastro que o Tiny devolve.`;
  return `Erro ${onde}${status ? ` (HTTP ${status})` : ''}: ${msg}`;
}

const NOMES: Record<CampoMedida, string> = { pesoBruto: 'peso bruto', pesoLiquido: 'peso líquido', altura: 'altura', largura: 'largura', comprimento: 'comprimento' };

/** v52: campos mandados que o Tiny NAO tem depois da gravacao (releitura). Funcao pura. */
export function conferirAplicados(dimsDepois: Record<string, unknown>, campos: MudancaCampo[]): CampoMedida[] {
  return campos.filter((c) => {
    const v = positivo(dimsDepois?.[c.campo]);
    return v == null || !iguais(c.campo, v, c.ml);
  }).map((c) => c.campo);
}

export interface RegistroPeso {
  em: string;
  quem: string;
  id: string;
  codigo: string;
  campos: MudancaCampo[];
  /** Cadastro do Tiny antes da gravacao, para conferir ou desfazer a mao. */
  antes?: unknown;
  /** Campos que mudaram sem querer (a gravacao parou). */
  alterados?: string[];
  /** v52: campos que o Tiny aceitou mas nao mudou (releitura). */
  naoAplicados?: CampoMedida[];
  semConferencia?: boolean;
}

function registrar(r: RegistroPeso): void {
  const lista = lerJson<RegistroPeso[]>(config.pesoTinyPath, []);
  lista.unshift(r);
  gravarJson(config.pesoTinyPath, lista.slice(0, 1000));
}

export function historicoPeso(limite = 50): RegistroPeso[] {
  return lerJson<RegistroPeso[]>(config.pesoTinyPath, []).slice(0, limite);
}

export interface ResultadoGravacao {
  id: string;
  codigo: string;
  ok: boolean;
  campos?: MudancaCampo[];
  erro?: string;
  /** O Tiny mudou outro campo junto: parar tudo e conferir. */
  alterados?: string[];
  naoAplicados?: CampoMedida[];
}

/**
 * Grava no Tiny um produto. Le o cadastro de novo antes (o Tiny pode ter mudado desde a ultima sincronizacao)
 * e so manda os campos que ainda estao vazios ou diferentes. Depois atualiza a copia local.
 */
export async function gravarUm(
  id: string,
  quem: string,
  deps: { ler?: (id: string) => Promise<any>; put?: (caminho: string, corpo: unknown) => Promise<unknown> } = {},
): Promise<ResultadoGravacao> {
  const ler = deps.ler ?? lerProdutoBruto;
  const put = deps.put ?? ((caminho: string, corpo: unknown) => tinyRequest('PUT', caminho, { body: corpo }));
  const p = todosProdutos().find((x) => x.id === id);
  if (!p) return { id, codigo: '', ok: false, erro: 'Produto não encontrado no site.' };
  if (p.paiId) return { id, codigo: p.codigo, ok: false, erro: 'Variação: grave no Tiny pelo produto pai (ainda não automático).' };
  if (!p.ml?.embalagem) return { id, codigo: p.codigo, ok: false, erro: 'O anúncio não tem peso nem medidas.' };
  let passo: 'ler' | 'gravar' = 'ler';
  try {
    const bruto = await ler(id);
    const atual = bruto?.produto ?? bruto ?? {};
    const dims = atual.dimensoes ?? atual.dimensao ?? {};
    const campos = mudancasDe({ pesoBruto: dims.pesoBruto ?? atual.pesoBruto, pesoLiquido: dims.pesoLiquido ?? atual.pesoLiquido ?? null, altura: dims.altura, largura: dims.largura, comprimento: dims.comprimento }, p.ml);
    if (!campos.length) {
      atualizarProduto({ ...p, pesoBruto: positivo(dims.pesoBruto) ?? p.pesoBruto, altura: positivo(dims.altura) ?? p.altura, largura: positivo(dims.largura) ?? p.largura, comprimento: positivo(dims.comprimento) ?? p.comprimento });
      return { id, codigo: p.codigo, ok: true, campos: [] };
    }
    passo = 'gravar';
    // v51: variacao (o cadastro lido aponta um pai) grava pela rota da variacao; o resto pela do produto.
    const pai = paiDoBruto(bruto);
    const caminho = pai ? `/produtos/${encodeURIComponent(pai)}/variacoes/${encodeURIComponent(id)}` : `/produtos/${encodeURIComponent(id)}`;
    const corpo = corpoDoPut(bruto, campos);
    if (pai) delete corpo.descricao;
    await put(caminho, corpo);
    passo = 'ler';
    // v52: rele e confere (1) que o Tiny aplicou o peso e as medidas e (2) que nada mais mudou.
    let depois: any = null;
    try {
      depois = await ler(id);
    } catch (err) {
      logger.warn(`[PESO TINY] ${p.codigo}: nao consegui reler para conferir: ${(err as Error).message}`);
    }
    const dd = depois ? ((depois?.produto ?? depois)?.dimensoes ?? {}) : null;
    const naoAplicados = dd ? conferirAplicados(dd, campos) : [];
    const alterados = depois ? camposAlterados(bruto, depois) : [];
    // Copia local fica com o que o Tiny tem de verdade (sem releitura, assume o que foi mandado).
    const novo: ProdutoSync = { ...p };
    for (const c of campos) novo[c.campo] = dd ? positivo(dd[c.campo]) : c.ml;
    atualizarProduto(novo);
    registrar({
      em: new Date().toISOString(), quem, id, codigo: p.codigo, campos, antes: atual,
      ...(alterados.length ? { alterados } : {}),
      ...(naoAplicados.length ? { naoAplicados } : {}),
      ...(depois ? {} : { semConferencia: true }),
    });
    if (alterados.length) {
      logger.error(`[PESO TINY] ${p.codigo}: o Tiny mudou tambem ${alterados.join(', ')}. Gravacao parada.`);
      return { id, codigo: p.codigo, ok: false, campos, alterados, erro: `Peso gravado, mas o Tiny mudou também: ${alterados.join(', ')}. Paramos as próximas gravações. Confira esse produto no Tiny (o cadastro de antes ficou guardado no histórico).` };
    }
    if (naoAplicados.length) {
      const tipo = (depois?.produto ?? depois)?.tipo;
      const nomes = naoAplicados.map((c) => NOMES[c]).join(', ');
      logger.warn(`[PESO TINY] ${p.codigo}: Tiny aceitou (204) mas nao mudou ${nomes}. tipo=${tipo} dimensoes depois=${JSON.stringify(dd)}`);
      return { id, codigo: p.codigo, ok: false, campos, naoAplicados, erro: `O Tiny aceitou a gravação, mas ao reler o cadastro ${nomes} continua(m) como antes${tipo ? ` (tipo do produto no Tiny: ${tipo})` : ''}. Clique em Raio-x nesta linha e me mande o print.` };
    }
    logger.info(`[PESO TINY] ${p.codigo}: ${campos.map((c) => `${c.campo} ${c.tiny ?? 'vazio'} -> ${c.ml}`).join(', ')} (${quem})${depois ? ' conferido' : ' sem conferencia'}`);
    return { id, codigo: p.codigo, ok: true, campos };
  } catch (err) {
    const erro = explicarErro(passo, err);
    logger.warn(`[PESO TINY] ${p.codigo} (id ${id}): ${erro}`);
    return { id, codigo: p.codigo, ok: false, erro };
  }
}

/** Grava varios, um por vez. Recusa enquanto a sincronizacao roda (ela regrava a lista de produtos). */
export async function gravarVarios(ids: string[], quem: string): Promise<{ resultados: ResultadoGravacao[] }> {
  if (lerEstado().rodando) throw new Error('A sincronização está rodando. Espere ela terminar e tente de novo.');
  const resultados: ResultadoGravacao[] = [];
  for (const id of ids.slice(0, 50)) {
    const r = await gravarUm(id, quem);
    resultados.push(r);
    if (r.alterados?.length) break;
  }
  return { resultados };
}

/** v51: o que o Tiny devolve hoje para o produto (so os campos que importam aqui), para conferir uma recusa. */
export async function raioXPeso(id: string, ler: (id: string) => Promise<any> = lerProdutoBruto): Promise<Record<string, unknown>> {
  const p = todosProdutos().find((x) => x.id === id);
  const base = { id, codigo: p?.codigo ?? null, tipoNoSite: p?.tipo ?? null, paiNoSite: p?.paiId ?? null, anuncio: p?.ml?.itemId ?? null, embalagemDoAnuncio: p?.ml?.embalagem ?? null };
  try {
    const bruto = await ler(id);
    const t = bruto?.produto ?? bruto ?? {};
    return { ...base, tiny: { id: t.id ?? null, sku: t.sku ?? t.codigo ?? null, descricao: t.descricao ?? null, tipo: t.tipo ?? null, situacao: t.situacao ?? null, pai: paiDoBruto(bruto), dimensoes: t.dimensoes ?? null, campos: Object.keys(t) } };
  } catch (err) {
    return { ...base, erro: explicarErro('ler', err) };
  }
}
