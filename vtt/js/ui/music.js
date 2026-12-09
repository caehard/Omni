// Música da mesa: o mestre (ou quem ele deixar, state.djs) toca uma música ou uma playlist da biblioteca e todos
// ouvem a mesma coisa (state.musica; linha do tempo em system/musica.js). Arquivos tocam num <audio>; vídeos do
// YouTube no player oficial, num cartão visível no canto (as regras do YouTube não deixam esconder o player — quem
// fecha o cartão deixa de ouvir só neste aparelho). Volume e silenciar são de cada um.
import { state, subscribe, update, podeMusica, safeUrl, ownsItem } from '../core/store.js';
import { esc, toast } from './dom.js';
import { normalizarMusica, posicaoNaFila, ondeNaFila, inicioDaFaixa, embaralhar, faixaDoItem, duracoesDaFila } from '../system/musica.js';

const PREF = 'omni-musica-volume';
const audio = new Audio();
audio.preload = 'auto';
let botao, aviso, cartao, tocandoUrl = '', bloqueado = false;
const pref = { volume: 0.7, mudo: false, ytFechado: false };
try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch { /* sem armazenamento */ }
pref.ytFechado = false; // cada sessão começa ouvindo
const salvarPref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* idem */ } };
const durLocal = {}; // itemId -> duração medida neste aparelho
const ouvintes = new Set();
/** Avisa a biblioteca quando a faixa muda (para destacar a que toca). */
export const aoMudarMusica = fn => ouvintes.add(fn);

export function initMusic(btn) {
  botao = btn;
  botao.addEventListener('click', abrirControle);
  aviso = document.createElement('button');
  aviso.className = 'music-unlock';
  aviso.hidden = true;
  aviso.textContent = '🔈 Clique para ouvir a música da mesa';
  aviso.onclick = () => { bloqueado = false; aviso.hidden = true; yt.player?.playVideo?.(); sincronizar(true); };
  document.body.append(aviso);
  audio.addEventListener('loadedmetadata', () => { medir(atual()?.faixa, audio.duration); sincronizar(true); });
  subscribe(() => sincronizar());
  setInterval(() => sincronizar(), 1000);
  sincronizar();
}

/** Música atual: { m, w (onde na fila), faixa } ou null. */
function atual() {
  const m = normalizarMusica(state.musica);
  if (!m) return null;
  const w = ondeNaFila(m, posicaoNaFila(m), durLocal);
  return { m, w, faixa: m.fila[w.i] };
}

/** Guarda a duração medida; quem controla a música grava na fila e na biblioteca (todos passam a saber). */
function medir(faixa, dur) {
  if (!faixa || !(dur > 0) || !isFinite(dur) || durLocal[faixa.itemId]) return;
  durLocal[faixa.itemId] = Math.round(dur);
  if (!podeMusica() || Number(faixa.duracao) > 0) return;
  update(s => {
    const m = s.musica;
    for (const f of m?.fila || []) if (f.itemId === faixa.itemId && !(f.duracao > 0)) f.duracao = Math.round(dur);
    const it = (s.biblioteca || []).find(i => i.id === faixa.itemId);
    if (it && !(it.duracao > 0) && ownsItem(it)) it.duracao = Math.round(dur);
  }, { historico: false });
}

let ultimaChave = '';
function sincronizar(forcar = false) {
  const a = atual();
  const chave = a ? `${a.faixa.itemId}|${a.w.i}|${a.m.tocando}` : '';
  if (chave !== ultimaChave) { ultimaChave = chave; for (const fn of ouvintes) fn(a); }
  if (botao) {
    botao.hidden = !a;
    if (a) {
      const n = a.m.fila.length > 1 ? ` (${a.w.i + 1}/${a.m.fila.length})` : '';
      botao.textContent = (a.m.tocando && !a.w.fim ? (pref.mudo ? '🔇 ' : '♪ ') : '⏸ ') + a.faixa.nome + n;
      botao.title = 'Música da mesa — clique para volume e controles';
    }
  }
  if (!a || a.w.fim) { pararAudio(); pararYt(); return; }
  const vol = Math.max(0, Math.min(1, (a.m.volume ?? 1) * pref.volume));
  if (a.faixa.fonte === 'youtube') { pararAudio(); tocarYt(a, vol, forcar); }
  else { pararYt(); tocarAudio(a, vol, forcar); }
}

