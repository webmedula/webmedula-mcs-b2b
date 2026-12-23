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

describe('usuarios do painel (v30)', () => {
  const dono = { 'x-admin-key': 'segredo' };
  it('administrador cria usuario; usuario entra com a propria senha; equipe nao mexe em usuarios', async () => {
    const { buildServer } = await import('./server');
    const app = await buildServer();
    try {
      expect((await app.inject({ method: 'POST', url: '/api/painel/usuarios', headers: dono, payload: { nome: 'Maria', usuario: 'Maria', senha: 'curta' } })).statusCode).toBe(400);
      const criado = await app.inject({ method: 'POST', url: '/api/painel/usuarios', headers: dono, payload: { nome: 'Maria', usuario: 'Maria', senha: 'senha-da-maria' } });
      expect(criado.statusCode).toBe(200);
      expect(JSON.stringify(criado.json())).not.toContain('scrypt');
      const id = criado.json().usuario.id;
      expect((await app.inject({ method: 'POST', url: '/api/painel/usuarios', headers: dono, payload: { nome: 'Outra', usuario: 'maria', senha: 'senha-da-outra' } })).statusCode).toBe(400);

      expect((await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { usuario: 'maria', senha: 'errada-errada' } })).statusCode).toBe(401);
      expect((await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { usuario: 'ninguem', senha: 'senha-da-maria' } })).statusCode).toBe(401);
      const login = await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { usuario: 'MARIA', senha: 'senha-da-maria' } });
      expect(login.statusCode).toBe(200);
      const maria = { 'x-admin-key': login.json().token };
      const status = await app.inject({ url: '/api/painel/status', headers: maria });
      expect(status.json().eu).toEqual({ nome: 'Maria', papel: 'equipe', principal: false });
      expect((await app.inject({ url: '/api/painel/usuarios', headers: maria })).statusCode).toBe(403);
      expect((await app.inject({ method: 'POST', url: '/api/painel/usuarios', headers: maria, payload: { nome: 'X', usuario: 'xis', senha: 'senha-do-xis' } })).statusCode).toBe(403);
      expect((await app.inject({ url: '/api/painel/usuarios', headers: dono })).json().itens[0].senhaHash).toBeUndefined();

      // Desligar o acesso derruba quem estava dentro e impede novo login.
      expect((await app.inject({ method: 'PUT', url: `/api/painel/usuarios/${id}`, headers: dono, payload: { ativo: false } })).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/painel/status', headers: maria })).statusCode).toBe(401);
      expect((await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { usuario: 'maria', senha: 'senha-da-maria' } })).statusCode).toBe(401);

      // Religa, troca a senha: a antiga para de valer.
      await app.inject({ method: 'PUT', url: `/api/painel/usuarios/${id}`, headers: dono, payload: { ativo: true, senha: 'senha-nova-123', papel: 'admin' } });
      expect((await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { usuario: 'maria', senha: 'senha-da-maria' } })).statusCode).toBe(401);
      const novo = await app.inject({ method: 'POST', url: '/api/painel/entrar', payload: { usuario: 'maria', senha: 'senha-nova-123' } });
      const admin = { 'x-admin-key': novo.json().token };
      expect((await app.inject({ url: '/api/painel/usuarios', headers: admin })).statusCode).toBe(200);
      await app.inject({ method: 'POST', url: '/api/painel/sair', headers: admin });
      expect((await app.inject({ url: '/api/painel/status', headers: admin })).statusCode).toBe(401);

      expect((await app.inject({ method: 'DELETE', url: `/api/painel/usuarios/${id}`, headers: dono })).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/painel/usuarios', headers: dono })).json().itens).toEqual([]);
      expect((await app.inject({ url: '/api/painel/status', headers: dono })).json().eu.principal).toBe(true);
    } finally {
      await app.close();
    }
  });
});

describe('robots.txt e sitemap.xml (v35)', () => {
  it('sitemap lista inicio, catalogo, departamentos e produtos; robots aponta para ele e fecha o painel', async () => {
    const robots = await app.inject('/robots.txt');
    expect(robots.statusCode).toBe(200);
    expect(robots.body).toMatch(/Disallow: \/painel/);
    expect(robots.body).toMatch(/Sitemap: .*\/sitemap\.xml/);
    const sm = await app.inject('/sitemap.xml');
    expect(sm.statusCode).toBe(200);
    expect(sm.headers['content-type']).toMatch(/xml/);
    expect(sm.body).toMatch(/<urlset/);
    expect(sm.body).toMatch(/\/produto\/DEMO-1001<\/loc>/);
    expect(sm.body).toMatch(/\/catalogo\?linha=/);
    expect(sm.body).not.toMatch(/painel|pedido/);
  });
});

describe('feed do Google Merchant (v48)', () => {
  it('lista produtos com id, titulo, link, foto, preco em BRL, disponibilidade e marca', async () => {
    const r = await app.inject('/google-merchant.xml');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/xml/);
    expect(r.body).toMatch(/<rss version="2.0" xmlns:g="http:\/\/base.google.com\/ns\/1.0">/);
    expect(r.body).toMatch(/<g:id>DEMO-\d+<\/g:id>/);
    expect(r.body).toMatch(/<g:link>https?:\/\/[^<]+\/produto\/DEMO-\d+<\/g:link>/);
    expect(r.body).toMatch(/<g:image_link>https?:\/\//);
    expect(r.body).toMatch(/<g:price>\d+\.\d{2} BRL<\/g:price>/);
    expect(r.body).toMatch(/<g:availability>(in_stock|out_of_stock)<\/g:availability>/);
    expect(r.body).toMatch(/<g:condition>new<\/g:condition>/);
    expect(r.body).toMatch(/<g:brand>[^<]+<\/g:brand>/);
  });
});

