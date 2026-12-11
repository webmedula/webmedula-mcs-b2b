import crypto from 'node:crypto';
import { config } from '../config';
import { gravarJson, lerJson } from './jsonFile';

/**
 * v30: usuarios do painel. Cada pessoa entra com o seu usuario e a sua senha; a senha principal
 * (ADMIN_PASSWORD) continua valendo como acesso do dono. So o hash da senha e guardado (scrypt).
 */

export type Papel = 'admin' | 'equipe';

export interface UsuarioPainel {
  id: string;
  nome: string;
  usuario: string;
  senhaHash: string;
  papel: Papel;
  ativo: boolean;
  criadoEm: string;
  ultimoAcesso: string | null;
}

export interface QuemEntrou {
  id: string | null; // null = senha principal
  nome: string;
  papel: Papel;
}

export class ErroUsuario extends Error {}

let cache: UsuarioPainel[] | null = null;
function ler(): UsuarioPainel[] {
  if (!cache) cache = lerJson<UsuarioPainel[]>(config.usuariosPath, []);
  return cache;
}
function salvar(lista: UsuarioPainel[]): void {
  cache = lista;
  gravarJson(config.usuariosPath, lista);
}

function hashDaSenha(senha: string): string {
  const sal = crypto.randomBytes(16);
  return `scrypt:${sal.toString('hex')}:${crypto.scryptSync(senha, sal, 32).toString('hex')}`;
}
function senhaBate(senha: string, guardado: string): boolean {
  const [tipo, salHex, hashHex] = guardado.split(':');
  if (tipo !== 'scrypt' || !salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const obtido = crypto.scryptSync(senha, Buffer.from(salHex, 'hex'), esperado.length);
  return crypto.timingSafeEqual(esperado, obtido);
}

const limpo = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const loginDe = (v: unknown) => limpo(v, 40).toLowerCase();

function validarSenha(senha: unknown): string {
  if (typeof senha !== 'string' || senha.length < 8) throw new ErroUsuario('A senha precisa ter pelo menos 8 caracteres.');
  if (senha.length > 200) throw new ErroUsuario('Senha longa demais.');
  return senha;
}

/** Sem o hash da senha: e o que o painel pode ver. */
export function listarUsuarios(): Array<Omit<UsuarioPainel, 'senhaHash'>> {
  return ler().map(({ senhaHash: _s, ...u }) => u);
}

export function criarUsuario(dados: { nome?: unknown; usuario?: unknown; senha?: unknown; papel?: unknown }): Omit<UsuarioPainel, 'senhaHash'> {
  const nome = limpo(dados.nome, 80);
  const usuario = loginDe(dados.usuario);
  if (!nome) throw new ErroUsuario('Informe o nome da pessoa.');
  if (!/^[a-z0-9._@-]{3,40}$/.test(usuario)) throw new ErroUsuario('O usuário precisa ter de 3 a 40 letras, números, ponto, traço ou @, sem espaço.');
  const lista = ler();
  if (lista.some((u) => u.usuario === usuario)) throw new ErroUsuario('Já existe alguém com esse usuário.');
  const novo: UsuarioPainel = {
    id: crypto.randomUUID(),
    nome,
    usuario,
    senhaHash: hashDaSenha(validarSenha(dados.senha)),
    papel: dados.papel === 'admin' ? 'admin' : 'equipe',
    ativo: true,
    criadoEm: new Date().toISOString(),
    ultimoAcesso: null,
  };
  salvar([...lista, novo]);
  const { senhaHash: _s, ...publico } = novo;
  return publico;
}

export function alterarUsuario(id: string, dados: { nome?: unknown; senha?: unknown; papel?: unknown; ativo?: unknown }): void {
  const lista = ler();
  const u = lista.find((x) => x.id === id);
  if (!u) throw new ErroUsuario('Usuário não encontrado.');
  const novo = { ...u };
  if (dados.nome !== undefined) {
    novo.nome = limpo(dados.nome, 80);
    if (!novo.nome) throw new ErroUsuario('Informe o nome da pessoa.');
  }
  if (dados.papel !== undefined) novo.papel = dados.papel === 'admin' ? 'admin' : 'equipe';
  if (dados.ativo !== undefined) novo.ativo = dados.ativo === true;
  if (dados.senha !== undefined && dados.senha !== '') novo.senhaHash = hashDaSenha(validarSenha(dados.senha));
  salvar(lista.map((x) => (x.id === id ? novo : x)));
  // Senha trocada ou acesso desligado: quem estava dentro com esse usuario sai.
  if (!novo.ativo || novo.senhaHash !== u.senhaHash) encerrarSessoesDe(id);
}

export function apagarUsuario(id: string): void {
  const lista = ler();
  if (!lista.some((x) => x.id === id)) throw new ErroUsuario('Usuário não encontrado.');
  salvar(lista.filter((x) => x.id !== id));
  encerrarSessoesDe(id);
}

// ---------- Sessoes (na memoria: um reinicio do servidor pede o login de novo) ----------
const DURACAO_MS = 12 * 60 * 60 * 1000;
const sessoes = new Map<string, { id: string; ate: number }>();
const chaveDe = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

function encerrarSessoesDe(id: string): void {
  for (const [k, s] of sessoes) if (s.id === id) sessoes.delete(k);
}

/** Confere usuario e senha. Devolve o token da sessao, ou null quando nao confere. */
export function entrar(usuario: unknown, senha: unknown): { token: string; quem: QuemEntrou } | null {
  const login = loginDe(usuario);
  const u = ler().find((x) => x.usuario === login);
  // Mesmo sem usuario, gasta o tempo do scrypt: a demora nao conta se o usuario existe.
  const confere = senhaBate(typeof senha === 'string' ? senha.slice(0, 200) : '', u?.senhaHash ?? 'scrypt:00:' + '00'.repeat(32));
  if (!u || !u.ativo || !confere) return null;
  const token = `s_${crypto.randomBytes(32).toString('hex')}`;
  const agora = Date.now();
  for (const [k, s] of sessoes) if (s.ate < agora) sessoes.delete(k);
  sessoes.set(chaveDe(token), { id: u.id, ate: agora + DURACAO_MS });
  salvar(ler().map((x) => (x.id === u.id ? { ...x, ultimoAcesso: new Date(agora).toISOString() } : x)));
  return { token, quem: { id: u.id, nome: u.nome, papel: u.papel } };
}

export function quemE(token: string | undefined): QuemEntrou | null {
  if (!token || !token.startsWith('s_')) return null;
  const s = sessoes.get(chaveDe(token));
  if (!s) return null;
  if (s.ate < Date.now()) {
    sessoes.delete(chaveDe(token));
    return null;
  }
  const u = ler().find((x) => x.id === s.id);
  return u && u.ativo ? { id: u.id, nome: u.nome, papel: u.papel } : null;
}

export function sairDaSessao(token: string | undefined): void {
  if (token) sessoes.delete(chaveDe(token));
}
