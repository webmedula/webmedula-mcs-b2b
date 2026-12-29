import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';
import { logger } from '../logger';
import { loadToken } from '../oauth/tokenStore';
import { anunciosLigados, lerAnuncios, lerDescricao, type AnuncioDoSku } from '../ml/anuncios';
import { detalheDaVariacao, extrairVariacoes, lerArvoreCategorias, lerDetalhe, lerEstoque, lerProdutoBruto, listarProdutos, normalizarDetalhe, type ProdutoTinyDetalhe, type ProdutoTinyResumo, type VariacaoTiny } from '../tiny/produtos';
import { gravarJson, lerJson } from './jsonFile';
import { dentroDaCategoriaSite, estaVisivel, foraDoPortal, slugify } from './catalogo';
import { conteudoDe, lerEscolhas, lerEstado, salvarEstado, salvarListaTiny, salvarProdutos, todosProdutos } from './store';
import type { ProdutoSync } from './tipos';

/**
 * Sincronizacao Tiny -> portal. SO LEITURA no Tiny: nada aqui escreve no ERP.
 *  - catalogo: lista os produtos, le o detalhe so dos novos ou alterados, baixa as fotos;
 *  - estoque: le o saldo dos produtos que aparecem no site.
 */

const MAX_IMAGENS = 6;
/** Aumente quando mudar a leitura do detalhe: os produtos gravados por versao antiga sao lidos de novo. */
export const DETALHE_VERSAO = 5;
const MAX_BYTES_IMAGEM = 6 * 1024 * 1024;

function agoraIso(): string {
  return new Date().toISOString();
}

/** Descobre o formato pelos primeiros bytes. O Tiny as vezes entrega a foto sem dizer que e imagem. */
export function formatoImagem(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (buf.toString('latin1', 0, 3) === 'GIF') return 'gif';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

async function baixarImagens(codigo: string, urls: string[], prefixo = ''): Promise<string[]> {
  fs.mkdirSync(config.mediaDir, { recursive: true });
  const nomes: string[] = [];
  for (const [i, url] of urls.slice(0, MAX_IMAGENS).entries()) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES_IMAGEM) throw new Error('imagem grande demais');
      const formato = formatoImagem(buf);
      if (!formato) throw new Error(`nao e imagem (${res.headers.get('content-type') ?? 'sem tipo'})`);
      const nome = `${prefixo}${slugify(codigo) || 'produto'}-${i + 1}.${formato}`;
      fs.writeFileSync(path.join(config.mediaDir, nome), buf);
      nomes.push(nome);
    } catch (err) {
      logger.warn(`[SYNC] Foto ${i + 1} de ${codigo} nao baixou: ${(err as Error).message}`);
    }
  }
  return nomes;
}

function mesclar(antigo: ProdutoSync | undefined, d: ProdutoTinyDetalhe): ProdutoSync {
  return {
    id: d.id,
    codigo: d.codigo,
    descricao: d.descricao,
    situacao: d.situacao,
    tipo: d.tipo,
    gtin: d.gtin,
    unidade: d.unidade,
    ncm: d.ncm,
    marca: d.marca,
    categoria: d.categoria,
    precoTiny: d.preco,
    pesoBruto: d.pesoBruto,
    pesoLiquido: d.pesoLiquido,
    altura: d.altura,
    largura: d.largura,
    comprimento: d.comprimento,
    descricaoComplementar: d.descricaoComplementar,
    dataAlteracao: d.dataAlteracao,
    imagensTiny: d.imagens,
    imagens: antigo?.imagens ?? [],
    ml: antigo?.ml,
    imagensMl: antigo?.imagensMl,
    estoque: antigo?.estoque ?? null,
    estoqueEm: antigo?.estoqueEm ?? null,
    detalheEm: agoraIso(),
    detalheVersao: DETALHE_VERSAO,
    criadoEm: antigo?.criadoEm ?? agoraIso(),
  };
}

