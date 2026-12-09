// Biblioteca (comum a todos): imagens, personagens, músicas e outros arquivos da mesa.
// Cada um põe o que quiser e mexe no que é seu; o mestre mexe em tudo e decide o que os jogadores veem
// (imagens geradas chegam ocultas). Personagens têm a aba "Criação de token".
import { state, local, update, subscribe, isGM, library, ownsItem, ownsActor, safeUrl, newId, scene, podeMusica } from '../core/store.js';
import { net, sendEvent, onEvent, mesaApi, quemPede } from '../core/net.js';
import { guardar, guardarImagem, miniatura, tipoDoArquivo, carregarImagem } from '../core/files.js';
import { makeWindow, esc, toast, closeWindow } from './dom.js';
import { montarTokenMaker } from './token-maker.js';
import { tocarParaTodos, pausarMusica, tocarItens, musicaAtual, aoMudarMusica, medirArquivo, tocarFaixa, pular, pararMusica } from './music.js';
import { formatarDuracao } from '../system/musica.js';
import { usarNoGerador } from './generator.js';
import { centerView } from './board.js';

const SECOES = [
  { id: 'imagem', nome: 'Imagens', vazio: 'Mapas, cenários, handouts. Envie arquivos ou gere no Gerador de imagens.' },
  { id: 'personagem', nome: 'Personagens', vazio: 'Ilustrações de personagens e NPCs. Daqui saem os retratos e tokens.' },
  { id: 'musica', nome: 'Músicas', vazio: 'Trilhas e ambientes: envie MP3/OGG/WAV ou procure na aba YouTube. O mestre (e quem ele deixar) toca para todos.' },
  { id: 'outro', nome: 'Outros', vazio: 'PDFs e outros acessórios da mesa.' },
];
const ui = { sec: 'imagem', sub: 'galeria', busca: '', aberta: null };
// sub-abas por seção (YouTube só para quem controla a música)
const SUBS = {
  personagem: () => [['galeria', 'Galeria'], ['token', 'Criação de token']],
  musica: () => [['galeria', 'Músicas'], ['playlists', 'Playlists'], ...(podeMusica() ? [['youtube', 'YouTube']] : [])],
};
const yt = { q: '', carregando: false, resultados: null, erro: '', api: false };
let el, corpo, tokenBox, tokenMaker, chave = '';
const previa = new Audio();
let previaId = null;

export function initLibrary(container) {
  el = container;
  el.innerHTML = `<div class="lib">
    <div class="lib-top"><input type="search" placeholder="Buscar na biblioteca…" data-busca aria-label="Buscar"><button data-add title="Enviar arquivos (ou arraste para cá)">＋ Adicionar</button></div>
    <div class="lib-secoes" role="tablist" data-secoes></div>
    <div class="lib-sub" data-sub hidden></div>
    <div data-corpo class="lib-corpo"></div>
    <div data-token class="lib-token" hidden></div>
  </div>`;
  corpo = el.querySelector('[data-corpo]');
  tokenBox = el.querySelector('[data-token]');
  tokenMaker = montarTokenMaker(tokenBox);
  el.querySelector('[data-busca]').addEventListener('input', e => { ui.busca = e.target.value; render(true); });
  el.addEventListener('click', onClick);
  el.querySelector('[data-add]').addEventListener('click', escolherArquivos);
  el.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('soltar'); } });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('soltar'); });
  el.addEventListener('drop', e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove('soltar'); enviar([...e.dataTransfer.files]); });
  previa.addEventListener('ended', () => { previaId = null; render(true); });
  el.addEventListener('change', onChange);
  el.addEventListener('submit', onSubmit);
  aoMudarMusica(() => render());
  subscribe(() => { render(); if (isGM()) gerarMiniaturas(); });
  onEvent(d => { if (d?.tipo === 'mostrar') mostrar(d); });
  render(true);
}

/** Vai para uma seção (usado pelo gerador e pela janela do item). */
export function irPara(sec, sub = 'galeria') { ui.sec = sec; ui.sub = sub; render(true); }

const filtrar = itens => {
  const b = ui.busca.trim().toLowerCase();
  return b ? itens.filter(i => (i.nome || '').toLowerCase().includes(b) || (i.descricao || '').toLowerCase().includes(b)) : itens;
};

