'use strict';
/* ================= Constantes e estado ================= */
const ORIGENS = ['PORTO AMAZONAS - PR', 'DOURADO - SP', 'PROGATO'];
const TURNOS = { T1: 'T1 · 06h–14h', T2: 'T2 · 14h–22h', T3: 'T3 · 22h–06h' };
const STATUS = { aguardando: 'Aguardando', descarga: 'Em descarga', concluida: 'Concluída' };
const MAX_FOTOS = 5;
const COR = ['#0d2a5c', '#d0021b', '#2f6fd6', '#e58a00', '#1a9b55', '#7b4fd6', '#13a3b5', '#8a96ad', '#c2185b', '#5d4037'];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } },
};

const S = {
  cad: { produtos: [], colaboradores: [], transportadoras: [], tiposAvaria: [] },
  token: store.get('rc_token'),
  user: null,
  quem: store.get('rc_quem') || '',
  view: 'doca',
  cadTab: 'produtos',
  filtro: { modo: 'dia', dia: hoje(), mes: hoje().slice(0, 7), de: hoje(), ate: hoje(), origem: '', transp: '', turno: '', status: '', ocorr: '', busca: '' },
  dados: [],
  charts: [],
  timer: null,
  ultimoRec: null,
};
let F = null; // formulário aberto

/* ================= Utilitários ================= */
const $ = (s) => document.querySelector(s);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function norm(s) { return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim(); }
function hoje() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()); }
function horaSP(d = new Date()) { return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(d)) % 24; }
function turnoAtual() { const h = horaSP(); return h >= 6 && h < 14 ? 'T1' : h >= 14 && h < 22 ? 'T2' : 'T3'; }
function fmtDH(iso) { return iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; }
function fmtHora(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—'; }
function dataSP(iso) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso)); }
function fmtData(ymd) { const [y, m, d] = String(ymd).split('-'); return `${d}/${m}/${y}`; }
function fmtNum(n, d = 2) { return Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: d }); }
function kg(n) { return fmtNum(n) + ' kg'; }
function parseNum(s) {
  s = String(s ?? '').trim().replace(/\s/g, ''); if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 28.450 = 28450 (ponto de milhar)
  return Number(s);
}
// Peso da NF: aceita 20.157,00 · 20157,00 · 20.157 · 20,157 · 20157 (todos = 20.157 kg).
// Ponto ou vírgula seguidos de exatamente 3 dígitos = separador de milhar.
function parsePeso(v) {
  let s = String(v ?? '').replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!s) return NaN;
  const ult = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (s.includes('.') && s.includes(',')) return Number(s.slice(0, ult).replace(/[.,]/g, '') + '.' + s.slice(ult + 1));
  const sep = s.includes(',') ? ',' : s.includes('.') ? '.' : '';
  if (!sep) return Number(s);
  const partes = s.split(sep);
  if (partes.length > 2 || partes[partes.length - 1].length === 3) return Number(partes.join(''));
  return Number(partes.join('.'));
}
function fmtPeso2(n) { return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function previewPeso(el) { const n = parsePeso(el.value), o = $('#fPesoPrev'); if (o) o.innerHTML = n > 0 ? `Será gravado: <b>${fmtPeso2(n)} kg</b>` : ''; }
function formatarPeso(el) { const n = parsePeso(el.value); if (n > 0) el.value = fmtPeso2(n); previewPeso(el); }
function fmtBRL(n) { return Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function codChave(c) { return norm(c).replace(/[^A-Z0-9]/g, ''); }
// valor unitário vem do cadastro de produtos no momento do relatório (junção pelo código)
function valorUnitDe(i) {
  const p = S.cad.produtos.find((x) => x.id === i.produtoId) || S.cad.produtos.find((x) => codChave(x.codigo) === codChave(i.codigo));
  return p && p.valorUnit != null && p.valorUnit !== '' ? Number(p.valorUnit) : null;
}
function valorTotalDe(i) { const v = valorUnitDe(i); return v == null ? null : Math.round(v * i.qtd * 100) / 100; }
function somaValor(itens) { const vs = itens.map(valorTotalDe).filter((v) => v != null); return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) * 100) / 100 : null; }
function round(n) { return Math.round((Number(n) || 0) * 1000) / 1000; }
function soma(a, f) { return a.reduce((s, x) => s + (Number(f(x)) || 0), 0); }
function nomes(a) { return (a || []).map((p) => p.nome).join(', '); }
function porNome(a, b) { return String(a.nome).localeCompare(String(b.nome), 'pt-BR'); }
function fmtPlaca(p) { return p && /^[A-Z]{3}\d{4}$/.test(p) ? p.slice(0, 3) + '-' + p.slice(3) : (p || ''); }
function decorrido(iso) { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0'); }
function ehGestor() { return !!S.user && (S.user.papel === 'admin' || S.user.papel === 'gestor'); }
function ehAdmin() { return !!S.user && S.user.papel === 'admin'; }
function porQuem() { return S.quem || (S.user && S.user.nome) || ''; }
function rotProd(p) { return `${p.codigo} — ${p.descricao}`; }
function pesoDaDescricao(d) {
  const s = String(d || '').toUpperCase().replace(/,/g, '.');
  const m = s.match(/(\d+)\s*X\s*(\d+(?:\.\d+)?)\s*(KG|G)\b/);
  if (m) return round(Number(m[1]) * Number(m[2]) * (m[3] === 'G' ? 0.001 : 1));
  const t = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(KG|GRS?|G)(?=AMO|[^A-Z]|$)/g)];
  if (t.length) { const x = t[t.length - 1]; return round(Number(x[1]) * (x[2] === 'KG' ? 1 : 0.001)); }
  return 0;
}

let toastT;
function toast(msg, tipo = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast ' + tipo;
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), tipo === 'erro' ? 6000 : 3500);
}

