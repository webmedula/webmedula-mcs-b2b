import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-visitas-'));

let v: typeof import('./visitas');
beforeAll(async () => {
  v = await import('./visitas');
});

const chrome = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120';
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile Safari';
const base = { tipo: 'pagina' as const, hostDoSite: 'mcs.ind.br' };
const t = Date.parse('2026-12-10T15:00:00Z');

describe('visitas', () => {
  beforeEach(() => v._zerarVisitas());

  it('origem em nome simples; navegacao interna nao e origem', () => {
    expect(v.origemDe('https://www.google.com/search?q=x', '', 'mcs.ind.br')).toBe('Google');
    expect(v.origemDe('https://l.instagram.com/', '', 'mcs.ind.br')).toBe('Instagram');
    expect(v.origemDe('', 'whatsapp', 'mcs.ind.br')).toBe('WhatsApp');
    expect(v.origemDe('https://mcs.ind.br/catalogo', '', 'mcs.ind.br')).toBeNull();
    expect(v.origemDe('', '', 'mcs.ind.br')).toMatch(/^Direto/);
    expect(v.origemDe('https://blog.exemplo.com/post', '', 'mcs.ind.br')).toBe('blog.exemplo.com');
  });

  it('so conta pagina publica', () => {
    expect(v.caminhoLimpo('/produto/AR24V?x=1')).toBe('/produto/AR24V');
    expect(v.caminhoLimpo('/catalogo/')).toBe('/catalogo');
    expect(v.caminhoLimpo('/painel')).toBeNull();
    expect(v.caminhoLimpo('/pedido/S1001')).toBeNull();
    expect(v.caminhoLimpo('http://x')).toBeNull();
  });

  it('dia no horario de Brasilia', () => {
    expect(v.diaDe(Date.parse('2026-12-11T02:30:00Z'))).toBe('2026-12-10');
  });

  it('conta visitante uma vez por dia, ignora robo e monta o caminho ate a compra', () => {
    const a = { ...base, ip: '1.1.1.1', navegador: chrome };
    const b = { ...base, ip: '2.2.2.2', navegador: iphone };
    expect(v.registrarVisita({ ...a, caminho: '/', referencia: 'https://www.google.com/' }, t)).toBe(true);
    v.registrarVisita({ ...a, caminho: '/produto/ar24v', referencia: 'https://mcs.ind.br/' }, t);
    v.registrarVisita({ ...a, tipo: 'carrinho' }, t);
    v.registrarVisita({ ...a, caminho: '/finalizar' }, t);
    v.registrarVisita({ ...b, caminho: '/produto/AR24V', campanha: 'instagram' }, t);
    expect(v.registrarVisita({ ...base, ip: '3.3.3.3', navegador: 'Googlebot/2.1', caminho: '/' }, t)).toBe(false);
    expect(v.registrarVisita({ ...a, caminho: '/painel' }, t)).toBe(false);
    // dia seguinte: o mesmo visitante conta de novo
    v.registrarVisita({ ...a, caminho: '/' }, t + 86400000);

    const r = v.resumoVisitas(7, [
      { criadoEm: '2026-12-10T15:10:00Z', situacao: 'pago', mp: { pagoEm: '2026-12-10T15:12:00Z' } },
      { criadoEm: '2026-12-10T16:00:00Z', situacao: 'aguardando_pagamento', mp: { pagoEm: null } },
      { criadoEm: '2026-11-01T16:00:00Z', situacao: 'pago', mp: { pagoEm: '2026-11-01T16:05:00Z' } },
    ], t + 86400000);
    expect(r.visitantes).toBe(3);
    expect(r.paginas).toBe(5);
    expect([r.celular, r.computador]).toEqual([1, 2]);
    expect(r.funil).toEqual({ visitantes: 3, viuProduto: 2, carrinho: 1, fechamento: 1, pedidos: 2, pagos: 1 });
    expect(r.produtosMaisVistos).toEqual([{ nome: 'AR24V', total: 2 }]);
    expect(Object.fromEntries(r.origens.map((o) => [o.nome.split(' ')[0], o.total]))).toEqual({ Google: 1, Instagram: 1, Direto: 1 });
    expect(r.porDia).toHaveLength(7);
    expect(r.porDia.slice(-2).map((d) => d.visitantes)).toEqual([2, 1]);
  });
});
