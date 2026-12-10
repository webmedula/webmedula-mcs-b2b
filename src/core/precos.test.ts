import { describe, expect, it } from 'vitest';
import { aplicarCupom, calcularPreco, hojeBr, normalizarRegras } from './precos';

const t = Date.parse('2026-12-10T15:00:00Z');
const regras = (b: any = {}) => normalizarRegras({ descontoMl: 10, ...b });

describe('precos (v26)', () => {
  it('base do Mercado Livre ou do Tiny, com o outro de reserva', () => {
    expect(calcularPreco(100, 80, 'Pet', regras(), t)).toEqual({ preco: 90, precoDe: null, selo: null });
    expect(calcularPreco(null, 80, 'Pet', regras(), t)?.preco).toBe(80);
    expect(calcularPreco(100, 80, 'Pet', regras({ base: 'tiny' }), t)?.preco).toBe(80);
    expect(calcularPreco(100, null, 'Pet', regras({ base: 'tiny' }), t)?.preco).toBe(90);
    expect(calcularPreco(null, 0, 'Pet', regras(), t)).toBeNull();
  });

  it('desconto por departamento e promocao com data: vale o maior, nao somam', () => {
    const r = regras({
      base: 'tiny',
      departamentos: { 'Iluminação LED': 5 },
      promocoes: [
        { nome: 'Natal', pct: 15, inicio: '2026-12-01', fim: '2026-12-25', departamentos: [] },
        { nome: 'Pet em dobro', pct: 30, inicio: '2026-12-10', fim: '2026-12-10', departamentos: ['Pet'] },
        { nome: 'Passada', pct: 50, inicio: '2026-11-01', fim: '2026-11-30' },
        { nome: 'Desligada', pct: 60, inicio: '2026-12-01', fim: '2026-12-31', ativa: false },
      ],
    });
    expect(calcularPreco(null, 100, 'Iluminação LED', r, t)).toEqual({ preco: 85, precoDe: 100, selo: 'Natal' });
    expect(calcularPreco(null, 100, 'Pet', r, t)).toEqual({ preco: 70, precoDe: 100, selo: 'Pet em dobro' });
    // depois do Natal sobra so o desconto do departamento
    const janeiro = Date.parse('2027-01-05T15:00:00Z');
    expect(calcularPreco(null, 100, 'iluminacao led', r, janeiro)).toEqual({ preco: 95, precoDe: 100, selo: '5% OFF' });
    expect(calcularPreco(null, 100, 'Pet', r, janeiro)).toEqual({ preco: 100, precoDe: null, selo: null });
  });

  it('a promocao vale ate o fim do dia em Brasilia', () => {
    expect(hojeBr(Date.parse('2026-12-26T02:30:00Z'))).toBe('2026-12-25');
  });

  it('limpa o que vem do painel', () => {
    const r = normalizarRegras({
      descontoMl: 500,
      departamentos: { Pet: 200, Vazio: 0, 'Luz de placa': '7.5' },
      promocoes: [{ nome: 'Sem data', pct: 10 }, { nome: 'Invertida', pct: 10, inicio: '2026-12-10', fim: '2026-12-01' }],
      cupons: [{ codigo: 'bem vindo-10', valor: 10 }, { codigo: 'ab', valor: 10 }, { codigo: 'ZERO', valor: 0 }, { codigo: 'BEMVINDO-10', valor: 20 }],
    });
    expect(r.descontoMl).toBe(90);
    expect(r.departamentos).toEqual({ pet: 90, 'luz-de-placa': 7.5 });
    expect(r.promocoes).toEqual([]);
    expect(r.cupons.map((c) => [c.codigo, c.tipo, c.valor])).toEqual([['BEMVINDO-10', 'pct', 10]]);
  });

  it('o painel nao zera os usos do cupom', () => {
    const antes = normalizarRegras({ cupons: [{ codigo: 'NATAL', valor: 10, usos: 7 }] });
    const depois = normalizarRegras({ cupons: [{ codigo: 'NATAL', valor: 15, usos: 0 }, { codigo: 'NOVO', valor: 5, usos: 99 }] }, antes);
    expect(depois.cupons.map((c) => [c.codigo, c.usos])).toEqual([['NATAL', 7], ['NOVO', 0]]);
  });

  it('cupom: validade, minimo, limite e teto', () => {
    const r = regras({
      cupons: [
        { codigo: 'DEZ', tipo: 'pct', valor: 10, minimo: 50 },
        { codigo: 'VINTE', tipo: 'valor', valor: 20 },
        { codigo: 'VENCIDO', valor: 10, fim: '2026-12-01' },
        { codigo: 'ESGOTADO', valor: 10, limite: 2, usos: 2 },
        { codigo: 'DESLIGADO', valor: 10, ativo: false },
      ],
    });
    expect(aplicarCupom('', 100, r, t)).toBeNull();
    expect(aplicarCupom(' dez ', 100, r, t)).toMatchObject({ ok: true, codigo: 'DEZ', desconto: 10 });
    expect(aplicarCupom('DEZ', 40, r, t)).toMatchObject({ ok: false, desconto: 0 });
    expect(aplicarCupom('VINTE', 100, r, t)).toMatchObject({ ok: true, desconto: 20 });
    // nunca zera os produtos: sobra R$ 1,00
    expect(aplicarCupom('VINTE', 15, r, t)).toMatchObject({ ok: true, desconto: 14 });
    for (const c of ['VENCIDO', 'ESGOTADO', 'DESLIGADO', 'NAOEXISTE']) expect(aplicarCupom(c, 100, r, t)?.ok).toBe(false);
  });
});
