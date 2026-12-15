// API única do app de Recebimento de Carretas (Vercel Serverless Function)
// Banco: Upstash Redis (chaves com prefixo "rc:") · Fotos: Vercel Blob
import { Redis } from '@upstash/redis';
import { put } from '@vercel/blob';
import crypto from 'node:crypto';

const ORIGENS = ['PORTO AMAZONAS - PR', 'DOURADO - SP', 'PROGATO'];
const STATUS = ['aguardando', 'descarga', 'concluida'];
const STATUS_TXT = { aguardando: 'Aguardando', descarga: 'Em descarga', concluida: 'Concluída' };
const TURNOS = ['T1', 'T2', 'T3'];
const MAX_FOTOS = 5;

const P = 'rc:';
const K = {
  produtos: P + 'produtos',
  colaboradores: P + 'colaboradores',
  transportadoras: P + 'transportadoras',
  tiposAvaria: P + 'tiposAvaria',
  rec: P + 'recebimentos',
  idx: P + 'recebimentos:idx',
  abertos: P + 'abertos',
  ors: P + 'ors',
  seq: P + 'seq',
  usuarios: P + 'usuarios',
  excluidos: P + 'excluidos',
  sess: (t) => P + 'sess:' + t,
  audit: (id) => P + 'audit:' + id,
};
const CADASTROS = ['produtos', 'colaboradores', 'transportadoras', 'tiposAvaria'];
const PREFIXO = { produtos: 'p', colaboradores: 'c', transportadoras: 't', tiposAvaria: 'a' };
const ACOES_POST = new Set(['login', 'logout', 'criar', 'iniciarDescarga', 'finalizar', 'editar', 'excluir', 'upload', 'cadSalvar', 'cadImportar', 'usuarioSalvar']);

// ---------- utilitários ----------
let _redis;
function db() {
  if (!_redis) {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    if (!url || !token) throw erro(500, 'Banco de dados (Upstash Redis) não configurado nas variáveis de ambiente da Vercel.');
    _redis = new Redis({ url, token });
  }
  return _redis;
}
export function _setDb(r) { _redis = r; } // usado apenas em testes

function erro(status, msg) { const e = new Error(msg); e.status = status; return e; }
const uid = (pre = 'r') => pre + '_' + crypto.randomBytes(8).toString('hex');
const agoraISO = () => new Date().toISOString();
const txt = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const round = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const vals = (o) => (o ? Object.values(o) : []);
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

export function pesoDaDescricao(d) {
  const s = String(d || '').toUpperCase().replace(/,/g, '.');
  const m = s.match(/(\d+)\s*X\s*(\d+(?:\.\d+)?)\s*(KG|G)\b/);
  if (m) return round(Number(m[1]) * Number(m[2]) * (m[3] === 'G' ? 0.001 : 1));
  const todos = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(KG|GRS?|G)(?=AMO|[^A-Z]|$)/g)];
  if (todos.length) { const x = todos[todos.length - 1]; return round(Number(x[1]) * (x[2] === 'KG' ? 1 : 0.001)); }
  return 0;
}
export const normPlaca = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const placaValida = (p) => /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(p);

function horaSP(d) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(d)) % 24;
}
export function turnoDe(d = new Date()) {
  const h = horaSP(d);
  return h >= 6 && h < 14 ? 'T1' : h >= 14 && h < 22 ? 'T2' : 'T3';
}

function tokenDe(req) { return String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim(); }

async function sessao(req) {
  const t = tokenDe(req);
  if (!t) return null;
  const s = await db().get(K.sess(t));
  if (!s) return null;
  if (s.papel === 'gestor') {
    const u = await db().hget(K.usuarios, s.usuario);
    if (!u || u.ativo === false) return null;
  }
  return s;
}