async function api(action, body, params) {
  const qs = new URLSearchParams({ action, ...(params || {}) });
  const headers = { 'Content-Type': 'application/json' };
  if (S.token) headers.Authorization = 'Bearer ' + S.token;
  let r;
  try {
    r = await fetch('/api/app?' + qs, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Sem conexão com o servidor. Verifique a internet.'); }
  const j = await r.json().catch(() => ({ erro: 'Resposta inválida do servidor.' }));
  if (!r.ok) {
    if (r.status === 401 && S.token && action !== 'login') { sair(true); }
    const e = new Error(j.erro || 'Erro'); e.status = r.status; throw e;
  }
  return j;
}

function abrirModal(html, largo) {
  $('#modalConteudo').innerHTML = html;
  $('#modal .modal-box').classList.toggle('largo', !!largo);
  $('#modal').classList.remove('hidden');
  $('#modal').scrollTop = 0;
  document.body.classList.add('travado');
}
function fecharModal() { $('#modal').classList.add('hidden'); document.body.classList.remove('travado'); F = null; }

/* ================= Início ================= */
async function iniciar() {
  renderTopo(); renderAbas();
  await recarregarCad();
  if (S.token) { try { const m = await api('me'); S.user = m.user; if (!m.user) await sair(true); } catch { } }
  renderTopo(); ir(S.view);
}
async function recarregarCad() {
  try { const b = await api('bootstrap'); S.cad = { produtos: b.produtos, colaboradores: b.colaboradores, transportadoras: b.transportadoras, tiposAvaria: b.tiposAvaria }; }
  catch (e) { toast(e.message, 'erro'); }
}

function renderTopo() {
  $('#btnQuem').innerHTML = S.quem ? `Lançando como: <b>${esc(S.quem)}</b>` : 'Selecionar meu nome';
  $('#btnQuem').onclick = () => escolherQuem();
  $('#btnLogin').innerHTML = S.user ? `${esc(S.user.nome)} · ${S.user.papel === 'admin' ? 'Admin' : 'Gestor'} · Sair` : 'Entrar (gestor)';
  $('#btnLogin').onclick = () => (S.user ? sair() : abrirLogin());
}
function renderAbas() {
  const abas = [['doca', 'Doca'], ['dashboard', 'Dashboard'], ['registros', 'Registros e relatórios'], ['cadastros', 'Cadastros']];
  if (ehAdmin()) abas.push(['usuarios', 'Usuários']);
  $('#abas').innerHTML = abas.map(([k, l]) => `<button class="${S.view === k ? 'on' : ''}" onclick="ir('${k}')">${l}</button>`).join('');
}
function ir(v) {
  if (v === 'usuarios' && !ehAdmin()) v = 'doca';
  S.view = v; clearInterval(S.timer);
  S.charts.forEach((c) => c.destroy()); S.charts = [];
  renderAbas();
  ({ doca: viewDoca, dashboard: viewDashboard, registros: viewRegistros, cadastros: viewCadastros, usuarios: viewUsuarios }[v] || viewDoca)();
}

/* ================= Identificação ================= */
function escolherQuem(cb) {
  abrirModal(`<h3>Quem está lançando?</h3><p class="muted">Escolha seu nome. Ele fica gravado em cada lançamento.</p>
    <input id="qBusca" class="inp" placeholder="Buscar nome…" oninput="filtrarQuem()" autocomplete="off">
    <div id="qLista" class="lista-sel"></div>
    <div class="acoes"><button class="btn" onclick="fecharModal()">Cancelar</button></div>`);
  window._quemCb = cb || null;
  filtrarQuem();
}
function filtrarQuem() {
  const t = norm($('#qBusca').value);
  const l = S.cad.colaboradores.filter((c) => c.ativo !== false && norm(c.nome).includes(t)).sort(porNome).slice(0, 300);
  $('#qLista').innerHTML = l.length
    ? l.map((c) => `<button class="item-sel" onclick="definirQuem('${esc(c.id)}')"><b>${esc(c.nome)}</b><span>${esc(c.funcao || '')}${c.turno ? ' · ' + c.turno : ''}</span></button>`).join('')
    : '<p class="muted">Nenhum colaborador encontrado. Os colaboradores são cadastrados pelo gestor em Cadastros.</p>';
}
function definirQuem(id) {
  const c = S.cad.colaboradores.find((x) => x.id === id);
  if (!c) return;
  S.quem = c.nome; store.set('rc_quem', c.nome); renderTopo(); fecharModal();
  const cb = window._quemCb; window._quemCb = null;
  if (cb) cb();
}
function garantirQuem(cb) { if (porQuem()) return cb(); escolherQuem(cb); }

function abrirLogin() {
  abrirModal(`<h3>Acesso de gestor</h3><p class="muted">Para editar ou excluir registros gravados e manter os cadastros.</p>
    <label class="campo"><span class="rot">Usuário</span><input id="lU" class="inp" autocomplete="username" autocapitalize="none"></label>
    <label class="campo"><span class="rot">Senha</span><input id="lS" type="password" class="inp" autocomplete="current-password" onkeydown="if(event.key==='Enter')entrar()"></label>
    <div class="acoes"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn prim" id="btnEntrar" onclick="entrar()">Entrar</button></div>`);
  setTimeout(() => $('#lU') && $('#lU').focus(), 50);
}
async function entrar() {
  const b = $('#btnEntrar'); b.disabled = true;
  try {
    const r = await api('login', { usuario: $('#lU').value.trim(), senha: $('#lS').value });
    S.token = r.token; S.user = r.user; store.set('rc_token', r.token);
    fecharModal(); renderTopo(); ir(S.view); toast('Bem-vindo, ' + r.user.nome + '!', 'ok');
  } catch (e) { toast(e.message, 'erro'); b.disabled = false; }
}
async function sair(silencioso) {
  if (!silencioso) { try { await api('logout', {}); } catch { } }
  S.token = null; S.user = null; store.set('rc_token', null);
  renderTopo();
  if (!silencioso) ir(S.view === 'usuarios' ? 'doca' : S.view);
}

/* ================= Doca (status ao vivo) ================= */
async function viewDoca() {
  $('#main').innerHTML = `<div class="barra"><div><h2>Doca · status ao vivo</h2><p class="muted" style="margin:2px 0 0">Turno atual: ${TURNOS[turnoAtual()]} · atualiza a cada minuto</p></div>
    <button class="btn prim grande" onclick="novaChegada()">+ Nova chegada</button></div>
    <div id="kanban" class="kanban"><p class="muted">Carregando…</p></div>`;
  await carregarDoca();
  S.timer = setInterval(() => { if (S.view === 'doca' && $('#modal').classList.contains('hidden')) carregarDoca(); }, 60000);
}
async function carregarDoca() {
  const el = $('#kanban'); if (!el) return;
  try {
    const [ab, hj] = await Promise.all([api('abertos'), api('recebimentos', null, { de: hoje(), ate: hoje() })]);
    const ag = ab.lista.filter((r) => r.status === 'aguardando').sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
    const de = ab.lista.filter((r) => r.status === 'descarga').sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
    const co = hj.lista.filter((r) => r.status === 'concluida');
    const col = (t, cls, l, vazio) => `<section class="col ${cls}"><h3>${t} <span class="badge">${l.length}</span></h3>${l.length ? l.map(cardDoca).join('') : `<p class="muted vazio">${vazio}</p>`}</section>`;
    if (!$('#kanban')) return;
    $('#kanban').innerHTML = col('Aguardando descarga', 'st-ag', ag, 'Nenhuma carreta aguardando') + col('Em descarga', 'st-de', de, 'Nenhuma carreta em descarga') + col('Concluídas hoje', 'st-co', co, 'Nenhuma concluída hoje');
  } catch (e) { el.innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
}
function tagsOcorr(r) {
  if (r.status !== 'concluida') return '';
  let h = '';
  if (r.avaria) h += '<span class="tag vermelho">Avaria</span>';
  if (r.sobraFalta) {
    const tem = (t) => (r.itensSF || []).some((i) => i.tipo === t);
    h += `<span class="tag laranja">${tem('Sobra') && tem('Falta') ? 'Sobra e falta' : tem('Sobra') ? 'Sobra' : 'Falta'}</span>`;
  }
  return h || '<span class="tag verde">Sem ocorrência</span>';
}
function cardDoca(r) {
  const desde = (r.historico || []).slice(-1)[0]?.em || r.criadoEm;
  const botao = r.status === 'aguardando' ? `<button class="btn prim" onclick="event.stopPropagation();iniciarDescarga('${r.id}')">Iniciar descarga</button>`
    : r.status === 'descarga' ? `<button class="btn prim" onclick="event.stopPropagation();finalizarReceb('${r.id}')">Finalizar recebimento</button>` : '';
  return `<article class="card-doca" onclick="verRegistro('${r.id}')">
    <div class="cd-topo"><span class="placa">${esc(fmtPlaca(r.placa))}</span><span class="muted">#${r.numero}</span></div>
    <div class="cd-l"><b>${esc(r.transportadora)}</b></div>
    <div class="cd-l muted">${esc(r.origem)} · OR ${esc(r.or)} · NF ${esc(r.carga)}</div>
    <div class="cd-l muted">Chegada ${fmtHora(r.criadoEm)} · ${r.turno} · ${kg(r.pesoTotal)}</div>
    ${r.status !== 'concluida' ? `<div class="cd-l tempo">há ${decorrido(desde)} nesta etapa</div>` : ''}
    ${r.status !== 'aguardando' ? `<div class="cd-l muted">Op.: ${esc(nomes(r.operadores))}<br>Conf.: ${esc(nomes(r.conferentes))}</div>` : ''}
    <div class="flags">${tagsOcorr(r)}</div>${botao}</article>`;
}

/* ================= Formulário de lançamento ================= */
function novaChegada() {
  if (!S.cad.transportadoras.some((t) => t.ativo !== false)) return toast('Nenhuma transportadora cadastrada. Peça ao gestor para cadastrar em Cadastros.', 'erro');
  garantirQuem(() => {
    F = { modo: 'chegada', r: { origem: '', transportadoraId: '', or: '', carga: '', placa: '', pesoTotal: '' }, todos: {}, env: {} };
    abrirForm();
  });
}
function iniciarDescarga(id) {
  garantirQuem(async () => {
    try {
      const { rec } = await api('recebimento', null, { id });
      if (rec.status !== 'aguardando') { toast('Este recebimento já mudou de status.'); return carregarDoca(); }
      F = { modo: 'descarga', r: rec, todos: {}, env: {} }; abrirForm();
    } catch (e) { toast(e.message, 'erro'); }
  });
}
function finalizarReceb(id) {
  garantirQuem(async () => {
    try {
      const { rec } = await api('recebimento', null, { id });
      if (rec.status !== 'descarga') { toast('Este recebimento já mudou de status.'); return carregarDoca(); }
      F = { modo: 'finalizar', r: { ...rec, avaria: null, sobraFalta: null, itensAvaria: [], itensSF: [], fotosAvaria: [], fotosSF: [] }, todos: {}, env: {} };
      abrirForm();
    } catch (e) { toast(e.message, 'erro'); }
  });
}
function editarRegistro(rec) {
  F = { modo: 'admin', original: rec, r: JSON.parse(JSON.stringify(rec)), todos: { operadores: true, conferentes: true }, env: {} };
  (F.r.itensAvaria || []).forEach((i) => (i._ok = true)); (F.r.itensSF || []).forEach((i) => (i._ok = true));
  abrirForm();
}

function abrirForm() {
  const m = F.modo, r = F.r;
  const tit = { chegada: 'Nova chegada de carreta', descarga: `Iniciar descarga · ${esc(fmtPlaca(r.placa))}`, finalizar: `Finalizar recebimento · ${esc(fmtPlaca(r.placa))}`, admin: `Editar registro #${r.numero}` }[m];
  let h = `<h3>${tit}</h3>`;
  if (m === 'chegada') h += `<p class="muted">Data e hora são registradas automaticamente ao gravar · Turno ${TURNOS[turnoAtual()]} · Lançado por <b>${esc(porQuem())}</b></p>`;
  if (m === 'admin') h += `<p class="aviso">Edição de gestor: cada alteração fica no histórico do registro com seu nome, data e hora.</p>`;
  if (m === 'descarga' || m === 'finalizar') h += resumoHTML(r);
  if (m === 'chegada' || m === 'admin') h += secBasica(r);
  if (m === 'admin') h += secAdmin(r);
  if (m === 'descarga' || m === 'admin') h += secEquipe();
  if (m === 'finalizar' || m === 'admin') h += secOcorrencias(r);
  const rot = { chegada: 'Gravar chegada', descarga: 'Iniciar descarga', finalizar: 'Concluir recebimento', admin: 'Salvar alterações' }[m];
  h += `<div class="acoes fixo"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn prim" id="btnSalvar" onclick="salvarForm()">${rot}</button></div>`;
  abrirModal(h, true);
  if (m === 'descarga' || m === 'admin') { renderPessoas('operadores'); renderPessoas('conferentes'); }
  if (m === 'finalizar' || m === 'admin') { renderOcorr('avaria'); renderOcorr('sobraFalta'); }
}

function resumoHTML(r) {
  return `<div class="resumo"><b>${esc(r.transportadora)}</b> · ${esc(r.origem)}<br>OR ${esc(r.or)} · NF ${esc(r.carga)} · ${kg(r.pesoTotal)} · chegada ${fmtDH(r.criadoEm)} (${r.turno})
    ${r.status === 'descarga' ? `<br>Operador(es): ${esc(nomes(r.operadores))} · Conferente(s): ${esc(nomes(r.conferentes))}` : ''}</div>`;
}

function secBasica(r) {
  const ts = S.cad.transportadoras.filter((t) => t.ativo !== false || t.id === r.transportadoraId).sort(porNome);
  const peso = r.pesoTotal !== '' && r.pesoTotal != null && Number(r.pesoTotal) > 0 ? fmtPeso2(r.pesoTotal) : '';
  return `<fieldset><legend>Dados da carreta</legend>
    <div class="campo"><span class="rot">Origem</span><div class="seg grande">${ORIGENS.map((o) => `<label class="opt"><input type="radio" name="fOrigem" value="${o}" ${r.origem === o ? 'checked' : ''}><span>${o}</span></label>`).join('')}</div></div>
    <div class="grid2">
      <label class="campo"><span class="rot">Transportadora</span><select id="fTransp" class="inp"><option value="">Selecione…</option>${ts.map((t) => `<option value="${esc(t.id)}" ${t.id === r.transportadoraId ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></label>
      <label class="campo"><span class="rot">OR (ordem de recebimento)</span><input id="fOr" class="inp" inputmode="numeric" autocomplete="off" value="${esc(r.or)}" oninput="this.value=this.value.replace(/\\D/g,'')"></label>
      <label class="campo"><span class="rot">Carga (até 4 dígitos)</span><input id="fCarga" class="inp" inputmode="numeric" autocomplete="off" maxlength="${String(r.carga || '').length > 4 ? 20 : 4}" placeholder="Ex.: 1234" value="${esc(r.carga)}" oninput="this.value=this.value.replace(/\\D/g,'')"></label>
      <label class="campo"><span class="rot">Placa da carreta</span><input id="fPlaca" class="inp placa-inp" maxlength="8" autocomplete="off" placeholder="ABC1D23" value="${esc(fmtPlaca(r.placa))}" oninput="this.value=this.value.toUpperCase()"></label>
      <label class="campo"><span class="rot">Peso total da NF (kg)</span><input id="fPeso" class="inp" inputmode="decimal" autocomplete="off" placeholder="Ex.: 20.157,00" value="${esc(peso)}" oninput="previewPeso(this)" onblur="formatarPeso(this)"><small id="fPesoPrev" class="muted"></small></label>
    </div></fieldset>`;
}
function secAdmin(r) {
  return `<fieldset><legend>Controle</legend><div class="grid2">
    <label class="campo"><span class="rot">Status</span><select id="fStatus" class="inp">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="campo"><span class="rot">Turno</span><select id="fTurno" class="inp">${Object.entries(TURNOS).map(([k, v]) => `<option value="${k}" ${r.turno === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <div class="campo"><span class="rot">Lançado em</span><div style="padding-top:9px">${fmtDH(r.criadoEm)} · ${esc(r.criadoPor)}</div></div>
  </div></fieldset>`;
}

/* ---- equipe ---- */
function secEquipe() {
  return `<fieldset><legend>Equipe da descarga</legend>${['operadores', 'conferentes'].map((k) => `<div class="campo">
      <div class="rot-linha"><span class="rot">${k === 'operadores' ? 'Operador(es) de empilhadeira' : 'Conferente(s)'}</span>
      <label class="mini"><input type="checkbox" ${F.todos[k] ? 'checked' : ''} onchange="F.todos['${k}']=this.checked;renderPessoas('${k}')"> mostrar todos os turnos</label></div>
      <div id="box-${k}" class="chips"></div></div>`).join('')}</fieldset>`;
}
function candidatos(k) {
  const kw = k === 'operadores' ? 'EMPILH' : 'CONFER';
  const ativos = S.cad.colaboradores.filter((c) => c.ativo !== false);
  let l = ativos.filter((c) => norm(c.funcao).includes(kw));
  let semFuncao = false;
  if (!l.length) { l = ativos; semFuncao = true; }
  if (!F.todos[k]) { const t = F.modo === 'admin' ? F.r.turno : turnoAtual(); l = l.filter((c) => c.turno === t); }
  const sel = F.r[k] || [];
  sel.forEach((p) => { if (!l.some((c) => c.id === p.id)) l.push({ id: p.id, nome: p.nome, turno: '' }); });
  return { l: l.sort(porNome), semFuncao };
}
function renderPessoas(k) {
  const box = $('#box-' + k); if (!box) return;
  const { l, semFuncao } = candidatos(k); const sel = F.r[k] || [];
  box.innerHTML = (semFuncao ? `<p class="muted" style="width:100%;margin:0 0 4px">Nenhum colaborador com a função "${k === 'operadores' ? 'Operador de empilhadeira' : 'Conferente'}" — mostrando todos.</p>` : '')
    + (l.length ? l.map((c) => `<button type="button" class="chip-sel ${sel.some((p) => p.id === c.id) ? 'on' : ''}" onclick="togglePessoa('${k}','${esc(c.id)}')">${esc(c.nome)}${c.turno ? ` <small>${c.turno}</small>` : ''}</button>`).join('')
      : '<p class="muted" style="margin:0">Ninguém neste turno. Marque "mostrar todos os turnos".</p>');
}
function togglePessoa(k, id) {
  const arr = (F.r[k] = F.r[k] || []);
  const i = arr.findIndex((p) => p.id === id);
  if (i >= 0) arr.splice(i, 1);
  else { const c = S.cad.colaboradores.find((x) => x.id === id); if (c) arr.push({ id: c.id, nome: c.nome }); }
  renderPessoas(k);
}

/* ---- ocorrências ---- */
const OC = { avaria: { itens: 'itensAvaria', fotos: 'fotosAvaria' }, sobraFalta: { itens: 'itensSF', fotos: 'fotosSF' } };
function secOcorrencias(r) {
  return `<fieldset><legend>Ocorrências</legend>
    <div class="campo"><span class="rot">Teve avaria?</span><div id="sn-avaria" class="seg"></div></div><div id="box-avaria"></div>
    <div class="campo"><span class="rot">Teve sobra ou falta?</span><div id="sn-sobraFalta" class="seg"></div></div><div id="box-sobraFalta"></div>
    <label class="campo"><span class="rot">Observação</span><textarea id="fObs" class="inp" rows="3" placeholder="Opcional">${esc(r.observacao || '')}</textarea></label></fieldset>`;
}
function renderOcorr(k) {
  const v = F.r[k], o = OC[k];
  $('#sn-' + k).innerHTML = `<button type="button" class="${v === false ? 'on' : ''}" onclick="setOcorr('${k}',false)">Não</button><button type="button" class="${v === true ? 'on sim' : ''}" onclick="setOcorr('${k}',true)">Sim</button>`;
  $('#box-' + k).innerHTML = v ? `<div class="sub"><div id="itens-${o.itens}"></div><div id="fotos-${o.fotos}"></div></div>` : '';
  if (v) { renderItens(o.itens); renderFotos(o.fotos); }
}
function setOcorr(k, v) {
  F.r[k] = v; const o = OC[k];
  F.r[o.itens] = F.r[o.itens] || []; F.r[o.fotos] = F.r[o.fotos] || [];
  if (v && !F.r[o.itens].length) F.r[o.itens].push(novoItem());
  renderOcorr(k);
}
function novoItem() { return { produtoId: '', codigo: '', descricao: '', pesoUnit: 0, qtd: 1, tipo: '', _ok: false }; }
function itemOk(it) { return !!(it._ok || it.produtoId || (it.codigo && it.descricao)); }

function renderItens(k) {
  const box = $('#itens-' + k); if (!box) return;
  const itens = (F.r[k] = F.r[k] || []);
  const ehAv = k === 'itensAvaria';
  const tipos = ehAv ? S.cad.tiposAvaria.filter((t) => t.ativo !== false).map((t) => t.nome).sort((a, b) => a.localeCompare(b, 'pt-BR')) : ['Sobra', 'Falta'];
  const prods = S.cad.produtos.filter((p) => p.ativo !== false);
  box.innerHTML = `<div class="rot">${ehAv ? 'Produtos avariados' : 'Produtos com sobra ou falta'}</div>
    <datalist id="dl-${k}">${prods.map((p) => `<option value="${esc(rotProd(p))}"></option>`).join('')}</datalist>
    ${itens.map((it, i) => `<div class="item-linha">
      <input class="inp prod ${!itemOk(it) && it._txt ? 'invalido' : ''}" list="dl-${k}" placeholder="Código, EAN ou nome do produto" autocomplete="off" value="${esc(itemOk(it) ? rotProd(it) : it._txt || '')}" onchange="setProd('${k}',${i},this)">
      <input class="inp qtd" type="number" min="1" step="1" inputmode="numeric" value="${esc(it.qtd)}" oninput="setQtd('${k}',${i},this.value)" title="Quantidade (unidades)" aria-label="Quantidade">
      <select class="inp tipo" onchange="F.r['${k}'][${i}].tipo=this.value" aria-label="Tipo"><option value="">${ehAv ? 'Tipo de avaria…' : 'Sobra ou falta?'}</option>${tipos.map((t) => `<option ${it.tipo === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}${it.tipo && !tipos.includes(it.tipo) ? `<option selected>${esc(it.tipo)}</option>` : ''}</select>
      <span class="peso" id="peso-${k}-${i}">${pesoItemTxt(it)}</span>
      <button type="button" class="btn-x" onclick="remItem('${k}',${i})" title="Remover" aria-label="Remover">✕</button></div>`).join('')}
    <div class="itens-rodape"><button type="button" class="btn" onclick="addItem('${k}')">+ Adicionar produto</button><span id="tot-${k}" class="total">${totalTxt(itens)}</span></div>
    ${ehAv && !tipos.length ? '<p class="erro" style="font-size:.85rem">Nenhum tipo de avaria cadastrado — peça ao gestor para cadastrar em Cadastros.</p>' : ''}`;
}
function pesoItemTxt(it) { return itemOk(it) ? `${fmtNum(it.qtd, 0)} × ${fmtNum(it.pesoUnit, 3)} kg = <b>${kg(it.qtd * it.pesoUnit)}</b>` : '—'; }
function totalTxt(itens) { const ok = itens.filter(itemOk); return `Total: ${fmtNum(soma(ok, (i) => i.qtd), 0)} un · ${kg(soma(ok, (i) => i.qtd * i.pesoUnit))}`; }
function setProd(k, i, el) {
  const it = F.r[k][i], v = el.value.trim(), n = norm(v);
  const prods = S.cad.produtos.filter((p) => p.ativo !== false);
  const nd = v.replace(/\D/g, '');
  let p = prods.find((x) => rotProd(x) === v) || prods.find((x) => norm(x.codigo) === n) || (nd.length >= 7 ? prods.find((x) => x.ean && x.ean === nd) : null);
  if (!p && n) { const c = prods.filter((x) => norm(x.descricao).includes(n)); if (c.length === 1) p = c[0]; }
  if (p) {
    Object.assign(it, { produtoId: p.id, codigo: p.codigo, descricao: p.descricao, pesoUnit: Number(p.pesoKg) || 0, _ok: true, _txt: '' });
    el.value = rotProd(p); el.classList.remove('invalido');
  } else {
    Object.assign(it, { produtoId: '', codigo: '', descricao: '', pesoUnit: 0, _ok: false, _txt: v });
    el.classList.toggle('invalido', !!v);
    if (v) toast('Produto não encontrado. Digite o código ou escolha da lista.', 'erro');
  }
  atualizarPesos(k, i);
}
function setQtd(k, i, v) { F.r[k][i].qtd = Math.max(0, parseInt(v, 10) || 0); atualizarPesos(k, i); }
function atualizarPesos(k, i) {
  const p = $(`#peso-${k}-${i}`); if (p) p.innerHTML = pesoItemTxt(F.r[k][i]);
  const t = $('#tot-' + k); if (t) t.innerHTML = totalTxt(F.r[k]);
}
function addItem(k) { F.r[k].push(novoItem()); renderItens(k); const l = document.querySelectorAll(`#itens-${k} .prod`); if (l.length) l[l.length - 1].focus(); }
function remItem(k, i) { F.r[k].splice(i, 1); renderItens(k); }

/* ---- fotos ---- */
function renderFotos(k) {
  const box = $('#fotos-' + k); if (!box || !F) return;
  const fotos = (F.r[k] = F.r[k] || []), env = F.env[k] || 0;
  const rest = MAX_FOTOS - fotos.length - env;
  const regra = k === 'fotosSF' ? 'obrigatória para sobra · opcional para falta' : 'obrigatório ao menos 1';
  box.innerHTML = `<div class="rot" style="margin-top:10px">Fotos de evidência (${fotos.length}/${MAX_FOTOS}) · ${regra}</div>
    <div class="fotos">${fotos.map((u, i) => `<div class="foto"><img src="${esc(u)}" alt="Evidência ${i + 1}" onclick="window.open('${esc(u)}','_blank')"><button type="button" onclick="remFoto('${k}',${i})" aria-label="Remover foto">✕</button></div>`).join('')}
    ${Array.from({ length: env }, () => '<div class="foto carregando">Enviando…</div>').join('')}</div>
    ${rest > 0 ? `<div class="botoes-foto"><label class="btn">📷 Tirar foto<input type="file" accept="image/*" capture="environment" hidden onchange="addFotos('${k}',this)"></label>
      <label class="btn">🖼️ Escolher da galeria<input type="file" accept="image/*" multiple hidden onchange="addFotos('${k}',this)"></label></div>` : ''}`;
}
async function addFotos(k, input) {
  const form = F;
  const livres = MAX_FOTOS - (form.r[k] || []).length - (form.env[k] || 0);
  const files = [...input.files].slice(0, Math.max(0, livres));
  if (input.files.length > files.length) toast(`Limite de ${MAX_FOTOS} fotos.`);
  input.value = '';
  await Promise.all(files.map(async (f) => {
    form.env[k] = (form.env[k] || 0) + 1; renderFotos(k);
    try { const dataUrl = await comprimir(f); const { url } = await api('upload', { dataUrl }); form.r[k].push(url); }
    catch (e) { toast('Falha ao enviar foto: ' + e.message, 'erro'); }
    finally { form.env[k]--; if (F === form) renderFotos(k); }
  }));
}
function remFoto(k, i) { F.r[k].splice(i, 1); renderFotos(k); }
function comprimir(file, max = 1600, q = 0.72) {
  return new Promise((ok, er) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight; const s = Math.min(1, max / Math.max(w, h));
      w = Math.round(w * s); h = Math.round(h * s);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); er(new Error('arquivo não é uma imagem válida')); };
    img.src = url;
  });
}

/* ---- salvar ---- */
function validarOc(r) {
  if (r.avaria !== true && r.avaria !== false) return 'Informe se teve avaria.';
  if (r.sobraFalta !== true && r.sobraFalta !== false) return 'Informe se teve sobra ou falta.';
  const checar = (itens, fotos, nome, tipoMsg, exigeFoto = true) => {
    if (!itens.length) return `Adicione ao menos um produto em ${nome}.`;
    if (itens.some((i) => !itemOk(i))) return `Há produto não identificado em ${nome}. Escolha da lista.`;
    if (itens.some((i) => !(i.qtd > 0))) return `Informe a quantidade de cada produto em ${nome}.`;
    if (itens.some((i) => !i.tipo)) return tipoMsg;
    if (exigeFoto && !fotos.length) return `Inclua ao menos uma foto de evidência em ${nome}.`;
    return '';
  };
  if (r.avaria) { const e = checar(r.itensAvaria || [], r.fotosAvaria || [], 'avarias', 'Informe o tipo de avaria de cada produto.'); if (e) return e; }
  // falta: registra só os produtos; foto obrigatória apenas quando houver sobra
  if (r.sobraFalta) { const it = r.itensSF || []; const e = checar(it, r.fotosSF || [], 'sobras/faltas', 'Marque sobra ou falta em cada produto.', it.some((i) => i.tipo === 'Sobra')); if (e) return e; }
  return '';
}
async function salvarForm() {
  if (!F) return;
  const m = F.modo, r = F.r, btn = $('#btnSalvar');
  if (Object.values(F.env).some((n) => n > 0)) return toast('Aguarde terminar o envio das fotos.');
  if (m === 'chegada' || m === 'admin') {
    r.origem = (document.querySelector('input[name=fOrigem]:checked') || {}).value || '';
    r.transportadoraId = $('#fTransp').value;
    r.or = $('#fOr').value.replace(/\D/g, '');
    const cargaAntiga = m === 'admin' && F.original ? F.original.carga : null;
    r.carga = $('#fCarga').value.trim();
    r.placa = $('#fPlaca').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    r.pesoTotal = parsePeso($('#fPeso').value);
    const e = !r.origem ? 'Selecione a origem.' : !r.transportadoraId ? 'Selecione a transportadora.' : !r.or ? 'Informe a OR (somente números).'
      : !r.carga ? 'Informe o número da carga.' : (!/^\d{1,4}$/.test(r.carga) && r.carga !== cargaAntiga) ? 'O número da carga deve ter até 4 dígitos (somente números).' : !/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(r.placa) ? 'Placa inválida. Use o formato ABC1D23 ou ABC-1234.'
        : !(r.pesoTotal > 0) ? 'Informe o peso total da NF em kg.' : '';
    if (e) return toast(e, 'erro');
    if (r.pesoTotal < 1000 && !confirm(`O peso informado é ${fmtPeso2(r.pesoTotal)} kg.\n\nPara uma carreta isso parece baixo. Está correto?\n(Para 20 mil kg digite 20.157,00 ou 20157)`)) return;
  }
  if (m === 'admin') { r.status = $('#fStatus').value; r.turno = $('#fTurno').value; }
  if (m === 'descarga' || (m === 'admin' && r.status !== 'aguardando')) {
    if (!(r.operadores || []).length) return toast('Selecione ao menos um operador de empilhadeira.', 'erro');
    if (!(r.conferentes || []).length) return toast('Selecione ao menos um conferente.', 'erro');
  }
  if (m === 'finalizar' || m === 'admin') {
    r.observacao = $('#fObs').value;
    if (m === 'finalizar' || r.status === 'concluida') { const e = validarOc(r); if (e) return toast(e, 'erro'); }
  }
  if (m === 'finalizar' && !confirm('Concluir este recebimento?\n\nDepois de concluído, somente gestores poderão alterar as informações.')) return;
  btn.disabled = true;
  try {
    const por = porQuem(); let res, msg;
    if (m === 'chegada') { res = await enviarComDup('criar', { por, r }); msg = 'Chegada registrada'; }
    else if (m === 'descarga') { res = await api('iniciarDescarga', { id: r.id, por, operadores: r.operadores, conferentes: r.conferentes }); msg = 'Descarga iniciada'; }
    else if (m === 'finalizar') {
      res = await api('finalizar', { id: r.id, por, avaria: r.avaria, itensAvaria: r.itensAvaria, fotosAvaria: r.fotosAvaria, sobraFalta: r.sobraFalta, itensSF: r.itensSF, fotosSF: r.fotosSF, observacao: r.observacao });
      msg = 'Recebimento concluído';
    } else { res = await enviarComDup('editar', { id: r.id, r }); msg = res && res.semAlteracao ? 'Nenhuma alteração feita' : 'Alterações salvas'; }
    if (!res) { btn.disabled = false; return; }
    fecharModal(); toast(msg + (res.rec ? ` · #${res.rec.numero}` : ''), 'ok'); posSalvar();
  } catch (e) { toast(e.message, 'erro'); if ($('#btnSalvar')) $('#btnSalvar').disabled = false; }
}
async function enviarComDup(acao, body) {
  try { return await api(acao, body); }
  catch (e) {
    if (e.status === 409 && /\bOR\b/.test(e.message)) {
      if (confirm(e.message + '\n\nDeseja gravar mesmo assim?')) return await api(acao, { ...body, confirmarDuplicado: true });
      return null;
    }
    throw e;
  }
}
function posSalvar() { if (S.view === 'doca') carregarDoca(); else ir(S.view); }

/* ================= Detalhe do registro ================= */
async function verRegistro(id) {
  try {
    const { rec: r, audit } = await api('recebimento', null, { id });
    S.ultimoRec = r;
    const vtxt = (v) => (v == null ? '—' : fmtBRL(v));
    const tabItens = (itens, av) => itens.length ? `<div class="tab-wrap"><table class="tab"><thead><tr><th>${av ? 'Tipo de avaria' : 'Ocorrência'}</th><th>Código</th><th>Produto</th><th class="num">Qtd</th><th class="num">Peso</th><th class="num">Valor unit.</th><th class="num">Valor total</th></tr></thead><tbody>
      ${itens.map((i) => `<tr><td>${esc(i.tipo)}</td><td>${esc(i.codigo)}</td><td>${esc(i.descricao)}</td><td class="num">${fmtNum(i.qtd, 0)}</td><td class="num">${kg(i.pesoTotal)}</td><td class="num">${vtxt(valorUnitDe(i))}</td><td class="num">${vtxt(valorTotalDe(i))}</td></tr>`).join('')}
      <tr><td colspan="3"><b>Total</b></td><td class="num"><b>${fmtNum(soma(itens, (i) => i.qtd), 0)}</b></td><td class="num"><b>${kg(soma(itens, (i) => i.pesoTotal))}</b></td><td></td><td class="num"><b>${vtxt(somaValor(itens))}</b></td></tr></tbody></table></div>` : '';
    const fotos = (f) => (f || []).length ? `<div class="fotos">${f.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener" class="foto"><img src="${esc(u)}" alt="Evidência ${i + 1}"></a>`).join('')}</div>` : '';
    const d = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
    abrirModal(`<div class="det-topo"><h3 style="margin:0">Recebimento #${r.numero} · <span class="placa">${esc(fmtPlaca(r.placa))}</span></h3><span class="status st-${r.status}">${STATUS[r.status]}</span></div>
      <dl class="det">${d('Chegada (lançamento)', fmtDH(r.criadoEm))}${d('Turno', TURNOS[r.turno] || r.turno)}${d('Origem', esc(r.origem))}${d('Transportadora', esc(r.transportadora))}
        ${d('OR', esc(r.or))}${d('Carga (NF)', esc(r.carga))}${d('Peso total (NF)', kg(r.pesoTotal))}${d('Lançado por', esc(r.criadoPor))}
        ${d('Operador(es) de empilhadeira', esc(nomes(r.operadores)) || '—')}${d('Conferente(s)', esc(nomes(r.conferentes)) || '—')}
        ${d('Última atualização', `${fmtDH(r.atualizadoEm)} · ${esc(r.atualizadoPor)}`)}${r.status === 'concluida' ? d('Ocorrências', `<div class="flags" style="margin:0">${tagsOcorr(r)}</div>`) : ''}</dl>
      ${r.avaria ? `<h4>Avarias</h4>${tabItens(r.itensAvaria, true)}${fotos(r.fotosAvaria)}` : ''}
      ${r.sobraFalta ? `<h4>Sobras e faltas</h4>${tabItens(r.itensSF, false)}${fotos(r.fotosSF)}` : ''}
      ${r.observacao ? `<h4>Observação</h4><div class="obs">${esc(r.observacao)}</div>` : ''}
      <h4>Linha do tempo</h4><ul class="tl">${(r.historico || []).map((h) => `<li><b>${STATUS[h.status]}</b> · ${fmtDH(h.em)} · ${esc(h.por)}</li>`).join('')}</ul>
      ${audit.length ? `<h4>Alterações feitas por gestor</h4><ul class="tl">${audit.map((a) => `<li>${fmtDH(a.em)} · <b>${esc(a.por)}</b><ul>${a.campos.map((c) => `<li>${esc(c.campo)}: <s>${esc(c.de)}</s> → ${esc(c.para)}</li>`).join('')}</ul></li>`).join('')}</ul>` : ''}
      <div class="acoes">${ehGestor() ? `<button class="btn perigo" onclick="excluirRegistro()">Excluir</button><button class="btn" onclick="editarRegistro(S.ultimoRec)">Editar</button>` : ''}
        <button class="btn" onclick="exportarPDF([S.ultimoRec],'Registro #${r.numero}')">Baixar PDF</button><button class="btn prim" onclick="fecharModal()">Fechar</button></div>`, true);
  } catch (e) { toast(e.message, 'erro'); }
}
async function excluirRegistro() {
  const r = S.ultimoRec;
  const motivo = prompt(`Excluir o recebimento #${r.numero} (${fmtPlaca(r.placa)})?\n\nEssa ação não pode ser desfeita. Informe o motivo:`);
  if (motivo === null) return;
  try { await api('excluir', { id: r.id, motivo }); fecharModal(); toast('Registro excluído', 'ok'); posSalvar(); }
  catch (e) { toast(e.message, 'erro'); }
}

/* ================= Filtros ================= */
function filtrosHTML(alvo, completo) {
  const f = S.filtro, ts = [...S.cad.transportadoras].sort(porNome);
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  return `<div class="filtros card">
    <div class="seg">${[['dia', 'Dia'], ['mes', 'Mês'], ['periodo', 'Período']].map(([m, l]) => `<button type="button" class="${f.modo === m ? 'on' : ''}" onclick="trocarModo('${m}','${alvo}')">${l}</button>`).join('')}</div>
    <div class="f-campos">
      ${f.modo === 'dia' ? `<label>Dia<input type="date" id="fDia" class="inp" value="${f.dia}"></label>` : f.modo === 'mes' ? `<label>Mês<input type="month" id="fMes" class="inp" value="${f.mes}"></label>` : `<label>De<input type="date" id="fDe" class="inp" value="${f.de}"></label><label>Até<input type="date" id="fAte" class="inp" value="${f.ate}"></label>`}
      <label>Origem<select id="fOrig" class="inp">${opt('', 'Todas', f.origem)}${ORIGENS.map((o) => opt(o, o, f.origem)).join('')}</select></label>
      <label>Transportadora<select id="fTr" class="inp">${opt('', 'Todas', f.transp)}${ts.map((t) => opt(t.id, t.nome, f.transp)).join('')}</select></label>
      <label>Turno<select id="fTu" class="inp">${opt('', 'Todos', f.turno)}${Object.keys(TURNOS).map((t) => opt(t, TURNOS[t], f.turno)).join('')}</select></label>
      ${completo ? `<label>Status<select id="fSt" class="inp">${opt('', 'Todos', f.status)}${Object.keys(STATUS).map((s) => opt(s, STATUS[s], f.status)).join('')}</select></label>
      <label>Ocorrência<select id="fOc" class="inp">${opt('', 'Todas', f.ocorr)}${opt('avaria', 'Com avaria', f.ocorr)}${opt('sf', 'Com sobra/falta', f.ocorr)}${opt('nenhuma', 'Sem ocorrência', f.ocorr)}</select></label>
      <label>Busca<input id="fBusca" class="inp" placeholder="Placa, OR ou NF" value="${esc(f.busca)}" onkeydown="if(event.key==='Enter')aplicarFiltro('${alvo}')"></label>` : ''}
      <button class="btn prim" onclick="aplicarFiltro('${alvo}')">Aplicar</button>
    </div></div>`;
}
function lerFiltro() {
  const f = S.filtro, v = (id) => { const e = $('#' + id); return e ? e.value : null; };
  const set = (k, id) => { const x = v(id); if (x !== null) f[k] = x; };
  set('dia', 'fDia'); set('mes', 'fMes'); set('de', 'fDe'); set('ate', 'fAte'); set('origem', 'fOrig'); set('transp', 'fTr'); set('turno', 'fTu'); set('status', 'fSt'); set('ocorr', 'fOc'); set('busca', 'fBusca');
  if (!f.dia) f.dia = hoje(); if (!f.mes) f.mes = hoje().slice(0, 7); if (!f.de) f.de = hoje(); if (!f.ate) f.ate = hoje();
}
function trocarModo(m, alvo) { lerFiltro(); S.filtro.modo = m; ir(alvo); }
function intervalo() {
  const f = S.filtro;
  if (f.modo === 'dia') return [f.dia, f.dia];
  if (f.modo === 'mes') { const [y, m] = f.mes.split('-').map(Number); const ult = new Date(Date.UTC(y, m, 0)).getUTCDate(); return [`${f.mes}-01`, `${f.mes}-${String(ult).padStart(2, '0')}`]; }
  return f.de <= f.ate ? [f.de, f.ate] : [f.ate, f.de];
}
function descFiltro(completo) {
  const [de, ate] = intervalo(), f = S.filtro, partes = [];
  partes.push(de === ate ? `Dia ${fmtData(de)}` : `${fmtData(de)} a ${fmtData(ate)}`);
  if (f.origem) partes.push(f.origem);
  if (f.transp) partes.push((S.cad.transportadoras.find((t) => t.id === f.transp) || {}).nome || '');
  if (f.turno) partes.push(f.turno);
  if (completo && f.status) partes.push(STATUS[f.status]);
  if (completo && f.ocorr) partes.push({ avaria: 'Com avaria', sf: 'Com sobra/falta', nenhuma: 'Sem ocorrência' }[f.ocorr]);
  return partes.filter(Boolean).join(' · ');
}
async function carregarDados(completo) {
  const [de, ate] = intervalo();
  const { lista } = await api('recebimentos', null, { de, ate });
  const f = S.filtro, b = norm(f.busca);
  S.dados = lista.filter((r) => (!f.origem || r.origem === f.origem) && (!f.transp || r.transportadoraId === f.transp) && (!f.turno || r.turno === f.turno)
    && (!completo || ((!f.status || r.status === f.status)
      && (!f.ocorr || (f.ocorr === 'avaria' && r.avaria) || (f.ocorr === 'sf' && r.sobraFalta) || (f.ocorr === 'nenhuma' && r.status === 'concluida' && !r.avaria && !r.sobraFalta))
      && (!b || norm([r.placa, fmtPlaca(r.placa), r.or, r.carga, r.transportadora].join(' ')).includes(b)))));
  return S.dados;
}
async function aplicarFiltro(alvo, inicial) {
  if (!inicial) lerFiltro();
  const el = $(alvo === 'registros' ? '#res' : '#dash');
  if (!inicial && el) el.innerHTML = '<p class="muted">Carregando…</p>';
  try { await carregarDados(alvo === 'registros'); alvo === 'registros' ? renderRegistros() : renderDashboard(); }
  catch (e) { if (el) el.innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
}

/* ================= Registros e relatórios ================= */
async function viewRegistros() {
  $('#main').innerHTML = `<div class="barra"><h2>Registros e relatórios</h2><div class="btns"><button class="btn" onclick="exportar('pdf')">Exportar PDF</button><button class="btn" onclick="exportar('xlsx')">Exportar Excel</button></div></div>
    ${filtrosHTML('registros', true)}<div id="res" class="card"><p class="muted">Carregando…</p></div>`;
  await aplicarFiltro('registros', true);
}
function renderRegistros() {
  const L = S.dados, el = $('#res'); if (!el) return;
  el.innerHTML = `<p class="muted" style="margin-top:0">${L.length} registro(s) · ${kg(soma(L, (r) => r.pesoTotal))} · clique em um registro para ver detalhes</p>` + (L.length
    ? `<div class="tab-wrap"><table class="tab clic"><thead><tr><th>#</th><th>Data/hora</th><th>Turno</th><th>Origem</th><th>Transportadora</th><th>OR</th><th>NF</th><th>Placa</th><th class="num">Peso</th><th>Status</th><th>Ocorrências</th></tr></thead><tbody>
      ${L.map((r) => `<tr onclick="verRegistro('${r.id}')"><td>${r.numero}</td><td>${fmtDH(r.criadoEm)}</td><td>${r.turno}</td><td>${esc(r.origem)}</td><td>${esc(r.transportadora)}</td><td>${esc(r.or)}</td><td>${esc(r.carga)}</td><td><b>${esc(fmtPlaca(r.placa))}</b></td><td class="num">${kg(r.pesoTotal)}</td><td><span class="status st-${r.status}">${STATUS[r.status]}</span></td><td><div class="flags" style="margin:0">${tagsOcorr(r) || '—'}</div></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Nenhum registro encontrado.</p>');
}
function exportar(tipo) {
  if (!S.dados.length) return toast('Nada para exportar com esses filtros.');
  const d = descFiltro(true);
  if (tipo === 'pdf') exportarPDF(S.dados, d); else exportarExcel(S.dados, d);
}

async function imgData(url) {
  try {
    const b = await (await fetch(url)).blob();
    const d = await new Promise((ok, er) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = er; fr.readAsDataURL(b); });
    const dim = await new Promise((ok, er) => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = er; i.src = d; });
    return { d, ...dim };
  } catch { return null; }
}

async function exportarPDF(L, titulo) {
  if (!window.jspdf) return toast('Biblioteca de PDF ainda carregando, tente novamente.', 'erro');
  toast('Gerando PDF… (pode levar alguns segundos com fotos)');
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const AZUL = [13, 42, 92], VERM = [208, 2, 27];
    const cab = () => {
      doc.setFillColor(...AZUL); doc.rect(0, 0, W, 15, 'F'); doc.setFillColor(...VERM); doc.rect(0, 15, W, 1.2, 'F');
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Recebimento de Carretas', 10, 10);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(titulo, W - 10, 10, { align: 'right' }); doc.setTextColor(30);
    };
    const C = L.filter((r) => r.status === 'concluida');
    const itAv = C.flatMap((r) => r.itensAvaria || []), itSF = C.flatMap((r) => r.itensSF || []);
    cab();
    doc.setFontSize(10);
    doc.text([
      `Carretas: ${L.length}  ·  Concluídas: ${C.length}  ·  Em aberto: ${L.length - C.length}  ·  Peso total (NF): ${kg(soma(L, (r) => r.pesoTotal))}`,
      `Com avaria: ${C.filter((r) => r.avaria).length} carreta(s), ${kg(soma(itAv, (i) => i.pesoTotal))}  ·  Sobra: ${kg(soma(itSF.filter((i) => i.tipo === 'Sobra'), (i) => i.pesoTotal))}  ·  Falta: ${kg(soma(itSF.filter((i) => i.tipo === 'Falta'), (i) => i.pesoTotal))}`
      + `  ·  Valor avariado: ${fmtBRL(somaValor(itAv))}  ·  Valor em falta: ${fmtBRL(somaValor(itSF.filter((i) => i.tipo === 'Falta')))}`,
    ], 10, 23);
    const ocTxt = (r) => r.status !== 'concluida' ? '—' : [r.avaria ? 'Avaria' : '', r.sobraFalta ? 'Sobra/Falta' : ''].filter(Boolean).join(' + ') || 'Sem ocorrência';
    doc.autoTable({
      startY: 31,
      head: [['Nº', 'Data/hora', 'Turno', 'Origem', 'Transportadora', 'OR', 'NF', 'Placa', 'Peso (kg)', 'Operador(es)', 'Conferente(s)', 'Status', 'Ocorrência']],
      body: L.map((r) => [r.numero, fmtDH(r.criadoEm), r.turno, r.origem, r.transportadora, r.or, r.carga, fmtPlaca(r.placa), fmtNum(r.pesoTotal), nomes(r.operadores), nomes(r.conferentes), STATUS[r.status], ocTxt(r)]),
      styles: { fontSize: 7.5, cellPadding: 1.6 }, headStyles: { fillColor: AZUL, fontSize: 7.5 }, alternateRowStyles: { fillColor: [245, 247, 251] },
      columnStyles: { 8: { halign: 'right' } }, margin: { top: 21, left: 8, right: 8, bottom: 12 }, didDrawPage: cab,
    });
    const comOc = L.filter((r) => r.avaria || r.sobraFalta || r.observacao);
    if (comOc.length) {
      doc.addPage(); cab(); let y = 24;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Detalhamento das ocorrências', 10, y); y += 6;
      for (const r of comOc) {
        if (y > H - 40) { doc.addPage(); cab(); y = 24; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...AZUL);
        doc.text(`Nº ${r.numero} · ${fmtDH(r.criadoEm)} · ${fmtPlaca(r.placa)} · ${r.transportadora} · ${r.origem} · OR ${r.or} · NF ${r.carga}`, 10, y);
        doc.setTextColor(30); doc.setFont('helvetica', 'normal'); y += 2;
        const vt = (v) => (v == null ? '—' : fmtBRL(v));
        const lin = (rot, i) => [rot, i.codigo, i.descricao, fmtNum(i.qtd, 0), fmtNum(i.pesoUnit, 3), fmtNum(i.pesoTotal), vt(valorUnitDe(i)), vt(valorTotalDe(i))];
        const linhas = [...(r.itensAvaria || []).map((i) => lin('Avaria · ' + i.tipo, i)), ...(r.itensSF || []).map((i) => lin(i.tipo, i))];
        if (linhas.length) {
          doc.autoTable({ startY: y, head: [['Ocorrência', 'Código', 'Produto', 'Qtd', 'Peso unit. (kg)', 'Peso total (kg)', 'Valor unit.', 'Valor total']], body: linhas,
            styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: [60, 80, 120] }, columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' } },
            margin: { top: 21, left: 10, right: 10, bottom: 12 }, didDrawPage: cab });
          y = doc.lastAutoTable.finalY + 4;
        } else y += 3;
        if (r.observacao) {
          const t = doc.splitTextToSize('Observação: ' + r.observacao, W - 20);
          if (y + t.length * 4 > H - 12) { doc.addPage(); cab(); y = 24; }
          doc.setFontSize(9); doc.text(t, 10, y); y += t.length * 4 + 2;
        }
        const urls = [...(r.fotosAvaria || []).map((u) => ['Avaria', u]), ...(r.fotosSF || []).map((u) => ['Sobra/Falta', u])];
        if (urls.length) {
          const imgs = await Promise.all(urls.map(([t, u]) => imgData(u).then((i) => ({ t, u, i }))));
          const bw = 62, bh = 46, gap = 5; let x = 10;
          if (y + bh + 6 > H - 12) { doc.addPage(); cab(); y = 24; }
          for (const { t, u, i } of imgs) {
            if (x + bw > W - 10) { x = 10; y += bh + 8; if (y + bh + 6 > H - 12) { doc.addPage(); cab(); y = 24; } }
            doc.setFontSize(7); doc.setTextColor(110); doc.text(t, x, y + 2.5); doc.setTextColor(30);
            if (i) { const s = Math.min(bw / i.w, bh / i.h); doc.addImage(i.d, 'JPEG', x, y + 4, i.w * s, i.h * s); }
            else { doc.setDrawColor(200); doc.rect(x, y + 4, bw, bh); doc.setFontSize(6.5); doc.textWithLink('Foto indisponível — abrir link', x + 3, y + 12, { url: u }); }
            x += bw + gap;
          }
          y += bh + 10;
        }
        doc.setDrawColor(220); doc.line(10, y - 3, W - 10, y - 3); y += 3;
      }
    }
    const n = doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(7.5); doc.setTextColor(120); doc.text(`Gerado em ${fmtDH(new Date().toISOString())} por ${porQuem() || '—'}  ·  Página ${p} de ${n}`, W / 2, H - 5, { align: 'center' }); }
    doc.save(`recebimento-carretas_${hoje()}.pdf`);
    toast('PDF gerado', 'ok');
  } catch (e) { console.error(e); toast('Erro ao gerar PDF: ' + e.message, 'erro'); }
}