function render(forcar = false) {
  if (!el) return;
  const itens = library();
  const ma = musicaAtual();
  const k = JSON.stringify([ui, isGM(), podeMusica(), ma && [ma.faixa.itemId, ma.i, ma.tocando, ma.n, ma.repetir, ma.aleatorio], previaId, yt, state.playlists, state.djs,
    ui.sec === 'musica' && state.jogadores, itens.map(i => [i.id, i.nome, i.mini, i.token, i.oculto, i.tipo, i.duracao])]);
  if (!forcar && k === chave) return;
  chave = k;
  el.querySelector('[data-secoes]').innerHTML = SECOES.map(s => {
    const n = itens.filter(i => i.tipo === s.id).length;
    return `<button data-sec="${s.id}" aria-selected="${ui.sec === s.id}" role="tab">${s.nome}${n ? ` <small>${n}</small>` : ''}</button>`;
  }).join('');
  const sub = el.querySelector('[data-sub]'), subs = SUBS[ui.sec]?.() || [];
  if (subs.length && !subs.some(([id]) => id === ui.sub)) ui.sub = 'galeria';
  sub.hidden = !subs.length;
  sub.innerHTML = subs.map(([id, nome]) => `<button data-subaba="${id}" aria-pressed="${ui.sub === id}">${nome}</button>`).join('');
  const token = ui.sec === 'personagem' && ui.sub === 'token';
  tokenBox.hidden = !token; corpo.hidden = token;
  if (token) { tokenMaker.atualizar(); return; }

  const sec = SECOES.find(s => s.id === ui.sec);
  const lista = filtrar(itens.filter(i => i.tipo === ui.sec)).slice().reverse(); // mais novos primeiro
  if (ui.sec === 'musica') { corpo.innerHTML = renderMusica(lista, sec); return; }
  if (!lista.length) { corpo.innerHTML = `<p class="hint lib-vazio">${ui.busca ? 'Nada encontrado.' : esc(sec.vazio)}</p>`; return; }
  if (ui.sec === 'outro') {
    corpo.innerHTML = `<ul class="lib-linhas">${lista.map(i => `<li><span>${/pdf/.test(i.mime || '') ? '📄' : '📦'}</span>
      <button class="link" data-item="${esc(i.id)}">${esc(i.nome)}</button>${i.oculto ? ' <i title="Só o mestre vê">🔒</i>' : ''}
      ${safeUrl(i.url) ? `<a href="${esc(safeUrl(i.url))}" target="_blank" rel="noopener">Abrir ↗</a>` : ''}</li>`).join('')}</ul>`;
    return;
  }
  corpo.innerHTML = `<div class="lib-grade">${lista.map(i => `<button class="lib-card" data-item="${esc(i.id)}" title="${esc(i.nome)}">
      <img src="${esc(safeUrl(i.mini) || safeUrl(i.url))}" alt="" loading="lazy">
      <span>${esc(i.nome)}</span>
      ${i.oculto ? '<i class="lib-selo" title="Só o mestre vê">🔒</i>' : ''}${i.token ? `<img class="lib-tok" src="${esc(safeUrl(i.token))}" alt="token" title="Tem token">` : ''}
      ${i.origem?.gerado ? '<i class="lib-selo gerado" title="Gerada no Gerador de imagens">✨</i>' : ''}</button>`).join('')}</div>`;
}

// ---------- músicas, playlists e YouTube ----------
const icoFonte = i => i.fonte === 'youtube' ? '<i class="lib-yt" title="YouTube">▶</i>' : '';
const dur = i => Number(i?.duracao) > 0 ? `<small class="lib-dur">${formatarDuracao(i.duracao)}</small>` : '';

function renderTocando() {
  const a = musicaAtual();
  if (!a) return '';
  const dj = podeMusica();
  return `<div class="lib-tocando ${a.tocando ? '' : 'pausada'}">
    <div><small>${a.fim ? 'Terminou' : a.tocando ? '♪ Tocando para todos' : '⏸ Pausada'}${a.n > 1 ? ` · ${esc(a.nome)} · ${a.i + 1}/${a.n}` : ''}</small><b>${esc(a.faixa.nome)}</b></div>
    ${dj ? `<div class="lib-ctl">${a.n > 1 ? '<button data-mus="anterior" title="Anterior">⏮</button>' : ''}<button data-mus="pausa" title="${a.tocando ? 'Pausar' : 'Continuar'}">${a.tocando ? '⏸' : '▶'}</button>${a.n > 1 ? '<button data-mus="proxima" title="Próxima">⏭</button>' : ''}<button data-mus="parar" title="Parar">⏹</button></div>` : ''}
  </div>`;
}