// ---------- handler ----------
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};
  const action = String(q.action || '');
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    if (ACOES_POST.has(action) && req.method !== 'POST') throw erro(405, 'Método não permitido');
    const sess = await sessao(req);
    const gestor = !!sess && (sess.papel === 'admin' || sess.papel === 'gestor');
    const admin = sess?.papel === 'admin';
    const exigir = (ok, msg = 'Acesso permitido apenas para gestores. Entre com seu usuário e senha.') => {
      if (!ok) throw erro(sess ? 403 : 401, msg);
    };
    let out;
    switch (action) {
      case 'bootstrap': out = await bootstrap(); break;
      case 'login': out = await login(b); break;
      case 'logout': { const t = tokenDe(req); if (t) await db().del(K.sess(t)); out = { ok: true }; break; }
      case 'me': out = { user: sess || null }; break;
      case 'abertos': out = { lista: await buscarRecs(await db().smembers(K.abertos)) }; break;
      case 'recebimentos': out = await listarPeriodo(q.de, q.ate); break;
      case 'recebimento': out = await obter(q.id); break;
      case 'criar': out = await criar(b); break;
      case 'iniciarDescarga': out = await iniciarDescarga(b); break;
      case 'finalizar': out = await finalizar(b); break;
      case 'editar': exigir(gestor); out = await editar(b, sess); break;
      case 'excluir': exigir(gestor); out = await excluir(b, sess); break;
      case 'upload': out = await upload(b); break;
      case 'cadSalvar': exigir(gestor); out = await cadSalvar(b); break;
      case 'cadImportar': exigir(gestor); out = await cadImportar(b); break;
      case 'usuarios': exigir(admin, 'Apenas o administrador.'); out = await listarUsuarios(); break;
      case 'usuarioSalvar': exigir(admin, 'Apenas o administrador.'); out = await salvarUsuario(b); break;
      default: throw erro(404, 'Ação desconhecida');
    }
    res.status(200).json(out);
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ erro: e.message || 'Erro interno' });
  }
}

// ---------- leitura ----------
async function bootstrap() {
  const [p, c, t, a] = await Promise.all(CADASTROS.map((k) => db().hgetall(K[k])));
  return { produtos: vals(p), colaboradores: vals(c), transportadoras: vals(t), tiposAvaria: vals(a), origens: ORIGENS };
}

async function buscarRecs(ids) {
  const out = [];
  ids = (ids || []).filter(Boolean);
  for (let i = 0; i < ids.length; i += 300) {
    const ch = ids.slice(i, i + 300);
    const o = await db().hmget(K.rec, ...ch);
    if (o) for (const id of ch) if (o[id]) out.push(o[id]);
  }
  return out.sort((x, y) => Date.parse(y.criadoEm) - Date.parse(x.criadoEm));
}

async function listarPeriodo(de, ate) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(de || '') || !re.test(ate || '')) throw erro(400, 'Período inválido.');
  const ini = Date.parse(de + 'T00:00:00-03:00');
  const fim = Date.parse(ate + 'T23:59:59.999-03:00');
  if (fim < ini) throw erro(400, 'A data final é anterior à inicial.');
  if (fim - ini > 400 * 86400000) throw erro(400, 'Período máximo de 400 dias.');
  const ids = await db().zrange(K.idx, ini, fim, { byScore: true });
  return { lista: await buscarRecs(ids) };
}

async function obterRec(id) {
  const r = await db().hget(K.rec, txt(id, 40));
  if (!r) throw erro(404, 'Registro não encontrado (pode ter sido excluído).');
  return r;
}
async function obter(id) {
  const rec = await obterRec(id);
  const audit = (await db().lrange(K.audit(rec.id), 0, -1)) || [];
  return { rec, audit };
}

// ---------- validações ----------
function exigirPor(b) {
  const por = txt(b.por, 120);
  if (!por) throw erro(400, 'Selecione seu nome antes de lançar.');
  return por;
}

async function validarBasico(r, antigo) {
  if (!ORIGENS.includes(r.origem)) throw erro(400, 'Selecione a origem.');
  const t = r.transportadoraId ? await db().hget(K.transportadoras, txt(r.transportadoraId, 40)) : null;
  if (!t) throw erro(400, 'Selecione a transportadora.');
  const or = String(r.or ?? '').replace(/\D/g, '').slice(0, 30);
  if (!or) throw erro(400, 'Informe a OR (somente números).');
  const carga = String(r.carga ?? '').trim();
  if (!carga) throw erro(400, 'Informe o número da carga.');
  // até 4 dígitos; registros antigos podem manter o valor que já tinham
  if (!/^\d{1,4}$/.test(carga) && !(antigo && carga === antigo.carga)) throw erro(400, 'O número da carga deve ter até 4 dígitos (somente números).');
  const placa = normPlaca(r.placa);
  if (!placaValida(placa)) throw erro(400, 'Placa inválida. Use o formato ABC1D23 ou ABC-1234.');
  const peso = Number(r.pesoTotal);
  if (!(peso > 0)) throw erro(400, 'Informe o peso total da NF em kg.');
  return { origem: r.origem, transportadoraId: t.id, transportadora: t.nome, or, carga, placa, pesoTotal: round(peso) };
}