function exportarExcel(L, titulo) {
  if (!window.XLSX) return toast('Biblioteca do Excel ainda carregando, tente novamente.', 'erro');
  const linhas = L.map((r) => ({
    'Nº': r.numero, 'Data/hora chegada': fmtDH(r.criadoEm), 'Turno': r.turno, 'Origem': r.origem, 'Transportadora': r.transportadora,
    'OR': r.or, 'Carga (NF)': r.carga, 'Placa': fmtPlaca(r.placa), 'Peso total NF (kg)': r.pesoTotal,
    'Operador(es)': nomes(r.operadores), 'Conferente(s)': nomes(r.conferentes), 'Status': STATUS[r.status],
    'Teve avaria': r.avaria === true ? 'Sim' : r.avaria === false ? 'Não' : '', 'Peso avariado (kg)': soma(r.itensAvaria || [], (i) => i.pesoTotal),
    'Teve sobra/falta': r.sobraFalta === true ? 'Sim' : r.sobraFalta === false ? 'Não' : '',
    'Sobra (kg)': soma((r.itensSF || []).filter((i) => i.tipo === 'Sobra'), (i) => i.pesoTotal), 'Falta (kg)': soma((r.itensSF || []).filter((i) => i.tipo === 'Falta'), (i) => i.pesoTotal),
    'Valor avariado (R$)': somaValor(r.itensAvaria || []) ?? '', 'Valor sobra (R$)': somaValor((r.itensSF || []).filter((i) => i.tipo === 'Sobra')) ?? '',
    'Valor falta (R$)': somaValor((r.itensSF || []).filter((i) => i.tipo === 'Falta')) ?? '',
    'Observação': r.observacao || '', 'Lançado por': r.criadoPor, 'Última atualização': fmtDH(r.atualizadoEm), 'Atualizado por': r.atualizadoPor,
    'Início descarga': fmtDH((r.historico || []).find((h) => h.status === 'descarga')?.em), 'Conclusão': fmtDH((r.historico || []).find((h) => h.status === 'concluida')?.em),
  }));
  const item = (r, i, tipo) => ({ 'Nº': r.numero, 'Data/hora': fmtDH(r.criadoEm), 'Turno': r.turno, 'Origem': r.origem, 'Transportadora': r.transportadora, 'OR': r.or, 'Carga (NF)': r.carga, 'Placa': fmtPlaca(r.placa),
    [tipo]: i.tipo, 'Código': i.codigo, 'Produto': i.descricao, 'Quantidade': i.qtd, 'Peso unit. (kg)': i.pesoUnit, 'Peso total (kg)': i.pesoTotal,
    'Valor unit. (R$)': valorUnitDe(i) ?? '', 'Valor total (R$)': valorTotalDe(i) ?? '' });
  const av = L.flatMap((r) => (r.itensAvaria || []).map((i) => item(r, i, 'Tipo de avaria')));
  const sf = L.flatMap((r) => (r.itensSF || []).map((i) => item(r, i, 'Ocorrência')));
  const fotos = L.flatMap((r) => [...(r.fotosAvaria || []).map((u) => ({ 'Nº': r.numero, 'Placa': fmtPlaca(r.placa), 'Tipo': 'Avaria', 'Link da foto': u })), ...(r.fotosSF || []).map((u) => ({ 'Nº': r.numero, 'Placa': fmtPlaca(r.placa), 'Tipo': 'Sobra/Falta', 'Link da foto': u }))]);
  const wb = XLSX.utils.book_new();
  const add = (dados, nome, vazio) => { const ws = XLSX.utils.json_to_sheet(dados.length ? dados : [{ Info: vazio }]); if (dados.length) ws['!cols'] = Object.keys(dados[0]).map((k) => ({ wch: Math.min(45, Math.max(k.length + 2, ...dados.slice(0, 200).map((d) => String(d[k] ?? '').length + 1))) })); XLSX.utils.book_append_sheet(wb, ws, nome); };
  add(linhas, 'Recebimentos', 'Sem registros');
  add(av, 'Avarias', 'Sem avarias no período');
  add(sf, 'Sobras e Faltas', 'Sem sobras/faltas no período');
  add(fotos, 'Fotos', 'Sem fotos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Relatório de recebimento de carretas'], ['Filtro', titulo], ['Gerado em', fmtDH(new Date().toISOString())], ['Gerado por', porQuem() || '—']]), 'Filtro');
  XLSX.writeFile(wb, `recebimento-carretas_${hoje()}.xlsx`);
  toast('Excel gerado', 'ok');
}

