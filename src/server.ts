import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { config } from './config';
import { logger } from './logger';
import { buildAuthorizationUrl, exchangeCodeForToken, getAuthStatus, isValidState } from './oauth/oauthClient';
import { cnpjValido, consultarReceita } from './core/cnpj';
import { criarCadastro, decidirCadastro, ErroCadastro, TIPOS_CLIENTE } from './core/cadastros';
import { apagarContatoChat, ErroContato, listarContatosChat, marcarContatoChat, registrarContatoChat, validarContato } from './core/contatosChat';
import { estaVisivel } from './core/catalogo';
import { conteudoParaCsv, linhasParaConteudo } from './core/planilha';
import { conteudoDe, lerEstado, listarCadastros, salvarConteudo, todosProdutos } from './core/store';
import { formatoImagem, pedirParada, sincronizarCatalogo, sincronizarEstoque, tinyConectado } from './core/sync';
import { fotosDoProduto, raioX, slugify } from './core/catalogo';
import { feedMerchant } from './core/merchant';
import { buscarCatalogo, catalogoOnline, categoriasMenu, fonte, produtoPublico, resumoInicio, vitrine } from './core/vitrine';
import { lerProdutoBruto, listarProdutos } from './tiny/produtos';
import type { ConteudoProduto, ProdutoPublico } from './core/tipos';
import { aplicarMeta, escaparHtml, metaCatalogo, metaInicio, metaProduto, type MetaPagina } from './core/seo';
import { faltaParaVender, lojaLigada, montarCarrinho } from './loja/carrinho';
import { atacadoConhecido, atacadoLigado, verificarAtacado, type ResultadoAtacado } from './loja/atacado';
import { cotarFrete } from './loja/frete';
import { acharPedido, cancelarPedido, conferirPagamento, criarEncomenda, criarPedido, enviarAoTiny, marcarEncomenda, pagarNoSite, pedidoParaCliente, receberAvisoMp } from './loja/pedidos';
import { checkoutTransparente } from './loja/mercadoPago';
import { ErroLoja } from './loja/tipos';
import { listarEncomendas, listarPedidos } from './core/store';
import { registrarVisita, resumoVisitas } from './core/visitas';
import { escolher, listaParaEscolher } from './core/escolher';
import { aplicarCupom, hojeBr, lerRegras, normalizarRegras, salvarRegras, slugDep } from './core/precos';
import { departamentoDe, medidasDoProduto, precoDoSite } from './core/catalogo';
import { NOVIDADES } from './core/novidades';
import { diferencasDePeso, gravarVarios, historicoPeso, raioXPeso, variacoesComDiferenca } from './core/pesoTiny';
import { anunciosFora } from './core/anunciosFora';
import { alterarUsuario, apagarUsuario, criarUsuario, entrar, ErroUsuario, listarUsuarios, quemE, sairDaSessao, type QuemEntrou } from './core/usuarios';
import { anunciosLigados, lerAnunciosCompleto } from './ml/anuncios';
import { chatLigado, perguntarAoBot } from './core/chat';
import { apagarAbandonado, fecharRascunho, listaDeAbandonados, marcarAbandonado, registrarRascunho } from './loja/abandonados';

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function senhaConfere(recebida: string | undefined): boolean {
  if (!config.adminPassword || !recebida) return false;
  const a = Buffer.from(crypto.createHash('sha256').update(recebida).digest('hex'));
  const b = Buffer.from(crypto.createHash('sha256').update(config.adminPassword).digest('hex'));
  return crypto.timingSafeEqual(a, b);
}

const quemPorPedido = new WeakMap<FastifyRequest, QuemEntrou>();
const DONO: QuemEntrou = { id: null, nome: 'Senha principal', papel: 'admin' };

/** Quem esta usando o painel: a senha principal (dono) ou a sessao de um usuario (v30). */
function quemEntrou(req: FastifyRequest): QuemEntrou | null {
  const chave = req.headers['x-admin-key'];
  const valor = typeof chave === 'string' ? chave : undefined;
  if (senhaConfere(valor)) return DONO;
  return quemE(valor);
}

async function exigirAdmin(req: FastifyRequest, reply: FastifyReply) {
  const quem = quemEntrou(req);
  if (!quem) {
    return reply.code(401).send({ erro: config.adminPassword ? 'Usuário ou senha incorretos, ou o acesso expirou. Entre de novo.' : 'Defina ADMIN_PASSWORD no servidor para usar o painel.' });
  }
  quemPorPedido.set(req, quem);
}

/** Telas que so o administrador usa (usuarios do painel). */
async function exigirGerente(req: FastifyRequest, reply: FastifyReply) {
  if (quemPorPedido.get(req)?.papel !== 'admin') return reply.code(403).send({ erro: 'Só um administrador pode fazer isso.' });
}

/** Limite simples por IP para as rotas publicas que chamam servico externo (CNPJ, cadastro). */
const contagem = new Map<string, { n: number; desde: number }>();
function limitar(req: FastifyRequest, max: number, janelaMs = 60 * 60 * 1000): boolean {
  const chave = `${req.routeOptions.url}|${req.ip}`;
  const agora = Date.now();
  const c = contagem.get(chave);
  if (!c || agora - c.desde > janelaMs) {
    contagem.set(chave, { n: 1, desde: agora });
    return true;
  }
  c.n++;
  return c.n <= max;
}

function texto(v: unknown, max = 300): string | undefined {
  if (v == null) return undefined;
  return String(v).trim().slice(0, max);
}

function listaTexto(v: unknown, max = 60): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.map((x) => String(x).trim().slice(0, 120)).filter(Boolean).slice(0, max);
}

/** Aceita do painel so os campos conhecidos, com tamanho limitado. */
export function limparConteudo(b: any): ConteudoProduto {
  const c: ConteudoProduto = {};
  if (typeof b.visivel === 'boolean') c.visivel = b.visivel;
  if (typeof b.destaque === 'boolean') c.destaque = b.destaque;
  if (typeof b.lancamento === 'boolean') c.lancamento = b.lancamento;
  for (const k of ['nome', 'linha', 'tensao', 'tecnologia', 'cor', 'lado'] as const) {
    const v = texto(b[k], 160);
    if (v !== undefined) c[k] = v;
  }
  const resumo = texto(b.resumo, 1500);
  if (resumo !== undefined) c.resumo = resumo;
  const ap = listaTexto(b.aplicacoes);
  if (ap) c.aplicacoes = ap;
  const refs = listaTexto(b.codigosOriginais);
  if (refs) c.codigosOriginais = refs;
  const rel = listaTexto(b.relacionados, 12);
  if (rel) c.relacionados = rel.map((x) => x.toUpperCase());
  if (Array.isArray(b.ficha)) {
    c.ficha = b.ficha
      .map((i: any) => ({ rotulo: String(i?.rotulo ?? '').trim().slice(0, 60), valor: String(i?.valor ?? '').trim().slice(0, 200) }))
      .filter((i: any) => i.rotulo && i.valor)
      .slice(0, 30);
  }
  if (b.multiploVenda !== undefined) {
    const m = Number(b.multiploVenda);
    c.multiploVenda = Number.isInteger(m) && m > 0 ? m : 1;
  }
  return c;
}