function iguais(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Pedido de parada feito pelo painel. A sincronizacao confere entre um produto e outro. */
let pararPedido = false;
export class SyncInterrompida extends Error {
  constructor() {
    super('Sincronizacao interrompida pelo painel');
    this.name = 'SyncInterrompida';
  }
}
export function pedirParada(): boolean {
  if (!lerEstado().rodando) return false;
  pararPedido = true;
  return true;
}

/**
 * Casa cada produto com o anuncio de mesmo SKU e traz fotos, categoria e descricao. As fotos do anuncio
 * valem mais que as do cadastro do Tiny, que muitas vezes traz so uma figura generica. `aoBaixar` e chamado a cada produto que ganhou fotos, para salvar o progresso.
 */
export async function aplicarAnuncios(
  atuais: Map<string, ProdutoSync>,
  ids: Iterable<string>,
  aoBaixar: (fotos: number) => void,
  ler: () => Promise<Map<string, AnuncioDoSku>> = lerAnuncios,
): Promise<{ casados: number }> {
  const anuncios = await ler();
  let casados = 0;
  let falhasDescricao = 0;
  for (const id of ids) {
    if (pararPedido) throw new SyncInterrompida();
    const p = atuais.get(id);
    if (!p || p.situacao !== 'A' || !p.codigo) continue;
    const a = anuncios.get(p.codigo.trim().toUpperCase());
    if (!a) {
      if (p.ml) atuais.set(id, { ...p, ml: null });
      continue;
    }
    casados++;
    const mesmoAnuncio = p.ml?.itemId === a.itemId;
    let novo: ProdutoSync = {
      ...p,
      ml: {
        itemId: a.itemId,
        titulo: a.titulo,
        categoria: a.categoria,
        fotosUrl: a.fotos,
        variacao: a.variacao,
        // Analytics antigo nao manda preco: guarda o ultimo conhecido em vez de apagar.
        preco: a.preco ?? (mesmoAnuncio ? p.ml?.preco ?? null : null),
        descricao: mesmoAnuncio ? p.ml?.descricao : undefined,
        embalagem: a.embalagem ?? null,
      },
    };
    // Descricao: uma leitura por anuncio, so na primeira vez (ou quando o anuncio troca).
    if (config.mlDescricao && novo.ml!.descricao === undefined && falhasDescricao < 5) {
      try {
        novo.ml!.descricao = await lerDescricao(a.itemId);
      } catch (err) {
        falhasDescricao++;
        logger.warn(`[SYNC] Descricao do anuncio ${a.itemId} falhou: ${(err as Error).message}`);
      }
    }
    // Fotos do anuncio sempre que ele tiver: sao as que o cliente ja ve no Mercado Livre.
    const precisaFoto = a.fotos.length > 0;
    const fotosMudaram = !iguais(p.ml?.fotosUrl ?? [], a.fotos);
    let baixou = 0;
    if (precisaFoto && (fotosMudaram || !(novo.imagensMl ?? []).length)) {
      const nomes = await baixarImagens(novo.codigo, a.fotos, 'ml-');
      if (nomes.length) {
        novo = { ...novo, imagensMl: nomes };
        baixou = nomes.length;
      }
    }
    atuais.set(id, novo);
    if (baixou) aoBaixar(baixou);
  }
  return { casados };
}

/** Aumente quando mudar a leitura das variacoes: o cache e refeito. */
const VARIACOES_VERSAO = 1;
type CacheVariacoes = Record<string, { data: string | null; versao: number; pai: ProdutoTinyDetalhe; variacoes: VariacaoTiny[] }>;
export type LinhaLista = ProdutoTinyResumo & { paiId?: string | null };

/**
 * v34: a lista do Tiny so traz o produto pai dos produtos com variacoes (tipo V). Aqui o detalhe de cada pai
 * ativo e lido (so quando ele muda) e cada variacao vira uma linha da lista, com o id e o SKU dela. Assim o
 * anuncio do Mercado Livre com o SKU da cor ou da medida casa com o produto certo.
 */
export async function expandirVariacoes(
  lista: ProdutoTinyResumo[],
  ler: (id: string) => Promise<any> = lerProdutoBruto,
): Promise<{ extras: LinhaLista[]; variacaoDe: Map<string, { pai: ProdutoTinyDetalhe; v: VariacaoTiny }> }> {
  const cache = lerJson<CacheVariacoes>(config.variacoesPath, {});
  const novo: CacheVariacoes = {};
  const extras: LinhaLista[] = [];
  const variacaoDe = new Map<string, { pai: ProdutoTinyDetalhe; v: VariacaoTiny }>();
  const jaNaLista = new Set(lista.map((r) => r.id));
  let falhas = 0;
  for (const r of lista) {
    if (pararPedido) throw new SyncInterrompida();
    if (r.tipo !== 'V' || r.situacao !== 'A' || !r.id) continue;
    let c = cache[r.id];
    if (!c || c.versao !== VARIACOES_VERSAO || c.data !== (r.dataAlteracao ?? null)) {
      try {
        const bruto = await ler(r.id);
        c = { data: r.dataAlteracao ?? null, versao: VARIACOES_VERSAO, pai: normalizarDetalhe(bruto), variacoes: extrairVariacoes(bruto) };
      } catch (err) {
        falhas++;
        logger.warn(`[SYNC] Variacoes de ${r.codigo || r.id} falharam: ${(err as Error).message}`);
        if (falhas >= 8) break;
        if (!c) continue; // fica com o que foi lido da vez anterior
      }
    }
    novo[r.id] = c;
    for (const v of c.variacoes) {
      if (jaNaLista.has(v.id) || variacaoDe.has(v.id)) continue;
      const d = detalheDaVariacao(c.pai, v);
      variacaoDe.set(v.id, { pai: c.pai, v });
      extras.push({ id: v.id, codigo: v.codigo, descricao: d.descricao, situacao: r.situacao, tipo: 'V', gtin: d.gtin, unidade: r.unidade, dataAlteracao: r.dataAlteracao, paiId: r.id });
    }
  }
  gravarJson(config.variacoesPath, novo);
  return { extras, variacaoDe };
}

export function tinyConectado(): boolean {
  return !!loadToken();
}

export async function sincronizarCatalogo(relerTudo = false): Promise<void> {
  const est = lerEstado();
  if (est.rodando) throw new Error(`Ja existe uma sincronizacao rodando (${est.rodando}).`);
  if (!tinyConectado()) throw new Error('Tiny nao conectado. Entre no painel e clique em Conectar Tiny.');

  pararPedido = false;
  salvarEstado({ rodando: 'catalogo', ultimoErro: null, detalhesLidos: 0, imagensBaixadas: 0, ignorados: 0 });
  let parcial: (() => ProdutoSync[]) | null = null;
  try {
    const listaDoTiny = await listarProdutos(config.syncLimiteProdutos, (n) => salvarEstado({ lidosNoTiny: n }));
    // v34: cada variacao (cor, medida) dos produtos com variacoes entra como uma linha propria.
    salvarEstado({ fase: 'variacoes' });
    const { extras, variacaoDe } = await expandirVariacoes(listaDoTiny);
    salvarEstado({ fase: null, variacoesLidas: extras.length });
    const lista: LinhaLista[] = [...listaDoTiny, ...extras];
    // v25: a lista inteira fica guardada para a tela "Escolher produtos" do painel.
    if (lista.length) salvarListaTiny(lista.filter((r) => r.id).map((r) => ({ id: r.id, codigo: r.codigo, descricao: r.descricao, tipo: r.tipo, situacao: r.situacao, paiId: r.paiId ?? null })));
    const escolhas = lerEscolhas();
    let tiradosNoPainel = 0;
    const atuais = new Map(todosProdutos().map((p) => [p.id, p]));
    parcial = () => [...atuais.values()];
    const vistos = new Set<string>();
    let detalhes = 0;
    let fotos = 0;
    let falhas = 0;
    let falhasSeguidas = 0;

    let ignorados = 0;
    const regra = JSON.stringify([config.tiposOcultos, config.nomesOcultos, config.codigosPermitidos, config.categoriaSite, config.soComAnuncio]);
    // Categoria do site: a arvore do Tiny da o caminho completo de cada categoria pelo id.
    let arvore: Map<string, string> | null = null;
    if (config.categoriaSite) {
      try {
        arvore = await lerArvoreCategorias();
      } catch (err) {
        logger.warn(`[SYNC] Arvore de categorias nao veio (${(err as Error).message}); usando o caminho que vem no produto.`);
      }
    }
    let foraCategoria = 0;
    // Quem esta fora da categoria e lembrado para nao reler o detalhe toda vez; uma vez por dia (ou pelo
    // botao do painel) a memoria e refeita, caso o Tiny nao mude a data do produto ao trocar a categoria.
    const memoriaVelha = !est.foraCategoriaEm || Date.now() - new Date(est.foraCategoriaEm).getTime() > 24 * 60 * 60 * 1000;
    const esquecerCategoria = !!config.categoriaSite && (relerTudo || memoriaVelha);
    // Com B2B_SO_COM_ANUNCIO, os anuncios sao lidos ANTES: produto sem anuncio nem tem o detalhe lido.
    // v28: junto com B2B_CATEGORIA_SITE as duas regras somam: entra quem tem anuncio OU esta na categoria.
    // Se o analytics falhar aqui, a sincronizacao para sem mexer em nada (melhor do que esvaziar o site).
    let anuncios: Map<string, AnuncioDoSku> | null = null;
    if (config.soComAnuncio && anunciosLigados()) {
      salvarEstado({ fase: 'anuncios' });
      anuncios = await lerAnuncios();
      if (anuncios.size === 0) throw new Error('O analytics nao devolveu nenhum anuncio; nada foi alterado.');
      salvarEstado({ fase: null });
    }
    let semAnuncio = 0;
    const temAnuncio = (codigo: string | null | undefined) => !!anuncios && anuncios.has((codigo || '').trim().toUpperCase());
    const foraAntes = est.foraRegra === regra && !relerTudo ? est.foraIds ?? {} : {};
    const foraIds: Record<string, string> = {};
    const apagarFotos = (p: ProdutoSync | undefined) => {
      for (const nome of [...(p?.imagens ?? []), ...(p?.imagensMl ?? [])]) fs.rmSync(path.join(config.mediaDir, nome), { force: true });
    };

    for (const r of lista) {
      if (pararPedido) throw new SyncInterrompida();
      if (!r.id) continue;
      // v25: escolha do painel vale mais que as regras. Tirado: nem le. Colocado: entra mesmo fora das regras.
      const escolha = escolhas[r.id];
      if (escolha && !escolha.entra) {
        if (r.situacao === 'A') tiradosNoPainel++;
        apagarFotos(atuais.get(r.id));
        atuais.delete(r.id);
        continue;
      }
      const escolhido = !!escolha;
      // Fora das regras do portal (tipo ou comeco do nome): nao le detalhe, nao baixa foto, nao guarda.
      // Fora da categoria do site, ja conferido numa rodada anterior e sem alteracao desde entao.
      if (!escolhido && !esquecerCategoria && !temAnuncio(r.codigo) && foraAntes[r.id] === `C|${r.dataAlteracao ?? ''}`) {
        foraIds[r.id] = foraAntes[r.id];
        if (r.situacao === 'A') foraCategoria++;
        continue;
      }
      const comAnuncio = temAnuncio(r.codigo);
      const jaConferido = !comAnuncio && foraAntes[r.id] !== undefined && foraAntes[r.id] === (r.dataAlteracao ?? '');
      if (!escolhido && (jaConferido || foraDoPortal(r.tipo, r.descricao, r.codigo, comAnuncio))) {
        foraIds[r.id] = r.dataAlteracao ?? '';
        if (r.situacao === 'A') ignorados++;
        apagarFotos(atuais.get(r.id));
        atuais.delete(r.id);
        continue;
      }
      if (!escolhido && anuncios && !config.categoriaSite && !comAnuncio) {
        if (r.situacao === 'A') semAnuncio++;
        apagarFotos(atuais.get(r.id));
        atuais.delete(r.id);
        continue;
      }
      vistos.add(r.id);
      const antigo = atuais.get(r.id);
      // Compara com a data que veio na lista da vez anterior; o detalhe pode trazer a mesma data em outro formato.
      const dataAntes = antigo?.listaAlteracao !== undefined ? antigo.listaAlteracao : antigo?.dataAlteracao;
      const mudou = esquecerCategoria || !antigo || !antigo.detalheEm || antigo.detalheVersao !== DETALHE_VERSAO || (!!r.dataAlteracao && r.dataAlteracao !== dataAntes);
      if (r.situacao !== 'A' && !antigo) continue; // inativo que nunca entrou: ignora
      // v28: entrou pelo anuncio, nao tem categoria do site e o anuncio acabou: sai, mesmo sem mudanca no Tiny.
      if (!escolhido && antigo && anuncios && config.categoriaSite && !comAnuncio && !dentroDaCategoriaSite(antigo.categoria)) {
        foraIds[r.id] = `C|${r.dataAlteracao ?? ''}`;
        if (r.situacao === 'A') foraCategoria++;
        apagarFotos(antigo);
        atuais.delete(r.id);
        vistos.delete(r.id);
        continue;
      }
      if (!mudou && antigo) {
        let atual = antigo.situacao !== r.situacao ? { ...antigo, situacao: r.situacao } : antigo;
        if (atual.listaAlteracao === undefined) atual = { ...atual, listaAlteracao: r.dataAlteracao };
        // Fotos que nao baixaram numa rodada anterior: tenta de novo.
        if (atual.situacao === 'A' && atual.imagensTiny.length && !atual.imagens.length) {
          const baixadas = await baixarImagens(atual.codigo, atual.imagensTiny);
          if (baixadas.length) {
            atual = { ...atual, imagens: baixadas };
            fotos += baixadas.length;
          }
        }
        if (atual !== antigo) atuais.set(r.id, atual);
        continue;
      }
      let d: ProdutoTinyDetalhe;
      const daVariacao = variacaoDe.get(r.id);
      try {
        // v34: a variacao usa o detalhe do pai (ja lido), com o SKU, o nome e o preco dela.
        d = daVariacao ? detalheDaVariacao(daVariacao.pai, daVariacao.v) : await lerDetalhe(r.id);
        falhasSeguidas = 0;
      } catch (err) {
        // Um produto que nao respondeu nao derruba a sincronizacao: fica para a proxima rodada.
        falhas++;
        falhasSeguidas++;
        logger.warn(`[SYNC] Detalhe de ${r.codigo || r.id} falhou: ${(err as Error).message}`);
        if (falhasSeguidas >= 8) throw err;
        continue;
      }
      detalhes++;
      // A lista nem sempre traz o tipo: confere de novo com o detalhe antes de baixar fotos.
      if (!escolhido && foraDoPortal(d.tipo, d.descricao, d.codigo, comAnuncio)) {
        foraIds[r.id] = r.dataAlteracao ?? '';
        if (d.situacao === 'A') ignorados++;
        apagarFotos(antigo);
        atuais.delete(r.id);
        vistos.delete(r.id);
        continue;
      }
      // Categoria do site: quem nao esta nela (ou numa subcategoria) nao entra e nao e guardado.
      if (config.categoriaSite) {
        const caminho = (d.categoriaId && arvore?.get(d.categoriaId)) || d.categoria;
        if (!escolhido && !comAnuncio && !dentroDaCategoriaSite(caminho)) {
          foraIds[r.id] = `C|${r.dataAlteracao ?? ''}`;
          if (d.situacao === 'A') foraCategoria++;
          if (detalhes % 25 === 0) salvarEstado({ detalhesLidos: detalhes, foraCategoria });
          apagarFotos(antigo);
          atuais.delete(r.id);
          vistos.delete(r.id);
          continue;
        }
        d.categoria = caminho;
      }
      const novo = mesclar(antigo, d);
      novo.listaAlteracao = r.dataAlteracao;
      novo.paiId = r.paiId ?? null;
      if (daVariacao?.v.estoque && !novo.estoqueEm) novo.estoque = daVariacao.v.estoque;
      if (d.imagens.length && (!antigo || !iguais(antigo.imagensTiny, d.imagens) || !antigo.imagens.length)) {
        novo.imagens = await baixarImagens(novo.codigo, d.imagens);
        fotos += novo.imagens.length;
      } else if (!d.imagens.length && novo.imagens.length) {
        // O cadastro ficou sem foto (ou so tinha a figura generica): tira a que estava guardada.
        for (const nome of novo.imagens) fs.rmSync(path.join(config.mediaDir, nome), { force: true });
        novo.imagens = [];
      }
      atuais.set(r.id, novo);
      if (detalhes % 25 === 0) {
        salvarProdutos([...atuais.values()]);
        salvarEstado({ detalhesLidos: detalhes, imagensBaixadas: fotos, ignorados, foraCategoria });
      }
    }

    // Fotos, categoria e descricao que ficam no anuncio do Mercado Livre.
    if (anunciosLigados()) {
      salvarProdutos([...atuais.values()]);
      salvarEstado({ detalhesLidos: detalhes, imagensBaixadas: fotos, ignorados, fase: 'anuncios' });
      try {
        const jaLidos = anuncios;
        const r = await aplicarAnuncios(atuais, vistos, (n) => {
          fotos += n;
          salvarProdutos([...atuais.values()]);
          salvarEstado({ imagensBaixadas: fotos });
        }, jaLidos ? async () => jaLidos : lerAnuncios);
        salvarEstado({ anunciosCasados: r.casados, anunciosErro: null });
      } catch (err) {
        if (err instanceof SyncInterrompida) throw err;
        // Analytics fora do ar nao derruba a sincronizacao do Tiny.
        logger.warn(`[SYNC] Anuncios: ${(err as Error).message}`);
        salvarEstado({ anunciosErro: (err as Error).message });
      }
    }

    // v34: produto pai cujas variacoes estao no site sai, para o mesmo produto nao aparecer duas vezes.
    const paisNoSite = new Set([...atuais.values()].filter((p) => p.paiId && p.situacao === 'A').map((p) => p.paiId as string));
    for (const id of paisNoSite) {
      if (escolhas[id] || !atuais.has(id)) continue;
      apagarFotos(atuais.get(id));
      atuais.delete(id);
      vistos.delete(id);
    }

    // Sumiu da lista do Tiny: marca como excluido (sai do site, mas guarda o conteudo do painel).
    if (listaDoTiny.length < config.syncLimiteProdutos) {
      for (const [id, p] of atuais) if (!vistos.has(id) && p.situacao === 'A') atuais.set(id, { ...p, situacao: 'E' });
    }

    salvarProdutos([...atuais.values()]);
    salvarEstado({
      ultimoCatalogo: agoraIso(),
      lidosNoTiny: listaDoTiny.length,
      detalhesLidos: detalhes,
      imagensBaixadas: fotos,
      ignorados,
      foraRegra: regra,
      foraIds,
      semAnuncio,
      foraCategoria,
      foraCategoriaEm: esquecerCategoria || !est.foraCategoriaEm ? agoraIso() : est.foraCategoriaEm,
      fase: null,
    });
    if (falhas) salvarEstado({ ultimoErro: `catalogo: ${falhas} produto(s) nao responderam e ficam para a proxima sincronizacao` });
    logger.info(`[SYNC] Catalogo: ${listaDoTiny.length} no Tiny (+${extras.length} variacoes), ${detalhes} detalhe(s) lidos, ${fotos} foto(s), ${falhas} falha(s).`);
  } catch (err) {
    if (parcial) salvarProdutos(parcial());
    if (err instanceof SyncInterrompida) logger.info('[SYNC] Catalogo interrompido pelo painel; o que ja foi lido ficou salvo.');
    else salvarEstado({ ultimoErro: `catalogo: ${(err as Error).message}` });
    throw err;
  } finally {
    pararPedido = false;
    salvarEstado({ rodando: null, fase: null });
  }
}

async function estoqueDaVariacao(paiId: string, id: string, paisLidos: Map<string, VariacaoTiny[]>) {
  let vars = paisLidos.get(paiId);
  if (!vars) {
    vars = extrairVariacoes(await lerProdutoBruto(paiId));
    paisLidos.set(paiId, vars);
  }
  return vars.find((v) => v.id === id)?.estoque ?? null;
}

export async function sincronizarEstoque(): Promise<number> {
  const est = lerEstado();
  if (est.rodando) return 0;
  if (!tinyConectado()) return 0;
  pararPedido = false;
  salvarEstado({ rodando: 'estoque' });
  let lidos = 0;
  try {
    const mapa = new Map(todosProdutos().map((p) => [p.id, p]));
    const alvo = [...mapa.values()].filter((p) => estaVisivel(p, conteudoDe(p.codigo)));
    const paisLidos = new Map<string, VariacaoTiny[]>();
    for (const p of alvo) {
      if (pararPedido) break;
      try {
        let e: Awaited<ReturnType<typeof lerEstoque>>;
        try {
          e = await lerEstoque(p.id);
        } catch (err) {
          // v34: variacao que o estoque do Tiny nao aceita pelo id: usa o saldo que vem no detalhe do pai.
          if (!p.paiId) throw err;
          e = await estoqueDaVariacao(p.paiId, p.id, paisLidos);
          if (!e) throw err;
        }
        mapa.set(p.id, { ...p, estoque: e, estoqueEm: agoraIso() });
        lidos++;
        if (lidos % 50 === 0) salvarProdutos([...mapa.values()]);
      } catch (err) {
        logger.warn(`[SYNC] Estoque de ${p.codigo} falhou: ${(err as Error).message}`);
      }
    }
    salvarProdutos([...mapa.values()]);
    if (pararPedido) {
      logger.info('[SYNC] Estoque interrompido pelo painel.');
      return lidos;
    }
    salvarEstado({ ultimoEstoque: agoraIso() });
    logger.info(`[SYNC] Estoque atualizado em ${lidos} produto(s).`);
    return lidos;
  } catch (err) {
    salvarEstado({ ultimoErro: `estoque: ${(err as Error).message}` });
    throw err;
  } finally {
    pararPedido = false;
    salvarEstado({ rodando: null });
  }
}

/** Liga os relogios. Na subida, destrava um "rodando" que ficou de um processo que caiu. */
export function iniciarAgendador(): void {
  if (lerEstado().rodando) salvarEstado({ rodando: null });
  const rodarCatalogo = () =>
    sincronizarCatalogo()
      .then(() => sincronizarEstoque())
      .catch((e) => logger.warn('[SYNC] catalogo:', (e as Error).message));
  const rodarEstoque = () => sincronizarEstoque().catch((e) => logger.warn('[SYNC] estoque:', (e as Error).message));

  setTimeout(() => {
    if (tinyConectado()) rodarCatalogo();
  }, 20_000).unref();
  setInterval(rodarCatalogo, config.syncProdutosHoras * 60 * 60 * 1000).unref();
  setInterval(rodarEstoque, config.syncEstoqueMinutos * 60 * 1000).unref();
}
