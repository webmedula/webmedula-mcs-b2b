import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-seo-'));
process.env.DATA_DIR = dir;
process.env.DEMO = 'true';
process.env.PUBLIC_URL = 'https://mcs.ind.br';

let app: any;
beforeAll(async () => {
  const { buildServer } = await import('../server');
  app = await buildServer();
});
afterAll(async () => {
  await app?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function jsonLd(html: string): any[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

describe('SEO no HTML do servidor', () => {
  it('produto tem titulo, descricao, canonical, Open Graph e Product', async () => {
    const r = await app.inject('/produto/DEMO-1001');
    expect(r.statusCode).toBe(200);
    const h = r.body as string;
    expect(h).not.toContain('<title>Produto · MCS</title>');
    expect(h.match(/<title>/g)).toHaveLength(1);
    expect(h).toMatch(/<title>[^<]+· MCS<\/title>/);
    expect(h).toContain('<link rel="canonical" href="https://mcs.ind.br/produto/DEMO-1001">');
    expect(h).toContain('<meta property="og:type" content="product">');
    expect(h).toMatch(/<meta name="description" content="[^"]{20,}">/);
    expect(h).toMatch(/<meta property="og:image" content="https:\/\/mcs\.ind\.br\//);
    const prod = jsonLd(h).find((j) => j['@type'] === 'Product');
    expect(prod).toMatchObject({ sku: 'DEMO-1001', brand: { name: 'MCS' } });
    expect(jsonLd(h).some((j) => j['@type'] === 'BreadcrumbList')).toBe(true);
  });

  it('produto que nao existe devolve 404 e nao indexa', async () => {
    const r = await app.inject('/produto/NAO-EXISTE');
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('noindex');
  });

  it('linha do catalogo tem titulo proprio e canonical da linha', async () => {
    const h = (await app.inject('/catalogo?linha=delimitadoras&ordenar=nome')).body as string;
    expect(h).toContain('<link rel="canonical" href="https://mcs.ind.br/catalogo?linha=delimitadoras">');
    expect(h).not.toContain('<title>Catálogo · MCS</title>');
    expect(h).toMatch(/<meta name="description" content="[^"]*3 produtos/);
  });

  it('busca interna nao indexa', async () => {
    expect((await app.inject('/catalogo?q=lanterna')).body).toContain('noindex');
  });

  it('inicio tem Organization e WebSite', async () => {
    const h = (await app.inject('/')).body as string;
    const tipos = jsonLd(h).map((j) => j['@type']);
    expect(tipos).toEqual(expect.arrayContaining(['Organization', 'WebSite']));
    expect(h.match(/<meta name="description"/g)).toHaveLength(1);
    expect(h).toContain('<link rel="canonical" href="https://mcs.ind.br/">');
  });

  it('carrinho e painel nao indexam e nao levam canonical', async () => {
    for (const u of ['/carrinho', '/painel', '/finalizar']) {
      const h = (await app.inject(u)).body as string;
      expect(h).toContain('noindex');
      expect(h).not.toContain('rel="canonical"');
    }
  });
});
