// Tela de início do Omni (app no PC e no celular): Início, Campanhas, Personagens, Agenda, Livro de regras e Aparelhos.
// Dados em GET /api/inicio: o mestre (neste PC ou com a chave do servidor) vê tudo; o jogador vê as campanhas em que
// já entrou, as fichas dele e a agenda delas. O livro vem de docs/livro (funciona até no modo local).
// O link de conexão (…/vtt/inicio.html#chave=…) configura um aparelho como mestre num toque.
import { esc } from './ui/dom.js';
import { markdown, semAcento, textoPuro, ancora } from './ui/markdown.js';

const CHAVE = 'omni-chave-servidor';
const corpo = document.getElementById('corpo');
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* modo privado */ } },
};
const app = window.OmniApp; // ponte do app Android (android/), se estiver dentro dele
const st = { ping: null, dados: null, local: false, erro: '', testes: false, passadas: false, filtro: '', instalar: null };
const livro = { indice: null, caps: {}, secoes: null };

// ---- link de conexão: #chave=… guarda a chave e some do endereço ----
{
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('chave')) { ls.set(CHAVE, h.get('chave')); history.replaceState(null, '', location.pathname + '#inicio'); }
}

const ICONES = {
  inicio: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  campanhas: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>',
  personagens: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  agenda: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  livro: '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/>',
  aparelhos: '<rect x="3" y="4" width="13" height="10" rx="1.5"/><path d="M7 18h5"/><rect x="16.5" y="9" width="5" height="11" rx="1.2"/>',
};
const icone = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[id]}</svg>`;
const ABAS = [['inicio', 'Início'], ['campanhas', 'Campanhas'], ['personagens', 'Personagens'], ['agenda', 'Agenda'], ['livro', 'Livro de regras'], ['aparelhos', 'Aparelhos e app']];

// ---------- utilidades ----------
function aviso(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.role = 'status'; t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}
async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); }
  catch {
    const i = Object.assign(document.createElement('textarea'), { value: texto });
    document.body.append(i); i.select(); document.execCommand('copy'); i.remove();
  }
  aviso('Copiado.');
}
async function api(caminho, corpoPost) {
  const r = await fetch(caminho, corpoPost ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpoPost) } : { cache: 'no-store' });
  const dados = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, dados };
}
const quando = ms => {
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return 'agora';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d < 31 ? `há ${d} dia${d > 1 ? 's' : ''}` : new Date(ms).toLocaleDateString('pt-BR');
};
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const hora = ms => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function dataLonga(ms) {
  const d = new Date(ms), hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const dias = Math.round((new Date(d).setHours(0, 0, 0, 0) - hoje) / 86400000);
  const dia = dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : dias === -1 ? 'ontem' : dias > 1 && dias < 7 ? DIAS[d.getDay()] : d.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${dia}, ${hora(ms)}`;
}
function falta(ms) {
  const m = Math.round((ms - Date.now()) / 60000);
  if (m < 0) return 'já começou';
  if (m < 60) return `em ${m} min`;
  if (m < 1440) return `em ${Math.round(m / 60)} h`;
  const d = Math.round(m / 1440);
  return `em ${d} dia${d > 1 ? 's' : ''}`;
}
const tom = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const iniciais = s => String(s).replace(/[-_]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';
const titulo = nome => String(nome).replace(/[-_]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
const meuNome = () => ls.get('omni-nome') || '';
const meuId = () => ls.get('omni-jogador-id') || '';
const mestre = () => !!st.dados?.mestre;
const linkMesa = (m, ficha) => `./?mesa=${encodeURIComponent(m)}${ficha ? `&ficha=${encodeURIComponent(ficha)}` : ''}`;
const sessoes = () => (st.dados?.agenda || []).slice().sort((a, b) => a.quando - b.quando);
const proximas = () => sessoes().filter(s => s.quando + s.duracao * 60000 > Date.now());
const proximaDa = nome => proximas().find(s => s.mesa === nome);
const deTeste = nome => /^(teste|app)-/.test(nome);
const mesas = () => (st.dados?.mesas || []).filter(m => st.testes || !deTeste(m.nome));
/** Personagens das campanhas visíveis: o mestre vê todos; o jogador, os dele. */
const personagens = () => (st.dados?.personagens || []).filter(p => (mestre() || p.meu) && (st.testes || !deTeste(p.mesa)));

// ---------- navegação ----------
function rota() {
  const [aba, ...resto] = location.hash.slice(1).split('/');
  return { aba: ABAS.some(([id]) => id === aba) ? aba : 'inicio', resto: resto.map(decodeURIComponent) };
}
function montarNav() {
  const itens = (classe) => ABAS.map(([id, nome]) => `<a href="#${id}" data-aba="${id}" class="${classe}">${icone(id)}<span>${nome}</span></a>`).join('');
  document.getElementById('nav').innerHTML = itens('ap-nav-item');
  document.getElementById('abas').innerHTML = ABAS.filter(([id]) => id !== 'aparelhos').map(([id, nome]) => `<a href="#${id}" data-aba="${id}">${icone(id)}<span>${nome.replace(' de regras', '')}</span></a>`).join('');
}
function marcarNav(aba) {
  document.querySelectorAll('[data-aba]').forEach(a => a.setAttribute('aria-current', a.dataset.aba === aba ? 'page' : 'false'));
}

let ultimaTela = '';
function render(forcar = true) {
  const { aba, resto } = rota();
  marcarNav(aba);
  const telas = { inicio: telaInicio, campanhas: telaCampanhas, personagens: telaPersonagens, agenda: telaAgenda, livro: () => telaLivro(resto), aparelhos: telaAparelhos };
  if (aba === 'livro') { if (forcar) telas.livro(); return; }
  const html = telas[aba]();
  if (!forcar && html === ultimaTela) return;
  ultimaTela = html;
  corpo.innerHTML = html;
  document.title = aba === 'inicio' ? 'Omni' : `${ABAS.find(([id]) => id === aba)[1]} — Omni`;
}
addEventListener('hashchange', () => { render(); corpo.focus({ preventScroll: true }); if (rota().aba !== 'livro') scrollTo(0, 0); });

// ---------- peças ----------
function capa(m, classe = '') {
  const img = m.capa ? `<img src="${esc(m.capa)}" alt="" loading="lazy">` : `<span class="ap-capa-ini">${esc(iniciais(m.nome))}</span>`;
  return `<div class="ap-capa ${classe}" style="--h:${tom(m.nome)}">${img}</div>`;
}
function retrato(p, classe = '') {
  return `<div class="ap-retrato ${classe}" style="--h:${tom(p.nome)}${p.cor ? `;--cor:${esc(p.cor)}` : ''}">${p.retrato ? `<img src="${esc(p.retrato)}" alt="" loading="lazy">` : `<span>${esc(iniciais(p.nome))}</span>`}</div>`;
}
function cartaoCampanha(m) {
  const prox = proximaDa(m.nome);
  const base = st.ping?.publico || location.origin;
  return `<article class="ap-camp">
    <a class="ap-camp-capa" href="${linkMesa(m.nome)}" title="Abrir ${esc(titulo(m.nome))}">${capa(m)}
      <span class="ap-selos">${m.online ? `<span class="ap-selo vivo">● ${m.online} na mesa</span>` : ''}${m.combate ? '<span class="ap-selo">⚔ em combate</span>' : ''}</span></a>
    <div class="ap-camp-txt">
      <h3>${esc(titulo(m.nome))}</h3>
      <p>${m.personagens} personagem${m.personagens === 1 ? '' : 's'} · ${m.npcs} NPC${m.npcs === 1 ? '' : 's'}${m.jogadores ? ` · ${m.jogadores} jogador${m.jogadores === 1 ? '' : 'es'}` : ''}</p>
      <p class="ap-mute">${m.cena ? `Cena: ${esc(m.cena)} · ` : ''}${quando(m.atualizada)}</p>
      ${prox ? `<p class="ap-prox">📅 Próxima sessão: <b>${esc(dataLonga(prox.quando))}</b></p>` : ''}
    </div>
    <footer>
      <a class="botao primario" href="${linkMesa(m.nome)}">${mestre() ? 'Mestrar' : 'Jogar'}</a>
      ${mestre() ? `<button data-copiar="${esc(`${base}/vtt/?mesa=${encodeURIComponent(m.nome)}`)}" title="Link para os jogadores">Convidar</button>
        <button data-agendar="${esc(m.nome)}" title="Marcar a próxima sessão">Agendar</button>
        <button class="ap-discreto ap-ico" data-arquivar="${esc(m.nome)}" title="Arquivar: tira da lista (o arquivo vai para mesas/arquivadas)" aria-label="Arquivar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4"/></svg></button>` : ''}
    </footer>
  </article>`;
}
function cartaoPersonagem(p) {
  const pct = p.vidaMax > 0 ? Math.max(0, Math.min(100, (p.vida / p.vidaMax) * 100)) : 0;
  const estado = p.morto ? '<span class="ap-tag ruim">Morto</span>' : p.portasDaMorte ? '<span class="ap-tag ruim">Portas da morte</span>' : '';
  return `<a class="ap-pers" href="${linkMesa(p.mesa, p.id)}" title="Abrir a ficha na mesa">
    ${retrato(p)}
    <div class="ap-pers-txt">
      <h3>${esc(p.nome)}</h3>
      <p>Nível ${p.nivel} · ${esc(titulo(p.mesa))}</p>
      ${p.jogadores.length ? `<p class="ap-mute">${esc(p.jogadores.join(', '))}</p>` : mestre() ? '<p class="ap-mute">sem jogador</p>' : ''}
      <div class="ap-vida" title="Vida ${p.vida}/${p.vidaMax}"><i style="width:${pct}%"></i></div>
      <p class="ap-vida-txt"><span>Vida ${p.vida}/${p.vidaMax}</span>${estado}</p>
    </div></a>`;
}
function itemSessao(s, compacto = false) {
  const d = new Date(s.quando), passou = s.quando + s.duracao * 60000 < Date.now();
  return `<li class="ap-sess ${passou ? 'passou' : ''}">
    <div class="ap-sess-data"><small>${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small><b>${d.getDate()}</b><small>${DIAS[d.getDay()].slice(0, 3)}</small></div>
    <div class="ap-sess-txt">
      <h3>${esc(s.titulo || titulo(s.mesa))}</h3>
      <p>${hora(s.quando)}–${hora(s.quando + s.duracao * 60000)} · ${esc(titulo(s.mesa))}${passou ? '' : ` · <b>${falta(s.quando)}</b>`}</p>
      ${s.nota && !compacto ? `<p class="ap-mute">${esc(s.nota)}</p>` : ''}
    </div>
    <div class="ap-sess-acoes">
      ${passou ? '' : `<a class="botao" href="${linkMesa(s.mesa)}">Abrir mesa</a><button data-ics="${esc(s.id)}" title="Baixar para o calendário do celular ou do PC (.ics)">＋ Calendário</button>`}
      ${mestre() && !compacto ? `<button class="ap-discreto" data-desagendar="${esc(s.id)}" title="Desmarcar">Desmarcar</button>` : ''}
    </div></li>`;
}
const vazio = (titulo, texto, acao = '') => `<div class="ap-vazio"><h3>${titulo}</h3><p>${texto}</p>${acao}</div>`;
const cabecalho = (titulo, sub = '', acao = '') => `<header class="ap-cab"><div><h1>${titulo}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>`;
const formEntrar = () => `<form class="ap-form" data-entrar><input name="mesa" placeholder="nome-da-mesa (está no convite)" autocapitalize="off" required><button class="primary">Entrar</button></form>`;

// ---------- telas ----------
function telaInicio() {
  if (st.local) return telaLocal();
  const h = new Date().getHours(), saud = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const ms = mesas(), pers = personagens(), prox = proximas()[0];
  const ultima = ms[0];
  const resumo = [ms.length && `${ms.length} campanha${ms.length > 1 ? 's' : ''}`, pers.length && `${pers.length} personagem${pers.length > 1 ? 's' : ''}`,
    prox && `próxima sessão ${dataLonga(prox.quando)}`].filter(Boolean).join(' · ');
  return `<section class="ap-heroi">
      <div class="ap-heroi-txt">
        <p class="ap-heroi-sobre">${mestre() ? 'Mestre' : 'Jogador'}${meuNome() ? '' : ' · <button class="ap-link-claro" data-nome>como quer ser chamado?</button>'}</p>
        <h1>${saud}${meuNome() ? `, <button class="ap-nome" data-nome title="Trocar o nome">${esc(meuNome())}</button>` : ''}.</h1>
        <p>${esc(resumo) || (mestre() ? 'Crie a primeira campanha e convide os jogadores por um link.' : 'Entre numa mesa pelo convite do mestre.')}</p>
        <div class="ap-heroi-acoes">
          ${ultima ? `<a class="botao primario grande" href="${linkMesa(ultima.nome)}">▶ Continuar: ${esc(titulo(ultima.nome))}</a>` : ''}
          ${mestre() ? '<a class="botao claro grande" href="#campanhas" data-foco-nova>＋ Nova campanha</a>' : ''}
          <a class="botao claro grande" href="#livro">Livro de regras</a>
        </div>
      </div>
      <svg class="ap-heroi-arte" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><polygon points="50,22 24,74 76,74"/><circle cx="50" cy="50" r="30" class="fino"/></svg>
    </section>

    <div class="ap-grade-2">
      <section class="ap-bloco">
        <header><h2>Próxima sessão</h2><a href="#agenda">Agenda →</a></header>
        ${prox ? `<ul class="ap-lista-sess">${itemSessao(prox, true)}</ul>` : vazio('Nada marcado', mestre() ? 'Marque a próxima sessão em Agenda — os jogadores veem aqui e podem pôr no calendário.' : 'Quando o mestre marcar uma sessão, ela aparece aqui.', mestre() && ms.length ? '<a class="botao" href="#agenda">Agendar sessão</a>' : '')}
      </section>
      <section class="ap-bloco">
        <header><h2>${mestre() ? 'Personagens dos jogadores' : 'Seus personagens'}</h2><a href="#personagens">Ver todos →</a></header>
        ${pers.length ? `<div class="ap-fila-pers">${pers.slice(0, 6).map(p => `<a class="ap-mini-pers" href="${linkMesa(p.mesa, p.id)}" title="${esc(p.nome)} — ${esc(titulo(p.mesa))}">${retrato(p, 'peq')}<span>${esc(p.nome)}</span></a>`).join('')}</div>`
          : vazio('Nenhum personagem', mestre() ? 'As fichas de personagem das campanhas aparecem aqui.' : 'Quando o mestre te der uma ficha (🔑 na mesa), ela aparece aqui.')}
      </section>
    </div>

    <section class="ap-bloco ap-bloco-largo">
      <header><h2>Campanhas</h2><a href="#campanhas">Ver todas →</a></header>
      ${ms.length ? `<div class="ap-camps">${ms.slice(0, 3).map(cartaoCampanha).join('')}</div>`
        : mestre() ? vazio('Nenhuma campanha ainda', 'Cada campanha tem a sua mesa: mapa, fichas, biblioteca e música.', '<a class="botao primario" href="#campanhas">＋ Criar campanha</a>')
          : vazio('Você ainda não entrou numa mesa', 'Abra o link que o mestre mandou, ou digite o nome da mesa:', formEntrar())}
    </section>`;
}

function telaCampanhas() {
  if (st.local) return telaLocal();
  const ms = mesas(), testes = (st.dados?.mesas || []).filter(m => deTeste(m.nome)).length;
  return cabecalho('Campanhas', mestre() ? 'Cada campanha tem a sua mesa: mapa, fichas, biblioteca e música. Convide os jogadores por link.' : 'As mesas em que você já entrou.')
    + (mestre() ? `<form id="f-nova" class="ap-nova" data-nova><span class="ap-nova-ico">＋</span><input name="nome" placeholder="Nome da nova campanha" maxlength="40" required aria-label="Nome da nova campanha"><button class="primary">Criar campanha</button></form>` : '')
    + (ms.length ? `<div class="ap-camps">${ms.map(cartaoCampanha).join('')}</div>` : mestre() ? vazio('Nenhuma campanha ainda', 'Dê um nome acima para criar a primeira.') : vazio('Nenhuma mesa por aqui', 'Abra o link que o mestre mandou, ou digite o nome da mesa:', formEntrar()))
    + (!mestre() && ms.length ? `<section class="ap-bloco"><header><h2>Entrar em outra mesa</h2></header>${formEntrar()}</section>` : '')
    + (testes ? `<button class="ap-link ap-testes" data-testes>${st.testes ? 'Esconder' : 'Mostrar'} ${testes} mesa(s) de teste</button>` : '');
}

function telaPersonagens() {
  if (st.local) return telaLocal();
  const todos = personagens();
  const camps = [...new Set(todos.map(p => p.mesa))];
  if (st.filtro && !camps.includes(st.filtro)) st.filtro = '';
  const lista = todos.filter(p => !st.filtro || p.mesa === st.filtro);
  return cabecalho(mestre() ? 'Personagens' : 'Seus personagens', mestre() ? 'Os personagens dos jogadores em todas as campanhas. Toque para abrir a ficha na mesa.' : 'Suas fichas em todas as campanhas. Toque para abrir na mesa.')
    + (camps.length > 1 ? `<div class="ap-chips"><button data-filtro="" aria-pressed="${!st.filtro}">Todas</button>${camps.map(c => `<button data-filtro="${esc(c)}" aria-pressed="${st.filtro === c}">${esc(titulo(c))}</button>`).join('')}</div>` : '')
    + (lista.length ? `<div class="ap-perss">${lista.map(cartaoPersonagem).join('')}</div>`
      : vazio('Nenhum personagem', mestre() ? 'Crie fichas de personagem nas mesas (＋ Personagem) e dê cada uma ao seu jogador com 🔑.' : 'Quando o mestre te der uma ficha numa mesa, ela aparece aqui.'));
}

function telaAgenda() {
  if (st.local) return telaLocal();
  const ms = mesas(), todas = sessoes(), futuras = proximas(), passadas = todas.filter(s => !futuras.includes(s)).reverse();
  const amanha = new Date(Date.now() + 86400000);
  const dataPadrao = `${amanha.getFullYear()}-${String(amanha.getMonth() + 1).padStart(2, '0')}-${String(amanha.getDate()).padStart(2, '0')}`;
  const alvo = rota().resto[0];
  const grupos = {};
  for (const s of futuras) (grupos[new Date(s.quando).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })] ||= []).push(s);
  return cabecalho('Agenda', mestre() ? 'Marque as sessões: os jogadores veem na tela de início e podem pôr no calendário.' : 'As próximas sessões das suas campanhas.')
    + (mestre() && ms.length ? `<form class="ap-agendar" data-agendar-form>
        <h2>Marcar sessão</h2>
        <label>Campanha <select name="mesa">${ms.map(m => `<option value="${esc(m.nome)}" ${m.nome === alvo ? 'selected' : ''}>${esc(titulo(m.nome))}</option>`).join('')}</select></label>
        <label>Dia <input type="date" name="dia" value="${dataPadrao}" required></label>
        <label>Hora <input type="time" name="hora" value="20:00" required></label>
        <label>Duração <select name="duracao">${[[120, '2 h'], [180, '3 h'], [240, '4 h'], [300, '5 h'], [360, '6 h']].map(([v, t]) => `<option value="${v}" ${v === 180 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="largo">Título <input name="titulo" maxlength="80" placeholder="ex.: Sessão 4 — A ponte de pedra"></label>
        <label class="largo">Recado <input name="nota" maxlength="400" placeholder="opcional (ex.: tragam as fichas atualizadas)"></label>
        <button class="primary">Marcar</button>
      </form>` : '')
    + (futuras.length ? Object.entries(grupos).map(([mes, ss]) => `<section class="ap-bloco"><header><h2 class="ap-mes">${esc(mes)}</h2></header><ul class="ap-lista-sess">${ss.map(s => itemSessao(s)).join('')}</ul></section>`).join('')
      : vazio('Nenhuma sessão marcada', mestre() ? (ms.length ? 'Use o formulário acima.' : 'Crie uma campanha primeiro.') : 'Quando o mestre marcar, ela aparece aqui.'))
    + (passadas.length ? `<button class="ap-link" data-passadas>${st.passadas ? 'Esconder' : 'Ver'} sessões passadas (${passadas.length})</button>
        ${st.passadas ? `<ul class="ap-lista-sess">${passadas.map(s => itemSessao(s)).join('')}</ul>` : ''}` : '');
}

function telaAparelhos() {
  const sv = st.dados?.servidor;
  const chave = ls.get(CHAVE);
  const apk = sv ? sv.apk : true;
  let html = cabecalho('Aparelhos e app', 'Use o Omni no PC, no celular e no tablet — todos conectados ao servidor deste PC.');
  if (st.local) return html + telaLocal();
  if (sv) {
    const ends = enderecos(sv);
    const base = ends[0]?.url || location.origin;
    const conexao = chave ? `${base}/vtt/inicio.html#chave=${encodeURIComponent(chave)}` : '';
    html += `<section class="ap-bloco"><header><h2>Endereços deste servidor</h2></header>
        <p class="ap-mute">Abra num celular ou em outro PC${app ? '' : ' (no app Android: ⇄ Trocar de servidor)'}.</p>
        ${ends.map(l => linhaCopiar(l, '/vtt/inicio.html')).join('') || '<p class="ap-mute">Nenhum endereço de rede encontrado.</p>'}
        ${sv.tailscale ? '' : '<p class="ap-mute">Para entrar de <b>qualquer lugar</b> com endereço fixo, instale o <b>Tailscale</b> (grátis) no PC e no celular, com a mesma conta.</p>'}
        ${conexao ? `<details class="ap-det"><summary>Link de conexão do mestre (contém a chave — só para os seus aparelhos)</summary>
          ${linhaCopiar({ url: conexao, nota: 'abra no outro aparelho: ele vira mestre em todas as campanhas' })}
          <p class="ap-mute">Chave do servidor: <code class="ap-chave">${esc(chave)}</code></p></details>` : ''}
      </section>`;
  } else {
    html += `<section class="ap-bloco"><header><h2>É o mestre deste servidor?</h2></header>
        <p class="ap-mute">Cole a <b>chave do servidor</b> (ou abra o <b>link de conexão</b>) para criar e mestrar campanhas deste aparelho. Os dois aparecem em Aparelhos e app, no PC do servidor.</p>
        ${st.erro ? `<p class="ap-erro">${esc(st.erro)}</p>` : ''}
        <form class="ap-form" data-chave><input name="chave" placeholder="chave do servidor" autocomplete="off" autocapitalize="off" spellcheck="false" required><button class="primary">Entrar como mestre</button></form>
      </section>`;
  }
  html += `<div class="ap-grade-2">
      <section class="ap-bloco"><header><h2>💻 PC</h2></header>
        <p>${st.instalar ? 'Use <b>⤓ Instalar app</b> (no menu) para ter o Omni como programa, com ícone próprio.' : 'No Edge ou no Chrome: menu ⋯ › Aplicativos › <b>Instalar o Omni</b>. No PC do servidor, o atalho <b>Omni</b> da área de trabalho liga o servidor e abre o app.'}</p>
      </section>
      <section class="ap-bloco"><header><h2>📱 Android</h2></header>
        ${apk ? '<p><a class="botao primario" href="/app/omni.apk" download>⤓ Baixar omni.apk</a></p><p class="ap-mute">Abra o arquivo no celular e permita instalar. No app, informe o endereço deste servidor (o do Tailscale funciona de qualquer lugar).</p>'
          : '<p class="ap-mute">O app ainda não foi montado neste PC: rode <code>python tools/montar_apk.py</code>.</p>'}
        <p class="ap-mute">iPhone: abra o endereço no Safari › Compartilhar › Adicionar à Tela de Início.</p>
      </section>
    </div>`;
  return html;
}

function telaLocal() {
  return `<section class="ap-bloco"><header><h2>Modo local</h2></header>
    <p>Este endereço não tem o servidor da mesa (só os arquivos). A mesa funciona neste navegador, sem multiplayer, e o livro de regras funciona normalmente.</p>
    <p><a class="botao primario" href="./">Abrir a mesa</a> <a class="botao" href="#livro">Livro de regras</a></p>
    <p class="ap-mute">Para campanhas, agenda e jogar com amigos, rode <code>python servidor.py</code> (ou o atalho <b>Omni</b>).</p></section>`;
}

/** Endereços pelos quais outros aparelhos chegam a este servidor (o primeiro é o melhor). */
function enderecos(sv) {
  const lista = [], porta = sv.porta;
  const add = (url, nota, destaque) => { if (!lista.some(l => l.url === url)) lista.push({ url, nota, destaque }); };
  if (sv.publico) add(sv.publico, '🌐 internet (túnel) — muda a cada vez que o servidor abre', true);
  if (sv.tailscale) add(`http://${sv.tailscale.nome || sv.tailscale.ip}:${porta}`, '🔒 Tailscale — de qualquer lugar, nos seus aparelhos com Tailscale (fixo)', !sv.publico);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) add(location.origin, 'endereço que você está usando');
  for (const ip of sv.enderecos || []) if (!ip.startsWith('100.')) add(`http://${ip}:${porta}`, 'mesma rede (Wi-Fi/cabo)');
  return lista;
}
const linhaCopiar = (l, extra = '') => `<div class="invite ${l.destaque ? 'destaque' : ''}"><input readonly value="${esc(l.url + extra)}"><button data-copiar="${esc(l.url + extra)}">Copiar</button><small>${esc(l.nota)}</small></div>`;

