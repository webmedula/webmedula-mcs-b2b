import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-'));
process.env.DATA_DIR = dir;
process.env.DEMO = 'true';
process.env.ADMIN_PASSWORD = 'segredo';

let app: any;
beforeAll(async () => {
  const { buildServer } = await import('./server');
  app = await buildServer();
});
afterAll(async () => {
  await app?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('rotas', () => {
  it('paginas e saude', async () => {
    expect((await app.inject('/')).statusCode).toBe(200);
    expect((await app.inject('/produto/DEMO-1001')).statusCode).toBe(200);
    const h = (await app.inject('/health')).json();
    expect(h).toMatchObject({ status: 'ok', tiny: false, demo: true });
  });

  it('catalogo e produto em modo demonstracao', async () => {
    const c = (await app.inject('/api/catalogo?linha=delimitadoras')).json();
    expect(c.total).toBe(3);
    const p = (await app.inject('/api/produtos/demo-1002')).json();
    expect(p.produto.codigo).toBe('DEMO-1002');
    expect(p.relacionados.length).toBeGreaterThan(0);
    expect((await app.inject('/api/produtos/NAO-EXISTE')).statusCode).toBe(404);
  });

  it('painel exige senha', async () => {
    expect((await app.inject('/api/painel/status')).statusCode).toBe(401);
    const r = await app.inject({ url: '/api/painel/status', headers: { 'x-admin-key': 'segredo' } });
    expect(r.statusCode).toBe(200);
    expect(r.json().demo).toBe(true);
  });

  it('painel salva conteudo e esconde produto do site', async () => {
    const r = await app.inject({
      method: 'PUT', url: '/api/painel/produtos/DEMO-4002', headers: { 'x-admin-key': 'segredo' },
      payload: { visivel: false, aplicacoes: ['Ford Cargo', ' '], multiploVenda: -3, campoEstranho: 'x' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().conteudo).toMatchObject({ visivel: false, aplicacoes: ['Ford Cargo'], multiploVenda: 1 });
    expect(r.json().conteudo).not.toHaveProperty('campoEstranho');
    expect((await app.inject('/api/produtos/DEMO-4002')).statusCode).toBe(404);
  });

  it('cadastro valida e grava pendente (Receita simulada)', async () => {
    const cnpj = await import('./core/cnpj');
    vi.spyOn(cnpj, 'consultarReceita');
    const fetchOrig = global.fetch;
    global.fetch = vi.fn(async () => new Response(JSON.stringify({ cnpj: '39501387000103', razao_social: 'TESTE LTDA', descricao_situacao_cadastral: 'ATIVA', municipio: 'X', uf: 'SP' }), { status: 200 })) as any;
    try {
      const sem = await app.inject({ method: 'POST', url: '/api/cadastro', payload: { cnpj: '39501387000103' } });
      expect(sem.statusCode).toBe(400);
      const ok = await app.inject({
        method: 'POST', url: '/api/cadastro',
        payload: { cnpj: '39.501.387/0001-03', contatoNome: 'Ana', email: 'ana@x.com', telefone: '11 99999-0000', tipoCliente: 'Distribuidor', aceite: true },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().razaoSocial).toBe('TESTE LTDA');
      const rep = await app.inject({
        method: 'POST', url: '/api/cadastro',
        payload: { cnpj: '39501387000103', contatoNome: 'Ana', email: 'ana@x.com', telefone: '11 99999-0000', tipoCliente: 'Distribuidor', aceite: true },
      });
      expect(rep.statusCode).toBe(409);
      // Pessoa fisica: CPF valido entra sem consulta na Receita; CPF invalido e recusado.
      const chamadas = (global.fetch as any).mock.calls.length;
      const ruim = await app.inject({
        method: 'POST', url: '/api/cadastro',
        payload: { documento: '111.444.777-00', contatoNome: 'Bia Souza', email: 'bia@x.com', telefone: '62 99999-0000', aceite: true },
      });
      expect(ruim.statusCode).toBe(400);
      const pf = await app.inject({
        method: 'POST', url: '/api/cadastro',
        payload: { documento: '111.444.777-35', contatoNome: 'Bia Souza', email: 'bia@x.com', telefone: '62 99999-0000', aceite: true },
      });
      expect(pf.statusCode).toBe(200);
      expect(pf.json().razaoSocial).toBe('Bia Souza');
      expect((global.fetch as any).mock.calls.length).toBe(chamadas);
      const lista = (await app.inject({ url: '/api/painel/cadastros', headers: { 'x-admin-key': 'segredo' } })).json();
      expect(lista.itens[0]).toMatchObject({ situacao: 'pendente', tipoPessoa: 'PF', cnpj: '111.444.777-35', tipoCliente: 'Pessoa física' });
      expect(lista.itens[1]).toMatchObject({ situacao: 'pendente', tipoPessoa: 'PJ', cnpj: '39.501.387/0001-03' });
    } finally {
      global.fetch = fetchOrig;
    }
  });
});