function pessoas(arr) {
  const l = (Array.isArray(arr) ? arr : []).map((p) => ({ id: txt(p?.id, 40), nome: txt(p?.nome, 120) })).filter((p) => p.nome);
  return l.filter((p, i) => l.findIndex((x) => x.id === p.id && x.nome === p.nome) === i).slice(0, 20);
}

function limparItens(itens) {
  return (Array.isArray(itens) ? itens : [])
    .filter((i) => i && txt(i.descricao) && Number(i.qtd) > 0)
    .slice(0, 200)
    .map((i) => {
      const pesoUnit = round(i.pesoUnit);
      const qtd = Math.round(Number(i.qtd));
      return { produtoId: txt(i.produtoId, 40), codigo: txt(i.codigo, 40), descricao: txt(i.descricao), pesoUnit, qtd, pesoTotal: round(pesoUnit * qtd), tipo: txt(i.tipo, 60) };
    });
}
function fotos(arr) {
  return (Array.isArray(arr) ? arr : []).filter((u) => typeof u === 'string' && /^https:\/\//.test(u)).slice(0, MAX_FOTOS);
}

function validarOcorrencias(b, estrito) {
  const avaria = typeof b.avaria === 'boolean' ? b.avaria : null;
  const sobraFalta = typeof b.sobraFalta === 'boolean' ? b.sobraFalta : null;
  if (estrito && avaria === null) throw erro(400, 'Informe se teve avaria.');
  if (estrito && sobraFalta === null) throw erro(400, 'Informe se teve sobra ou falta.');
  const itensAvaria = avaria ? limparItens(b.itensAvaria) : [];
  const itensSF = sobraFalta ? limparItens(b.itensSF) : [];
  const fotosAvaria = avaria ? fotos(b.fotosAvaria) : [];
  const fotosSF = sobraFalta ? fotos(b.fotosSF) : [];
  if (estrito) {
    if (avaria && !itensAvaria.length) throw erro(400, 'Adicione os produtos avariados.');
    if (avaria && itensAvaria.some((i) => !i.tipo)) throw erro(400, 'Informe o tipo de avaria de cada produto.');
    if (avaria && !fotosAvaria.length) throw erro(400, 'Inclua ao menos uma foto de evidência da avaria.');
    if (sobraFalta && !itensSF.length) throw erro(400, 'Adicione os produtos com sobra ou falta.');
    if (sobraFalta && itensSF.some((i) => !['Sobra', 'Falta'].includes(i.tipo))) throw erro(400, 'Marque sobra ou falta em cada produto.');
    // foto obrigatória só quando há sobra; falta registra apenas os produtos
    if (sobraFalta && itensSF.some((i) => i.tipo === 'Sobra') && !fotosSF.length) throw erro(400, 'Inclua ao menos uma foto de evidência da sobra.');
  }
  return { avaria, itensAvaria, fotosAvaria, sobraFalta, itensSF, fotosSF, observacao: txt(b.observacao, 2000) };
}

// ---------- gravação ----------
async function gravar(rec, antigo) {
  const r = db();
  if (antigo && antigo.or !== rec.or) {
    const atual = await r.hget(K.ors, antigo.or);
    if (atual === rec.id) await r.hdel(K.ors, antigo.or);
  }
  const p = r.pipeline();
  p.hset(K.rec, { [rec.id]: rec });
  p.zadd(K.idx, { score: Date.parse(rec.criadoEm), member: rec.id });
  if (rec.status === 'concluida') p.srem(K.abertos, rec.id); else p.sadd(K.abertos, rec.id);
  p.hset(K.ors, { [rec.or]: rec.id });
  await p.exec();
}

async function checarOR(or, id, confirmar) {
  const dono = await db().hget(K.ors, or);
  if (dono && dono !== id && !confirmar) throw erro(409, `Já existe um recebimento com a OR ${or}.`);
}

async function criar(b) {
  const por = exigirPor(b);
  const base = await validarBasico(b.r || {});
  await checarOR(base.or, null, b.confirmarDuplicado);
  const agora = new Date();
  const em = agora.toISOString();
  const rec = {
    id: uid('r'), numero: await db().incr(K.seq), ...base, turno: turnoDe(agora), status: 'aguardando',
    operadores: [], conferentes: [],
    avaria: null, itensAvaria: [], fotosAvaria: [], sobraFalta: null, itensSF: [], fotosSF: [], observacao: '',
    criadoEm: em, criadoPor: por, atualizadoEm: em, atualizadoPor: por,
    historico: [{ status: 'aguardando', em, por }],
  };
  await gravar(rec, null);
  return { rec };
}

async function iniciarDescarga(b) {
  const por = exigirPor(b);
  const rec = await obterRec(b.id);
  if (rec.status !== 'aguardando') throw erro(409, 'Este recebimento não está mais aguardando descarga. Atualize a tela.');
  const operadores = pessoas(b.operadores), conferentes = pessoas(b.conferentes);
  if (!operadores.length) throw erro(400, 'Selecione ao menos um operador de empilhadeira.');
  if (!conferentes.length) throw erro(400, 'Selecione ao menos um conferente.');
  const em = agoraISO();
  Object.assign(rec, { operadores, conferentes, status: 'descarga', atualizadoEm: em, atualizadoPor: por });
  rec.historico.push({ status: 'descarga', em, por });
  await gravar(rec, rec);
  return { rec };
}

async function finalizar(b) {
  const por = exigirPor(b);
  const rec = await obterRec(b.id);
  if (rec.status !== 'descarga') throw erro(409, 'Este recebimento não está em descarga. Atualize a tela.');
  const oc = validarOcorrencias(b, true);
  const em = agoraISO();
  Object.assign(rec, oc, { status: 'concluida', atualizadoEm: em, atualizadoPor: por });
  rec.historico.push({ status: 'concluida', em, por });
  await gravar(rec, rec);
  return { rec };
}

// ---------- gestor: editar / excluir ----------
const CAMPOS = {
  origem: 'Origem', transportadora: 'Transportadora', or: 'OR', carga: 'Carga (NF)', placa: 'Placa', pesoTotal: 'Peso total (kg)',
  turno: 'Turno', status: 'Status', operadores: 'Operador(es)', conferentes: 'Conferente(s)',
  avaria: 'Teve avaria', itensAvaria: 'Itens avariados', fotosAvaria: 'Fotos da avaria',
  sobraFalta: 'Teve sobra/falta', itensSF: 'Itens de sobra/falta', fotosSF: 'Fotos de sobra/falta', observacao: 'Observação',
};
function resumo(campo, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (campo === 'status') return STATUS_TXT[v] || v;
  if (campo === 'operadores' || campo === 'conferentes') return v.map((p) => p.nome).join(', ') || '—';
  if (campo === 'itensAvaria' || campo === 'itensSF') return v.map((i) => `${i.tipo ? i.tipo + ': ' : ''}${i.codigo} ${i.descricao} x${i.qtd}`).join('; ') || '—';
  if (campo === 'fotosAvaria' || campo === 'fotosSF') return `${v.length} foto(s)`;
  return String(v).slice(0, 300);
}

async function editar(b, sess) {
  const old = await obterRec(b.id);
  const r = b.r || {};
  const base = await validarBasico(r, old);
  if (base.or !== old.or) await checarOR(base.or, old.id, b.confirmarDuplicado);
  const status = STATUS.includes(r.status) ? r.status : old.status;
  const turno = TURNOS.includes(r.turno) ? r.turno : old.turno;
  const operadores = pessoas(r.operadores), conferentes = pessoas(r.conferentes);
  if (status !== 'aguardando' && (!operadores.length || !conferentes.length)) throw erro(400, 'Informe operador(es) e conferente(s).');
  const oc = validarOcorrencias(r, status === 'concluida');
  const novo = { ...old, ...base, turno, status, operadores, conferentes, ...oc };
  const campos = Object.keys(CAMPOS)
    .filter((k) => JSON.stringify(old[k] ?? null) !== JSON.stringify(novo[k] ?? null))
    .map((k) => ({ campo: CAMPOS[k], de: resumo(k, old[k]), para: resumo(k, novo[k]) }));
  if (!campos.length) return { rec: old, semAlteracao: true };
  const em = agoraISO();
  novo.atualizadoEm = em;
  novo.atualizadoPor = sess.nome + ' (gestor)';
  if (status !== old.status) novo.historico = [...(old.historico || []), { status, em, por: sess.nome + ' (gestor)' }];
  await gravar(novo, old);
  await db().lpush(K.audit(old.id), { em, por: sess.nome, usuario: sess.usuario, campos });
  return { rec: novo };
}

async function excluir(b, sess) {
  const rec = await obterRec(b.id);
  const dono = await db().hget(K.ors, rec.or);
  const p = db().pipeline();
  p.hdel(K.rec, rec.id);
  p.zrem(K.idx, rec.id);
  p.srem(K.abertos, rec.id);
  if (dono === rec.id) p.hdel(K.ors, rec.or);
  p.lpush(K.excluidos, { em: agoraISO(), por: sess.nome, usuario: sess.usuario, motivo: txt(b.motivo, 500), rec });
  await p.exec();
  return { ok: true };
}

// ---------- fotos ----------
async function upload(b) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(String(b.dataUrl || ''));
  if (!m) throw erro(400, 'Imagem inválida.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3.5 * 1024 * 1024) throw erro(413, 'Imagem muito grande.');
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) throw erro(500, 'Armazenamento de fotos (Vercel Blob) não configurado. Veja o passo a passo no README.');
  const ext = m[1] === 'image/jpeg' ? 'jpg' : m[1].split('/')[1];
  const dia = new Date().toISOString().slice(0, 10);
  const blob = await put(`recebimento-carretas/${dia}/${uid('f')}.${ext}`, buf, { access: 'public', contentType: m[1], addRandomSuffix: true });
  return { url: blob.url };
}