// ---------- arquivos ----------
function pararAudio() { if (tocandoUrl) { audio.pause(); audio.removeAttribute('src'); tocandoUrl = ''; } }
function tocarAudio(a, vol, forcar) {
  const url = safeUrl(a.faixa.url);
  if (!url) return;
  if (url !== tocandoUrl) { tocandoUrl = url; audio.src = url; forcar = true; }
  audio.loop = a.m.fila.length === 1 && a.m.repetir !== false && !(durLocal[a.faixa.itemId] || a.faixa.duracao);
  audio.volume = vol;
  audio.muted = pref.mudo;
  if (!a.m.tocando) { if (!audio.paused) audio.pause(); return; }
  let alvo = a.w.offset;
  if (audio.duration > 0 && isFinite(audio.duration) && a.m.fila.length === 1 && a.m.repetir !== false) alvo %= audio.duration;
  if (forcar || Math.abs(audio.currentTime - alvo) > 2.5) { try { audio.currentTime = alvo; } catch { /* metadados ainda não chegaram */ } }
  if (audio.paused && !bloqueado) audio.play().catch(() => { bloqueado = true; aviso.hidden = false; });
}

// ---------- YouTube (player oficial, visível) ----------
const yt = { pronto: null, player: null, video: '', erroDe: '' };
function carregarApiYt() {
  if (yt.pronto) return yt.pronto;
  yt.pronto = new Promise(res => {
    const antes = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { antes?.(); res(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { toast('Não consegui carregar o player do YouTube (sem internet?).', 5000); yt.pronto = null; };
    document.head.append(s);
  });
  return yt.pronto;
}

function montarCartao() {
  if (cartao) return;
  cartao = document.createElement('div');
  cartao.className = 'yt-cartao';
  cartao.innerHTML = `<header><span data-titulo>♪</span><button class="icon-btn" data-fechar title="Parar de ouvir neste aparelho (o player do YouTube não pode ficar escondido)">✕</button></header>
    <div class="yt-tela"><div id="yt-player"></div></div>
    <div class="yt-controles" data-controles></div>
    <div class="yt-fechado" data-fechado hidden><span>Música do YouTube desligada neste aparelho.</span><button data-reabrir>♪ Ouvir</button></div>`;
  (document.querySelector('.board-wrap') || document.body).append(cartao); // no canto do mapa, sem cobrir os painéis
  cartao.addEventListener('click', e => {
    if (e.target.closest('[data-fechar]')) { pref.ytFechado = true; yt.player?.pauseVideo?.(); sincronizar(); }
    if (e.target.closest('[data-reabrir]')) { pref.ytFechado = false; sincronizar(true); }
    const c = e.target.closest('[data-ctl]');
    if (c) controle(c.dataset.ctl);
  });
}

async function tocarYt(a, vol, forcar) {
  montarCartao();
  cartao.hidden = false;
  cartao.classList.toggle('fechado', pref.ytFechado);
  cartao.querySelector('[data-fechado]').hidden = !pref.ytFechado;
  cartao.querySelector('[data-titulo]').textContent = '♪ ' + a.faixa.nome + (a.m.fila.length > 1 ? ` · ${a.w.i + 1}/${a.m.fila.length}` : '');
  cartao.querySelector('[data-controles]').innerHTML = podeMusica()
    ? `<button data-ctl="anterior" title="Anterior">⏮</button><button data-ctl="pausa" title="${a.m.tocando ? 'Pausar' : 'Continuar'} para todos">${a.m.tocando ? '⏸' : '▶'}</button><button data-ctl="proxima" title="Próxima">⏭</button><button data-ctl="parar" title="Parar para todos">⏹</button>`
    : '';
  if (pref.ytFechado) { yt.player?.pauseVideo?.(); return; }
  const YT = await carregarApiYt();
  if (!YT) return;
  if (!yt.player) {
    yt.video = a.faixa.videoId;
    yt.player = await new Promise(res => {
      const p = new YT.Player('yt-player', {
        width: 240, height: 200, videoId: a.faixa.videoId,
        playerVars: { start: Math.floor(a.w.offset), playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: () => res(p),
          onStateChange: e => { if (e.data === YT.PlayerState.PLAYING) { aviso.hidden = true; bloqueado = false; medir(atual()?.faixa, p.getDuration?.()); } },
          onError: e => erroYt(e.data),
        },
      });
    });
    forcar = true;
  }
  const p = yt.player;
  if (yt.video !== a.faixa.videoId) {
    yt.video = a.faixa.videoId;
    yt.erroDe = '';
    a.m.tocando ? p.loadVideoById({ videoId: a.faixa.videoId, startSeconds: a.w.offset }) : p.cueVideoById({ videoId: a.faixa.videoId, startSeconds: a.w.offset });
    return;
  }
  p.setVolume?.(Math.round(vol * 100));
  pref.mudo ? p.mute?.() : p.unMute?.();
  const st = p.getPlayerState?.();
  if (!a.m.tocando) { if (st === YT.PlayerState.PLAYING || st === YT.PlayerState.BUFFERING) p.pauseVideo(); return; }
  const t = p.getCurrentTime?.() || 0;
  if (forcar || Math.abs(t - a.w.offset) > 3) p.seekTo(a.w.offset, true);
  if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) {
    p.playVideo();
    if (!yt.checar) yt.checar = setTimeout(() => { // o navegador pode bloquear o som até um clique
      yt.checar = null;
      const s2 = p.getPlayerState?.();
      if (atual()?.m.tocando && s2 !== YT.PlayerState.PLAYING && s2 !== YT.PlayerState.BUFFERING && !pref.ytFechado) { bloqueado = true; aviso.hidden = false; }
    }, 2500);
  }
}

function pararYt() {
  if (cartao) cartao.hidden = true;
  if (yt.player && yt.video) { yt.player.stopVideo?.(); yt.video = ''; }
}

function erroYt(codigo) {
  const a = atual();
  if (!a || yt.erroDe === a.faixa.itemId) return;
  yt.erroDe = a.faixa.itemId;
  toast(codigo === 101 || codigo === 150 ? `“${a.faixa.nome}”: o dono do vídeo não deixa tocar fora do YouTube.` : `“${a.faixa.nome}”: o YouTube não conseguiu tocar este vídeo.`, 5000);
  if (podeMusica() && a.m.fila.length > 1) pular(1);
}

// ---------- controles (mestre e quem ele deixou) ----------
/** Toca uma lista de itens da biblioteca para todos. opts: { nome, playlistId, aleatorio, inicio (índice) } */
export function tocarItens(itens, opts = {}) {
  let fila = itens.filter(Boolean).map(faixaDoItem).filter(f => f.fonte === 'youtube' ? f.videoId : safeUrl(f.url));
  if (!fila.length) return toast('Nada para tocar.');
  const inicio = Math.max(0, Math.min(fila.length - 1, opts.inicio || 0));
  fila = opts.aleatorio ? embaralhar(fila, inicio) : [...fila.slice(inicio), ...fila.slice(0, inicio)];
  update(s => {
    const ant = normalizarMusica(s.musica);
    s.musica = { fila, nome: opts.nome || (fila.length > 1 ? `${fila.length} músicas` : fila[0].nome), ...(opts.playlistId && { playlistId: opts.playlistId }),
      tocando: true, desde: Date.now(), pausadoEm: 0, volume: ant?.volume ?? 0.8, repetir: ant?.repetir ?? true, aleatorio: !!opts.aleatorio };
  });
}
export const tocarParaTodos = item => tocarItens([item]);

export function pausarMusica() {
  const m = normalizarMusica(state.musica);
  if (!m) return;
  update(s => { s.musica = m.tocando ? { ...m, tocando: false, pausadoEm: posicaoNaFila(m) } : { ...m, tocando: true, desde: Date.now() - (m.pausadoEm || 0) * 1000 }; });
}
export const pararMusica = () => update(s => { s.musica = null; });

/** Pula para a faixa i+delta (dá a volta se repetir estiver ligado). */
export function pular(delta) {
  const a = atual();
  if (!a) return;
  const n = a.m.fila.length;
  let i = a.w.i + delta;
  if (delta < 0 && a.w.offset > 4) i = a.w.i; // ⏮ no meio da faixa: volta ao começo dela
  if (i < 0 || i >= n) { if (a.m.repetir === false) return; i = (i + n) % n; }
  irPara(a.m, i);
}
function irPara(m, i) {
  const ini = inicioDaFaixa(m, i, durLocal);
  update(s => { s.musica = { ...m, desde: Date.now() - ini * 1000, pausadoEm: ini }; });
}
/** Toca a faixa i da fila atual. */
export function tocarFaixa(i) { const m = normalizarMusica(state.musica); if (m && m.fila[i]) irPara({ ...m, tocando: true }, i); }

export function alternarAleatorio() {
  const a = atual();
  if (!a) return;
  const fila = a.m.aleatorio ? a.m.fila : embaralhar(a.m.fila, a.w.i);
  const m = { ...a.m, fila, aleatorio: !a.m.aleatorio };
  const i = fila.indexOf(a.faixa);
  const ini = inicioDaFaixa(m, i, durLocal) + a.w.offset;
  update(s => { s.musica = { ...m, desde: Date.now() - ini * 1000, pausadoEm: ini }; });
}

function controle(c) {
  if (!podeMusica()) return;
  if (c === 'pausa') pausarMusica();
  if (c === 'parar') pararMusica();
  if (c === 'proxima') pular(1);
  if (c === 'anterior') pular(-1);
  if (c === 'aleatorio') alternarAleatorio();
}

/** Resumo para a biblioteca: { nome, faixa, i, n, tocando, offset, duracao } ou null. */
export function musicaAtual() {
  const a = atual();
  if (!a) return null;
  return { nome: a.m.nome, faixa: a.faixa, i: a.w.i, n: a.m.fila.length, tocando: a.m.tocando && !a.w.fim, fim: a.w.fim, offset: a.w.offset,
    duracao: duracoesDaFila(a.m, durLocal)[a.w.i], repetir: a.m.repetir !== false, aleatorio: !!a.m.aleatorio, fila: a.m.fila };
}

function abrirControle() {
  document.querySelector('.music-pop')?.remove();
  const a = musicaAtual();
  const dj = podeMusica();
  const pop = document.createElement('div');
  pop.className = 'music-pop';
  pop.innerHTML = `<b>♪ ${esc(a?.nome || 'Música')}</b>${a && a.n > 1 ? `<small>${a.i + 1}/${a.n}: ${esc(a.faixa.nome)}</small>` : ''}
    <label>Meu volume <input type="range" min="0" max="1" step="0.05" value="${pref.volume}" data-vol></label>
    <label class="tp-check"><input type="checkbox" data-mudo ${pref.mudo ? 'checked' : ''}> Silenciar para mim</label>
    ${dj ? `<div class="row">${a?.n > 1 ? '<button data-ctl="anterior" title="Anterior">⏮</button>' : ''}<button data-ctl="pausa">${a?.tocando ? '⏸ Pausar' : '▶ Continuar'}</button>${a?.n > 1 ? '<button data-ctl="proxima" title="Próxima">⏭</button>' : ''}<button data-ctl="parar">⏹ Parar</button></div>
    <label>Volume para todos <input type="range" min="0" max="1" step="0.05" value="${state.musica?.volume ?? 0.8}" data-volm></label>
    <label class="tp-check"><input type="checkbox" data-rep ${state.musica?.repetir !== false ? 'checked' : ''}> Repetir ${a?.n > 1 ? 'a lista' : ''}</label>
    ${a?.n > 1 ? `<label class="tp-check"><input type="checkbox" data-alea ${a.aleatorio ? 'checked' : ''}> Aleatório</label>` : ''}` : ''}`;
  const r = botao.getBoundingClientRect();
  pop.style.top = r.bottom + 6 + 'px'; pop.style.right = Math.max(8, innerWidth - r.right) + 'px';
  document.body.append(pop);
  const fechar = e => { if (!pop.contains(e.target) && e.target !== botao) { pop.remove(); removeEventListener('pointerdown', fechar); } };
  setTimeout(() => addEventListener('pointerdown', fechar));
  pop.addEventListener('input', e => {
    if (e.target.matches('[data-vol]')) { pref.volume = +e.target.value; salvarPref(); sincronizar(); }
    if (e.target.matches('[data-mudo]')) { pref.mudo = e.target.checked; salvarPref(); sincronizar(); }
    if (e.target.matches('[data-volm]')) update(s => { if (s.musica) s.musica.volume = +e.target.value; });
    if (e.target.matches('[data-rep]')) {
      const m = normalizarMusica(state.musica), p = posicaoNaFila(m), w = m && ondeNaFila(m, p, durLocal);
      // ao desligar a repetição no meio da 2ª volta, a posição volta para dentro da 1ª
      update(s => { if (s.musica && m) { const ini = inicioDaFaixa(m, w.i, durLocal) + w.offset; s.musica = { ...m, repetir: e.target.checked, desde: Date.now() - ini * 1000, pausadoEm: m.tocando ? 0 : ini }; } });
    }
    if (e.target.matches('[data-alea]')) alternarAleatorio();
  });
  pop.addEventListener('click', e => {
    const c = e.target.closest('[data-ctl]');
    if (c) { controle(c.dataset.ctl); pop.remove(); }
  });
}

/** Duração de um arquivo de áudio (para gravar no item ao enviar). */
export function medirArquivo(url) {
  return new Promise(res => {
    const a = new Audio();
    const fim = v => { a.removeAttribute('src'); res(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => fim(isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration) : null);
    a.onerror = () => fim(null);
    setTimeout(() => fim(null), 8000);
    a.src = url;
  });
}

