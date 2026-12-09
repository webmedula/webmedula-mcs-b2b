import type { ConteudoProduto, ProdutoSync } from './tipos';

/**
 * Produtos de EXEMPLO para ver o visual sem o Tiny conectado (DEMO=true).
 * Nao sao produtos reais da MCS: codigos, nomes e aplicacoes sao ilustrativos.
 */

interface Semente {
  codigo: string;
  nome: string;
  linha: string;
  /** Primeiro nivel da categoria (padrao: Sinalização). */
  grupo?: string;
  img: string;
  tensao?: string;
  tecnologia?: string;
  cor?: string;
  lado?: string;
  aplicacoes: string[];
  estoque: number;
  destaque?: boolean;
  lancamento?: boolean;
  multiplo?: number;
  resumo: string;
}

const SEMENTES: Semente[] = [
  { codigo: 'DEMO-1001', nome: 'Lanterna traseira tricolor 3 funções', linha: 'Lanternas traseiras', img: 'traseira-tricolor', tensao: '24V', tecnologia: 'Lâmpada', cor: 'Tricolor', lado: 'Universal', aplicacoes: ['Randon', 'Librelato', 'Facchini', 'Universal'], estoque: 320, destaque: true, resumo: 'Seta, posição e freio com ré. Corpo em ABS com vedação contra poeira e água.' },
  { codigo: 'DEMO-1002', nome: 'Lanterna traseira LED 6 funções com ré', linha: 'Lanternas traseiras', img: 'traseira-led', tensao: '12/24V', tecnologia: 'LED', cor: 'Tricolor', lado: 'Esquerdo', aplicacoes: ['Volvo FH', 'Scania R', 'Universal'], estoque: 140, destaque: true, lancamento: true, resumo: 'Placa de LED selada, baixo consumo e acendimento instantâneo do freio.' },
  { codigo: 'DEMO-1003', nome: 'Lanterna traseira LED 6 funções com ré', linha: 'Lanternas traseiras', img: 'traseira-led', tensao: '12/24V', tecnologia: 'LED', cor: 'Tricolor', lado: 'Direito', aplicacoes: ['Volvo FH', 'Scania R', 'Universal'], estoque: 8, lancamento: true, resumo: 'Versão lado direito. Encaixe direto, sem adaptação no chicote.' },
  { codigo: 'DEMO-1004', nome: 'Lanterna traseira retangular bicolor', linha: 'Lanternas traseiras', img: 'traseira-tricolor', tensao: '12V', tecnologia: 'Lâmpada', cor: 'Bicolor', lado: 'Universal', aplicacoes: ['VW Delivery', 'Ford Cargo', 'Mercedes-Benz Accelo'], estoque: 0, resumo: 'Para caminhões leves e utilitários. Lente em policarbonato.' },
  { codigo: 'DEMO-2001', nome: 'Lanterna lateral âmbar LED oblonga', linha: 'Lanternas laterais', img: 'lateral-ambar', tensao: '12/24V', tecnologia: 'LED', cor: 'Âmbar', aplicacoes: ['Randon', 'Guerra', 'Noma', 'Universal'], estoque: 1200, destaque: true, multiplo: 10, resumo: 'Sinalização lateral para carretas e baús. Vendida em caixa com 10.' },
  { codigo: 'DEMO-2002', nome: 'Lanterna lateral vermelha LED redonda', linha: 'Lanternas laterais', img: 'lateral-vermelha', tensao: '12/24V', tecnologia: 'LED', cor: 'Vermelha', aplicacoes: ['Universal'], estoque: 860, multiplo: 10, resumo: 'Redonda de embutir, ideal para para-choque e traseira de implemento.' },
  { codigo: 'DEMO-2003', nome: 'Lanterna lateral âmbar com refletivo', linha: 'Lanternas laterais', img: 'lateral-ambar', tensao: '24V', tecnologia: 'LED', cor: 'Âmbar', aplicacoes: ['Librelato', 'Facchini'], estoque: 6, multiplo: 10, resumo: 'Lente com refletivo integrado, atende a sinalização noturna mesmo desligada.' },
  { codigo: 'DEMO-2004', nome: 'Lanterna lateral cristal LED', linha: 'Lanternas laterais', img: 'lateral-ambar', tensao: '12/24V', tecnologia: 'LED', cor: 'Cristal', aplicacoes: ['Scania G', 'Volvo FM'], estoque: 75, lancamento: true, resumo: 'Lente cristal que acende âmbar. Visual limpo para cabine e para-sol.' },
  { codigo: 'DEMO-3001', nome: 'Delimitadora bicolor com haste de borracha', linha: 'Delimitadoras', img: 'delimitadora', tensao: '24V', tecnologia: 'LED', cor: 'Bicolor', aplicacoes: ['Randon', 'Guerra', 'Rodotécnica', 'Universal'], estoque: 540, destaque: true, multiplo: 2, resumo: 'Haste flexível que volta à posição depois de batidas. Vendida em par.' },
  { codigo: 'DEMO-3002', nome: 'Delimitadora de teto âmbar', linha: 'Delimitadoras', img: 'delimitadora', tensao: '12/24V', tecnologia: 'LED', cor: 'Âmbar', aplicacoes: ['Mercedes-Benz Actros', 'DAF XF', 'Iveco S-Way'], estoque: 210, resumo: 'Fixação por dois parafusos, base com vedação em EPDM.' },
  { codigo: 'DEMO-3003', nome: 'Delimitadora cristal/vermelha LED', linha: 'Delimitadoras', img: 'delimitadora', tensao: '24V', tecnologia: 'LED', cor: 'Bicolor', aplicacoes: ['Noma', 'Facchini'], estoque: 0, resumo: 'Marca a largura do implemento na frente e atrás.' },
  { codigo: 'DEMO-4001', nome: 'Luz de placa LED 5 pontos', linha: 'Luz de placa', img: 'placa', tensao: '12/24V', tecnologia: 'LED', cor: 'Cristal', aplicacoes: ['Universal'], estoque: 980, destaque: true, resumo: 'Ilumina a placa por inteiro. Corpo compacto, cabe na maioria dos para-choques.' },
  { codigo: 'DEMO-4002', nome: 'Luz de placa com lâmpada e suporte', linha: 'Luz de placa', img: 'placa', tensao: '24V', tecnologia: 'Lâmpada', cor: 'Cristal', aplicacoes: ['VW Constellation', 'Ford Cargo'], estoque: 44, resumo: 'Suporte metálico incluso, lâmpada de reposição fácil.' },
  { codigo: 'DEMO-5001', nome: 'Farol auxiliar de milha LED redondo', linha: 'Faróis auxiliares', img: 'farol', tensao: '12/24V', tecnologia: 'LED', cor: 'Cristal', aplicacoes: ['Universal'], estoque: 160, lancamento: true, resumo: 'Facho longo para estrada, carcaça em alumínio com dissipação.' },
  { codigo: 'DEMO-5002', nome: 'Farol de neblina LED', linha: 'Faróis auxiliares', img: 'farol', tensao: '24V', tecnologia: 'LED', cor: 'Cristal', aplicacoes: ['Volvo FH', 'Scania R'], estoque: 9, resumo: 'Facho baixo e largo para chuva e neblina.' },
  { codigo: 'DEMO-6001', nome: 'Chicote para lanterna traseira 7 vias', linha: 'Chicotes e conectores', img: 'chicote', tensao: '12/24V', tecnologia: 'Elétrico', cor: 'Preto', aplicacoes: ['Universal'], estoque: 400, resumo: 'Conector selado, cabo com isolamento para uso externo.' },
  { codigo: 'DEMO-6002', nome: 'Conector de lanterna lateral 2 vias', linha: 'Chicotes e conectores', img: 'chicote', tensao: '12/24V', tecnologia: 'Elétrico', cor: 'Preto', aplicacoes: ['Universal'], estoque: 2500, multiplo: 20, resumo: 'Engate rápido com trava. Caixa com 20 unidades.' },
  // Outras areas do catalogo: o portal nao e so de pecas para veiculos.
  { codigo: 'DEMO-7001', nome: 'Refletor LED 50W bivolt', grupo: 'Iluminação', linha: 'Iluminação LED', img: 'refletor', tecnologia: 'LED', cor: 'Branco frio', aplicacoes: [], estoque: 260, destaque: true, lancamento: true, resumo: 'Para áreas externas, galpões e fachadas. Carcaça em alumínio.' },
  { codigo: 'DEMO-7002', nome: 'Luminária LED tubular 120 cm', grupo: 'Iluminação', linha: 'Iluminação LED', img: 'luminaria', tecnologia: 'LED', cor: 'Branco neutro', aplicacoes: [], estoque: 90, multiplo: 6, resumo: 'Substitui a fluorescente comum. Caixa com 6 unidades.' },
  { codigo: 'DEMO-7003', nome: 'Refletor LED 100W com sensor', grupo: 'Iluminação', linha: 'Iluminação LED', img: 'refletor', tecnologia: 'LED', cor: 'Branco frio', aplicacoes: [], estoque: 7, resumo: 'Acende com presença. Indicado para garagens e pátios.' },
  { codigo: 'DEMO-8001', nome: 'Tapete higiênico para cães 80 x 60 cm, 30 unidades', grupo: 'Pet', linha: 'Pet', img: 'tapete', aplicacoes: [], estoque: 640, destaque: true, multiplo: 4, resumo: 'Gel absorvente e fita adesiva nos cantos. Fardo com 4 pacotes.' },
  { codigo: 'DEMO-8002', nome: 'Tapete higiênico lavável tamanho G', grupo: 'Pet', linha: 'Pet', img: 'tapete', aplicacoes: [], estoque: 120, lancamento: true, resumo: 'Reutilizável, quatro camadas, base impermeável.' },
];

