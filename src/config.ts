import 'dotenv/config';
import path from 'node:path';

const dataDir = process.env.DATA_DIR || './data';

function lista(v: string | undefined): string[] {
  return (v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  /** Versao exibida no rodape do painel e em /health (sempre vinda do servidor). */
  appVersion: 'v53 (2026-12-29)',

  port: Number(process.env.PORT || 3010),
  /** Endereco publico do site, usado em links (ex.: https://b2b.mcs.ind.br). */
  publicUrl: (process.env.PUBLIC_URL || 'http://localhost:3010').replace(/\/$/, ''),

  /** Senha do painel interno (/painel). Sem ela o painel fica bloqueado. */
  adminPassword: process.env.ADMIN_PASSWORD || '',

  /** Modo demonstracao: sem Tiny conectado, mostra produtos de exemplo para ver o visual. */
  demo: (process.env.DEMO || 'false').toLowerCase() === 'true',

  // Tiny (Olist ERP) - app proprio do portal, OAuth2 igual aos outros sistemas da MCS
  tinyClientId: process.env.TINY_CLIENT_ID || '',
  tinyClientSecret: process.env.TINY_CLIENT_SECRET || '',
  tinyRedirectUri: process.env.TINY_REDIRECT_URI || 'http://localhost:3010/oauth/callback',
  authUrl: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth',
  tokenUrl: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
  apiBaseUrl: 'https://api.tiny.com.br/public-api/v3',
  rateLimitDelayMs: Number(process.env.RATE_LIMIT_DELAY_MS || 700),

  /**
   * Quais produtos do Tiny entram no site:
   *  - "todos": todo produto ativo (o painel pode esconder um a um) [padrao]
   *  - "manual": nenhum aparece ate ser ligado no painel
   */
  visibilidade: (process.env.B2B_VISIBILIDADE || 'todos').toLowerCase() === 'manual' ? 'manual' : 'todos',
  /** Se preenchido, so entram produtos cuja categoria do Tiny contenha um destes nomes (separados por virgula). */
  categoriasPermitidas: lista(process.env.B2B_CATEGORIAS),
  /**
   * Categoria do Tiny que escolhe os produtos do site (ex.: "Site MCS"). So entra produto que esta nela
   * ou numa subcategoria dela; a subcategoria vira o departamento. Com B2B_SO_COM_ANUNCIO as duas somam (anuncio OU categoria).
   */
  categoriaSite: (process.env.B2B_CATEGORIA_SITE || '').trim(),
  /** Tipos de produto do Tiny que NAO entram no site (S simples, K kit, V com variacoes, F fabricado, M materia-prima). */
  tiposOcultos: lista(process.env.B2B_OCULTAR_TIPOS).map((t) => t.toUpperCase()),
  /** Produtos cujo nome COMECA com um destes textos nao entram no site (ex.: "SH -,ML -,SHOPEE -"). */
  nomesOcultos: lista(process.env.B2B_OCULTAR_NOMES),
  /** Se preenchido, SO entram produtos cujo codigo (SKU) comeca com um destes textos (ex.: "MCS"). */
  codigosPermitidos: lista(process.env.B2B_SO_CODIGOS),

  /** So entram no site produtos que tenham pelo menos uma foto (do painel, do Tiny ou do anuncio). */
  soComFoto: (process.env.B2B_SO_COM_FOTO || '').toLowerCase() === 'true',
  /**
   * Anuncios do Mercado Livre (fotos, categoria e descricao), lidos pelo analytics.
   * ML_ANALYTICS_URL = endereco do analytics; ML_ANALYTICS_KEY = a SERVICE_API_KEY dele.
   */
  mlAnalyticsUrl: (process.env.ML_ANALYTICS_URL || '').replace(/\/+$/, ''),
  mlAnalyticsKey: process.env.ML_ANALYTICS_KEY || '',
  /** Sincroniza os produtos do Tiny que tem anuncio ativo no Mercado Livre (kit com anuncio proprio tambem). */
  soComAnuncio: (process.env.B2B_SO_COM_ANUNCIO || '').toLowerCase() === 'true',
  /** Usar a descricao do anuncio quando o produto nao tem texto proprio. */
  mlDescricao: (process.env.B2B_ML_DESCRICAO || 'true').toLowerCase() !== 'false',
  /** v31: nome do produto no site = titulo do anuncio do ML (com a cor/opcao da variacao). false volta ao nome do Tiny. */
  tituloMl: (process.env.B2B_TITULO_ML || 'true').toLowerCase() !== 'false',
  /** v49: peso e medidas do frete saem do anuncio do ML (o Tiny so completa o que faltar). B2B_MEDIDAS_ML=false volta a usar so o Tiny. */
  medidasMl: (process.env.B2B_MEDIDAS_ML || 'true').toLowerCase() !== 'false',
  /** v53: ao gravar o peso do ML no Tiny, grava tambem o peso liquido (mesmo valor). */
  pesoLiquidoTiny: (process.env.B2B_PESO_LIQUIDO_TINY || 'true').toLowerCase() !== 'false',
  /** Categorias de primeiro nivel grandes demais, que o menu abre no segundo nivel. */
  categoriasAbrir: lista(process.env.B2B_CATEGORIAS_ABRIR || 'Acessórios para Veículos'),

  /** Sincronizacao: catalogo completo (horas) e estoque (minutos). */
  syncProdutosHoras: Number(process.env.SYNC_PRODUTOS_HORAS || 6),
  syncEstoqueMinutos: Number(process.env.SYNC_ESTOQUE_MINUTOS || 30),
  /** Limite de produtos lidos por varredura (protege contra catalogo gigante). */
  syncLimiteProdutos: Number(process.env.SYNC_LIMITE_PRODUTOS || 3000),

  /** Estoque: "faixa" (disponivel / ultimas unidades / sob consulta) ou "numero". */
  estoqueExibicao: (process.env.ESTOQUE_EXIBICAO || 'faixa').toLowerCase() === 'numero' ? 'numero' : 'faixa',
  /** Ate quantas unidades disponiveis aparece "ultimas unidades". */
  estoqueUltimas: Number(process.env.ESTOQUE_ULTIMAS || 10),
  /** Depois de quantos minutos sem sincronizar o estoque o site avisa que pode estar desatualizado. */
  estoqueVelhoMinutos: Number(process.env.ESTOQUE_VELHO_MINUTOS || 90),

  /**
   * v39: chat "Tire sua duvida" com IA. Quem responde e o mcs-bot (o mesmo das perguntas do ML),
   * com o que ele ja sabe dos anuncios. BOT_URL = endereco do bot; BOT_API_KEY = a BOT_API_KEY dele.
   * Sem a chave o balao nao aparece. CHAT_IA=false desliga sem apagar a chave.
   */
  botUrl: (process.env.BOT_URL || 'https://bot.mcs.ind.br').replace(/\/+$/, ''),
  botApiKey: process.env.BOT_API_KEY || '',
  chatIa: (process.env.CHAT_IA || 'true').toLowerCase() !== 'false',
  /** Perguntas por visitante (IP): por hora e por dia. */
  chatLimiteHora: Math.max(1, Number(process.env.CHAT_LIMITE_HORA) || 30),
  chatLimiteDia: Math.max(1, Number(process.env.CHAT_LIMITE_DIA) || 80),

  // Contato exibido no site
  whatsapp: (process.env.WHATSAPP || '556293386776').replace(/\D/g, ''),
  /** Telefone de suporte e vendas, como aparece escrito no site. */
  telefone: process.env.TELEFONE || '(62) 9338-6776',
  emailComercial: process.env.EMAIL_COMERCIAL || 'contato@mcs.ind.br',
  empresaNome: process.env.EMPRESA_NOME || 'MCS',
  empresaCnpj: process.env.EMPRESA_CNPJ || '39.501.387/0001-03',
  empresaEndereco: process.env.EMPRESA_ENDERECO || 'Av. das Laranjeiras, Vila Alzira, Aparecida de Goiânia - GO, CEP 74913-122',
  /** v40: razao social e e-mail de atendimento, usados nas paginas de politicas (trocas, privacidade e termos). v41: razao social e endereco fixos aqui; as variaveis so sobrescrevem. */
  empresaRazao: process.env.EMPRESA_RAZAO_SOCIAL || 'Mcs Comercio de Pecas e Acessorios LTDA',
  emailAtendimento: process.env.EMAIL_ATENDIMENTO || 'atendimento@mcs.ind.br',

  // ---------------- Loja (venda direta no site) ----------------
  /** Preco do site = preco do anuncio no Mercado Livre menos este desconto (em %). */
  descontoMl: Math.min(90, Math.max(0, Number(process.env.B2B_DESCONTO_ML ?? 10) || 0)),
  /** Mercado Pago: Access Token de producao da aplicacao. Sem ele o site nao vende, so mostra. */
  mpAccessToken: process.env.MP_ACCESS_TOKEN || '',
  /**
   * v33: Public Key de producao da mesma aplicacao. Com ela (e o Access Token) o cliente paga DENTRO do site
   * (Checkout Transparente: cartao e Pix). Sem ela, continua o Checkout Pro (tela do Mercado Pago).
   */
  mpPublicKey: (process.env.MP_PUBLIC_KEY || '').trim(),
  /** Maximo de parcelas no cartao (1 a 12). */
  mpParcelasMax: Math.min(12, Math.max(1, Math.floor(Number(process.env.MP_PARCELAS_MAX ?? 12)) || 12)),
  /** Melhor Envio: token de acesso e CEP de onde os pedidos saem. */
  melhorEnvioToken: process.env.MELHOR_ENVIO_TOKEN || '',
  melhorEnvioUrl: (process.env.MELHOR_ENVIO_SANDBOX || '').toLowerCase() === 'true' ? 'https://sandbox.melhorenvio.com.br' : 'https://melhorenvio.com.br',
  cepOrigem: (process.env.CEP_ORIGEM || '').replace(/\D/g, ''),
  /** Medidas usadas no frete quando nem o anuncio do ML nem o Tiny tem peso ou tamanho (kg e cm). */
  pacotePadrao: {
    peso: Number(process.env.FRETE_PESO_PADRAO || 0.5),
    altura: Number(process.env.FRETE_ALTURA_PADRAO || 10),
    largura: Number(process.env.FRETE_LARGURA_PADRAO || 15),
    comprimento: Number(process.env.FRETE_COMPRIMENTO_PADRAO || 20),
  },
  /** Pedido pago vira pedido no Tiny. Desligue com TINY_PEDIDOS=false para lancar a mao. */
  tinyPedidos: (process.env.TINY_PEDIDOS || 'true').toLowerCase() !== 'false',
  /** Id do canal de venda (e-commerce) do site no Tiny. Em branco, o pedido entra sem canal. */
  tinyEcommerceId: (process.env.TINY_ECOMMERCE_ID || '').replace(/\D/g, ''),
  /** Situacao com que o pedido pago entra no Tiny: 0 em aberto (padrao), 3 aprovado. */
  tinySituacaoPedido: Number(process.env.TINY_SITUACAO_PEDIDO ?? 0) || 0,

  /** Aviso de cadastro novo no Telegram (opcional). */
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',

  dataDir,
  tokenStorePath: path.join(dataDir, 'token.json'),
  produtosPath: path.join(dataDir, 'produtos.json'),
  conteudoPath: path.join(dataDir, 'conteudo.json'),
  cadastrosPath: path.join(dataDir, 'cadastros.json'),
  pedidosPath: path.join(dataDir, 'pedidos.json'),
  encomendasPath: path.join(dataDir, 'encomendas.json'),
  abandonadosPath: path.join(dataDir, 'abandonados.json'),
  /** v42: contatos deixados no chat por pessoa fisica (empresa vira cadastro). */
  contatosChatPath: path.join(dataDir, 'contatos-chat.json'),
  visitasPath: path.join(dataDir, 'visitas.json'),
  listaTinyPath: path.join(dataDir, 'tiny-lista.json'),
  /** v34: variacoes lidas dos produtos com variacoes (so rele quando o produto pai muda no Tiny). */
  variacoesPath: path.join(dataDir, 'tiny-variacoes.json'),
  escolhasPath: path.join(dataDir, 'escolhas.json'),
  precosPath: path.join(dataDir, 'precos.json'),
  /** v50: historico do peso e das medidas gravados no Tiny a partir do anuncio do ML. */
  pesoTinyPath: path.join(dataDir, 'peso-tiny.json'),
  usuariosPath: path.join(dataDir, 'usuarios.json'),
  /** v24: opcionais. Com eles o site mostra o aviso de cookies e so carrega os dois depois do aceite. */
  ga4Id: /^G-[A-Z0-9]{4,20}$/.test((process.env.GA4_ID || '').trim()) ? (process.env.GA4_ID || '').trim() : '',
  clarityId: /^[a-z0-9]{6,20}$/.test((process.env.CLARITY_ID || '').trim()) ? (process.env.CLARITY_ID || '').trim() : '',
  /** v22: carrinho parado ha mais que isto aparece no painel; rascunho mais velho que os dias e apagado. */
  abandonoMinutos: Math.max(1, Number(process.env.ABANDONO_MINUTOS) || 30),
  abandonoDias: Math.max(1, Number(process.env.ABANDONO_DIAS) || 30),
  syncStatePath: path.join(dataDir, 'sync.json'),
  mediaDir: path.join(dataDir, 'media'),
};
