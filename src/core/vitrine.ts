import { config } from '../config';
import { anunciosCitados, estaVisivel, filtrarCatalogo, paraPublico, slugify, type FiltrosCatalogo, descricaoDoAnuncio } from './catalogo';
import { produtosDemo } from './demo';
import { todoConteudo, todosProdutos } from './store';
import type { ConteudoProduto, ProdutoPublico, ProdutoSync } from './tipos';

/** Junta o que veio do Tiny com o que a equipe preencheu no painel. */
export function fonte(): { produtos: ProdutoSync[]; conteudo: Record<string, ConteudoProduto>; demo: boolean } {
  const produtos = todosProdutos();
  const conteudo = todoConteudo();
  if (produtos.length === 0 && config.demo) {
    const d = produtosDemo();
    const mesclado: Record<string, ConteudoProduto> = { ...d.conteudo };
    for (const [k, v] of Object.entries(conteudo)) mesclado[k] = { ...mesclado[k], ...v };
    return { produtos: d.produtos, conteudo: mesclado, demo: true };
  }
  return { produtos, conteudo, demo: false };
}

/** O que ainda falta configurar no servidor para a loja vender. Aparece no painel. */
export function faltaParaVender(): string[] {
  const falta: string[] = [];
  if (!config.mpAccessToken) falta.push('MP_ACCESS_TOKEN (Access Token do Mercado Pago)');
  if (!config.melhorEnvioToken) falta.push('MELHOR_ENVIO_TOKEN (token do Melhor Envio)');
  if (config.cepOrigem.length !== 8) falta.push('CEP_ORIGEM (CEP de onde os pedidos saem)');
  if (!/^https:\/\//.test(config.publicUrl)) falta.push('PUBLIC_URL com https (ex.: https://mcs.ind.br)');
  return falta;
}

/** A loja so vende quando ha como receber e como calcular o frete (ou em modo demonstracao). */
export function lojaLigada(): boolean {
  return fonte().demo || faltaParaVender().length === 0;
}

export function vitrine(): Array<{ pub: ProdutoPublico; criadoEm: string }> {
  const { produtos, conteudo } = fonte();
  const agora = Date.now();
  // Enquanto a loja nao esta ligada, o site nao mostra preco nem deixa comprar: segue so como catalogo.
  const ligada = lojaLigada();
  return produtos
    .filter((p) => estaVisivel(p, conteudo[p.codigo.toUpperCase()]))
    .map((p) => {
      const pub = paraPublico(p, conteudo[p.codigo.toUpperCase()], agora);
      return { pub: ligada ? pub : { ...pub, preco: null, precoDe: null, seloPreco: null, precoPix: null, compravel: false, atacado: false }, criadoEm: p.criadoEm };
    });
}

export function buscarCatalogo(f: FiltrosCatalogo) {
  return filtrarCatalogo(vitrine(), f);
}

export function produtoPublico(codigo: string): { produto: ProdutoPublico; relacionados: ProdutoPublico[] } | null {
  const todos = vitrine();
  const alvo = todos.find((x) => x.pub.codigo.toUpperCase() === codigo.trim().toUpperCase());
  if (!alvo) return null;
  const { conteudo } = fonte();
  const manuais = (conteudo[alvo.pub.codigo.toUpperCase()]?.relacionados ?? []).map((c) => c.toUpperCase());
  const porCodigo = new Map(todos.map((x) => [x.pub.codigo.toUpperCase(), x.pub]));
  const relacionados: ProdutoPublico[] = manuais.map((c) => porCodigo.get(c)).filter((p): p is ProdutoPublico => !!p);
  const bruto = fonte().produtos.find((p) => p.codigo.toUpperCase() === alvo.pub.codigo.toUpperCase());
  // v45: produto que a descricao indicava por link do Mercado Livre (ex.: o par da lanterna) vem primeiro aqui.
  const citados = bruto ? anunciosCitados(bruto) : [];
  if (citados.length) {
    for (const p of fonte().produtos) {
      const pub = p.ml?.itemId && citados.includes(p.ml.itemId.replace('-', '')) ? porCodigo.get(p.codigo.toUpperCase()) : undefined;
      if (pub && pub !== alvo.pub && !relacionados.includes(pub)) relacionados.push(pub);
    }
  }
  for (const x of todos) {
    if (relacionados.length >= 8) break;
    if (x.pub.codigo === alvo.pub.codigo || relacionados.includes(x.pub)) continue;
    if (x.pub.linhaSlug === alvo.pub.linhaSlug) relacionados.push(x.pub);
  }
  const descricao = bruto ? descricaoDoAnuncio(bruto) : '';
  return { produto: descricao ? { ...alvo.pub, descricao } : alvo.pub, relacionados };
}

/** Dados da pagina inicial. */
export function resumoInicio() {
  const todos = vitrine();
  const linhas = new Map<string, { nome: string; slug: string; total: number; imagem: string | null }>();
  const aplicacoes = new Map<string, number>();
  let emEstoque = 0;
  for (const { pub } of todos) {
    if (pub.disponibilidade.faixa !== 'consulta') emEstoque++;
    const l = linhas.get(pub.linhaSlug) ?? { nome: pub.linha, slug: pub.linhaSlug, total: 0, imagem: null };
    l.total++;
    if (!l.imagem && pub.imagens[0]) l.imagem = pub.imagens[0];
    linhas.set(pub.linhaSlug, l);
    for (const a of pub.aplicacoes) if (a !== 'Universal') aplicacoes.set(a, (aplicacoes.get(a) || 0) + 1);
  }
  const destaques = todos.filter((x) => x.pub.destaque).map((x) => x.pub);
  const lancamentos = [...todos]
    .filter((x) => x.pub.lancamento)
    .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm))
    .map((x) => x.pub);
  return {
    totalProdutos: todos.length,
    emEstoque,
    linhas: [...linhas.values()].sort((a, b) => b.total - a.total),
    aplicacoes: [...aplicacoes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([nome, total]) => ({ nome, slug: slugify(nome), total })),
    destaques: (destaques.length ? destaques : todos.map((x) => x.pub)).slice(0, 8),
    lancamentos: lancamentos.slice(0, 8),
  };
}

