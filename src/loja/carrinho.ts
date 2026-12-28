import { config } from '../config';
import { estaVisivel, maximoCompravel, medidasDoProduto, paraPublico, precoAtacado } from '../core/catalogo';
import { lerRegras, precoNoPix } from '../core/precos';
import { faltaParaVender, fonte, lojaLigada } from '../core/vitrine';

export { faltaParaVender, lojaLigada };
import type { ProdutoSync } from '../core/tipos';
import type { ItemPedido } from './tipos';

export interface LinhaCarrinho extends ItemPedido {
  imagem: string | null;
  total: number;
  maximo: number;
  multiplo: number;
  /** v43: este produto tem preco de atacado para CNPJ (valendo ou nao neste carrinho). */
  temAtacado: boolean;
  /** Medidas para o frete (kg e cm), com o padrao quando o Tiny nao tem. */
  peso: number;
  altura: number;
  largura: number;
  comprimento: number;
}

export interface Carrinho {
  linhas: LinhaCarrinho[];
  subtotal: number;
  /** v43: quanto o atacado tirou do preco de varejo. */
  economia: number;
  /** v44: quanto o pedido desconta no Pix (sem cupom). Soma por unidade, igual ao preco mostrado no produto. */
  descontoPix: number;
  /** O que mudou em relacao ao que o cliente pediu (produto esgotado, quantidade reduzida...). */
  avisos: string[];
}

const medida = (v: number | null, padrao: number) => (typeof v === 'number' && v > 0 ? v : padrao);

/**
 * Confere no servidor o que o navegador mandou: preco, estoque e multiplo saem sempre daqui,
 * nunca do que veio na requisicao. `atacado` so pode ser true depois de o servidor liberar o CNPJ.
 */
export function montarCarrinho(pedidos: unknown, atacado = false): Carrinho {
  const minimo = lerRegras().atacado.minimo;
  let varejo = 0;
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
    const doAtacado = precoAtacado(p, c);
    const vale = atacado && doAtacado != null && quantidade >= minimo;
    const unitario = vale ? doAtacado : pub.preco;
    varejo += Math.round(pub.preco * quantidade * 100) / 100;
    linhas.push({
      codigo: p.codigo,
      idTiny: p.id,
      nome: pub.nome,
      quantidade,
      precoUnitario: unitario,
      ...(vale ? { atacado: true } : {}),
      temAtacado: doAtacado != null,
      imagem: pub.imagens[0] ?? null,
      total: Math.round(unitario * quantidade * 100) / 100,
      maximo,
      multiplo: pub.multiploVenda,
      // v49: peso e medidas do anuncio do ML; o Tiny completa o que faltar; depois o pacote padrao.
      ...(() => {
        const m = medidasDoProduto(p);
        return {
          peso: medida(m.peso, config.pacotePadrao.peso),
          altura: medida(m.altura, config.pacotePadrao.altura),
          largura: medida(m.largura, config.pacotePadrao.largura),
          comprimento: medida(m.comprimento, config.pacotePadrao.comprimento),
        };
      })(),
    });
  }
  const subtotal = Math.round(linhas.reduce((s, l) => s + l.total, 0) * 100) / 100;
  const descontoPix = linhas.reduce((s, l) => s + (l.precoUnitario - (precoNoPix(l.precoUnitario, lerRegras()) ?? l.precoUnitario)) * l.quantidade, 0);
  return { linhas, subtotal, descontoPix: Math.round(descontoPix * 100) / 100, economia: Math.max(0, Math.round((varejo - subtotal) * 100) / 100), avisos };
}