const somaDur = ids => ids.map(id => library().find(i => i.id === id)).reduce((t, i) => t + (Number(i?.duracao) || 0), 0);

function renderMusica(lista, sec) {
  const dj = podeMusica(), ma = musicaAtual(), pls = state.playlists || [];
  const tocandoId = ma?.faixa.itemId;
  if (ui.sub === 'youtube' && dj) return renderTocando() + renderYoutube();
  if (ui.sub === 'playlists') {
    return renderTocando() + `${dj ? `<form class="lib-nova-pl" data-nova-pl><input name="nome" maxlength="60" placeholder="nome da nova playlist (ex.: Combate)" required><button>＋ Criar</button></form>` : ''}
      ${pls.length ? pls.map(pl => {
        const itens = pl.itens.map(id => library().find(i => i.id === id)).filter(Boolean), aberta = ui.aberta === pl.id;
        const total = somaDur(pl.itens);
        return `<section class="lib-pl ${ma && state.musica?.playlistId === pl.id ? 'tocando' : ''}">
          <header>${dj ? `<input class="lib-pl-nome" data-pl-nome="${esc(pl.id)}" value="${esc(pl.nome)}" maxlength="60" aria-label="Nome da playlist">` : `<b>${esc(pl.nome)}</b>`}
            <small>${itens.length} música${itens.length === 1 ? '' : 's'}${total ? ' · ' + formatarDuracao(total) : ''}</small>
            <button class="icon-btn" data-pl-abrir="${esc(pl.id)}" title="${aberta ? 'Fechar' : 'Ver as músicas'}">${aberta ? '▴' : '▾'}</button></header>
          ${dj ? `<div class="lib-pl-acoes"><button class="primary" data-pl-tocar="${esc(pl.id)}" ${itens.length ? '' : 'disabled'}>▶ Tocar para todos</button><button data-pl-alea="${esc(pl.id)}" ${itens.length > 1 ? '' : 'disabled'} title="Ordem aleatória">🔀</button><button class="danger" data-pl-apagar="${esc(pl.id)}" title="Apagar a playlist (as músicas ficam na biblioteca)">Apagar</button></div>` : ''}
          ${aberta ? `<ol class="lib-linhas lib-pl-itens">${itens.map((i, k) => `<li class="${tocandoId === i.id ? 'tocando' : ''}">${icoFonte(i)}
              ${dj ? `<button class="link" data-pl-de="${esc(pl.id)}" data-k="${k}" title="Tocar a playlist a partir desta">${esc(i.nome)}</button>` : `<span>${esc(i.nome)}</span>`}${dur(i)}
              ${dj ? `<span class="lib-ordem"><button class="icon-btn" data-pl-mover="${esc(pl.id)}" data-k="${k}" data-d="-1" ${k ? '' : 'disabled'} title="Subir">↑</button><button class="icon-btn" data-pl-mover="${esc(pl.id)}" data-k="${k}" data-d="1" ${k < itens.length - 1 ? '' : 'disabled'} title="Descer">↓</button><button class="icon-btn" data-pl-tirar="${esc(pl.id)}" data-k="${k}" title="Tirar da playlist">✕</button></span>` : ''}</li>`).join('')
            || '<li class="hint">Vazia. Em Músicas, use “＋ playlist” em cada música.</li>'}</ol>` : ''}
        </section>`;
      }).join('') : `<p class="hint lib-vazio">Nenhuma playlist ainda.${dj ? ' Crie uma acima e adicione músicas pela aba Músicas.' : ''}</p>`}
      ${isGM() ? renderDjs() : ''}`;
  }
  if (!lista.length) return renderTocando() + `<p class="hint lib-vazio">${ui.busca ? 'Nada encontrado.' : esc(sec.vazio)}</p>`;
  const opcoesPl = pls.map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('');
  return renderTocando() + `${dj && lista.length > 1 ? `<div class="lib-mus-topo"><button data-mus="todas">▶ Tocar todas</button><button data-mus="todas-alea">🔀 Aleatório</button></div>` : ''}
    <ul class="lib-linhas">${lista.map(i => {
      const todos = tocandoId === i.id, yti = i.fonte === 'youtube';
      return `<li class="${todos ? 'tocando' : ''}">${yti ? `<img class="lib-mus-mini" src="${esc(safeUrl(i.mini))}" alt="" loading="lazy">` : `<button class="icon-btn" data-previa="${esc(i.id)}" title="Ouvir só aqui">${previaId === i.id ? '⏸' : '▶'}</button>`}
        <button class="link" data-item="${esc(i.id)}">${esc(i.nome)}</button>${icoFonte(i)}${dur(i)}${i.oculto ? ' <i title="Só o mestre vê">🔒</i>' : ''}
        ${dj ? `<select class="lib-add-pl" data-add-pl="${esc(i.id)}" title="Pôr numa playlist"><option value="">＋ playlist</option>${opcoesPl}<option value="+nova">nova playlist…</option></select>
          <button data-todos="${esc(i.id)}">${todos ? (ma.tocando ? '⏸' : '▶') : '♪ Tocar'}</button>` : todos ? '<small>♪ tocando</small>' : ''}</li>`;
    }).join('')}</ul>`;
}

