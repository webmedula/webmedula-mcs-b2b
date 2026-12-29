/**
 * v53: o que mudou em cada versao, mostrado no painel (Visao geral). Acrescente a versao nova no topo.
 * Texto curto, para quem usa o painel (nao para programador).
 */
export const NOVIDADES: Array<{ versao: string; data: string; itens: string[] }> = [
  {
    versao: 'v53',
    data: '2026-12-29',
    itens: [
      'Versão do sistema sempre visível no topo do painel.',
      'Aba "Peso do ML no Tiny": depois de gravar, aparece o resumo de cada produto (antes → depois e se o Tiny confirmou).',
      'Esta lista de novidades na Visão geral.',
      'Peso do ML no Tiny: o peso líquido também recebe o peso do anúncio (o frete continua usando o bruto).',
    ],
  },
  {
    versao: 'v52',
    data: '2026-12-29',
    itens: ['Peso do ML no Tiny: depois de gravar, o sistema relê o Tiny e confere se o peso e as medidas mudaram de verdade.'],
  },
  {
    versao: 'v51',
    data: '2026-12-28',
    itens: ['Peso do ML no Tiny: erro diz se foi ao ler ou ao gravar; botão Raio-x por produto; variação grava pelo produto pai.'],
  },
  {
    versao: 'v50',
    data: '2026-12-28',
    itens: ['Nova aba "Peso do ML no Tiny": leva para o Tiny o peso e as medidas da embalagem do anúncio do ML (preenche o vazio e corrige o diferente).'],
  },
  {
    versao: 'v49',
    data: '2026-12-28',
    itens: ['Frete do site usa o peso e as medidas do anúncio do ML; o Tiny só completa o que faltar.', 'Linha "Peso no frete" na Visão geral.'],
  },
];
