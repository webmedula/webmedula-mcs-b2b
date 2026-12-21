import { describe, expect, it } from 'vitest';
import { palavrasDaPergunta, parecidosDaPergunta } from './chat';

const p = (codigo: string, nome: string, extra: Partial<any> = {}) => ({
  codigo, nome, linha: 'Sinalização', resumo: '', aplicacoes: [], codigosOriginais: [], cor: null, tensao: null, tecnologia: null, ...extra,
}) as any;

describe('chat: produtos parecidos com a pergunta', () => {
  it('ignora palavras vazias', () => {
    expect(palavrasDaPergunta('Vocês têm lanterna de LED 24V para carreta?')).toEqual(['lanterna', 'led', '24v', 'carreta']);
  });

  it('acha pelo nome, com plural, e ordena pelo que mais casa', () => {
    const todos = [p('A', 'Lanterna traseira LED 24V'), p('B', 'Lanterna lateral 12V'), p('C', 'Abraçadeira nylon')];
    const r = parecidosDaPergunta('tem lanternas led 24v?', 6, todos);
    expect(r.map((x) => x.codigo)).toEqual(['A', 'B']);
    expect(parecidosDaPergunta('qual o prazo?', 6, todos)).toEqual([]);
  });
});