function renderDjs() {
  const jogs = Object.entries(state.jogadores || {}).filter(([id]) => id !== local.jogadorId);
  return `<section class="lib-djs"><h4>Quem controla a música</h4>
    <p class="hint">Além de você (mestre), estes jogadores podem tocar, pausar, montar playlists e buscar no YouTube.</p>
    ${jogs.length ? jogs.map(([id, j]) => `<label class="tp-check"><input type="checkbox" data-dj="${esc(id)}" ${(state.djs || []).includes(id) ? 'checked' : ''}> ${esc(j?.nome || 'Jogador')}</label>`).join('') : '<p class="hint">Nenhum jogador entrou nesta mesa ainda.</p>'}
  </section>`;
}

function renderYoutube() {
  if (!net.online) return '<p class="hint lib-vazio">A busca no YouTube precisa do servidor da mesa (rode <code>python servidor.py</code>).</p>';
  const r = yt.resultados;
  return `<form class="lib-yt-busca" data-yt-busca><input type="search" name="q" value="${esc(yt.q)}" placeholder="Procurar no YouTube ou colar um link…" aria-label="Procurar no YouTube" required><button class="primary" ${yt.carregando ? 'disabled' : ''}>${yt.carregando ? '…' : 'Buscar'}</button></form>
    ${yt.erro ? `<p class="ini-erro">⚠ ${esc(yt.erro)}</p>` : ''}
    ${r ? (r.length ? `<ul class="lib-linhas lib-yt-res">${r.map(v => {
      const ja = library().find(i => i.fonte === 'youtube' && i.videoId === v.videoId);
      return `<li><img class="lib-mus-mini" src="${esc(v.mini)}" alt="" loading="lazy"><span class="lib-yt-txt"><b>${esc(v.titulo)}</b><small>${esc(v.canal)}${v.duracao ? ' · ' + formatarDuracao(v.duracao) : ''}</small></span>
        <span class="lib-yt-acoes">${ja ? '<small>✓ na biblioteca</small>' : `<button data-yt-add="${esc(v.videoId)}" title="Guardar na biblioteca">＋</button>`}<button data-yt-tocar="${esc(v.videoId)}" title="Guardar e tocar para todos">♪ Tocar</button></span></li>`;
    }).join('')}</ul>` : '<p class="hint">Nada encontrado.</p>') : `<p class="hint">Busque trilhas e ambientes (ex.: <i>tavern ambience</i>, <i>epic battle music</i>). As músicas tocam pelo player oficial do YouTube em cada aparelho (nada é baixado); o player aparece no canto da mesa.</p>`}
    ${isGM() ? `<details class="lib-yt-chave"><summary>Busca ${yt.api ? 'pela API oficial ✓' : 'sem chave'} · configurar</summary>
      <p class="hint">Sem chave, o servidor lê a página de resultados do YouTube (funciona, mas pode quebrar se o YouTube mudar). Com uma chave grátis da <b>YouTube Data API v3</b> (Google Cloud › APIs › Credenciais) a busca fica estável (~100 buscas por dia). Só o mestre no PC do servidor (ou com a chave do servidor) pode trocar.</p>
      <form class="ini-form" data-yt-chave><input name="k" placeholder="chave da API (vazio = sem chave)" autocomplete="off" spellcheck="false"><button>Salvar</button></form></details>` : ''}`;
}

