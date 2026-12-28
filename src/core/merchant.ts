import { config } from '../config';
import { descricaoDoAnuncio, medidasDoProduto } from './catalogo';
import { fonte, vitrine } from './vitrine';

/**
 * v48: feed de produtos para o Google Merchant Center (RSS 2.0 com o namespace g:).
 * Entra o que o site mostra com preco e foto; o Google relê o endereco sozinho (ex.: a cada 24h).
 * Frete fica na conta do Merchant Center (o site calcula pelo Melhor Envio na hora).
 */
const xml = (t: string) =>
  t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const absoluto = (u: string) => (/^https?:\/\//i.test(u) ? u : `${config.publicUrl}${u.startsWith('/') ? '' : '/'}${u}`);
const preco = (v: number) => `${v.toFixed(2)} BRL`;
const gtinValido = (g: string | null | undefined) => {
  const d = (g ?? '').replace(/\D/g, '');
  return [8, 12, 13, 14].includes(d.length) && !/^0+$/.test(d) ? d : null;
};
const textoLimpo = (t: string) => t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function feedMerchant(): { xml: string; total: number } {
  const brutos = new Map(fonte().produtos.map((p) => [p.codigo.toUpperCase(), p]));
  const itens: string[] = [];
  for (const { pub } of vitrine()) {
    if (pub.preco == null || !pub.imagens.length) continue;
    const b = brutos.get(pub.codigo.toUpperCase());
    const descricao = textoLimpo((b && descricaoDoAnuncio(b)) || pub.descricao || pub.resumo || pub.nome).slice(0, 5000);
    const gtin = gtinValido(b?.gtin);
    const marca = (b?.marca ?? '').trim() || config.empresaNome;
    const temDesconto = pub.precoDe != null && pub.precoDe > pub.preco;
    const pesoFrete = b ? medidasDoProduto(b).peso : null;
    const campos = [
      `<g:id>${xml(pub.codigo)}</g:id>`,
      `<g:title>${xml(pub.nome.slice(0, 150))}</g:title>`,
      `<g:description>${xml(descricao)}</g:description>`,
      `<g:link>${xml(`${config.publicUrl}/produto/${encodeURIComponent(pub.codigo)}`)}</g:link>`,
      `<g:image_link>${xml(absoluto(pub.imagens[0]))}</g:image_link>`,
      ...pub.imagens.slice(1, 11).map((i) => `<g:additional_image_link>${xml(absoluto(i))}</g:additional_image_link>`),
      `<g:availability>${pub.compravel ? 'in_stock' : 'out_of_stock'}</g:availability>`,
      `<g:price>${preco(temDesconto ? pub.precoDe! : pub.preco)}</g:price>`,
      ...(temDesconto ? [`<g:sale_price>${preco(pub.preco)}</g:sale_price>`] : []),
      `<g:condition>new</g:condition>`,
      `<g:brand>${xml(marca)}</g:brand>`,
      gtin ? `<g:gtin>${gtin}</g:gtin>` : `<g:mpn>${xml(pub.codigo)}</g:mpn>`,
      ...(gtin ? [] : ['<g:identifier_exists>no</g:identifier_exists>']),
      `<g:product_type>${xml(pub.linha)}</g:product_type>`,
      ...(pesoFrete ? [`<g:shipping_weight>${pesoFrete} kg</g:shipping_weight>`] : []),
    ];
    itens.push(`<item>\n  ${campos.join('\n  ')}\n</item>`);
  }
  const corpo = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${xml(config.empresaNome)}</title>
<link>${xml(config.publicUrl)}</link>
<description>${xml(`Produtos de ${config.empresaNome}`)}</description>
${itens.join('\n')}
</channel>
</rss>
`;
  return { xml: corpo, total: itens.length };
}
