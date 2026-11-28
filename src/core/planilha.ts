import type { ConteudoProduto } from './tipos';

/**
 * Importa/exporta o conteudo do painel como planilha CSV (separador ;), para preencher
 * aplicacoes e dados tecnicos de muitos produtos de uma vez no Excel.
 * Listas dentro de uma celula usam | (ex.: "Volvo FH|Scania R").
 */

export const COLUNAS = [
  'codigo',
  'visivel',
  'destaque',
  'nome',
  'linha',
  'aplicacoes',
  'tensao',
  'tecnologia',
  'cor',
  'lado',
  'referencias',
  'multiplo',
  'resumo',
] as const;

export function parseCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let aspas = false;
  const sep = texto.split('\n')[0].includes(';') ? ';' : ',';
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (ch === '"') aspas = false;
      else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) {
      linha.push(campo);
      campo = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo);
      campo = '';
      if (linha.some((c) => c.trim())) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo);
  if (linha.some((c) => c.trim())) linhas.push(linha);
  return linhas;
}

const lista = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean);
const simNao = (s: string): boolean | undefined => {
  const v = s.trim().toLowerCase();
  if (['sim', 's', '1', 'true', 'x'].includes(v)) return true;
  if (['nao', 'não', 'n', '0', 'false'].includes(v)) return false;
  return undefined;
};

/** Devolve [codigo, conteudo parcial]. Celula vazia = nao mexe naquele campo. */
export function linhasParaConteudo(texto: string): { itens: Array<[string, ConteudoProduto]>; erros: string[] } {
  const linhas = parseCsv(texto.replace(/^﻿/, ''));
  const erros: string[] = [];
  if (!linhas.length) return { itens: [], erros: ['Planilha vazia.'] };
  const cab = linhas[0].map((c) => c.trim().toLowerCase());
  const idx = (nome: string) => cab.indexOf(nome);
  if (idx('codigo') < 0) return { itens: [], erros: ['Falta a coluna "codigo" na primeira linha.'] };
  const itens: Array<[string, ConteudoProduto]> = [];
  linhas.slice(1).forEach((l, n) => {
    const get = (nome: string) => (idx(nome) >= 0 ? (l[idx(nome)] ?? '').trim() : '');
    const codigo = get('codigo').toUpperCase();
    if (!codigo) {
      erros.push(`Linha ${n + 2}: sem código.`);
      return;
    }
    const c: ConteudoProduto = {};
    const vis = simNao(get('visivel'));
    if (vis !== undefined) c.visivel = vis;
    const dest = simNao(get('destaque'));
    if (dest !== undefined) c.destaque = dest;
    if (get('nome')) c.nome = get('nome');
    if (get('linha')) c.linha = get('linha');
    if (get('aplicacoes')) c.aplicacoes = lista(get('aplicacoes'));
    if (get('tensao')) c.tensao = get('tensao');
    if (get('tecnologia')) c.tecnologia = get('tecnologia');
    if (get('cor')) c.cor = get('cor');
    if (get('lado')) c.lado = get('lado');
    if (get('referencias')) c.codigosOriginais = lista(get('referencias'));
    if (get('multiplo')) {
      const m = Number(get('multiplo'));
      if (Number.isInteger(m) && m > 0) c.multiploVenda = m;
      else erros.push(`Linha ${n + 2}: múltiplo "${get('multiplo')}" inválido.`);
    }
    if (get('resumo')) c.resumo = get('resumo');
    itens.push([codigo, c]);
  });
  return { itens, erros };
}

function celula(v: string): string {
  return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function conteudoParaCsv(linhas: Array<{ codigo: string; descricao: string; c: ConteudoProduto | undefined }>): string {
  const cab = [...COLUNAS, 'descricao_tiny'].join(';');
  const corpo = linhas.map(({ codigo, descricao, c }) =>
    [
      codigo,
      c?.visivel === false ? 'nao' : c?.visivel === true ? 'sim' : '',
      c?.destaque ? 'sim' : '',
      c?.nome ?? '',
      c?.linha ?? '',
      (c?.aplicacoes ?? []).join('|'),
      c?.tensao ?? '',
      c?.tecnologia ?? '',
      c?.cor ?? '',
      c?.lado ?? '',
      (c?.codigosOriginais ?? []).join('|'),
      c?.multiploVenda ? String(c.multiploVenda) : '',
      c?.resumo ?? '',
      descricao,
    ]
      .map(celula)
      .join(';'),
  );
  return '﻿' + [cab, ...corpo].join('\n');
}