async function buscarYoutube(q) {
  yt.q = q; yt.carregando = true; yt.erro = ''; render(true);
  const link = /^(https?:\/\/)?([\w-]+\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(q);
  try {
    const p = new URLSearchParams({ ...Object.fromEntries(Object.entries(quemPede()).filter(([, v]) => v)), [link ? 'link' : 'q']: q });
    const r = await fetch(mesaApi('/youtube?' + p));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || r.status);
    yt.resultados = link ? [j.video] : j.resultados;
    if (!link) yt.api = !!j.api;
  } catch (e) { yt.erro = e.message; yt.resultados = yt.resultados || null; }
  yt.carregando = false; render(true);
}

function itemDoYoutube(videoId) {
  const v = (yt.resultados || []).find(x => x.videoId === videoId);
  if (!v) return null;
  return adicionar({ tipo: 'musica', fonte: 'youtube', videoId: v.videoId, nome: v.titulo.slice(0, 80), canal: v.canal, duracao: v.duracao || undefined, mini: v.mini, url: `https://www.youtube.com/watch?v=${v.videoId}` });
}

function mexerPlaylist(id, fn) { update(s => { const pl = (s.playlists || []).find(p => p.id === id); if (pl) fn(pl, s); }); }
function novaPlaylist(nome, primeiro) {
  const pl = { id: newId(), nome: (nome || 'Playlist').slice(0, 60), itens: primeiro ? [primeiro] : [], de: local.jogadorId };
  update(s => { (s.playlists ||= []).push(pl); });
  return pl;
}
const itensDaPlaylist = id => ((state.playlists || []).find(p => p.id === id)?.itens || []).map(x => library().find(i => i.id === x)).filter(Boolean);

function onChange(e) {
  const t = e.target;
  if (t.dataset.addPl !== undefined && t.value) {
    const item = t.dataset.addPl;
    if (t.value === '+nova') { const nome = prompt('Nome da nova playlist:', 'Nova playlist'); if (nome) { novaPlaylist(nome, item); toast(`Playlist “${nome}” criada.`); } }
    else mexerPlaylist(t.value, pl => { if (!pl.itens.includes(item)) pl.itens.push(item); toast(`Adicionada a “${pl.nome}”.`); });
    t.value = '';
  } else if (t.dataset.plNome !== undefined) mexerPlaylist(t.dataset.plNome, pl => { pl.nome = t.value.trim().slice(0, 60) || pl.nome; });
  else if (t.dataset.dj !== undefined) update(s => { const d = new Set(s.djs || []); t.checked ? d.add(t.dataset.dj) : d.delete(t.dataset.dj); s.djs = [...d]; });
}

async function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  if (f.matches('[data-yt-busca]')) buscarYoutube(f.q.value.trim());
  if (f.matches('[data-nova-pl]')) { const pl = novaPlaylist(f.nome.value.trim()); ui.aberta = pl.id; f.reset(); }
  if (f.matches('[data-yt-chave]')) {
    const chave = quemPede().chave || localStorage.getItem('omni-chave-servidor') || '';
    const r = await fetch(mesaApi('/youtube'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chave_api: f.k.value, chave }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.erro || 'Não deu para salvar.', 5000);
    yt.api = j.api; toast(j.api ? 'Chave salva: a busca usa a API oficial.' : 'Sem chave: a busca lê a página do YouTube.'); render(true);
  }
}