// ---------- cadastros ----------
function limparCad(tipo, it) {
  const base = { id: txt(it.id, 40) || uid(PREFIXO[tipo]), ativo: it.ativo !== false };
  if (tipo === 'produtos') {
    const codigo = txt(it.codigo, 40), descricao = txt(it.descricao, 200);
    if (!codigo || !descricao) throw erro(400, 'Código e descrição são obrigatórios.');
    let peso = Number(it.pesoKg);
    if (!(peso > 0)) peso = pesoDaDescricao(descricao);
    const v = it.valorUnit === '' || it.valorUnit == null ? null : Number(it.valorUnit);
    const valorUnit = v !== null && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
    return { ...base, codigo, descricao, ean: txt(it.ean, 20).replace(/\D/g, ''), pesoKg: round(peso), valorUnit };
  }
  if (tipo === 'colaboradores') {
    const nome = txt(it.nome, 120);
    if (!nome) throw erro(400, 'Informe o nome.');
    const turno = TURNOS.includes(it.turno) ? it.turno : '';
    return { ...base, nome, funcao: txt(it.funcao, 80), turno };
  }
  const nome = txt(it.nome, 120);
  if (!nome) throw erro(400, 'Informe o nome.');
  return { ...base, nome };
}
const chave = (tipo, it) => norm(tipo === 'produtos' ? it.codigo : it.nome);

