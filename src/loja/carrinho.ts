import { config } from '../config';
import { estaVisivel, maximoCompravel, paraPublico } from '../core/catalogo';
import { faltaParaVender, fonte, lojaLigada } from '../core/vitrine';

export { faltaParaVender, lojaLigada };
import type { ProdutoSync } from '../core/tipos';
import type { ItemPedido } from './tipos';

export interface LinhaCarrinho extends ItemPedido {
  imagem: string | null;
  total: number;
  maximo: number;
  multiplo: number;
  /** Medidas para o frete (kg e cm), com o padrao quando o Tiny nao tem. */
  peso: number;
  altura: number;
  largura: number;
  comprimento: number;
}

export interface Carrinho {
  linhas: LinhaCarrinho[];
  subtotal: number;
  /** O que mudou em relacao ao que o cliente pediu (produto esgotado, quantidade reduzida...). */
  avisos: string[];
}

const medida = (v: number | null, padrao: number) => (typeof v === 'number' && v > 0 ? v : padrao);

/**
 * Confere no servidor o que o navegador mandou: preco, estoque e multiplo saem sempre daqui,
 * nunca do que veio na requisicao.
 */
export function montarCarrinho(pedidos: unknown): Carrinho {
  const { produtos, conteudo } = fonte();
  const porCodigo = new Map<string, ProdutoSync>(produtos.map((p) => [p.codigo.toUpperCase(), p]));
  const juntos = new Map<string, number>();
  for (const bruto of Array.isArray(pedidos) ? pedidos.slice(0, 60) : []) {
    const codigo = String((bruto as any)?.codigo ?? '').trim().toUpperCase();
    const qtd = Math.floor(Number((bruto as any)?.quantidade));
    if (!codigo || !(qtd > 0)) continue;
    juntos.set(codigo, (juntos.get(codigo) ?? 0) + qtd);
  }
  const linhas: LinhaCarrinho[] = [];
  const avisos: string[] = [];
  for (const [codigo, pedida] of juntos) {
    const p = porCodigo.get(codigo);
    const c = conteudo[codigo];
    if (!p || !estaVisivel(p, c)) {
      avisos.push(`O produto ${codigo} saiu do catálogo e foi tirado do carrinho.`);
      continue;
    }
    const pub = paraPublico(p, c);
    const maximo = maximoCompravel(p, c);
    if (!pub.compravel || pub.preco == null) {
      avisos.push(`${pub.nome} está sem estoque no momento e foi tirado do carrinho. Você pode pedir por encomenda na página do produto.`);
      continue;
    }
    let quantidade = Math.max(pub.multiploVenda, Math.round(pedida / pub.multiploVenda) * pub.multiploVenda);
    if (quantidade > maximo) {
      quantidade = maximo;
      avisos.push(`${pub.nome}: só temos ${maximo} em estoque. Ajustamos a quantidade.`);
    } else if (quantidade !== pedida) {
      avisos.push(`${pub.nome} é vendido em múltiplos de ${pub.multiploVenda}. Ajustamos a quantidade para ${quantidade}.`);
    }
    linhas.push({
      codigo: p.codigo,
      idTiny: p.id,
      nome: pub.nome,
      quantidade,
      precoUnitario: pub.preco,
      imagem: pub.imagens[0] ?? null,
      total: Math.round(pub.preco * quantidade * 100) / 100,
      maximo,
      multiplo: pub.multiploVenda,
      peso: medida(p.pesoBruto, config.pacotePadrao.peso),
      altura: medida(p.altura, config.pacotePadrao.altura),
      largura: medida(p.largura, config.pacotePadrao.largura),
      comprimento: medida(p.comprimento, config.pacotePadrao.comprimento),
    });
  }
  const subtotal = Math.round(linhas.reduce((s, l) => s + l.total, 0) * 100) / 100;
  return { linhas, subtotal, avisos };
}
