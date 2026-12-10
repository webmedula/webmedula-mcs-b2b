import { categoriaDoProduto, estaVisivel, foraDoPortal, linhaDaCategoria } from './catalogo';
import { atualizarProduto, conteudoDe, lerEscolhas, lerEstado, lerListaTiny, salvarEscolhas, salvarEstado, todosProdutos, type Escolha } from './store';

/**
 * v25: tela "Escolher produtos" do painel. A lista vem da ultima leitura do Tiny; a escolha fica no
 * portal (nada e gravado no Tiny). "Colocar" vale na proxima sincronizacao (o produto precisa ser lido);
 * "tirar" vale na hora.
 */

export type EstadoNoSite = 'no_site' | 'entra_na_proxima' | 'tirado' | 'fora';

export interface LinhaEscolher {
  id: string;
  codigo: string;
  nome: string;
  tipo: string;
  estado: EstadoNoSite;
  /** 'colocado' ou 'tirado' quando ha escolha do painel; null quando segue as regras automaticas. */
  escolha: 'colocado' | 'tirado' | null;
  departamento: string;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function listaParaEscolher(q: { busca?: string; filtro?: string; pagina?: number; ocultos?: boolean }) {
  const escolhas = lerEscolhas();
  const noPortal = new Map(todosProdutos().map((p) => [p.id, p]));
  const termos = semAcento(q.busca ?? '').split(/\s+/).filter(Boolean);
  const todos: LinhaEscolher[] = [];
  let escondidosPelasRegras = 0;
  for (const r of lerListaTiny()) {
    if (r.situacao !== 'A') continue;
    const e = escolhas[r.id];
    const noSite = noPortal.get(r.id);
    // Kits e duplicados de marketplace ficam fora da lista, a nao ser que ja tenham escolha ou que se peca para ver.
    if (!e && !q.ocultos && foraDoPortal(r.tipo, r.descricao, r.codigo, !!noSite?.ml)) {
      escondidosPelasRegras++;
      continue;
    }
    const p = noPortal.get(r.id);
    const visivel = !!p && estaVisivel(p, conteudoDe(p.codigo));
    const estado: EstadoNoSite = e && !e.entra ? 'tirado' : visivel ? 'no_site' : e?.entra ? 'entra_na_proxima' : 'fora';
    const alvo = semAcento(`${r.codigo} ${r.descricao}`);
    if (termos.length && !termos.every((t) => alvo.includes(t))) continue;
    if (q.filtro === 'site' && estado !== 'no_site' && estado !== 'entra_na_proxima') continue;
    if (q.filtro === 'fora' && estado !== 'fora' && estado !== 'tirado') continue;
    if (q.filtro === 'escolhidos' && !e) continue;
    todos.push({
      id: r.id, codigo: r.codigo, nome: r.descricao, tipo: r.tipo, estado,
      escolha: e ? (e.entra ? 'colocado' : 'tirado') : null,
      departamento: e?.entra && e.departamento ? e.departamento : visivel && p ? linhaDaCategoria(categoriaDoProduto(p)) : '',
    });
  }
  todos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const porPagina = 50;
  const paginas = Math.max(1, Math.ceil(todos.length / porPagina));
  const pagina = Math.min(paginas, Math.max(1, Math.floor(q.pagina ?? 1) || 1));
  const departamentos = new Set<string>();
  for (const e of Object.values(escolhas)) if (e.entra && e.departamento) departamentos.add(e.departamento);
  for (const p of noPortal.values()) if (estaVisivel(p, conteudoDe(p.codigo))) departamentos.add(linhaDaCategoria(categoriaDoProduto(p)));
  departamentos.delete('Outros');
  return {
    total: todos.length,
    pagina,
    paginas,
    itens: todos.slice((pagina - 1) * porPagina, pagina * porPagina),
    departamentos: [...departamentos].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    listaLida: lerListaTiny().length,
    escondidosPelasRegras,
    colocados: Object.values(escolhas).filter((e) => e.entra).length,
    tirados: Object.values(escolhas).filter((e) => !e.entra).length,
  };
}

/**
 * Grava a escolha para varios produtos. acao: 'colocar' (com departamento), 'tirar' ou 'automatico'
 * (apaga a escolha e o produto volta a seguir as regras). Devolve quantos mudaram.
 */
export function escolher(ids: unknown, acao: string, departamento: unknown, agora = new Date()): number {
  const validos = new Set(lerListaTiny().map((r) => r.id));
  const lista = (Array.isArray(ids) ? ids : []).map((x) => String(x)).filter((id) => validos.has(id)).slice(0, 500);
  if (!lista.length) return 0;
  const dep = String(departamento ?? '').replace(/\s+/g, ' ').replace(/[<>]/g, '').trim().slice(0, 60);
  const escolhas = { ...lerEscolhas() };
  const fora = { ...(lerEstado().foraIds ?? {}) };
  const noPortal = new Map(todosProdutos().map((p) => [p.id, p]));
  for (const id of lista) {
    if (acao === 'automatico') {
      delete escolhas[id];
      // Forca a releitura na proxima sincronizacao, para as regras (categoria, anuncio) valerem de novo.
      const p = noPortal.get(id);
      if (p) atualizarProduto({ ...p, detalheEm: null });
    } else {
      const antes = escolhas[id];
      const novo: Escolha = { entra: acao === 'colocar', departamento: acao === 'colocar' ? dep || (antes?.entra ? antes.departamento : '') : '', em: agora.toISOString() };
      escolhas[id] = novo;
    }
    delete fora[id];
  }
  salvarEscolhas(escolhas);
  salvarEstado({ foraIds: fora });
  return lista.length;
}
