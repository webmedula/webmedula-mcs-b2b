import { config } from '../config';
import { logger } from '../logger';
import { semAcento, textoBusca } from './catalogo';
import { produtoPorCodigo } from './store';
import type { ProdutoPublico } from './tipos';
import { produtoPublico, vitrine } from './vitrine';

/**
 * v39: CHAT "TIRE SUA DUVIDA".
 *
 * O site nao tem IA propria: manda a pergunta para o mcs-bot (o mesmo que responde as perguntas do
 * Mercado Livre), junto com o produto que o visitante esta vendo (preco DO SITE) e alguns produtos do
 * catalogo parecidos com a pergunta. O bot responde com o que ja sabe dos anuncios (compatibilidade,
 * medidas, respostas ja dadas, correcoes da equipe). Quando ele nao tem certeza, o site mostra o
 * WhatsApp com a conversa pronta.
 */

export function chatLigado(): boolean {
  return config.chatIa && Boolean(config.botApiKey && config.botUrl);
}

const VAZIAS = new Set(
  'a o e de da do das dos em no na nos nas um uma para pra por com sem que qual quais quanto quanta como onde quando voces voce vcs vc tem ter tenho esse essa este esta isso isto serve ser sao e ou se mais menos muito ja sim nao me meu minha seu sua ola oi bom dia boa tarde noite obrigado obrigada'
    .split(' '),
);

/** Palavras que importam na pergunta (sem acento, sem palavras vazias). */
export function palavrasDaPergunta(pergunta: string): string[] {
  return [...new Set(semAcento(pergunta).replace(/[^a-z0-9,./-]+/g, ' ').split(/\s+/))]
    .map((w) => w.replace(/[.,]+$/, ''))
    .filter((w) => w.length >= 3 && !VAZIAS.has(w));
}

/** Ate `max` produtos do site com mais palavras em comum com a pergunta. */
export function parecidosDaPergunta(pergunta: string, max = 6, todos = vitrine().map((x) => x.pub)): ProdutoPublico[] {
  const ps = palavrasDaPergunta(pergunta);
  if (!ps.length) return [];
  const minimo = ps.length >= 3 ? 2 : 1;
  return todos
    .map((p) => {
      const alvo = textoBusca(p);
      // Palavra no nome vale mais que no resto; plural simples ("lanternas") tambem casa.
      const nome = semAcento(p.nome);
      let nota = 0;
      for (const w of ps) {
        const raiz = w.length > 4 ? w.replace(/s$/, '') : w;
        if (nome.includes(raiz)) nota += 2;
        else if (alvo.includes(raiz)) nota += 1;
      }
      return { p, nota };
    })
    .filter((x) => x.nota >= minimo)
    .sort((a, b) => b.nota - a.nota)
    .slice(0, max)
    .map((x) => x.p);
}

function paraBot(p: ProdutoPublico, completo: boolean) {
  const base = {
    codigo: p.codigo,
    nome: p.nome,
    preco: p.compravel ? p.preco : null,
    precoDe: p.compravel ? p.precoDe : null,
    disponibilidade: p.disponibilidade.rotulo,
    linha: p.linha,
  };
  if (!completo) return base;
  return {
    ...base,
    resumo: p.resumo,
    ficha: p.ficha,
    aplicacoes: p.aplicacoes,
    descricao: p.descricao ?? null,
    itemIdMl: produtoPorCodigo(p.codigo)?.ml?.itemId ?? null,
  };
}

export interface PedidoChat {
  pergunta: string;
  sessao: string;
  pagina?: string;
  codigo?: string;
  historico?: Array<{ de: 'cliente' | 'ia'; texto: string }>;
}

export interface RespostaChat {
  resposta: string;
  precisaHumano: boolean;
  produtos: Array<{ codigo: string; nome: string; preco: number | null; imagem: string | null }>;
}

const SEM_RESPOSTA = 'Não consegui responder agora. Fale com a nossa equipe pelo WhatsApp que a gente te ajuda.';

export async function perguntarAoBot(ped: PedidoChat, chamar: typeof fetch = fetch): Promise<RespostaChat> {
  const atual = ped.codigo ? produtoPublico(ped.codigo)?.produto ?? null : null;
  const parecidos = parecidosDaPergunta(ped.pergunta).filter((p) => p.codigo !== atual?.codigo);
  const porCodigo = new Map(parecidos.map((p) => [p.codigo, p]));
  try {
    const res = await chamar(`${config.botUrl}/api/site/perguntar`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': config.botApiKey },
      body: JSON.stringify({
        sessao: ped.sessao,
        pergunta: ped.pergunta,
        pagina: ped.pagina,
        historico: ped.historico ?? [],
        produto: atual ? paraBot(atual, true) : null,
        parecidos: parecidos.map((p) => paraBot(p, false)),
      }),
      signal: AbortSignal.timeout(45_000),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.mensagem || `HTTP ${res.status}`);
    return {
      resposta: String(j.resposta || SEM_RESPOSTA),
      precisaHumano: Boolean(j.precisaHumano),
      produtos: (Array.isArray(j.produtos) ? j.produtos : [])
        .map((c: unknown) => porCodigo.get(String(c)))
        .filter((p: ProdutoPublico | undefined): p is ProdutoPublico => !!p)
        .map((p: ProdutoPublico) => ({ codigo: p.codigo, nome: p.nome, preco: p.compravel ? p.preco : null, imagem: p.imagens[0] ?? null })),
    };
  } catch (err: any) {
    logger.warn(`[CHAT] mcs-bot nao respondeu: ${err?.message || err}`);
    return { resposta: SEM_RESPOSTA, precisaHumano: true, produtos: [] };
  }
}
