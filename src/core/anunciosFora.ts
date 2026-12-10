import { config } from '../config';
import type { AnuncioDoSku, AnuncioSemSku } from '../ml/anuncios';
import { estaVisivel, foraDoPortal } from './catalogo';
import { conteudoDe, lerEscolhas, lerListaTiny, todosProdutos } from './store';

/**
 * v29: anuncios ativos do Mercado Livre que nao viraram produto no site, com o motivo de cada um.
 * Um anuncio "entrou" quando pelo menos um dos SKUs dele e de um produto que aparece no site.
 */

export interface AnuncioFora {
  itemId: string;
  titulo: string;
  skus: string[];
  motivo: string;
}

export interface ResumoAnuncios {
  anuncios: number | null;
  entraram: number;
  repetidos: number | null;
  fora: AnuncioFora[];
  /** false quando o analytics ainda e antigo e nao informa os anuncios sem SKU */
  semSkuInformado: boolean;
}

export function anunciosFora(dados: { mapa: Map<string, AnuncioDoSku>; anuncios: number | null; semSku: AnuncioSemSku[] | null; repetidos: number | null }): ResumoAnuncios {
  const porAnuncio = new Map<string, { titulo: string; skus: string[] }>();
  for (const a of dados.mapa.values()) {
    const g = porAnuncio.get(a.itemId) ?? { titulo: a.titulo, skus: [] };
    g.skus.push(a.sku);
    porAnuncio.set(a.itemId, g);
  }
  const noPortal = new Map(todosProdutos().map((p) => [p.codigo.trim().toUpperCase(), p]));
  const naLista = new Map<string, ReturnType<typeof lerListaTiny>>();
  for (const r of lerListaTiny()) {
    const c = (r.codigo || '').trim().toUpperCase();
    if (c) naLista.set(c, [...(naLista.get(c) ?? []), r]);
  }
  const escolhas = lerEscolhas();
  const semLista = naLista.size === 0;

  const motivoDoSku = (sku: string): string | null => {
    const chave = sku.trim().toUpperCase();
    const p = noPortal.get(chave);
    if (p && estaVisivel(p, conteudoDe(p.codigo))) return null;
    const linhas = naLista.get(chave) ?? [];
    if (!linhas.length) return semLista ? 'Sincronize uma vez para o site conhecer a lista do Tiny' : `Não existe produto no Tiny com o código ${sku}`;
    const ativo = linhas.find((r) => r.situacao === 'A');
    if (!ativo) return `O produto ${sku} está inativo ou excluído no Tiny`;
    const e = escolhas[ativo.id];
    if (e && !e.entra) return `O produto ${sku} foi tirado do site na tela "Escolher produtos"`;
    if (!config.soComAnuncio) return 'A regra "tem anúncio, entra" está desligada (B2B_SO_COM_ANUNCIO)';
    if (foraDoPortal(ativo.tipo, ativo.descricao, ativo.codigo, true)) {
      return config.codigosPermitidos.length && !config.codigosPermitidos.some((n) => chave.startsWith(n.trim().toUpperCase()))
        ? `O código ${sku} não começa com os códigos aceitos (B2B_SO_CODIGOS)`
        : `O nome do produto no Tiny ("${ativo.descricao}") começa com um texto que o site esconde (B2B_OCULTAR_NOMES)`;
    }
    if (p) return `O produto ${sku} está guardado mas escondido no site (desligado na aba Produtos, ou sem foto)`;
    return `O produto ${sku} existe no Tiny e deve entrar na próxima sincronização`;
  };

  const fora: AnuncioFora[] = [];
  let entraram = 0;
  for (const [itemId, g] of porAnuncio) {
    const motivos = g.skus.map(motivoDoSku);
    if (motivos.some((m) => m === null)) entraram++;
    else fora.push({ itemId, titulo: g.titulo, skus: g.skus, motivo: motivos[0] as string });
  }
  for (const a of dados.semSku ?? []) fora.push({ itemId: a.itemId, titulo: a.titulo, skus: [], motivo: 'Anúncio sem SKU e sem produto ligado no Tiny' });
  fora.sort((a, b) => a.motivo.localeCompare(b.motivo) || a.titulo.localeCompare(b.titulo));
  return { anuncios: dados.anuncios, entraram, repetidos: dados.repetidos, fora, semSkuInformado: dados.semSku !== null };
}