describe('fotos enviadas pelo painel (v36)', () => {
  it('aceita JPG/PNG, aparece no site antes das outras, recusa arquivo que nao e foto e tira', async () => {
    const h = { 'x-admin-key': 'segredo' };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
    const ruim = await app.inject({ method: 'POST', url: '/api/painel/produtos/DEMO-1001/fotos', headers: h, payload: { arquivo: Buffer.from('<script>x</script>').toString('base64') } });
    expect(ruim.statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/painel/produtos/DEMO-1001/fotos', payload: { arquivo: png.toString('base64') } })).statusCode).toBe(401);
    const r = await app.inject({ method: 'POST', url: '/api/painel/produtos/DEMO-1001/fotos', headers: h, payload: { arquivo: `data:image/png;base64,${png.toString('base64')}` } });
    expect(r.statusCode).toBe(200);
    const nome = r.json().conteudo.imagens[0];
    expect(nome).toMatch(/^painel-demo-1001-[0-9a-f]{8}\.png$/);
    expect((await app.inject(`/media/${nome}`)).statusCode).toBe(200);
    expect((await app.inject('/api/produtos/DEMO-1001')).json().produto.imagens[0]).toBe(`/media/${nome}`);
    // salvar o resto do produto nao apaga as fotos
    await app.inject({ method: 'PUT', url: '/api/painel/produtos/DEMO-1001', headers: h, payload: { nome: 'Outro nome' } });
    expect((await app.inject('/api/produtos/DEMO-1001')).json().produto.imagens[0]).toBe(`/media/${nome}`);
    const tirar = await app.inject({ method: 'DELETE', url: `/api/painel/produtos/DEMO-1001/fotos/${nome}`, headers: h });
    expect(tirar.json().conteudo.imagens).toEqual([]);
    expect((await app.inject(`/media/${nome}`)).statusCode).toBe(404);
  });
});

describe('politicas da loja (v40)', () => {
  it('trocas, privacidade e termos abrem com os dados da empresa, sem marcador sobrando, e entram no sitemap', async () => {
    for (const caminho of ['/trocas-e-devolucoes', '/politica-de-privacidade', '/termos-de-uso']) {
      const r = await app.inject(caminho);
      expect(r.statusCode).toBe(200);
      expect(r.body).toContain('39.501.387/0001-03');
      expect(r.body).toContain('Mcs Comercio de Pecas e Acessorios LTDA');
      expect(r.body).toContain('74913-122');
      expect(r.body).toContain('atendimento@mcs.ind.br');
      expect(r.body).not.toMatch(/\{\{[A-Z_]+\}\}/);
      expect(r.body).toMatch(new RegExp(`<link rel="canonical" href="[^"]*${caminho}"`));
      expect(r.body).not.toMatch(/noindex/);
    }
    expect((await app.inject('/trocas-e-devolucoes')).body).toMatch(/7 dias corridos/);
    const sm = (await app.inject('/sitemap.xml')).body;
    expect(sm).toMatch(/\/trocas-e-devolucoes<\/loc>/);
    expect(sm).toMatch(/\/politica-de-privacidade<\/loc>/);
    expect(sm).toMatch(/\/termos-de-uso<\/loc>/);
  });
});

describe('contato pelo chat (v42)', () => {
  it('pessoa fisica vira contato do chat, aparece no painel e pede aceite', async () => {
    const semAceite = await app.inject({ method: 'POST', url: '/api/chat/contato', payload: { nome: 'Ana', telefone: '62999998888', email: 'ana@exemplo.com' } });
    expect(semAceite.statusCode).toBe(400);
    const ruim = await app.inject({ method: 'POST', url: '/api/chat/contato', payload: { nome: 'Ana', telefone: '123', email: 'ana@exemplo.com', aceite: true } });
    expect(ruim.statusCode).toBe(400);
    const r = await app.inject({
      method: 'POST',
      url: '/api/chat/contato',
      payload: { nome: 'Ana Souza', telefone: '(62) 99999-8888', email: 'ANA@exemplo.com', aceite: true, conversa: [{ de: 'cliente', texto: 'Serve no Scania?' }] },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, tipo: 'contato' });
    // A mesma pessoa de novo atualiza em vez de duplicar.
    await app.inject({ method: 'POST', url: '/api/chat/contato', payload: { nome: 'Ana S.', telefone: '62999998888', email: 'ana@exemplo.com', aceite: true } });
    const { listarContatosChat } = await import('./core/contatosChat');
    const lista = listarContatosChat();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ nome: 'Ana S.', email: 'ana@exemplo.com', situacao: 'novo' });
    expect(lista[0].conversa[0].texto).toBe('Serve no Scania?');
  });

  it('empresa com CNPJ invalido e recusada (o valido vira cadastro pendente)', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/chat/contato', payload: { nome: 'Carlos', telefone: '62988887777', email: 'c@loja.com', empresa: true, cnpj: '11.111.111/1111-11', aceite: true } });
    expect(r.statusCode).toBe(400);
  });
});

describe('textos e contato (v45)', () => {
  it('como comprar ja sai do servidor com Pix e cartao, e o site mostra o e-mail de atendimento', async () => {
    const html = (await app.inject('/como-comprar')).body;
    expect(html).toMatch(/<ol class="passos" data-loja="nao" hidden>/);
    expect(html).toMatch(/<ol class="passos" data-loja="sim">/);
    expect((await app.inject('/api/site')).json().email).toBe('atendimento@mcs.ind.br');
  });
});