export async function buildServer() {
  const app = Fastify({ logger: false, trustProxy: true, bodyLimit: 2 * 1024 * 1024 });

  app.addContentTypeParser('text/csv', { parseAs: 'string' }, (_req, body, done) => done(null, body));
  app.addContentTypeParser('text/plain', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  await app.register(fastifyStatic, { root: PUBLIC_DIR, prefix: '/', index: false, wildcard: true });
  fs.mkdirSync(config.mediaDir, { recursive: true });
  await app.register(fastifyStatic, {
    root: path.resolve(config.mediaDir),
    prefix: '/media/',
    decorateReply: false,
    maxAge: '7d',
  });

  // Paginas com endereco limpo
  // Os arquivos de script e estilo levam a versao no endereco, para o navegador nunca usar um antigo depois de uma atualizacao.
  const selo = encodeURIComponent(config.appVersion.split(' ')[0]);
  const htmlPronto = new Map<string, string>();
  const lerHtml = (arquivo: string) => {
    let html = htmlPronto.get(arquivo);
    if (html === undefined) {
      html = fs
        .readFileSync(path.join(PUBLIC_DIR, arquivo), 'utf8')
        .replace(/(src|href)="(\/(?:js|css)\/[^"?]+)"/g, `$1="$2?v=${selo}"`);
      htmlPronto.set(arquivo, html);
    }
    return html;
  };
  // v36: cada pagina recebe titulo, descricao, canonical, Open Graph e JSON-LD montados no servidor (SEO).
  // v45: textos de "loja ligada" ja saem certos do servidor (antes so o JavaScript trocava, e o Google lia "so Pix").
  const textosDaLoja = (html: string) => {
    const ligada = lojaLigada();
    return html.replace(/(data-loja="(sim|nao)")(?: hidden)?/g, (_t, attr: string, v: string) => ((v === 'sim') === ligada ? attr : `${attr} hidden`));
  };
  const pagina =
    (arquivo: string, meta: (req: FastifyRequest) => MetaPagina | null) => async (req: FastifyRequest, reply: FastifyReply) => {
      const m = meta(req);
      if (!m) return reply.code(404).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(lerHtml('404.html'));
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(aplicarMeta(textosDaLoja(lerHtml(arquivo)), m));
    };
  const fixa = (titulo: string, descricao: string, caminho: string, naoIndexar = false) => () => ({ titulo, descricao, caminho, naoIndexar });
  const nome = config.empresaNome;
  app.get('/', pagina('index.html', () => metaInicio()));
  app.get(
    '/catalogo',
    pagina('catalogo.html', (req) => {
      const q = req.query as Record<string, string | undefined>;
      const slug = String(q.linha ?? '').trim();
      const linha = slug ? categoriasMenu(1000).find((c) => c.slug === slug) ?? null : null;
      const r = buscarCatalogo({ linha: linha?.slug, porPagina: 1 });
      const imagem = (r.itens as ProdutoPublico[])[0]?.imagens?.[0] ?? null;
      const m = metaCatalogo(linha, r.total, imagem);
      // Busca interna e filtros nao entram no Google: o canonical aponta para a linha ou para o catalogo.
      if (q.q) m.naoIndexar = true;
      return m;
    }),
  );
  app.get(
    '/produto/:codigo',
    pagina('produto.html', (req) => {
      const r = produtoPublico((req.params as { codigo: string }).codigo);
      return r ? metaProduto(r.produto) : null;
    }),
  );
  // v43: catalogo online, com todos os produtos numa pagina e o pedido montado ali mesmo.
  app.get('/catalogo-online', pagina('catalogo-online.html', fixa(`Catálogo online · ${nome}`, `Todos os produtos da ${nome} numa página só: escolha as quantidades e feche o pedido com CPF ou CNPJ.`, '/catalogo-online')));
  app.get('/cadastro', pagina('cadastro.html', fixa(`Criar cadastro · ${nome}`, `Cadastre-se na ${nome} com CPF ou CNPJ e compre com condições para você e para a sua empresa.`, '/cadastro')));
  app.get('/como-comprar', pagina('como-comprar.html', fixa(`Como comprar · ${nome}`, `Veja como comprar na ${nome}: pagamento pelo Mercado Pago, frete calculado na hora e atendimento pelo WhatsApp.`, '/como-comprar')));
  // v40: politicas da loja (exigidas pelo Google Merchant). Os dados da empresa entram no servidor, para o Google ler o texto completo.
  const politica = (arquivo: string, titulo: string, descricao: string, caminho: string) => async (_req: FastifyRequest, reply: FastifyReply) => {
    const e = escaparHtml;
    const troca: Record<string, string> = {
      RAZAO: e(config.empresaRazao),
      CNPJ: e(config.empresaCnpj),
      EMAIL: e(config.emailAtendimento),
      SEDE: config.empresaEndereco ? `, com sede em ${e(config.empresaEndereco)}` : '',
      ENDERECO_LINHA: config.empresaEndereco ? `<br>${e(config.empresaEndereco)}` : '',
      TELEFONE_LINHA: config.telefone ? `<br>Telefone e WhatsApp: ${e(config.telefone)}` : '',
      TELEFONE_FRASE: config.telefone ? ` ou chame no telefone ou WhatsApp ${e(config.telefone)}` : '',
    };
    const html = lerHtml(arquivo).replace(/\{\{([A-Z_]+)\}\}/g, (tudo, chave: string) => troca[chave] ?? tudo);
    return reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(aplicarMeta(html, { titulo: `${titulo} · ${nome}`, descricao, caminho }));
  };
  app.get('/trocas-e-devolucoes', politica('trocas-e-devolucoes.html', 'Trocas, devoluções e reembolso', `Política de trocas, devoluções e reembolso da ${nome}: 7 dias para desistir da compra, frete de devolução grátis e garantia legal.`, '/trocas-e-devolucoes'));
  app.get('/politica-de-privacidade', politica('politica-de-privacidade.html', 'Política de privacidade', `Como a ${nome} coleta, usa e protege os seus dados pessoais, conforme a LGPD.`, '/politica-de-privacidade'));
  app.get('/termos-de-uso', politica('termos-de-uso.html', 'Termos de uso', `Regras para navegar e comprar no site da ${nome}: cadastro, preços, pagamento, entrega e garantia.`, '/termos-de-uso'));
  app.get('/carrinho', pagina('carrinho.html', fixa(`Carrinho · ${nome}`, 'Seu carrinho.', '/carrinho', true)));
  app.get('/finalizar', pagina('finalizar.html', fixa(`Finalizar compra · ${nome}`, 'Finalizar compra.', '/finalizar', true)));
  app.get('/pedido/:numero', pagina('pedido.html', fixa(`Seu pedido · ${nome}`, 'Seu pedido.', '/pedido', true)));
  app.get('/painel', pagina('painel.html', fixa(`Painel do portal · ${nome}`, 'Painel interno.', '/painel', true)));

  // v35: robots.txt e sitemap.xml para o Google (Search Console). So paginas publicas; o endereco vem de PUBLIC_URL.
  app.get('/robots.txt', async (_req, reply) =>
    reply.type('text/plain; charset=utf-8').header('cache-control', 'public, max-age=3600').send(
      ['User-agent: *', 'Allow: /', 'Disallow: /painel', 'Disallow: /api/', 'Disallow: /pedido/', 'Disallow: /carrinho', 'Disallow: /finalizar', '', `Sitemap: ${config.publicUrl}/sitemap.xml`, ''].join('\n'),
    ),
  );
  app.get('/sitemap.xml', async (_req, reply) => {
    const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const dia = (d: string | null | undefined) => (d && !Number.isNaN(new Date(d).getTime()) ? new Date(d).toISOString().slice(0, 10) : null);
    const url = (caminho: string, quando?: string | null) =>
      `  <url><loc>${xml(config.publicUrl + caminho)}</loc>${quando ? `<lastmod>${quando}</lastmod>` : ''}</url>`;
    const linhas = [url('/'), url('/catalogo'), url('/catalogo-online'), url('/como-comprar'), url('/cadastro'), url('/trocas-e-devolucoes'), url('/politica-de-privacidade'), url('/termos-de-uso')];
    for (const c of categoriasMenu(100)) linhas.push(url(`/catalogo?linha=${encodeURIComponent(c.slug)}`));
    for (const { pub, criadoEm } of vitrine()) linhas.push(url(`/produto/${encodeURIComponent(pub.codigo)}`, dia(criadoEm)));
    return reply
      .type('application/xml; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${linhas.join('\n')}\n</urlset>\n`);
  });

  // v48: feed do Google Merchant Center (colar este endereco em "Adicionar produtos de um arquivo").
  app.get('/google-merchant.xml', async (_req, reply) =>
    reply.type('application/xml; charset=utf-8').header('cache-control', 'public, max-age=3600').send(feedMerchant().xml),
  );

  app.get('/health', async () => ({
    status: 'ok',
    versao: config.appVersion,
    tiny: tinyConectado(),
    demo: fonte().demo,
    categorias: categoriasMenu(12),
  }));

  // ---------------- Site publico ----------------
  app.get('/api/site', async () => ({
    empresa: config.empresaNome,
    razaoSocial: config.empresaRazao,
    cnpj: config.empresaCnpj,
    whatsapp: config.whatsapp,
    telefone: config.telefone,
    email: config.emailAtendimento,
    estoqueExibicao: config.estoqueExibicao,
    versao: config.appVersion,
    tiposCliente: TIPOS_CLIENTE,
    loja: { ligada: lojaLigada(), desconto: lerRegras().descontoMl, pagamentoNoSite: checkoutTransparente(), atacado: { ligado: atacadoLigado(), minimo: lerRegras().atacado.minimo } },
    medicao: { ga4: config.ga4Id, clarity: config.clarityId },
    chat: chatLigado(),
    demo: fonte().demo,
    categorias: categoriasMenu(12),
  }));

  app.get('/api/inicio', async () => resumoInicio());

  app.get('/api/catalogo', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return buscarCatalogo({
      q: texto(q.q, 120),
      linha: q.linha,
      aplicacao: q.aplicacao,
      tensao: q.tensao,
      tecnologia: q.tecnologia,
      cor: q.cor,
      lado: q.lado,
      estoque: q.estoque === '1',
      ordenar: (['relevancia', 'nome', 'codigo', 'novidades'] as const).find((o) => o === q.ordenar),
      pagina: Number(q.pagina) || 1,
      porPagina: Number(q.porPagina) || 24,
    });
  });

  app.get('/api/catalogo-online', async () => ({ ligada: lojaLigada(), atacado: { ligado: atacadoLigado(), minimo: lerRegras().atacado.minimo }, departamentos: catalogoOnline() }));

  app.get('/api/produtos/:codigo', async (req, reply) => {
    const { codigo } = req.params as { codigo: string };
    const r = produtoPublico(codigo);
    if (!r) return reply.code(404).send({ erro: 'Produto não encontrado.' });
    return r;
  });

  app.get('/api/cnpj/:cnpj', async (req, reply) => {
    const { cnpj } = req.params as { cnpj: string };
    if (!cnpjValido(cnpj)) return reply.code(400).send({ erro: 'CNPJ inválido. Confira os números.' });
    if (!limitar(req, 30)) return reply.code(429).send({ erro: 'Muitas consultas. Tente de novo mais tarde.' });
    try {
      const dados = await consultarReceita(cnpj);
      if (!dados) return reply.code(404).send({ erro: 'Não encontramos este CNPJ na Receita Federal.' });
      return dados;
    } catch (err) {
      return reply.code(503).send({ erro: 'A consulta à Receita está fora do ar. Você pode seguir com o cadastro mesmo assim.' });
    }
  });

  app.post('/api/cadastro', async (req, reply) => {
    if (!limitar(req, 8)) return reply.code(429).send({ erro: 'Muitas tentativas. Tente de novo mais tarde.' });
    const b = (req.body || {}) as Record<string, unknown>;
    if (b.site) return reply.code(200).send({ ok: true }); // campo-isca contra robo
    if (b.aceite !== true) return reply.code(400).send({ erro: 'É preciso aceitar os termos para enviar o cadastro.' });
    try {
      const c = await criarCadastro({
        cnpj: String(b.documento ?? b.cnpj ?? ''),
        contatoNome: String(b.contatoNome ?? ''),
        email: String(b.email ?? ''),
        telefone: String(b.telefone ?? ''),
        tipoCliente: String(b.tipoCliente ?? ''),
        mensagem: b.mensagem ? String(b.mensagem) : undefined,
      });
      return { ok: true, razaoSocial: c.razaoSocial };
    } catch (err) {
      if (err instanceof ErroCadastro) return reply.code(err.status).send({ erro: err.message });
      logger.error('[CADASTRO]', err);
      return reply.code(500).send({ erro: 'Não foi possível enviar agora. Tente de novo em instantes.' });
    }
  });

  // ---------------- Loja: carrinho, frete, pedido e pagamento ----------------
  const erroLoja = (err: unknown, reply: FastifyReply, onde: string) => {
    if (err instanceof ErroLoja) return reply.code(err.status).send({ erro: err.message });
    logger.error(`[LOJA] ${onde}:`, err);
    return reply.code(500).send({ erro: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  };

  /** v43: atacado do CNPJ informado. So a consulta nova a Receita conta no limite por IP. */
  async function atacadoDo(req: FastifyRequest, documento: unknown): Promise<ResultadoAtacado | null> {
    if (String(documento ?? '').replace(/\D/g, '').length !== 14 || !atacadoLigado()) return null;
    const conhecido = atacadoConhecido(documento);
    if (conhecido) return conhecido;
    if (!limitar(req, 30)) return { liberado: false, razaoSocial: null, mensagem: 'Muitas consultas de CNPJ. Tente de novo mais tarde ou fale com o nosso atendimento.' };
    return verificarAtacado(documento);
  }

  /** Confere o carrinho do navegador: preco, estoque e quantidade valem os do servidor. */
  app.post('/api/carrinho', async (req) => {
    const b = (req.body || {}) as Record<string, unknown>;
    const atacado = await atacadoDo(req, b.documento);
    const c = montarCarrinho(b.itens, !!atacado?.liberado);
    const cupom = c.linhas.length ? aplicarCupom(b.cupom, c.subtotal, lerRegras()) : null;
    return {
      ligada: lojaLigada(),
      cupom,
      atacado,
      atacadoMinimo: lerRegras().atacado.minimo,
      subtotal: c.subtotal,
      economia: c.economia,
      // v44: desconto do Pix nao soma com cupom.
      descontoPix: cupom?.ok ? 0 : c.descontoPix,
      pixPct: lerRegras().pagamento.pix,
      avisos: c.avisos,
      itens: c.linhas.map(({ codigo, nome, quantidade, precoUnitario, total, imagem, multiplo, temAtacado, atacado: a }) => ({ codigo, nome, quantidade, precoUnitario, total, imagem, multiplo, temAtacado, atacado: !!a })),
    };
  });

  app.post('/api/frete', async (req, reply) => {
    if (!limitar(req, 120)) return reply.code(429).send({ erro: 'Muitas consultas de frete. Tente de novo mais tarde.' });
    const b = (req.body || {}) as Record<string, unknown>;
    try {
      const c = montarCarrinho(b.itens, !!(await atacadoDo(req, b.documento))?.liberado);
      return { opcoes: await cotarFrete(String(b.cep ?? ''), c.linhas), subtotal: c.subtotal };
    } catch (err) {
      return erroLoja(err, reply, 'frete');
    }
  });

  /** Endereco pelo CEP, para o cliente nao digitar tudo. Se o servico falhar, ele preenche a mao. */
  app.get('/api/cep/:cep', async (req, reply) => {
    const cep = String((req.params as { cep: string }).cep).replace(/\D/g, '');
    if (cep.length !== 8) return reply.code(400).send({ erro: 'CEP inválido.' });
    if (!limitar(req, 120)) return reply.code(429).send({ erro: 'Muitas consultas.' });
    try {
      const res = await fetch(`https://brasilapi.com.br/api/cep/v1/${cep}`, { headers: { Accept: 'application/json', 'User-Agent': 'portal-b2b' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return reply.code(404).send({ erro: 'Não achamos este CEP. Preencha o endereço abaixo.' });
      const d = (await res.json()) as Record<string, unknown>;
      return { rua: texto(d.street, 120) ?? '', bairro: texto(d.neighborhood, 80) ?? '', cidade: texto(d.city, 80) ?? '', uf: texto(d.state, 2) ?? '' };
    } catch {
      return reply.code(503).send({ erro: 'Não conseguimos buscar o CEP. Preencha o endereço abaixo.' });
    }
  });

  app.post('/api/pedidos', async (req, reply) => {
    if (!limitar(req, 20)) return reply.code(429).send({ erro: 'Muitas tentativas. Tente de novo mais tarde.' });
    const b = (req.body || {}) as Record<string, unknown>;
    if (b.site) return reply.code(200).send({ ok: true }); // campo-isca contra robo
    try {
      const p = await criarPedido(b);
      try { fecharRascunho(b.rascunho, p.cliente); } catch { /* o pedido ja foi criado */ }
      // v33: com o pagamento no site, o cliente vai para a pagina do pedido e paga ali mesmo.
      const pagar = checkoutTransparente() ? `/pedido/${p.numero}?chave=${p.chave}` : p.mp.linkPagamento;
      return { ok: true, numero: p.numero, chave: p.chave, total: p.total, pagar };
    } catch (err) {
      return erroLoja(err, reply, 'pedido');
    }
  });

  /** Pedido pelo numero, so com a chave certa. Mesma resposta para pedido inexistente e chave errada. */
  function pedidoDaChave(req: FastifyRequest) {
    const { numero } = req.params as { numero: string };
    const chave = String((req.query as Record<string, string | undefined>).chave ?? '');
    const p = acharPedido(numero);
    if (!p || chave.length !== p.chave.length || !crypto.timingSafeEqual(Buffer.from(chave), Buffer.from(p.chave))) return null;
    return p;
  }

  app.get('/api/pedidos/:numero', async (req, reply) => {
    let p = pedidoDaChave(req);
    // Mesma resposta para pedido inexistente e chave errada, para ninguem descobrir numeros validos.
    if (!p) return reply.code(404).send({ erro: 'Pedido não encontrado. Confira o link que você recebeu.' });
    if (p.situacao === 'aguardando_pagamento') p = (await conferirPagamento(p.numero)) ?? p;
    return pedidoParaCliente(p);
  });

  /** v33: pagamento dentro do site (Checkout Transparente). O formulario do Mercado Pago manda o token aqui. */
  app.post('/api/pedidos/:numero/pagar', async (req, reply) => {
    if (!limitar(req, 30)) return reply.code(429).send({ erro: 'Muitas tentativas de pagamento. Tente de novo mais tarde ou fale com o nosso atendimento.' });
    const p = pedidoDaChave(req);
    if (!p) return reply.code(404).send({ erro: 'Pedido não encontrado. Confira o link que você recebeu.' });
    if (!checkoutTransparente()) return reply.code(503).send({ erro: 'O pagamento no site não está ligado. Use o botão Pagar agora.' });
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const depois = await pagarNoSite(p.numero, b.formData ?? b);
      return pedidoParaCliente(depois);
    } catch (err) {
      return erroLoja(err, reply, 'pagar no site');
    }
  });

  /** Aviso do Mercado Pago. Responde rapido e confere o pagamento direto no Mercado Pago depois. */
  app.all('/api/mp/webhook', async (req, reply) => {
    const b = (req.body || {}) as any;
    const q = req.query as Record<string, string | undefined>;
    const tipo = b?.type ?? q.type ?? q.topic;
    const id = String(b?.data?.id ?? q['data.id'] ?? q.id ?? '');
    if (tipo === 'payment' && /^\d{1,30}$/.test(id)) {
      receberAvisoMp(id).catch((e) => logger.warn('[LOJA] aviso do Mercado Pago:', (e as Error).message));
    }
    return reply.code(200).send({ ok: true });
  });

  // v24: contagem de visitas propria, sem cookies. Nunca devolve erro para nao atrapalhar a pagina.
  // v39: chat "Tire sua duvida". Quem responde e o mcs-bot; aqui so limita e junta o produto da pagina.
  const usoChat = new Map<string, { hora: number[]; dia: number[] }>();
  app.post('/api/chat', async (req, reply) => {
    if (!chatLigado()) return reply.code(404).send({ erro: 'Chat desligado.' });
    const agora = Date.now();
    const u = usoChat.get(req.ip) ?? { hora: [], dia: [] };
    u.hora = u.hora.filter((t) => agora - t < 3600_000);
    u.dia = u.dia.filter((t) => agora - t < 86400_000);
    if (u.hora.length >= config.chatLimiteHora || u.dia.length >= config.chatLimiteDia) {
      return reply.code(429).send({ erro: 'Muitas perguntas seguidas. Fale com a nossa equipe pelo WhatsApp.' });
    }
    const b = (req.body ?? {}) as any;
    const pergunta = texto(b.pergunta, 600);
    if (!pergunta) return reply.code(400).send({ erro: 'Escreva a sua dúvida.' });
    u.hora.push(agora);
    u.dia.push(agora);
    usoChat.set(req.ip, u);
    if (usoChat.size > 5000) for (const [k, v] of usoChat) if (!v.dia.some((t) => agora - t < 86400_000)) usoChat.delete(k);
    const historico = (Array.isArray(b.historico) ? b.historico : [])
      .slice(-10)
      .map((m: any) => ({ de: m?.de === 'ia' ? ('ia' as const) : ('cliente' as const), texto: String(m?.texto ?? '').slice(0, 1200) }))
      .filter((m: { texto: string }) => m.texto);
    return perguntarAoBot({
      pergunta,
      sessao: String(b.sessao || '').replace(/[^\w-]/g, '').slice(0, 40) || 'sem-sessao',
      pagina: texto(b.pagina, 200),
      codigo: texto(b.codigo, 80),
      historico,
    });
  });

  // v42: cartao de contato do chat. Empresa (com CNPJ) entra como cadastro pendente; pessoa fisica, como contato do chat.
  app.post('/api/chat/contato', async (req, reply) => {
    if (!limitar(req, 8)) return reply.code(429).send({ erro: 'Muitas tentativas. Tente de novo mais tarde.' });
    const b: Record<string, any> & { nome: unknown; email: unknown; telefone: unknown } = { nome: '', email: '', telefone: '', ...((req.body || {}) as Record<string, any>) };
    if (b.site) return reply.code(200).send({ ok: true }); // campo-isca contra robo
    if (b.aceite !== true) return reply.code(400).send({ erro: 'É preciso aceitar a política de privacidade.' });
    try {
      if (b.empresa === true) {
        const { nome, email, telefone } = validarContato(b);
        const perguntas = (Array.isArray(b.conversa) ? b.conversa : [])
          .filter((m: any) => m?.de !== 'ia')
          .slice(-3)
          .map((m: any) => `"${String(m?.texto ?? '').slice(0, 200)}"`)
          .join(' ');
        const c = await criarCadastro({
          cnpj: String(b.cnpj ?? ''),
          contatoNome: nome,
          email,
          telefone,
          tipoCliente: String(b.tipoCliente ?? ''),
          mensagem: `Cadastro feito pelo chat do site.${perguntas ? ` Perguntou: ${perguntas}` : ''}`,
        });
        return { ok: true, tipo: 'cadastro', razaoSocial: c.razaoSocial };
      }
      const c = registrarContatoChat({ ...b, pagina: texto(b.pagina, 200) });
      return { ok: true, tipo: 'contato', nome: c.nome };
    } catch (err) {
      if (err instanceof ErroCadastro || err instanceof ErroContato) return reply.code(err.status).send({ erro: err.message });
      logger.error('[CHAT] contato:', err);
      return reply.code(500).send({ erro: 'Não foi possível enviar agora. Tente de novo em instantes.' });
    }
  });

  app.post('/api/visita', async (req, reply) => {
    if (!limitar(req, 600)) return reply.code(204).send();
    const b = (req.body || {}) as Record<string, unknown>;
    try {
      let hostDoSite = '';
      try { hostDoSite = new URL(config.publicUrl).hostname; } catch { hostDoSite = String(req.headers.host ?? '').split(':')[0]; }
      registrarVisita({
        tipo: b.tipo === 'carrinho' ? 'carrinho' : 'pagina',
        caminho: String(b.caminho ?? ''),
        referencia: String(b.referencia ?? '').slice(0, 300),
        campanha: String(b.campanha ?? '').slice(0, 60),
        ip: req.ip,
        navegador: String(req.headers['user-agent'] ?? '').slice(0, 300),
        hostDoSite,
      });
    } catch (err) {
      logger.warn('[VISITAS]', (err as Error).message);
    }
    return reply.code(204).send();
  });

  // v22: guarda o contato e o carrinho de quem esta preenchendo o fechamento (carrinho abandonado).
  app.post('/api/rascunho', async (req, reply) => {
    if (!limitar(req, 60)) return reply.code(429).send({ erro: 'Muitas tentativas.' });
    const b = (req.body || {}) as Record<string, unknown>;
    if (b.site || !lojaLigada()) return { ok: true, id: null };
    try {
      return { ok: true, id: registrarRascunho(b) };
    } catch (err) {
      logger.warn('[LOJA] rascunho:', (err as Error).message);
      return { ok: true, id: null };
    }
  });

  app.post('/api/encomendas', async (req, reply) => {
    if (!limitar(req, 10)) return reply.code(429).send({ erro: 'Muitas tentativas. Tente de novo mais tarde.' });
    const b = (req.body || {}) as Record<string, unknown>;
    if (b.site) return reply.code(200).send({ ok: true });
    try {
      await criarEncomenda(b);
      return { ok: true };
    } catch (err) {
      return erroLoja(err, reply, 'encomenda');
    }
  });

  // ---------------- Login no Tiny ----------------
  app.post('/api/painel/tiny/login-url', { preHandler: exigirAdmin }, async (_req, reply) => {
    if (!config.tinyClientId) return reply.code(400).send({ erro: 'Defina TINY_CLIENT_ID e TINY_CLIENT_SECRET no servidor.' });
    return { url: buildAuthorizationUrl() };
  });

  app.get('/oauth/callback', async (req, reply) => {
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return reply.type('text/html').send(`<p>O Tiny recusou o acesso: ${String(error).replace(/[<>&]/g, '')}</p><p><a href="/painel">Voltar ao painel</a></p>`);
    if (!code || !isValidState(state)) return reply.code(400).type('text/html').send('<p>Link de retorno inválido ou expirado. Volte ao painel e clique em Conectar Tiny de novo.</p>');
    try {
      await exchangeCodeForToken(code);
      sincronizarCatalogo()
        .then(() => sincronizarEstoque())
        .catch((e) => logger.warn('[SYNC] primeira sincronizacao:', (e as Error).message));
      return reply.redirect('/painel?tiny=ok');
    } catch (err) {
      logger.error('[OAUTH]', err);
      return reply.code(500).type('text/html').send('<p>Não consegui concluir o login no Tiny. Veja os logs do servidor.</p>');
    }
  });

  // v30: login de usuario do painel. Devolve o token da sessao, que o painel manda nas chamadas seguintes.
  app.post('/api/painel/entrar', async (req, reply) => {
    if (!limitar(req, 10, 15 * 60 * 1000)) return reply.code(429).send({ erro: 'Muitas tentativas. Espere 15 minutos e tente de novo.' });
    const b = (req.body || {}) as { usuario?: unknown; senha?: unknown };
    const r = entrar(b.usuario, b.senha);
    if (!r) return reply.code(401).send({ erro: 'Usuário ou senha incorretos.' });
    return { token: r.token, nome: r.quem.nome, papel: r.quem.papel };
  });

  // ---------------- Painel interno ----------------
  app.register(async (painel) => {
    painel.addHook('preHandler', exigirAdmin);

    painel.post('/api/painel/sair', async (req) => {
      const chave = req.headers['x-admin-key'];
      sairDaSessao(typeof chave === 'string' ? chave : undefined);
      return { ok: true };
    });

    painel.get('/api/painel/usuarios', { preHandler: exigirGerente }, async () => ({ itens: listarUsuarios() }));
    painel.post('/api/painel/usuarios', { preHandler: exigirGerente }, async (req, reply) => {
      try {
        return { ok: true, usuario: criarUsuario((req.body || {}) as Record<string, unknown>) };
      } catch (err) {
        if (err instanceof ErroUsuario) return reply.code(400).send({ erro: err.message });
        throw err;
      }
    });
    painel.put('/api/painel/usuarios/:id', { preHandler: exigirGerente }, async (req, reply) => {
      try {
        alterarUsuario((req.params as { id: string }).id, (req.body || {}) as Record<string, unknown>);
        return { ok: true };
      } catch (err) {
        if (err instanceof ErroUsuario) return reply.code(400).send({ erro: err.message });
        throw err;
      }
    });
    painel.delete('/api/painel/usuarios/:id', { preHandler: exigirGerente }, async (req, reply) => {
      try {
        apagarUsuario((req.params as { id: string }).id);
        return { ok: true };
      } catch (err) {
        if (err instanceof ErroUsuario) return reply.code(400).send({ erro: err.message });
        throw err;
      }
    });

    painel.get('/api/painel/raiox', async () => ({
      ...raioX(todosProdutos()),
      regras: { tiposOcultos: config.tiposOcultos, nomesOcultos: config.nomesOcultos, codigosPermitidos: config.codigosPermitidos, categorias: config.categoriasPermitidas },
    }));

    // v50: peso e medidas do anuncio do ML -> cadastro do Tiny (previa + gravar o que ele marcar). So administrador.
    painel.get('/api/painel/peso-tiny', { preHandler: exigirGerente }, async () => ({
      itens: diferencasDePeso(),
      variacoes: variacoesComDiferenca(),
      historico: historicoPeso(30).map(({ antes: _a, ...r }) => r),
      sincronizando: !!lerEstado().rodando,
    }));
    painel.get('/api/painel/peso-tiny/raio-x/:id', { preHandler: exigirGerente }, async (req) => raioXPeso((req.params as { id: string }).id));
    painel.post('/api/painel/peso-tiny/gravar', { preHandler: exigirGerente }, async (req, reply) => {
      const ids = (req.body as { ids?: unknown })?.ids;
      if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string')) return reply.code(400).send({ erro: 'Marque pelo menos um produto.' });
      if (!getAuthStatus().authenticated) return reply.code(400).send({ erro: 'O Tiny não está conectado.' });
      try {
        return await gravarVarios(ids as string[], (quemPorPedido.get(req) ?? DONO).nome);
      } catch (err) {
        return reply.code(409).send({ erro: (err as Error).message });
      }
    });

    // v29: anuncios ativos do ML que nao viraram produto no site, com o motivo.
    painel.get('/api/painel/anuncios-fora', async (_req, reply) => {
      if (!anunciosLigados()) return reply.code(400).send({ erro: 'A ligação com o analytics não está configurada (ML_ANALYTICS_URL).' });
      try {
        return anunciosFora(await lerAnunciosCompleto());
      } catch (err) {
        return reply.code(502).send({ erro: `Não consegui ler os anúncios no analytics: ${(err as Error).message}` });
      }
    });

    painel.get('/api/painel/status', async (req) => {
      const { produtos, conteudo, demo } = fonte();
      const visiveis = produtos.filter((p) => estaVisivel(p, conteudo[p.codigo.toUpperCase()]));
      const eu = quemPorPedido.get(req) ?? DONO;
      return {
        versao: config.appVersion,
        novidades: NOVIDADES.slice(0, 5),
        eu: { nome: eu.nome, papel: eu.papel, principal: eu.id === null },
        tiny: getAuthStatus(),
        sync: { ...lerEstado(), foraIds: undefined },
        demo,
        totais: {
          noPortal: produtos.length,
          visiveis: visiveis.length,
          semFoto: visiveis.filter((p) => !fotosDoProduto(p).length && !conteudo[p.codigo.toUpperCase()]?.imagens?.length).length,
          comAnuncio: visiveis.filter((p) => !!p.ml).length,
          anunciosLigados: !!config.mlAnalyticsUrl,
          comFotoNoTiny: visiveis.filter((p) => p.imagensTiny.length > 0).length,
          semAplicacao: visiveis.filter((p) => !conteudo[p.codigo.toUpperCase()]?.aplicacoes?.length).length,
          cadastrosPendentes: listarCadastros().filter((c) => c.situacao === 'pendente').length,
          comPreco: visiveis.filter((p) => precoDoSite(p, conteudoDe(p.codigo)) != null).length,
          comPrecoMl: visiveis.filter((p) => typeof p.ml?.preco === 'number').length,
          // v49: de onde vem o peso usado no frete
          frete: (() => {
            const m = visiveis.map((p) => medidasDoProduto(p));
            return {
              pesoDoMl: m.filter((x) => x.origemPeso === 'ml').length,
              pesoDoTiny: m.filter((x) => x.origemPeso === 'tiny').length,
              semPeso: m.filter((x) => x.origemPeso === null).length,
              medidasDoMl: m.filter((x) => x.origemMedidas === 'ml').length,
              ligado: config.medidasMl,
            };
          })(),
          pedidosPagos: listarPedidos().filter((p) => p.situacao === 'pago').length,
          pedidosForaDoTiny: listarPedidos().filter((p) => p.situacao === 'pago' && !p.tiny.pedidoId).length,
          encomendasNovas: listarEncomendas().filter((e) => e.situacao === 'nova').length,
          abandonadosAbertos: listaDeAbandonados().filter((a) => a.situacao === 'aberto').length,
          contatosChatNovos: listarContatosChat().filter((c) => c.situacao === 'novo').length,
        },
        loja: {
          ligada: lojaLigada(),
          falta: faltaParaVender(),
          desconto: lerRegras().descontoMl,
          precoBase: lerRegras().base,
          tinyPedidos: config.tinyPedidos,
          tinyCanal: !!config.tinyEcommerceId,
          tinySituacao: config.tinySituacaoPedido,
          // v37: pagamento dentro do site (Checkout Transparente) e um aviso quando a chave parece errada.
          pagamentoNoSite: checkoutTransparente(),
          avisoPublicKey: !config.mpPublicKey
            ? null
            : config.mpPublicKey === config.mpAccessToken
              ? 'MP_PUBLIC_KEY está igual ao MP_ACCESS_TOKEN. Copie a Public Key, que é outra chave.'
              : !/^(APP_USR|TEST)-[0-9a-f-]{20,}$/i.test(config.mpPublicKey)
                ? 'MP_PUBLIC_KEY não parece uma Public Key do Mercado Pago (começa com APP_USR- e tem letras, números e traços).'
                : null,
        },
        regras: {
          visibilidade: config.visibilidade,
          categorias: config.categoriasPermitidas,
          estoqueExibicao: config.estoqueExibicao,
          tiposOcultos: config.tiposOcultos,
          nomesOcultos: config.nomesOcultos,
          codigosPermitidos: config.codigosPermitidos,
          soComAnuncio: config.soComAnuncio,
          categoriaSite: config.categoriaSite,
          soComFoto: config.soComFoto,
          syncProdutosHoras: config.syncProdutosHoras,
          syncEstoqueMinutos: config.syncEstoqueMinutos,
        },
      };
    });

    painel.post('/api/painel/sync/:tipo', async (req, reply) => {
      const { tipo } = req.params as { tipo: string };
      if (tipo === 'parar') return { ok: true, parando: pedirParada() };
      if (lerEstado().rodando) return reply.code(409).send({ erro: `Já está sincronizando (${lerEstado().rodando}).` });
      if (!tinyConectado()) return reply.code(400).send({ erro: 'Conecte o Tiny primeiro.' });
      const job = tipo === 'estoque' ? sincronizarEstoque() : sincronizarCatalogo(tipo === 'completo').then(() => sincronizarEstoque());
      job.catch((e) => logger.warn('[SYNC]', (e as Error).message));
      return { ok: true, iniciado: tipo === 'estoque' ? 'estoque' : 'catalogo' };
    });

    painel.get('/api/painel/produtos', async (req) => {
      const q = req.query as Record<string, string | undefined>;
      const termo = (q.q || '').trim().toLowerCase();
      const filtro = q.filtro || 'todos';
      const { produtos, conteudo } = fonte();
      const lista = produtos
        .filter((p) => p.situacao !== 'E')
        .map((p) => {
          const c = conteudo[p.codigo.toUpperCase()];
          return {
            codigo: p.codigo,
            descricao: p.descricao,
            categoria: p.categoria || p.ml?.categoria || null,
            situacao: p.situacao,
            visivel: estaVisivel(p, c),
            fotos: c?.imagens?.length || fotosDoProduto(p).length,
            foto: c?.imagens?.[0] ? (c.imagens[0].startsWith('/') ? c.imagens[0] : `/media/${c.imagens[0]}`) : fotosDoProduto(p)[0] ? `/media/${fotosDoProduto(p)[0]}` : null,
            estoque: p.estoque?.disponivel ?? null,
            estoqueEm: p.estoqueEm,
            conteudo: c ?? {},
          };
        })
        .filter((x) => {
          if (!termo) return true;
          // "^texto" procura so no comeco do nome ou do codigo.
          if (termo.startsWith('^')) {
            const t = termo.slice(1).trim();
            return x.descricao.toLowerCase().startsWith(t) || x.codigo.toLowerCase().startsWith(t);
          }
          return `${x.codigo} ${x.descricao} ${x.conteudo.nome ?? ''}`.toLowerCase().includes(termo);
        })
        .filter((x) => {
          if (filtro === 'visiveis') return x.visivel;
          if (filtro === 'ocultos') return !x.visivel;
          if (filtro === 'sem-foto') return x.visivel && !x.fotos;
          if (filtro === 'sem-aplicacao') return x.visivel && !x.conteudo.aplicacoes?.length;
          return true;
        })
        .sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
      return { total: lista.length, itens: lista.slice(0, 500) };
    });

    painel.put('/api/painel/produtos/:codigo', async (req, reply) => {
      const { codigo } = req.params as { codigo: string };
      const { produtos } = fonte();
      if (!produtos.some((p) => p.codigo.toUpperCase() === codigo.toUpperCase())) return reply.code(404).send({ erro: 'Produto não encontrado.' });
      return { ok: true, conteudo: salvarConteudo(codigo, limparConteudo(req.body || {})) };
    });

    // v36: fotos enviadas pelo painel (para produto sem foto no Tiny nem anuncio no ML). Valem antes das outras.
    painel.post('/api/painel/produtos/:codigo/fotos', { bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
      const { codigo } = req.params as { codigo: string };
      const { produtos } = fonte();
      if (!produtos.some((p) => p.codigo.toUpperCase() === codigo.toUpperCase())) return reply.code(404).send({ erro: 'Produto não encontrado.' });
      const b = (req.body || {}) as { arquivo?: unknown };
      const base64 = String(b.arquivo ?? '').replace(/^data:[^,]*,/, '');
      const buf = Buffer.from(base64, 'base64');
      if (!buf.length) return reply.code(400).send({ erro: 'Escolha uma foto.' });
      if (buf.length > 8 * 1024 * 1024) return reply.code(413).send({ erro: 'Foto grande demais (até 8 MB).' });
      const formato = formatoImagem(buf);
      if (!formato || formato === 'gif') return reply.code(400).send({ erro: 'Envie uma foto em JPG, PNG ou WEBP.' });
      const atual = conteudoDe(codigo)?.imagens ?? [];
      if (atual.length >= 8) return reply.code(400).send({ erro: 'Este produto já tem 8 fotos. Tire uma antes de enviar outra.' });
      const nome = `painel-${slugify(codigo) || 'produto'}-${crypto.randomBytes(4).toString('hex')}.${formato}`;
      fs.writeFileSync(path.join(config.mediaDir, nome), buf);
      return { ok: true, conteudo: salvarConteudo(codigo, { imagens: [...atual, nome] }) };
    });

    painel.delete('/api/painel/produtos/:codigo/fotos/:nome', async (req, reply) => {
      const { codigo, nome } = req.params as { codigo: string; nome: string };
      const atual = conteudoDe(codigo)?.imagens ?? [];
      if (!atual.includes(nome)) return reply.code(404).send({ erro: 'Foto não encontrada.' });
      if (/^painel-[a-z0-9-]+\.(jpg|png|webp)$/.test(nome)) fs.rmSync(path.join(config.mediaDir, nome), { force: true });
      return { ok: true, conteudo: salvarConteudo(codigo, { imagens: atual.filter((x) => x !== nome) }) };
    });

    painel.get('/api/painel/conteudo/exportar', async (_req, reply) => {
      const { produtos, conteudo } = fonte();
      const csv = conteudoParaCsv(
        produtos
          .filter((p) => p.situacao !== 'E')
          .sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }))
          .map((p) => ({ codigo: p.codigo, descricao: p.descricao, c: conteudo[p.codigo.toUpperCase()] })),
      );
      return reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="conteudo-portal.csv"')
        .send(csv);
    });

    painel.post('/api/painel/conteudo/importar', async (req, reply) => {
      const corpo = typeof req.body === 'string' ? req.body : String((req.body as any)?.csv ?? '');
      const { itens, erros } = linhasParaConteudo(corpo);
      const { produtos } = fonte();
      const existe = new Set(produtos.map((p) => p.codigo.toUpperCase()));
      let aplicados = 0;
      for (const [codigo, c] of itens) {
        if (!existe.has(codigo)) {
          erros.push(`${codigo}: não existe no catálogo sincronizado.`);
          continue;
        }
        salvarConteudo(codigo, c);
        aplicados++;
      }
      return reply.send({ aplicados, erros: erros.slice(0, 100) });
    });

    painel.get('/api/painel/cadastros', async () => ({ itens: listarCadastros() }));

    painel.post('/api/painel/cadastros/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const b = (req.body || {}) as Record<string, unknown>;
      const situacao = (['aprovado', 'recusado', 'pendente'] as const).find((s) => s === b.situacao);
      if (!situacao) return reply.code(400).send({ erro: 'Situação inválida.' });
      try {
        return { ok: true, cadastro: decidirCadastro(id, situacao, b.observacao != null ? String(b.observacao) : undefined) };
      } catch (err) {
        if (err instanceof ErroCadastro) return reply.code(err.status).send({ erro: err.message });
        throw err;
      }
    });

    painel.get('/api/painel/pedidos', async () => ({ itens: listarPedidos().slice(0, 300).map(({ chave, ...p }) => ({ ...p, mp: { ...p.mp, pix: p.mp.pix ? { ...p.mp.pix, imagem: null } : p.mp.pix }, link: `/pedido/${p.numero}?chave=${chave}` })) }));

    painel.post('/api/painel/pedidos/:numero/:acao', async (req, reply) => {
      const { numero, acao } = req.params as { numero: string; acao: string };
      try {
        if (acao === 'tiny') {
          if (!tinyConectado()) return reply.code(400).send({ erro: 'Conecte o Tiny primeiro.' });
          const p = await enviarAoTiny(numero);
          return p.tiny.pedidoId ? { ok: true, tiny: p.tiny } : reply.code(502).send({ erro: p.tiny.erro });
        }
        if (acao === 'conferir') return { ok: true, situacao: (await conferirPagamento(numero, true))?.situacao };
        if (acao === 'cancelar') return { ok: true, situacao: cancelarPedido(numero).situacao };
        return reply.code(400).send({ erro: 'Ação inválida.' });
      } catch (err) {
        return erroLoja(err, reply, 'painel pedidos');
      }
    });

    // v26: regras de preco (base, desconto por departamento, promocoes e cupons).
    painel.get('/api/painel/precos', async () => {
      const f = fonte();
      const visiveis = f.produtos.filter((p) => estaVisivel(p, f.conteudo[p.codigo.toUpperCase()] ?? f.conteudo[p.codigo]));
      const deps = new Map<string, number>();
      let semTiny = 0;
      let semMl = 0;
      for (const p of visiveis) {
        const nome = departamentoDe(p, f.conteudo[p.codigo.toUpperCase()] ?? f.conteudo[p.codigo]);
        deps.set(nome, (deps.get(nome) ?? 0) + 1);
        if (!(typeof p.precoTiny === 'number' && p.precoTiny > 0)) semTiny++;
        if (!(typeof p.ml?.preco === 'number' && p.ml.preco > 0)) semMl++;
      }
      return {
        regras: lerRegras(),
        departamentos: [...deps].map(([nome, produtos]) => ({ nome, slug: slugDep(nome), produtos })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
        produtos: visiveis.length,
        semPrecoTiny: semTiny,
        semPrecoMl: semMl,
        hoje: hojeBr(),
      };
    });

    painel.post('/api/painel/precos', async (req) => ({ ok: true, regras: salvarRegras(normalizarRegras(req.body, lerRegras())) }));

    // v25: escolher no painel quais produtos do Tiny entram no site e em qual departamento.
    painel.get('/api/painel/escolher', async (req) => {
      const q = req.query as Record<string, string | undefined>;
      return { ...listaParaEscolher({ busca: q.q, filtro: q.filtro, pagina: Number(q.pagina) || 1, ocultos: q.ocultos === '1' }), sincronizando: !!lerEstado().rodando, tiny: tinyConectado() };
    });

    painel.post('/api/painel/escolher', async (req, reply) => {
      const b = (req.body || {}) as { ids?: unknown; acao?: string; departamento?: unknown };
      if (!['colocar', 'tirar', 'automatico'].includes(String(b.acao))) return reply.code(400).send({ erro: 'Ação inválida.' });
      return { ok: true, mudou: escolher(b.ids, String(b.acao), b.departamento) };
    });

    painel.get('/api/painel/visitas', async (req) => ({
      ...resumoVisitas(Number((req.query as { dias?: string })?.dias) || 7, listarPedidos()),
      medicao: { ga4: !!config.ga4Id, clarity: !!config.clarityId },
    }));

    painel.get('/api/painel/abandonados', async () => ({ itens: listaDeAbandonados().slice(0, 300), minutos: config.abandonoMinutos, dias: config.abandonoDias }));

    painel.get('/api/painel/contatos-chat', async () => ({ itens: listarContatosChat().slice(0, 500) }));
    painel.post('/api/painel/contatos-chat', async (req, reply) => {
      const b = (req.body || {}) as { id?: string; situacao?: string; apagar?: boolean };
      const id = String(b.id ?? '');
      try {
        if (b.apagar) apagarContatoChat(id);
        else marcarContatoChat(id, b.situacao === 'contatado' ? 'contatado' : b.situacao === 'descartado' ? 'descartado' : 'novo');
        return { ok: true };
      } catch (err) {
        if (err instanceof ErroContato) return reply.code(err.status).send({ erro: err.message });
        throw err;
      }
    });

    painel.post('/api/painel/abandonados', async (req, reply) => {
      const b = (req.body || {}) as { id?: string; situacao?: string; apagar?: boolean };
      const id = String(b.id ?? '');
      try {
        if (b.apagar) apagarAbandonado(id);
        else marcarAbandonado(id, b.situacao === 'contatado' ? 'contatado' : b.situacao === 'descartado' ? 'descartado' : 'aberto');
        return { ok: true };
      } catch (err) {
        return erroLoja(err, reply, 'painel abandonados');
      }
    });

    painel.get('/api/painel/encomendas', async () => ({ itens: listarEncomendas().slice(0, 300) }));

    painel.post('/api/painel/encomendas/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const situacao = (req.body as any)?.situacao === 'nova' ? 'nova' : 'atendida';
      try {
        return { ok: true, encomenda: marcarEncomenda(id, situacao) };
      } catch (err) {
        return erroLoja(err, reply, 'painel encomendas');
      }
    });

    /** Diagnostico: mostra o JSON cru de um produto do Tiny para conferir nomes de campos. */
    painel.get('/api/painel/tiny/amostra', async (req, reply) => {
      if (!tinyConectado()) return reply.code(400).send({ erro: 'Conecte o Tiny primeiro.' });
      const q = req.query as Record<string, string | undefined>;
      const busca = (q.busca || '').trim().toLowerCase();
      let id = q.id;
      if (!id && busca) {
        const todos = todosProdutos();
        const achado =
          todos.find((p) => p.codigo.toLowerCase() === busca) ?? todos.find((p) => p.descricao.toLowerCase().includes(busca));
        if (!achado) return reply.code(404).send({ erro: `Nenhum produto lido do Tiny com "${q.busca}" no código ou no nome.` });
        id = achado.id;
      }
      id = id || todosProdutos()[0]?.id || (await listarProdutos(1))[0]?.id;
      if (!id) return reply.code(404).send({ erro: 'Nenhum produto no Tiny.' });
      return { id, bruto: await lerProdutoBruto(id), conteudo: conteudoDe(todosProdutos().find((p) => p.id === id)?.codigo ?? '') };
    });
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ erro: 'Rota não encontrada.' });
    return reply.code(404).type('text/html; charset=utf-8').sendFile('404.html');
  });

  return app;
}