// ---------- livro de regras ----------
async function indiceDoLivro() {
  if (livro.indice) return livro.indice;
  const md = await (await fetch('/docs/livro/README.md', { cache: 'no-cache' })).text();
  livro.caps.README = md;
  const caps = [];
  for (const l of md.split('\n')) {
    const m = /^\|\s*([^|]*?)\s*\|\s*\[([^\]]+)\]\(([\w-]+)\.md\)\s*\|\s*([^|]*)\|/.exec(l);
    if (m) caps.push({ id: m[3], num: m[1], titulo: m[2], resumo: m[4].trim() });
  }
  livro.indice = [{ id: 'README', num: '', titulo: 'Sumário e referência rápida', resumo: '' }, ...caps];
  return livro.indice;
}
async function capitulo(id) {
  if (!(id in livro.caps)) {
    const r = await fetch(`/docs/livro/${encodeURIComponent(id)}.md`, { cache: 'no-cache' });
    if (!r.ok) throw new Error('capítulo não encontrado');
    livro.caps[id] = await r.text();
  }
  return livro.caps[id];
}
const linkDoLivro = h => {
  const m = /^([\w-]+)\.md(?:#(.*))?$/.exec(h);
  if (m) return `#livro/${m[1]}${m[2] ? '/' + m[2] : ''}`;
  return /^https?:/.test(h) ? h : '';
};

async function telaLivro([cap = 'README', alvo = ''] = []) {
  document.title = 'Livro de regras — Omni';
  let indice;
  try { indice = await indiceDoLivro(); } catch { corpo.innerHTML = vazio('Livro indisponível', 'Não consegui ler docs/livro neste servidor.'); return; }
  if (!indice.some(c => c.id === cap)) cap = 'README';
  if (!corpo.querySelector('.livro')) {
    corpo.innerHTML = `<div class="livro">
      <aside class="livro-lado"><form class="livro-busca" data-busca-livro role="search"><input type="search" name="q" placeholder="Buscar no livro…" aria-label="Buscar no livro"></form><nav class="livro-sum" data-sum></nav></aside>
      <article class="livro-texto" data-texto></article></div>`;
  }
  const md = await capitulo(cap).catch(() => null);
  if (md == null) { corpo.querySelector('[data-texto]').innerHTML = vazio('Capítulo não encontrado', ''); return; }
  const { html, titulos } = markdown(md, { link: linkDoLivro });
  const i = indice.findIndex(c => c.id === cap), ant = indice[i - 1], prox = indice[i + 1];
  corpo.querySelector('[data-sum]').innerHTML = indice.map(c => `<a href="#livro/${c.id}" class="${c.id === cap ? 'atual' : ''}">${c.num ? `<small>${esc(c.num)}</small>` : ''}${esc(c.titulo)}</a>
    ${c.id === cap ? `<div class="livro-sub">${titulos.filter(t => t.nivel === 2 || t.nivel === 3).map(t => `<a href="#livro/${cap}/${t.id}" class="n${t.nivel}">${esc(t.texto)}</a>`).join('')}</div>` : ''}`).join('');
  const texto = corpo.querySelector('[data-texto]');
  texto.innerHTML = `${html}<nav class="livro-nav">${ant ? `<a href="#livro/${ant.id}">← ${esc(ant.titulo)}</a>` : '<span></span>'}${prox ? `<a href="#livro/${prox.id}">${esc(prox.titulo)} →</a>` : ''}</nav>`;
  texto.dataset.cap = cap;
  const atual = corpo.querySelector('.livro-sum > a.atual'); // celular: o sumário vira uma fila que rola de lado
  if (atual && getComputedStyle(atual.parentElement).flexDirection === 'row') atual.parentElement.scrollLeft = atual.offsetLeft - 16;
  const el = alvo && texto.querySelector(`#${CSS.escape(alvo)}`);
  if (el) { el.scrollIntoView({ block: 'start' }); el.classList.add('livro-alvo'); setTimeout(() => el.classList.remove('livro-alvo'), 1600); }
  else scrollTo(0, 0);
}

async function buscarNoLivro(q) {
  const termos = semAcento(q.toLowerCase()).split(/\s+/).filter(t => t.length > 1);
  const texto = corpo.querySelector('[data-texto]');
  if (!termos.length) return;
  texto.innerHTML = '<p class="hint">Buscando…</p>';
  const indice = await indiceDoLivro();
  if (!livro.secoes) {
    livro.secoes = [];
    for (const c of indice) {
      const md = await capitulo(c.id).catch(() => '');
      let atual = { cap: c, titulo: c.titulo, id: '', linhas: [] };
      const usados = new Map();
      for (const l of md.split('\n')) {
        const m = /^(#{1,6})\s+(.*)/.exec(l);
        if (m) {
          livro.secoes.push(atual);
          const t = m[2].replace(/[*_`]/g, ''), b = ancora(t), n = usados.get(b) || 0; usados.set(b, n + 1);
          atual = { cap: c, titulo: t, id: n ? `${b}-${n + 1}` : b, linhas: [] };
        } else atual.linhas.push(l);
      }
      livro.secoes.push(atual);
    }
    for (const s of livro.secoes) { s.texto = textoPuro(s.linhas.join('\n')); s.busca = semAcento(`${s.titulo} ${s.texto}`.toLowerCase()); }
  }
  const achados = livro.secoes.filter(s => termos.every(t => s.busca.includes(t)))
    .map(s => ({ s, peso: termos.reduce((p, t) => p + (semAcento(s.titulo.toLowerCase()).includes(t) ? 5 : 0) + s.busca.split(t).length - 1, 0) }))
    .sort((a, b) => b.peso - a.peso).slice(0, 40);
  const marcar = txt => {
    let h = esc(txt);
    for (const t of termos) h = h.replace(new RegExp(`(${[...t].map(c => `[${c}${{ a: 'áàâã', e: 'éê', i: 'í', o: 'óôõ', u: 'úü', c: 'ç' }[c] || ''}]`).join('')})`, 'gi'), '<mark>$1</mark>');
    return h;
  };
  const trecho = s => {
    const i = semAcento(s.texto.toLowerCase()).indexOf(termos[0]);
    const ini = Math.max(0, i - 80);
    return (ini ? '…' : '') + s.texto.slice(ini, ini + 220) + (s.texto.length > ini + 220 ? '…' : '');
  };
  texto.innerHTML = `<h1>Busca: “${esc(q)}”</h1><p class="hint">${achados.length ? `${achados.length} trecho${achados.length > 1 ? 's' : ''}` : 'Nada encontrado.'}</p>
    <ol class="livro-res">${achados.map(({ s }) => `<li><a href="#livro/${s.cap.id}${s.id ? '/' + s.id : ''}"><small>${esc(s.cap.titulo)}</small><b>${marcar(s.titulo)}</b><span>${marcar(trecho(s))}</span></a></li>`).join('')}</ol>`;
  delete texto.dataset.cap;
  scrollTo(0, 0);
}

// ---------- ações ----------
function baixarIcs(s) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const txt = v => String(v || '').replace(/[\\;,]/g, c => '\\' + c).replace(/\n/g, '\\n');
  const url = `${st.ping?.publico || location.origin}/vtt/?mesa=${encodeURIComponent(s.mesa)}`;
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Omni//Agenda//PT', 'BEGIN:VEVENT', `UID:${s.id}@omni`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(s.quando)}`, `DTEND:${z(s.quando + s.duracao * 60000)}`, `SUMMARY:${txt(s.titulo || 'Sessão de ' + titulo(s.mesa))}`,
    `DESCRIPTION:${txt(`${s.nota ? s.nota + '\n' : ''}Mesa: ${url}`)}`, `URL:${url}`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Sessão de Omni em 1 hora', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: `omni-${s.mesa}.ics` });
  document.body.append(a); a.click(); a.remove();
}

corpo.addEventListener('click', async e => {
  const b = e.target.closest('button, a');
  if (!b) return;
  const d = b.dataset;
  if (d.copiar) return copiar(d.copiar);
  if ('testes' in d) { st.testes = !st.testes; return render(); }
  if ('passadas' in d) { st.passadas = !st.passadas; return render(); }
  if (d.filtro !== undefined) { st.filtro = d.filtro; return render(); }
  if ('nome' in d) {
    const n = prompt('Como quer ser chamado? (é o nome que aparece na mesa)', meuNome());
    if (n?.trim()) { ls.set('omni-nome', n.trim().slice(0, 40)); render(); }
    return;
  }
  if ('focoNova' in d) setTimeout(() => document.querySelector('#f-nova input')?.focus(), 50);
  if (d.agendar) { e.preventDefault(); location.hash = `#agenda/${encodeURIComponent(d.agendar)}`; return; }
  if (d.ics) { const s = sessoes().find(x => x.id === d.ics); if (s) baixarIcs(s); return; }
  if (d.desagendar) {
    if (!confirm('Desmarcar esta sessão?')) return;
    const r = await api('/api/mesas', { chave: ls.get(CHAVE), acao: 'desagendar', id: d.desagendar });
    if (!r.ok) return aviso(r.dados.erro || 'Não deu para desmarcar.');
    return carregar();
  }
  if (d.arquivar) {
    if (!confirm(`Arquivar “${titulo(d.arquivar)}”?\n\nEla sai da lista; o arquivo vai para mesas/arquivadas/ no PC do servidor (dá para trazer de volta).`)) return;
    const r = await api('/api/mesas', { chave: ls.get(CHAVE), acao: 'arquivar', nome: d.arquivar });
    if (!r.ok) return aviso(r.dados.erro || 'Não foi possível arquivar.', 4000);
    carregar();
  }
});

corpo.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if ('nova' in f.dataset) {
    const r = await api('/api/mesas', { chave: ls.get(CHAVE), acao: 'criar', nome: f.nome.value });
    if (!r.ok) return aviso(r.dados.erro || 'Não foi possível criar.');
    if (!r.dados.nova && !confirm(`Já existe a campanha “${titulo(r.dados.nome)}”. Abrir?`)) return;
    location.href = linkMesa(r.dados.nome);
  } else if ('entrar' in f.dataset) {
    location.href = linkMesa(f.mesa.value.trim().toLowerCase());
  } else if ('chave' in f.dataset) {
    ls.set(CHAVE, f.chave.value.trim());
    st.erro = '';
    await carregar();
    if (!mestre()) { st.erro = 'Chave errada (ou o servidor trocou de chave).'; render(); }
    else location.hash = '#inicio';
  } else if ('agendarForm' in f.dataset) {
    const [a, m, dia] = f.dia.value.split('-').map(Number), [h, min] = f.hora.value.split(':').map(Number);
    const quando = new Date(a, m - 1, dia, h, min).getTime();
    if (quando < Date.now() - 3600000 && !confirm('Essa data já passou. Marcar mesmo assim?')) return;
    const r = await api('/api/mesas', { chave: ls.get(CHAVE), acao: 'agendar', nome: f.mesa.value, sessao: { quando, duracao: +f.duracao.value, titulo: f.titulo.value, nota: f.nota.value } });
    if (!r.ok) return aviso(r.dados.erro || 'Não foi possível marcar.');
    aviso('Sessão marcada.');
    f.titulo.value = ''; f.nota.value = '';
    carregar();
  } else if ('buscaLivro' in f.dataset) {
    buscarNoLivro(f.q.value);
  }
});

addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  st.instalar = e;
  const b = document.getElementById('btn-instalar');
  b.hidden = false;
  b.onclick = async () => { b.hidden = true; await st.instalar.prompt(); st.instalar = null; };
});

// ---------- dados ----------
async function carregar(forcar = true) {
  document.getElementById('servidor').textContent = location.host;
  if (app?.trocarServidor) {
    const b = document.getElementById('btn-trocar');
    b.hidden = false;
    b.onclick = () => app.trocarServidor();
  }
  const ping = await api('/api/ping').catch(() => null);
  if (!ping?.ok || !ping.dados.omni) { st.local = true; return render(forcar); }
  st.local = false;
  st.ping = ping.dados;
  const chave = ls.get(CHAVE) || '';
  const r = await api(`/api/inicio?${new URLSearchParams({ jogador: meuId(), chave })}`).catch(() => null);
  if (!r?.ok) { corpo.innerHTML = vazio('Sem resposta do servidor', 'Tente de novo em instantes.', '<button onclick="location.reload()">Tentar de novo</button>'); return; }
  st.dados = r.dados;
  if (r.dados.servidor?.chave) ls.set(CHAVE, r.dados.servidor.chave); // neste PC o servidor entrega a chave
  else if (chave && !r.dados.mestre) { ls.set(CHAVE, null); st.erro = 'A chave do servidor guardada aqui não vale mais.'; }
  render(forcar);
}

montarNav();
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
carregar();
setInterval(() => {
  if (document.visibilityState === 'visible' && !document.querySelector('input:focus, select:focus, textarea:focus') && rota().aba !== 'livro' && rota().aba !== 'aparelhos') carregar(false);
}, 15000);