/** v43: todos os produtos de uma vez, por departamento, so com o que o catalogo online mostra. */
export function catalogoOnline() {
  const deps = new Map<string, { nome: string; slug: string; itens: unknown[] }>();
  const ordenados = vitrine().map((x) => x.pub).sort((a, b) => Number(b.compravel) - Number(a.compravel) || a.nome.localeCompare(b.nome, 'pt-BR'));
  for (const p of ordenados) {
    const d = deps.get(p.linhaSlug) ?? { nome: p.linha, slug: p.linhaSlug, itens: [] };
    d.itens.push({
      codigo: p.codigo,
      nome: p.nome,
      detalhe: [p.tensao, p.cor, p.lado].filter(Boolean).join(', '),
      imagem: p.imagens[0] ?? null,
      preco: p.compravel ? p.preco : null,
      precoDe: p.compravel ? p.precoDe : null,
      precoPix: p.compravel ? p.precoPix : null,
      multiplo: p.multiploVenda,
      compravel: p.compravel && p.preco != null,
      atacado: p.atacado,
      busca: [...p.aplicacoes, ...p.codigosOriginais].join(' '),
    });
    deps.set(p.linhaSlug, d);
  }
  return [...deps.values()].sort((a, b) => b.itens.length - a.itens.length || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Categorias com mais produtos, para o menu do site (cresce sozinho conforme o Tiny). */
export function categoriasMenu(limite = 6): { nome: string; slug: string }[] {
  return resumoInicio()
    .linhas.slice(0, limite)
    .map(({ nome, slug }) => ({ nome, slug }));
}