function onClickMusica(b) {
  const d = b.dataset;
  if (d.mus) {
    if (d.mus === 'pausa') pausarMusica();
    if (d.mus === 'parar') pararMusica();
    if (d.mus === 'proxima') pular(1);
    if (d.mus === 'anterior') pular(-1);
    if (d.mus === 'todas' || d.mus === 'todas-alea') tocarItens(filtrar(library().filter(i => i.tipo === 'musica')), { nome: 'Todas as músicas', aleatorio: d.mus === 'todas-alea' });
  } else if (d.plAbrir) ui.aberta = ui.aberta === d.plAbrir ? null : d.plAbrir;
  else if (d.plTocar || d.plAlea) { const id = d.plTocar || d.plAlea, pl = state.playlists.find(p => p.id === id); tocarItens(itensDaPlaylist(id), { nome: pl?.nome, playlistId: id, aleatorio: !!d.plAlea }); }
  else if (d.plDe) { const pl = state.playlists.find(p => p.id === d.plDe); const its = itensDaPlaylist(d.plDe);
    if (state.musica?.playlistId === d.plDe && !musicaAtual()?.aleatorio) tocarFaixa(+d.k); else tocarItens(its, { nome: pl?.nome, playlistId: d.plDe, inicio: +d.k }); }
  else if (d.plMover) mexerPlaylist(d.plMover, pl => { const k = +d.k, j = k + +d.d; if (j >= 0 && j < pl.itens.length) [pl.itens[k], pl.itens[j]] = [pl.itens[j], pl.itens[k]]; });
  else if (d.plTirar) mexerPlaylist(d.plTirar, pl => pl.itens.splice(+d.k, 1));
  else if (d.plApagar) { const pl = state.playlists.find(p => p.id === d.plApagar); if (pl && confirm(`Apagar a playlist “${pl.nome}”? (as músicas ficam na biblioteca)`)) update(s => { s.playlists = s.playlists.filter(p => p.id !== pl.id); }); }
  else if (d.ytAdd) { if (itemDoYoutube(d.ytAdd)) toast('Guardada em Músicas.'); }
  else if (d.ytTocar) { const it = itemDoYoutube(d.ytTocar); if (it) { tocarParaTodos(it); revelar(it); } }
  else return false;
  render(true);
  return true;
}

function onClick(e) {
  const b = e.target.closest('button');
  if (!b || (b.type === 'submit' && b.form)) return; // botões de formulário: onSubmit
  if (onClickMusica(b)) return;
  if (b.dataset.sec) { ui.sec = b.dataset.sec; ui.sub = 'galeria'; render(true); }
  else if (b.dataset.subaba) { ui.sub = b.dataset.subaba; render(true); }
  else if (b.dataset.item) abrirItem(b.dataset.item);
  else if (b.dataset.previa) {
    const it = library().find(i => i.id === b.dataset.previa);
    if (previaId === it?.id) { previa.pause(); previaId = null; }
    else if (it) { previa.src = safeUrl(it.url); previa.play().catch(() => toast('O navegador não deixou tocar.')); previaId = it.id; }
    render(true);
  } else if (b.dataset.todos) {
    const it = library().find(i => i.id === b.dataset.todos);
    if (musicaAtual()?.faixa.itemId === it?.id) pausarMusica();
    else if (it) { tocarParaTodos(it); revelar(it); }
  }
}

// ---------- enviar arquivos ----------
function escolherArquivos() {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = true;
  i.accept = 'image/png,image/jpeg,image/webp,image/gif,audio/*,application/pdf';
  i.onchange = () => enviar([...i.files]);
  i.click();
}

async function enviar(arquivos) {
  for (const f of arquivos) {
    let tipo = tipoDoArquivo(f.type);
    if (tipo === 'imagem' && ui.sec === 'personagem') tipo = 'personagem';
    if (tipo === 'outro' && f.type !== 'application/pdf') { toast(`${f.name}: tipo não aceito (imagens, áudio ou PDF).`); continue; }
    toast(`Enviando ${f.name}…`, 1500);
    try {
      const { url, mini } = /^image\//.test(f.type) ? await guardarImagem(f) : { url: await guardar(f), mini: '' };
      const duracao = tipo === 'musica' ? await medirArquivo(safeUrl(url)) : null; // a fila da música precisa da duração
      adicionar({ tipo, nome: f.name.replace(/\.\w+$/, '').slice(0, 80), url, mini, mime: f.type, ...(duracao && { duracao }) });
      if (ui.sec !== tipo) ui.sec = tipo;
    } catch (err) { toast(`${f.name}: ${err.message}`, 4000); }
  }
  render(true);
}

/** Põe um item na biblioteca (se a mesma imagem ainda não estiver lá). Devolve o item. */
export function adicionar(dados) {
  const existente = library().find(i => i.url === dados.url && i.tipo === dados.tipo);
  if (existente) return existente;
  const item = { id: newId(), descricao: '', ...dados, de: local.jogadorId, criado: Date.now() };
  update(s => { (s.biblioteca ||= []).push(item); });
  return item;
}

