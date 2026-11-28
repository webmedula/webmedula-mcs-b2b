import { describe, expect, it } from 'vitest';
import { conteudoParaCsv, linhasParaConteudo, parseCsv } from './planilha';

describe('planilha', () => {
  it('le CSV com ; e aspas', () => {
    expect(parseCsv('a;b\n"x;1";"di""z"\n')).toEqual([['a', 'b'], ['x;1', 'di"z']]);
  });
  it('converte linhas em conteudo, ignorando celula vazia', () => {
    const csv = 'codigo;visivel;aplicacoes;tensao;multiplo\nlt-1;nao;Volvo FH|Scania R;24V;10\nLT-2;;;;\n;sim;;;\nLT-3;;;;abc';
    const { itens, erros } = linhasParaConteudo(csv);
    expect(itens[0]).toEqual(['LT-1', { visivel: false, aplicacoes: ['Volvo FH', 'Scania R'], tensao: '24V', multiploVenda: 10 }]);
    expect(itens[1]).toEqual(['LT-2', {}]);
    expect(erros.some((e) => e.includes('sem código'))).toBe(true);
    expect(erros.some((e) => e.includes('múltiplo'))).toBe(true);
  });
  it('exporta e reimporta sem perder dados', () => {
    const csv = conteudoParaCsv([{ codigo: 'LT-1', descricao: 'X; Y', c: { aplicacoes: ['A', 'B'], resumo: 'com "aspas"', destaque: true } }]);
    const { itens } = linhasParaConteudo(csv);
    expect(itens[0][1]).toMatchObject({ aplicacoes: ['A', 'B'], resumo: 'com "aspas"', destaque: true });
  });
});
