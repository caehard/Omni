// Barra de ações rápidas no mapa: os atalhos do personagem do token selecionado (ou, para o jogador, do próprio
// personagem). Teclas 1–9 disparam os atalhos. Os atalhos são escolhidos na aba Ações da ficha (☆).
import { state, local, getActor, ownsActor, isGM, safeUrl, scene } from '../core/store.js';
import { prepareDerived } from '../system/actor.js';
import { atalhosDoPersonagem } from '../system/acoes.js';
import { executarAcao } from './acoes.js';
import { getSelection, onViewChange } from './board.js';
import { esc } from './dom.js';

let el, openSheet, sig = '';

export function initQuickbar(container, { onOpenSheet }) {
  openSheet = onOpenSheet;
  el = document.createElement('div');
  el.className = 'quickbar';
  el.hidden = true;
  container.append(el);
  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    const a = atorAtivo();
    if (!b || !a) return;
    if (b.dataset.acao) executarAcao(a.id, b.dataset.acao);
    else if (b.dataset.ficha) openSheet(a.id, 'acoes');
  });
  el.addEventListener('pointerdown', e => e.stopPropagation()); // não seleciona/arrasta o mapa por baixo
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key) || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('.window:focus-within')) return;
    const a = atorAtivo();
    const x = a && atalhosDoPersonagem(a)[Number(e.key) - 1];
    if (x) { e.preventDefault(); executarAcao(a.id, x.id); }
  });
  onViewChange(render);
}

/** Personagem da barra: token selecionado (se é seu) ou, para o jogador, o primeiro personagem dele na cena. */
function atorAtivo() {
  const sel = getSelection();
  if (sel.length === 1) {
    const a = getActor(sel[0].atorId);
    if (a && ownsActor(a)) return a;
  }
  if (isGM()) return null;
  const meus = state.atores.filter(a => (a.donos || []).includes(local.jogadorId));
  return meus.find(a => scene().tokens.some(t => t.atorId === a.id)) || meus[0] || null;
}

// Rótulo curto do botão: o verbo (Atacar, Bloquear) quando só há uma arma nos atalhos;
// com duas ou mais, o nome da arma; poderes mostram o nome do poder.
function rotulo(x, todos) {
  const m = x.nome.match(/^(Atacar|Bloquear|Conjurar) · (.*)$/);
  if (!m) return x.nome;
  if (m[1] === 'Conjurar') return m[2];
  const mesmos = todos.filter(o => o.nome.startsWith(m[1] + ' · ')).length;
  return mesmos > 1 ? `${m[1]} · ${m[2]}` : m[1];
}

function render() {
  if (!el) return;
  const a = atorAtivo();
  const atalhos = a ? atalhosDoPersonagem(a) : [];
  const d = a ? prepareDerived(a) : null;
  const r = a?.system.recursos;
  const nova = a ? JSON.stringify([a.id, a.nome, a.imagem, a.token, atalhos.map(x => [x.id, x.nome]), r.vida, d.vidaMax, r.sanidade, d.sanidadeMax]) : '';
  if (nova === sig) return;
  sig = nova;
  el.hidden = !a;
  if (!a) return;
  const ret = safeUrl(a.token) || safeUrl(a.imagem);
  const pc = (v, m) => Math.max(0, Math.min(100, (Number(v) || 0) / Math.max(1, m) * 100));
  el.innerHTML = `<button class="qb-quem" data-ficha="1" title="Abrir as ações de ${esc(a.nome)}">
      ${ret ? `<img src="${esc(ret)}" alt="">` : `<span style="background:${esc(a.cor)}">${esc((a.nome || '?')[0])}</span>`}
      <span class="qb-nome">${esc(a.nome)}<i class="qb-vida" style="--p:${pc(r.vida, d.vidaMax)}%" title="Vida ${r.vida}/${d.vidaMax}"></i><i class="qb-san" style="--p:${pc(r.sanidade, d.sanidadeMax)}%" title="Sanidade ${r.sanidade}/${d.sanidadeMax}"></i></span></button>
    <div class="qb-acoes">${atalhos.map((x, i) => `<button data-acao="${esc(x.id)}" title="${esc(x.nome)}${x.resumo ? ' — ' + esc(x.resumo) : ''}${i < 9 ? ` (tecla ${i + 1})` : ''}" class="${x.destaque ? 'qb-destaque' : ''}">
      <span class="qb-ic">${x.icone}</span><span class="qb-tx">${esc(rotulo(x, atalhos))}</span>${i < 9 ? `<kbd>${i + 1}</kbd>` : ''}</button>`).join('')}
      <button data-ficha="1" title="Todas as ações (ficha)">⋯</button></div>`;
}