async function cadSalvar(b) {
  if (!CADASTROS.includes(b.tipo)) throw erro(400, 'Cadastro inválido.');
  const item = limparCad(b.tipo, b.item || {});
  const todos = vals(await db().hgetall(K[b.tipo]));
  const dup = todos.find((x) => x.id !== item.id && chave(b.tipo, x) === chave(b.tipo, item));
  if (dup) throw erro(409, b.tipo === 'produtos' ? `Já existe um produto com o código ${item.codigo}.` : `Já existe "${dup.nome}" cadastrado.`);
  await db().hset(K[b.tipo], { [item.id]: item });
  return { item };
}

const codChave = (c) => norm(c).replace(/[^A-Z0-9]/g, '');

// Planilha de valores: código, produto e valor unitário. Atualiza só o valor dos produtos já cadastrados.
async function importarValores(itens) {
  const todos = vals(await db().hgetall(K.produtos));
  const mapa = new Map(todos.map((x) => [codChave(x.codigo), x]));
  const gravar = {}, naoEncontrados = [];
  let atualizados = 0, ignorados = 0;
  for (const it of itens) {
    const v = Number(it.valorUnit);
    if (!it.codigo || !Number.isFinite(v) || v < 0) { ignorados++; continue; }
    const ex = mapa.get(codChave(it.codigo));
    if (!ex) { naoEncontrados.push(`${txt(it.codigo, 40)}${it.descricao ? ' — ' + txt(it.descricao, 80) : ''}`); continue; }
    gravar[ex.id] = { ...ex, valorUnit: Math.round(v * 100) / 100 };
    atualizados++;
  }
  const ids = Object.keys(gravar);
  for (let i = 0; i < ids.length; i += 500) {
    const ch = {};
    ids.slice(i, i + 500).forEach((id) => (ch[id] = gravar[id]));
    await db().hset(K.produtos, ch);
  }
  return { atualizados, ignorados, naoEncontrados: naoEncontrados.length, listaNaoEncontrados: naoEncontrados.slice(0, 100) };
}