export function produtosDemo(): { produtos: ProdutoSync[]; conteudo: Record<string, ConteudoProduto> } {
  const agora = Date.now();
  const produtos: ProdutoSync[] = [];
  const conteudo: Record<string, ConteudoProduto> = {};
  SEMENTES.forEach((s, i) => {
    produtos.push({
      id: `demo-${i + 1}`,
      codigo: s.codigo,
      descricao: s.nome.toUpperCase(),
      situacao: 'A',
      tipo: 'S',
      gtin: `789000000${String(1000 + i).padStart(4, '0')}`,
      unidade: 'UN',
      ncm: '85122022',
      marca: 'MCS',
      categoria: s.grupo && s.grupo !== s.linha ? `${s.grupo} > ${s.linha}` : s.grupo ? s.linha : `Sinalização > ${s.linha}`,
      pesoBruto: 0.35 + (i % 5) * 0.12,
      altura: 8 + (i % 3) * 2,
      largura: 12 + (i % 4) * 3,
      comprimento: 22 + (i % 5) * 4,
      descricaoComplementar: null,
      dataAlteracao: null,
      imagensTiny: [],
      imagens: [],
      // Preco de exemplo, como se viesse do anuncio do Mercado Livre.
      ml: { itemId: `MLB-DEMO-${i + 1}`, titulo: s.nome, categoria: null, fotosUrl: [], variacao: null, descricao: null, preco: 29.9 + ((i * 37) % 19) * 10 },
      estoque: { saldo: s.estoque + 5, reservado: 5, disponivel: s.estoque },
      estoqueEm: new Date(agora).toISOString(),
      detalheEm: new Date(agora).toISOString(),
      criadoEm: new Date(agora - (s.lancamento ? 3 : 120) * 86400000 - i * 3600000).toISOString(),
    });
    conteudo[s.codigo] = {
      nome: s.nome,
      linha: s.linha,
      resumo: s.resumo,
      tensao: s.tensao,
      tecnologia: s.tecnologia,
      cor: s.cor,
      lado: s.lado,
      aplicacoes: s.aplicacoes,
      destaque: s.destaque,
      lancamento: s.lancamento ?? false,
      multiploVenda: s.multiplo,
      imagens: [`/img/demo/${s.img}.svg`],
      ficha: s.tecnologia
        ? [
            { rotulo: 'Grau de proteção', valor: s.grupo ? 'IP65' : 'IP67' },
            { rotulo: 'Garantia', valor: s.tecnologia === 'LED' ? '2 anos' : '1 ano' },
          ]
        : [],
    };
  });
  return { produtos, conteudo };
}