/* ================= Dashboard ================= */
async function viewDashboard() {
  $('#main').innerHTML = `<div class="barra"><h2>Dashboard</h2><div class="btns"><button class="btn" onclick="exportar('pdf')">Exportar PDF</button><button class="btn" onclick="exportar('xlsx')">Exportar Excel</button></div></div>
    ${filtrosHTML('dashboard', false)}<div id="dash"><p class="muted">Carregando…</p></div>`;
  await aplicarFiltro('dashboard', true);
}
function agrupar(arr, kf, vf = () => 1) { const m = new Map(); arr.forEach((x) => { const k = kf(x); m.set(k, (m.get(k) || 0) + (Number(vf(x)) || 0)); }); return m; }
function topN(m, n = 10) { return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n); }
function corta(s, n = 38) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function grafico(id, tipo, labels, datasets, opt = {}) {
  const el = document.getElementById(id); if (!el) return;
  if (!labels.length || !datasets.some((d) => d.data.some((v) => v > 0))) { el.parentElement.innerHTML = '<p class="muted vazio">Sem dados no período</p>'; return; }
  if (!window.Chart) { el.parentElement.innerHTML = '<p class="muted vazio">Gráficos carregando… recarregue a página.</p>'; return; }
  if (tipo === 'bar') datasets.forEach((d) => (d.maxBarThickness = 34));
  if (opt.extra && opt.extra.indexAxis === 'y') {
    el.parentElement.style.height = Math.max(270, labels.length * 30 + 60) + 'px';
    const sy = (opt.extra.scales = opt.extra.scales || {}); sy.y = { ...(sy.y || {}), ticks: { autoSkip: false } };
  }
  S.charts.push(new Chart(el, { type: tipo, data: { labels, datasets }, options: {
    responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
    plugins: { legend: { display: datasets.length > 1 || tipo === 'doughnut', position: 'bottom' }, tooltip: { callbacks: opt.tooltip || {} } }, ...opt.extra,
  } }));
}
function renderDashboard() {
  S.charts.forEach((c) => c.destroy()); S.charts = [];
  const L = S.dados, C = L.filter((r) => r.status === 'concluida');
  const itAv = C.flatMap((r) => (r.itensAvaria || []).map((i) => ({ ...i, r }))), itSF = C.flatMap((r) => (r.itensSF || []).map((i) => ({ ...i, r })));
  const comAv = C.filter((r) => r.avaria).length, comSF = C.filter((r) => r.sobraFalta).length;
  const sob = itSF.filter((i) => i.tipo === 'Sobra'), fal = itSF.filter((i) => i.tipo === 'Falta');
  const kpi = (t, v, s, cls = '') => `<div class="kpi ${cls}"><span>${t}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`;
  const pct = (n) => (C.length ? fmtNum((n / C.length) * 100, 1) + '%' : '—');
  const [de, ate] = intervalo();
  const box = (id, t, largo) => `<div class="g-box ${largo ? 'largo' : ''}"><h4>${t}</h4><div class="g-area"><canvas id="${id}"></canvas></div></div>`;
  $('#dash').innerHTML = `<p class="muted" style="margin:0 0 10px">${esc(descFiltro(false))}</p><div class="kpis">
      ${kpi('Carretas', fmtNum(L.length, 0), `${C.length} concluída(s) · ${L.length - C.length} em aberto`)}
      ${kpi('Peso recebido (NF)', kg(soma(L, (r) => r.pesoTotal)), C.length ? `Média ${kg(soma(L, (r) => r.pesoTotal) / L.length)} por carreta` : '')}
      ${kpi('Aguardando', L.filter((r) => r.status === 'aguardando').length, 'carretas na fila', 'st-ag')}
      ${kpi('Em descarga', L.filter((r) => r.status === 'descarga').length, 'carretas na doca', 'st-de')}
      ${kpi('Com avaria', pct(comAv), `${comAv} carreta(s) · ${fmtNum(soma(itAv, (i) => i.qtd), 0)} un · ${kg(soma(itAv, (i) => i.pesoTotal))}${somaValor(itAv) != null ? ' · ' + fmtBRL(somaValor(itAv)) : ''}`, 'vermelho')}
      ${kpi('Com sobra/falta', pct(comSF), `Sobra ${fmtNum(soma(sob, (i) => i.qtd), 0)} un · Falta ${fmtNum(soma(fal, (i) => i.qtd), 0)} un${somaValor(fal) != null ? ' (' + fmtBRL(somaValor(fal)) + ')' : ''}`, 'laranja')}
    </div>
    <div class="graficos">
      ${box('gTempo', de === ate ? 'Chegadas por hora' : 'Chegadas por dia', true)}
      ${box('gOrigem', 'Carretas por origem')}${box('gTurno', 'Carretas por turno')}
      ${box('gTransp', 'Carretas por transportadora', true)}
      ${box('gProdAv', 'Produtos que mais avariam (unidades)', true)}
      ${box('gTipoAv', 'Avarias por tipo (unidades)')}${box('gAvTransp', 'Avarias por transportadora (unidades)')}
      ${box('gSFProd', 'Sobras e faltas por produto (unidades)')}${box('gSFTransp', 'Sobras e faltas por transportadora (unidades)')}
    </div>`;
  // por tempo
  let labels, dados;
  if (de === ate) { const m = agrupar(L, (r) => horaSP(new Date(r.criadoEm))); labels = [...Array(24).keys()].map((h) => String(h).padStart(2, '0') + 'h'); dados = [...Array(24).keys()].map((h) => m.get(h) || 0); }
  else { const m = agrupar(L, (r) => dataSP(r.criadoEm)); labels = []; dados = []; for (let d = new Date(de + 'T12:00:00Z'); d <= new Date(ate + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) { const k = d.toISOString().slice(0, 10); labels.push(k.slice(8) + '/' + k.slice(5, 7)); dados.push(m.get(k) || 0); } }
  grafico('gTempo', 'bar', labels, [{ label: 'Carretas', data: dados, backgroundColor: COR[0], borderRadius: 4 }], { extra: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const mo = agrupar(L, (r) => r.origem);
  grafico('gOrigem', 'doughnut', ORIGENS, [{ data: ORIGENS.map((o) => mo.get(o) || 0), backgroundColor: [COR[0], COR[1], COR[3]] }]);
  const mt = agrupar(L, (r) => r.turno);
  grafico('gTurno', 'bar', Object.values(TURNOS), [{ label: 'Carretas', data: Object.keys(TURNOS).map((t) => mt.get(t) || 0), backgroundColor: [COR[2], COR[3], COR[0]], borderRadius: 4 }], { extra: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const tr = topN(agrupar(L, (r) => r.transportadora), 15);
  grafico('gTransp', 'bar', tr.map((x) => x[0]), [{ label: 'Carretas', data: tr.map((x) => x[1]), backgroundColor: COR[0], borderRadius: 4 }], { extra: { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const pa = topN(agrupar(itAv, (i) => `${i.codigo} — ${i.descricao}`, (i) => i.qtd), 10);
  grafico('gProdAv', 'bar', pa.map((x) => corta(x[0], 55)), [{ label: 'Unidades avariadas', data: pa.map((x) => x[1]), backgroundColor: COR[1], borderRadius: 4 }], { extra: { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const ta = topN(agrupar(itAv, (i) => i.tipo, (i) => i.qtd), 10);
  grafico('gTipoAv', 'doughnut', ta.map((x) => x[0]), [{ data: ta.map((x) => x[1]), backgroundColor: COR }]);
  const at = topN(agrupar(itAv, (i) => i.r.transportadora, (i) => i.qtd), 10);
  grafico('gAvTransp', 'bar', at.map((x) => corta(x[0])), [{ label: 'Unidades avariadas', data: at.map((x) => x[1]), backgroundColor: COR[1], borderRadius: 4 }], { extra: { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
  const empilhado = (id, kf) => {
    const tot = topN(agrupar(itSF, kf, (i) => i.qtd), 10).map((x) => x[0]);
    const s = agrupar(sob, kf, (i) => i.qtd), f = agrupar(fal, kf, (i) => i.qtd);
    grafico(id, 'bar', tot.map((k) => corta(k)), [{ label: 'Sobra', data: tot.map((k) => s.get(k) || 0), backgroundColor: COR[4] }, { label: 'Falta', data: tot.map((k) => f.get(k) || 0), backgroundColor: COR[3] }],
      { extra: { indexAxis: 'y', scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }, y: { stacked: true } } } });
  };
  empilhado('gSFProd', (i) => `${i.codigo} — ${i.descricao}`);
  empilhado('gSFTransp', (i) => i.r.transportadora);
}

/* ================= Cadastros ================= */
const CAD = {
  produtos: { t: 'Produtos', cols: [['codigo', 'Código'], ['ean', 'EAN'], ['descricao', 'Descrição'], ['pesoKg', 'Peso unit. (kg)'], ['valorUnit', 'Valor unit. (R$)']], modelo: [['EAN', 'ITEM', 'DESCRIÇÃO', 'Peso (kg)'], ['7897348200604', '3000-003', 'PREMIER FORM CÃES ADULT 15 KG', '']] },
  colaboradores: { t: 'Colaboradores', cols: [['nome', 'Nome'], ['funcao', 'Função'], ['turno', 'Turno']], modelo: [['Nome', 'Função', 'Turno'], ['FULANO DA SILVA', 'Operador de empilhadeira', 'T1'], ['BELTRANO SOUZA', 'Conferente', 'T2']] },
  transportadoras: { t: 'Transportadoras', cols: [['nome', 'Nome']], modelo: [['Transportadora'], ['TRANSPORTADORA EXEMPLO LTDA']] },
  tiposAvaria: { t: 'Tipos de avaria', cols: [['nome', 'Tipo de avaria']], modelo: [['Tipo de avaria'], ['Rasgado'], ['Amassado'], ['Molhado']] },
};
const FUNCOES = ['Operador de empilhadeira', 'Conferente', 'Auxiliar de logística', 'Líder', 'Coordenador'];
function viewCadastros() {
  const t = S.cadTab, g = ehGestor();
  $('#main').innerHTML = `<div class="barra"><h2>Cadastros</h2>${g ? `<div class="btns"><button class="btn" onclick="baixarModelo()">Baixar modelo Excel</button>
      <label class="btn">Importar Excel<input type="file" accept=".xlsx,.xls,.csv" hidden onchange="importarCad(this)"></label>
      ${t === 'produtos' ? `<button class="btn" onclick="baixarModeloValores()">Modelo de valores</button>
      <label class="btn">Importar valores (R$)<input type="file" accept=".xlsx,.xls,.csv" hidden onchange="importarValores(this)"></label>` : ''}
      <button class="btn prim" onclick="editarCad()">+ Novo</button></div>` : ''}</div>
    <div class="sub-abas">${Object.entries(CAD).map(([k, v]) => `<button class="${k === t ? 'on' : ''}" onclick="S.cadTab='${k}';viewCadastros()">${v.t} <span class="badge">${S.cad[k].filter((x) => x.ativo !== false).length}</span></button>`).join('')}</div>
    ${!g ? '<p class="aviso">Modo visualização. Para incluir, editar ou inativar, entre como gestor.</p>' : ''}
    ${t === 'produtos' && g ? `<p class="aviso">O peso unitário é lido automaticamente da descrição (ex.: "7,5KG", "400G", "12X85G"). Se não estiver na descrição, preencha manualmente.<br>
      <b>Valor unitário:</b> use <b>Importar valores (R$)</b> com uma planilha de 3 colunas — <b>Código</b>, <b>Produto</b> e <b>Valor unitário</b>. Só o valor dos produtos já cadastrados é atualizado. ${S.cad.produtos.filter((p) => p.ativo !== false && !(p.valorUnit >= 0 && p.valorUnit !== null)).length} produto(s) ativo(s) ainda sem valor.</p>` : ''}
    <div class="card"><div class="linha"><input id="cBusca" class="inp" placeholder="Buscar…" oninput="renderCadTabela()" autocomplete="off"><label class="mini"><input type="checkbox" id="cInat" onchange="renderCadTabela()"> mostrar inativos</label></div><div id="cTab"></div></div>`;
  renderCadTabela();
}
function renderCadTabela() {
  const t = S.cadTab, d = CAD[t], g = ehGestor();
  const b = norm($('#cBusca').value), inat = $('#cInat').checked;
  const l = S.cad[t].filter((x) => (inat || x.ativo !== false) && (!b || norm(d.cols.map((c) => x[c[0]]).join(' ')).includes(b)))
    .sort(t === 'produtos' ? (a, c) => String(a.codigo).localeCompare(String(c.codigo), 'pt-BR', { numeric: true }) : porNome);
  $('#cTab').innerHTML = l.length ? `<div class="tab-wrap"><table class="tab"><thead><tr>${d.cols.map((c) => `<th class="${c[0] === 'pesoKg' || c[0] === 'valorUnit' ? 'num' : ''}">${c[1]}</th>`).join('')}<th>Status</th>${g ? '<th></th>' : ''}</tr></thead><tbody>
    ${l.slice(0, 1500).map((x) => `<tr class="${x.ativo === false ? 'inativo' : ''}">${d.cols.map((c) => c[0] === 'pesoKg' ? `<td class="num">${x.pesoKg > 0 ? fmtNum(x.pesoKg, 3) : '<span class="erro">sem peso</span>'}</td>`
      : c[0] === 'valorUnit' ? `<td class="num">${x.valorUnit != null && x.valorUnit !== '' ? fmtBRL(x.valorUnit) : '<span class="muted">sem valor</span>'}</td>` : `<td>${esc(x[c[0]] || '—')}</td>`).join('')}
      <td>${x.ativo === false ? 'Inativo' : 'Ativo'}</td>${g ? `<td class="acoes-linha"><button class="btn mini" onclick="editarCad('${x.id}')">Editar</button><button class="btn mini" onclick="alternarAtivo('${x.id}')">${x.ativo === false ? 'Reativar' : 'Inativar'}</button></td>` : ''}</tr>`).join('')}
    </tbody></table></div>${l.length > 1500 ? '<p class="muted">Mostrando 1.500 primeiros — use a busca.</p>' : ''}` : '<p class="muted">Nenhum item cadastrado.</p>';
}
function editarCad(id) {
  const t = S.cadTab, x = id ? S.cad[t].find((i) => i.id === id) : {};
  let campos = '';
  if (t === 'produtos') campos = `<label class="campo"><span class="rot">Código (item)</span><input id="cCod" class="inp" value="${esc(x.codigo)}"></label>
      <label class="campo"><span class="rot">EAN (opcional)</span><input id="cEan" class="inp" inputmode="numeric" value="${esc(x.ean)}"></label>
      <label class="campo"><span class="rot">Descrição</span><input id="cDesc" class="inp" value="${esc(x.descricao)}" oninput="$('#cPesoAuto').textContent=fmtNum(pesoDaDescricao(this.value),3)+' kg'"></label>
      <label class="campo"><span class="rot">Peso unitário (kg) — deixe vazio para usar o da descrição</span><input id="cPeso" class="inp" inputmode="decimal" value="${x.pesoKg && x.pesoKg !== pesoDaDescricao(x.descricao) ? String(x.pesoKg).replace('.', ',') : ''}"></label>
      <p class="muted" style="margin-top:-6px">Peso lido da descrição: <b id="cPesoAuto">${fmtNum(pesoDaDescricao(x.descricao), 3)} kg</b></p>
      <label class="campo"><span class="rot">Valor unitário (R$) — opcional</span><input id="cValor" class="inp" inputmode="decimal" placeholder="Ex.: 189,90" value="${x.valorUnit != null && x.valorUnit !== '' ? fmtPeso2(x.valorUnit) : ''}"></label>`;
  else if (t === 'colaboradores') campos = `<label class="campo"><span class="rot">Nome</span><input id="cNome" class="inp" value="${esc(x.nome)}"></label>
      <label class="campo"><span class="rot">Função</span><input id="cFunc" class="inp" list="dlFunc" value="${esc(x.funcao)}"><datalist id="dlFunc">${FUNCOES.map((f) => `<option value="${f}">`).join('')}</datalist></label>
      <label class="campo"><span class="rot">Turno</span><select id="cTurno" class="inp"><option value="">Sem turno fixo</option>${Object.entries(TURNOS).map(([k, v]) => `<option value="${k}" ${x.turno === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
  else campos = `<label class="campo"><span class="rot">${CAD[t].cols[0][1]}</span><input id="cNome" class="inp" value="${esc(x.nome)}"></label>`;
  abrirModal(`<h3>${id ? 'Editar' : 'Novo'} · ${CAD[t].t}</h3>${campos}
    <div class="acoes"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn prim" id="btnCad" onclick="salvarCad('${id || ''}')">Salvar</button></div>`);
}
async function salvarCad(id) {
  const t = S.cadTab, x = id ? S.cad[t].find((i) => i.id === id) : {};
  const item = { id: id || undefined, ativo: x.ativo !== false };
  if (t === 'produtos') Object.assign(item, { codigo: $('#cCod').value.trim(), ean: $('#cEan').value.trim(), descricao: $('#cDesc').value.trim(), pesoKg: parseNum($('#cPeso').value) || '', valorUnit: lerValor($('#cValor').value) });
  else if (t === 'colaboradores') Object.assign(item, { nome: $('#cNome').value.trim(), funcao: $('#cFunc').value.trim(), turno: $('#cTurno').value });
  else item.nome = $('#cNome').value.trim();
  $('#btnCad').disabled = true;
  try { await api('cadSalvar', { tipo: t, item }); await recarregarCad(); fecharModal(); viewCadastros(); toast('Salvo', 'ok'); }
  catch (e) { toast(e.message, 'erro'); $('#btnCad').disabled = false; }
}
async function alternarAtivo(id) {
  const t = S.cadTab, x = S.cad[t].find((i) => i.id === id);
  if (x.ativo !== false && !confirm(`Inativar "${x.nome || x.descricao}"?\n\nEle some das listas de lançamento, mas os registros antigos continuam com o nome.`)) return;
  try { await api('cadSalvar', { tipo: t, item: { ...x, ativo: x.ativo === false } }); await recarregarCad(); renderCadTabela(); toast(x.ativo === false ? 'Reativado' : 'Inativado', 'ok'); }
  catch (e) { toast(e.message, 'erro'); }
}
function baixarModelo() {
  if (!window.XLSX) return toast('Carregando… tente novamente.');
  const t = S.cadTab, wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(CAD[t].modelo), CAD[t].t);
  XLSX.writeFile(wb, `modelo_${t}.xlsx`);
}
// valor em R$: aceita 189,90 · 1.234,56 · 189.90 · R$ 189,90 · número do Excel
function lerValor(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : '';
  const s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return '';
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : (s.split('.').length > 2 ? Number(s.replace(/\./g, '')) : Number(s));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : '';
}
function baixarModeloValores() {
  if (!window.XLSX) return toast('Carregando… tente novamente.');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Código', 'Produto', 'Valor unitário'], ['3000-003', 'PREMIER FORM CÃES ADULT 15 KG', 189.9]]), 'Valores');
  XLSX.writeFile(wb, 'modelo_valores_produtos.xlsx');
}
async function importarValores(input) {
  const f = input.files[0]; input.value = '';
  if (!f) return;
  if (!window.XLSX) return toast('Carregando… tente novamente.');
  try {
    const wb = XLSX.read(await f.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
    const itens = rows.map((row) => {
      const m = {};
      for (const [k, v] of Object.entries(row)) m[norm(k).replace(/[^A-Z]/g, '')] = v;
      const tem = (x) => String(m[x]).trim() !== '';
      const ach = (...ks) => { for (const k of ks) if (k in m && tem(k)) return m[k]; for (const k of ks) { const h = Object.keys(m).find((x) => x.includes(k) && !x.includes('BARRA') && tem(x)); if (h) return m[h]; } return ''; };
      const codigo = String(ach('CODIGO', 'ITEM', 'COD', 'SKU')).trim();
      const valorUnit = lerValor(ach('VALORUNIT', 'VALOR', 'PRECO', 'CUSTO', 'VLR'));
      return codigo && valorUnit !== '' ? { codigo, descricao: String(ach('PRODUTO', 'DESCRICAO')).trim(), valorUnit } : null;
    }).filter(Boolean);
    if (!itens.length) return toast('Nenhuma linha válida. A planilha precisa das colunas Código, Produto e Valor unitário.', 'erro');
    if (!confirm(`${itens.length} valor(es) encontrados em "${f.name}".\n\nO valor unitário dos produtos com o mesmo código será atualizado. Importar?`)) return;
    toast('Importando valores…');
    const r = await api('cadImportar', { tipo: 'produtos', soValor: true, itens });
    await recarregarCad(); viewCadastros();
    const msg = `Valores importados: ${r.atualizados} produto(s) atualizado(s)${r.ignorados ? `, ${r.ignorados} linha(s) ignorada(s)` : ''}.`;
    if (r.naoEncontrados) {
      abrirModal(`<h3>Importação de valores</h3><p>${esc(msg)}</p><p class="erro"><b>${r.naoEncontrados}</b> código(s) não estão no cadastro de produtos e foram ignorados:</p>
        <div class="lista-sel">${r.listaNaoEncontrados.map((x) => `<div class="item-sel" style="cursor:default">${esc(x)}</div>`).join('')}</div>
        ${r.naoEncontrados > r.listaNaoEncontrados.length ? `<p class="muted">… e mais ${r.naoEncontrados - r.listaNaoEncontrados.length}.</p>` : ''}
        <p class="muted">Cadastre esses produtos (ou confira o código) e importe a planilha de novo.</p>
        <div class="acoes"><button class="btn prim" onclick="fecharModal()">OK</button></div>`);
    } else toast(msg, 'ok');
  } catch (e) { toast('Erro na importação: ' + e.message, 'erro'); }
}
function normTurno(v) { const d = String(v).match(/[123]/); return d ? 'T' + d[0] : ''; }
function mapLinha(tipo, row) {
  const m = {};
  const raw = {};
  for (const [k, v] of Object.entries(row)) { const kk = norm(k).replace(/[^A-Z]/g, ''); m[kk] = String(v ?? '').trim(); raw[kk] = v; }
  const pega = (...ks) => { for (const k of ks) if (m[k]) return m[k]; return ''; };
  const contem = (...ks) => { for (const k of ks) { const h = Object.keys(m).find((x) => x.includes(k) && m[x]); if (h) return m[h]; } return ''; };
  if (tipo === 'produtos') {
    const codigo = pega('ITEM', 'CODIGO', 'COD', 'CODIGODOPRODUTO', 'CODPRODUTO', 'SKU'), descricao = pega('DESCRICAO', 'PRODUTO', 'DESCRICAODOPRODUTO', 'NOME');
    if (!codigo || !descricao) return null;
    const peso = parseNum(pega('PESOKG', 'PESO', 'PESOUNITARIO', 'PESOUNITARIOKG'));
    const out = { codigo, descricao, ean: pega('EAN', 'CODIGODEBARRAS', 'GTIN'), pesoKg: peso > 0 ? peso : '' };
    const kv = Object.keys(raw).find((x) => /VALOR|PRECO/.test(x) && String(raw[x]).trim() !== '');
    if (kv) { const v = lerValor(raw[kv]); if (v !== '') out.valorUnit = v; }
    return out;
  }
  if (tipo === 'colaboradores') { const nome = pega('NOME', 'COLABORADOR', 'NOMECOMPLETO', 'FUNCIONARIO'); return nome ? { nome, funcao: contem('FUNCAO', 'CARGO'), turno: normTurno(pega('TURNO')) } : null; }
  const nome = pega('NOME', 'TRANSPORTADORA', 'TIPODEAVARIA', 'TIPOSDEAVARIA', 'TIPO', 'TIPOS', 'AVARIA', 'DESCRICAO') || contem('AVARIA', 'TRANSP');
  return nome ? { nome } : null;
}
async function importarCad(input) {
  const f = input.files[0]; input.value = '';
  if (!f) return;
  if (!window.XLSX) return toast('Carregando… tente novamente.');
  try {
    const wb = XLSX.read(await f.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
    const itens = rows.map((r) => mapLinha(S.cadTab, r)).filter(Boolean);
    if (!itens.length) return toast('Nenhuma linha válida. Confira se os cabeçalhos seguem o modelo.', 'erro');
    if (!confirm(`${itens.length} item(ns) encontrados em "${f.name}" para ${CAD[S.cadTab].t}.\n\nItens que já existem (mesmo ${S.cadTab === 'produtos' ? 'código' : 'nome'}) serão atualizados. Importar?`)) return;
    toast('Importando…');
    const r = await api('cadImportar', { tipo: S.cadTab, itens });
    await recarregarCad(); viewCadastros();
    toast(`Importação concluída: ${r.novos} novo(s), ${r.atualizados} atualizado(s)${r.ignorados ? `, ${r.ignorados} ignorado(s)` : ''}.`, 'ok');
  } catch (e) { toast('Erro na importação: ' + e.message, 'erro'); }
}

/* ================= Usuários (admin) ================= */
async function viewUsuarios() {
  $('#main').innerHTML = `<div class="barra"><div><h2>Usuários gestores</h2><p class="muted" style="margin:2px 0 0">Coordenadores e líderes podem editar e excluir registros gravados e manter os cadastros. Só o administrador gerencia acessos.</p></div>
    <button class="btn prim" onclick="editarUsuario()">+ Novo usuário</button></div><div class="card" id="uTab"><p class="muted">Carregando…</p></div>`;
  try {
    const { lista } = await api('usuarios'); S.usuarios = lista;
    $('#uTab').innerHTML = lista.length ? `<div class="tab-wrap"><table class="tab"><thead><tr><th>Usuário</th><th>Nome</th><th>Cargo</th><th>Status</th><th></th></tr></thead><tbody>
      ${lista.sort(porNome).map((u) => `<tr class="${u.ativo === false ? 'inativo' : ''}"><td>${esc(u.usuario)}</td><td>${esc(u.nome)}</td><td>${esc(u.cargo || '—')}</td><td>${u.ativo === false ? 'Bloqueado' : 'Ativo'}</td><td class="acoes-linha"><button class="btn mini" onclick="editarUsuario('${esc(u.usuario)}')">Editar</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Nenhum gestor cadastrado ainda.</p>';
  } catch (e) { $('#uTab').innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
}
function editarUsuario(usuario) {
  const u = usuario ? (S.usuarios || []).find((x) => x.usuario === usuario) : { ativo: true };
  abrirModal(`<h3>${usuario ? 'Editar' : 'Novo'} gestor</h3>
    <label class="campo"><span class="rot">Usuário (login)</span><input id="uU" class="inp" autocapitalize="none" value="${esc(u.usuario)}" ${usuario ? 'disabled' : ''} placeholder="ex.: maria.lider"></label>
    <label class="campo"><span class="rot">Nome</span><input id="uN" class="inp" value="${esc(u.nome)}"></label>
    <label class="campo"><span class="rot">Cargo</span><input id="uC" class="inp" list="dlCargo" value="${esc(u.cargo)}"><datalist id="dlCargo"><option value="Coordenador"><option value="Líder"></datalist></label>
    <label class="campo"><span class="rot">${usuario ? 'Nova senha (deixe vazio para manter)' : 'Senha (mín. 6 caracteres)'}</span><input id="uS" type="password" class="inp" autocomplete="new-password"></label>
    <label class="mini"><input type="checkbox" id="uA" ${u.ativo !== false ? 'checked' : ''}> Acesso ativo</label>
    <div class="acoes"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn prim" id="btnU" onclick="salvarUsuario(${usuario ? 'false' : 'true'})">Salvar</button></div>`);
}
async function salvarUsuario(novo) {
  $('#btnU').disabled = true;
  try {
    await api('usuarioSalvar', { novo, usuario: $('#uU').value.trim(), nome: $('#uN').value.trim(), cargo: $('#uC').value.trim(), senha: $('#uS').value, ativo: $('#uA').checked });
    fecharModal(); toast('Usuário salvo', 'ok'); viewUsuarios();
  } catch (e) { toast(e.message, 'erro'); $('#btnU').disabled = false; }
}

iniciar();