async function cadImportar(b) {
  if (!CADASTROS.includes(b.tipo)) throw erro(400, 'Cadastro inválido.');
  const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 5000);
  if (b.tipo === 'produtos' && b.soValor) return importarValores(itens);
  const todos = vals(await db().hgetall(K[b.tipo]));
  const mapa = new Map(todos.map((x) => [chave(b.tipo, x), x]));
  const gravar = {};
  let novos = 0, atualizados = 0, ignorados = 0;
  for (const it of itens) {
    try {
      const ex = mapa.get(chave(b.tipo, it));
      const limpo = limparCad(b.tipo, { ...(ex || {}), ...it, id: ex?.id, ativo: true });
      if (ex) atualizados++; else novos++;
      mapa.set(chave(b.tipo, limpo), limpo);
      gravar[limpo.id] = limpo;
    } catch { ignorados++; }
  }
  const ids = Object.keys(gravar);
  for (let i = 0; i < ids.length; i += 500) {
    const ch = {};
    ids.slice(i, i + 500).forEach((id) => (ch[id] = gravar[id]));
    await db().hset(K[b.tipo], ch);
  }
  return { novos, atualizados, ignorados };
}

// ---------- usuários / login ----------
function hashSenha(senha, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(senha), salt, 64).toString('hex') };
}
function senhaOk(senha, salt, hash) {
  try { return crypto.timingSafeEqual(crypto.scryptSync(String(senha), salt, 64), Buffer.from(hash, 'hex')); } catch { return false; }
}
function igualSeguro(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function login(b) {
  const usuario = txt(b.usuario, 60).toLowerCase();
  const senha = String(b.senha || '');
  if (!usuario || !senha) throw erro(400, 'Informe usuário e senha.');
  let user = null;
  const admU = String(process.env.ADMIN_USER || '').toLowerCase(), admS = process.env.ADMIN_PASSWORD || '';
  if (admU && admS && usuario === admU && igualSeguro(senha, admS)) {
    user = { usuario, nome: process.env.ADMIN_NOME || 'Administrador', papel: 'admin' };
  } else {
    const u = await db().hget(K.usuarios, usuario);
    if (u && u.ativo !== false && senhaOk(senha, u.salt, u.hash)) user = { usuario: u.usuario, nome: u.nome, cargo: u.cargo, papel: 'gestor' };
  }
  if (!user) { await new Promise((r) => setTimeout(r, 600)); throw erro(401, 'Usuário ou senha incorretos.'); }
  const token = crypto.randomBytes(24).toString('hex');
  await db().set(K.sess(token), user, { ex: 60 * 60 * 12 });
  return { token, user };
}

async function listarUsuarios() {
  return { lista: vals(await db().hgetall(K.usuarios)).map(({ hash, salt, ...u }) => u) };
}

async function salvarUsuario(b) {
  const usuario = txt(b.usuario, 40).toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!usuario) throw erro(400, 'Informe o usuário (letras, números, ponto ou traço).');
  if (usuario === String(process.env.ADMIN_USER || '').toLowerCase()) throw erro(400, 'Este usuário é reservado ao administrador.');
  const ex = await db().hget(K.usuarios, usuario);
  if (b.novo && ex) throw erro(409, 'Já existe esse usuário.');
  const nome = txt(b.nome, 120);
  if (!nome) throw erro(400, 'Informe o nome.');
  const senha = String(b.senha || '');
  if (!ex && senha.length < 6) throw erro(400, 'A senha precisa ter ao menos 6 caracteres.');
  if (senha && senha.length < 6) throw erro(400, 'A senha precisa ter ao menos 6 caracteres.');
  const u = { ...(ex || {}), usuario, nome, cargo: txt(b.cargo, 60), papel: 'gestor', ativo: b.ativo !== false, atualizadoEm: agoraISO() };
  if (!ex) u.criadoEm = u.atualizadoEm;
  if (senha) Object.assign(u, hashSenha(senha));
  await db().hset(K.usuarios, { [usuario]: u });
  const { hash, salt, ...pub } = u;
  return { usuario: pub };
}