/** Mestre: miniaturas das imagens que o gerador pôs na biblioteca (o servidor não sabe redimensionar). */
const tentadas = new Set();
let fazendoMini = false;
async function gerarMiniaturas() {
  if (fazendoMini || !net.online) return;
  const it = library().find(i => (i.tipo === 'imagem' || i.tipo === 'personagem') && !i.mini && safeUrl(i.url).startsWith('/api/') && !tentadas.has(i.id));
  if (!it) return;
  fazendoMini = true; tentadas.add(it.id);
  try {
    const mini = await guardar(await miniatura(it.url));
    update(s => { const x = s.biblioteca.find(i => i.id === it.id); if (x) x.mini = mini; }, { historico: false });
  } catch { /* fica sem miniatura */ }
  fazendoMini = false;
  gerarMiniaturas();
}

const revelar = it => { if (it.oculto && isGM()) update(s => { const x = s.biblioteca.find(i => i.id === it.id); if (x) x.oculto = false; }); };

// ---------- janela do item ----------
export function abrirItem(id) {
  const it = library().find(i => i.id === id);
  if (!it) return;
  const w = makeWindow('item-' + id, it.nome || 'Item', { width: it.tipo === 'musica' || it.tipo === 'outro' ? 420 : 620, className: 'lib-win' });
  const meu = ownsItem(it), gm = isGM(), url = safeUrl(it.url), img = it.tipo === 'imagem' || it.tipo === 'personagem';
  const fichas = state.atores.filter(ownsActor);
  const o = it.origem || {};
  w.body.innerHTML = `<div class="lib-item">
    ${img ? `<div class="lib-item-img"><img src="${esc(url)}" alt="">${it.token ? `<img class="lib-item-tok" src="${esc(safeUrl(it.token))}" alt="token" title="Token">` : ''}</div>` : ''}
    ${it.tipo === 'musica' && it.fonte === 'youtube' ? `<div class="lib-item-yt"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId || '')}" title="${esc(it.nome)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>
      <p class="hint">${esc(it.canal || '')}${it.duracao ? ' · ' + formatarDuracao(it.duracao) : ''} · <a href="${esc(url)}" target="_blank" rel="noopener">abrir no YouTube ↗</a></p>` : ''}
    ${it.tipo === 'musica' && it.fonte !== 'youtube' ? `<audio controls src="${esc(url)}" preload="metadata"></audio>` : ''}
    ${it.tipo === 'outro' && url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">Abrir o arquivo ↗</a></p>` : ''}
    <form class="roll-form lib-item-campos">
      <label class="full">Nome <input name="nome" maxlength="80" value="${esc(it.nome)}" ${meu ? '' : 'readonly'}></label>
      ${it.tipo === 'personagem' ? `<label class="full">Aparência <small class="muted">(o gerador usa ao citar @${esc(it.nome)})</small>
        <textarea name="descricao" rows="2" maxlength="600" ${meu ? '' : 'readonly'} placeholder="ex.: elfa de cabelo prateado, capa verde, arco longo">${esc(it.descricao || '')}</textarea></label>` : ''}
    </form>
    ${o.gerado ? `<p class="hint">✨ Gerada · ${esc({ cenario: 'Cenário', personagem: 'Personagem', cena: 'Cenário e personagem' }[o.modo] || '')}${o.texto ? ` · “${esc(o.texto)}”` : ''} · semente ${esc(o.semente)}</p>` : ''}
    <p class="hint">${it.de === local.jogadorId ? 'Posto por você' : `Posto por ${esc(state.jogadores?.[it.de]?.nome || 'mestre')}`}${gm ? (it.oculto ? ' · <b>só o mestre vê</b>' : ' · visível para todos') : ''}</p>
    <div class="lib-acoes">
      ${img && gm ? '<button data-a="mostrar" title="Abre a imagem na tela de todos (e deixa visível na biblioteca)">📜 Mostrar a todos</button>' : ''}
      ${img && gm ? '<button data-a="mapa">🗺 Usar como mapa da cena</button>' : ''}
      ${img && fichas.length ? `<span class="lib-ficha"><select data-ficha>${fichas.map(a => `<option value="${esc(a.id)}">${esc(a.nome)}</option>`).join('')}</select><button data-a="retrato">Usar como retrato${it.token ? ' e token' : ''}</button></span>` : ''}
      ${img ? '<button data-a="token">◉ Criar token</button>' : ''}
      ${img && gm ? `<button data-a="ref" title="Abre o Gerador com esta imagem como referência">✨ ${it.tipo === 'personagem' ? 'Pôr numa cena' : 'Usar como cenário'}</button>` : ''}
      ${o.gerado && gm ? '<button data-a="parecido">↻ Gerar parecido</button>' : ''}
      ${it.tipo === 'musica' && podeMusica() ? '<button data-a="tocar">♪ Tocar para todos</button>' : ''}
      ${gm ? `<label class="tp-check"><input type="checkbox" data-visivel ${it.oculto ? '' : 'checked'}> Visível para todos</label>` : ''}
      ${url && it.fonte !== 'youtube' ? `<a class="btn-link" href="${esc(url)}" download="${esc((it.nome || 'arquivo').replace(/[\\/:*?"<>|]/g, '_'))}">⬇ Baixar</a>` : ''}
      ${meu ? '<button data-a="apagar" class="danger">Apagar</button>' : ''}
    </div></div>`;
  const muda = (campo, valor) => update(s => { const x = s.biblioteca.find(i => i.id === id); if (x) x[campo] = valor; });
  w.body.querySelector('form').addEventListener('change', e => {
    if (!meu) return;
    const v = e.target.value.trim().slice(0, e.target.name === 'nome' ? 80 : 600);
    if (e.target.name === 'nome') { muda('nome', v || it.nome); w.setTitle(v || it.nome); }
    if (e.target.name === 'descricao') muda('descricao', v);
  });
  w.body.querySelector('[data-visivel]')?.addEventListener('change', e => muda('oculto', !e.target.checked));
  w.body.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    const atual = library().find(i => i.id === id) || it;
    if (a === 'mostrar') { revelar(atual); sendEvent({ tipo: 'mostrar', url: atual.url, nome: atual.nome, por: net.online ? net.nome : 'Mestre' }); }
    if (a === 'mapa') usarComoMapa(atual);
    if (a === 'retrato') {
      const fid = w.body.querySelector('[data-ficha]').value;
      update(s => { const f = s.atores.find(x => x.id === fid); if (f) { f.imagem = atual.url; if (atual.token) f.token = atual.token; } });
      toast('Retrato aplicado à ficha.');
    }
    if (a === 'token') { irPara('personagem', 'token'); selecionarAba('biblioteca'); tokenMaker.setFonte(atual); w.close(); }
    if (a === 'ref') { usarNoGerador(atual.tipo === 'personagem' ? { ref: atual } : { cenario: atual }); w.close(); }
    if (a === 'parecido') { usarNoGerador({ refazer: atual }); w.close(); }
    if (a === 'tocar') { tocarParaTodos(atual); revelar(atual); }
    if (a === 'apagar') {
      if (!confirm(`Apagar “${atual.nome}” da biblioteca?`)) return;
      update(s => { s.biblioteca = s.biblioteca.filter(i => i.id !== id); for (const pl of s.playlists || []) pl.itens = pl.itens.filter(x => x !== id); });
      w.close();
    }
  });
}

/** Clica na aba do painel esquerdo. */
export const selecionarAba = id => document.querySelector(`[data-panel="${id}"]`)?.click();

export async function usarComoMapa(it) {
  try {
    const img = await carregarImagem(safeUrl(it.url));
    const sc = scene(), q = sc.tamanhoQuadrado;
    update(() => { sc.fundo = it.url; sc.colunas = Math.max(8, Math.round(img.naturalWidth / q)); sc.linhas = Math.max(8, Math.round(img.naturalHeight / q)); });
    centerView();
    toast(`Mapa de “${sc.nome}”: ${it.nome}. Ajuste a grade em ⚙ Cena.`);
  } catch (e) { toast(e.message); }
}

/** Abre na tela de todos (evento passageiro "mostrar"). */
function mostrar(d) {
  const url = safeUrl(d.url);
  if (!url) return;
  closeWindow('mostrar');
  const w = makeWindow('mostrar', `📜 ${d.nome || 'Imagem'}`, { width: Math.min(900, innerWidth - 40), className: 'lib-win mostrar-win' });
  w.body.innerHTML = `<img class="mostrar-img" src="${esc(url)}" alt="${esc(d.nome || '')}">${d.por ? `<p class="hint">Mostrada por ${esc(d.por)}</p>` : ''}`;
}
