// Ficha de personagem do VTT, pensada para tela (computador e celular), não para folha:
// cabeçalho fixo com retrato, recursos em barras e estatísticas em chips; abas Ações · Atributos · Equipamento ·
// Habilidades · Poderes · Dados e notas. A ficha imprimível continua em docs/ficha/ficha.html.
import { CONFIG } from '../system/config.js';
import { prepareDerived, aptidaoLabel, nomeAbsorcao } from '../system/actor.js';
import { applyDamage, heal, loseSanity, rest } from '../system/combat.js';
import { listarAcoes, atalhosDoPersonagem, atalhosPadrao, acharAcao } from '../system/acoes.js';
import { rollFormula } from '../system/dice.js';
import { state, update, getActor, subscribe, ownsActor, sheetAccess, safeUrl } from '../core/store.js';
import { makeWindow, esc, getPath, setPath, toast, closeWindow, pickFile } from './dom.js';
import { openRollDialog } from './roll-dialog.js';
import { postSystem } from './chat.js';
import { executarAcao } from './acoes.js';
import { guardarImagem } from '../core/files.js';
import { adicionar as addToLibrary } from './library.js';

const sheets = new Map(); // actorId -> { w, tab, sig, unsub }
const ABAS = [['acoes', 'Ações'], ['atributos', 'Atributos'], ['equipamento', 'Equipamento'], ['habilidades', 'Habilidades'], ['poderes', 'Poderes'], ['bio', 'Dados e notas']];
const num = v => Number(v) || 0;

export function openSheet(actorId, tab) {
  const actor = getActor(actorId);
  if (!actor) return;
  if (sheetAccess(actor) === 'nenhum') { toast('O mestre não liberou esta ficha para você.'); return; }
  if (sheets.has(actorId)) {
    makeWindow('sheet-' + actorId, '');
    if (tab) { sheets.get(actorId).tab = tab; render(actorId); }
    return;
  }
  const w = makeWindow('sheet-' + actorId, actor.nome, {
    width: 900, className: 'sheet-window',
    onClose: () => { sheets.get(actorId)?.unsub(); sheets.delete(actorId); },
  });
  const ctx = { w, tab: tab || (sheetAccess(actor) === 'editar' ? 'acoes' : 'atributos'), sig: '' };
  ctx.unsub = subscribe(() => refresh(actorId));
  sheets.set(actorId, ctx);
  w.body.addEventListener('change', e => onChange(actorId, e));
  w.body.addEventListener('click', e => onClick(actorId, e));
  render(actorId);
}

function structureSig(a) {
  const s = a.system;
  return JSON.stringify([s.aptidoes.map(x => x.id), s.virtudes.length, s.falhas.length, s.habilidades.length, s.poderes.map(p => [p.nome, p.nivel, p.passivo, p.falha]),
    s.inventario.length, s.armas.map(w => [w.nome, w.atributo, w.aptIndex, w.impacto, w.brutal, w.letal, w.bloqueio, w.dano]), (s.armaduras || []).length,
    Object.keys(s.condicoes).sort(), Object.keys(s.absorcao), Object.keys(s.absorcaoFixa || {}), a.tipo, a.imagem, a.token, s.recursos.portasDaMorte, s.recursos.morto, sheetAccess(a),
    s.atalhos, s.determinacao, s.dominios]);
}

/** Ficha de outro jogador liberada só para ver: tudo desabilitado, menos as abas. */
function applyReadonly(ctx, actor) {
  const ro = sheetAccess(actor) !== 'editar';
  ctx.w.el.classList.toggle('somente-leitura', ro);
  if (!ro) return;
  ctx.w.setTitle(`${actor.nome} (só leitura)`);
  ctx.w.body.querySelectorAll('input, select, textarea, button:not([data-tab])').forEach(el => { el.disabled = true; });
}

function refresh(actorId) {
  const ctx = sheets.get(actorId), actor = getActor(actorId);
  if (!ctx) return;
  if (!actor || sheetAccess(actor) === 'nenhum') { closeWindow('sheet-' + actorId); return; }
  if (structureSig(actor) !== ctx.sig) { render(actorId); return; }
  // atualização leve: valores calculados, barras e campos não focados
  const d = prepareDerived(actor);
  ctx.w.setTitle(actor.nome + (sheetAccess(actor) === 'editar' ? '' : ' (só leitura)'));
  ctx.w.body.querySelectorAll('[data-calc]').forEach(el => { el.textContent = calcValue(d, el.dataset.calc, actor); });
  ctx.w.body.querySelectorAll('[data-bar]').forEach(el => { el.style.width = pct(actor, d, el.dataset.bar) + '%'; });
  ctx.w.body.querySelectorAll('[data-path]').forEach(el => {
    if (el === document.activeElement) return;
    const v = getPath(actor, el.dataset.path);
    if (el.type === 'checkbox') el.checked = !!v; else if (el.value !== String(v ?? '')) el.value = v ?? '';
  });
  renderWarnings(ctx.w.body, d);
}

function calcValue(d, key, a) {
  if (key.startsWith('dado.')) return 'd' + d.dados[key.slice(5)];
  if (key.startsWith('pool.')) { const k = key.slice(5); return `${num(a.system.atributos[k]) + 1}d${d.dados[CONFIG.sistema.atributos[k].dominio]}`; }
  if (key === 'nivelTxt') return `Nível ${d.nivel} · ${d.categoriaNome}`;
  if (key === 'slotsTxt') return `${d.slotsUsados}/${d.slotsMax}`;
  return d[key] ?? '';
}

const BARRAS = { vida: ['vida', 'vidaMax'], sanidade: ['sanidade', 'sanidadeMax'] };
function pct(a, d, k) {
  if (k === 'slots') return Math.min(100, (d.slotsUsados / Math.max(1, d.slotsMax)) * 100);
  const [cur, max] = BARRAS[k];
  return Math.max(0, Math.min(100, (num(a.system.recursos[cur]) / Math.max(1, d[max])) * 100));
}

function render(actorId) {
  const ctx = sheets.get(actorId), actor = getActor(actorId);
  const scroll = ctx.w.body.querySelector('.ficha-pagina')?.scrollTop || 0;
  ctx.sig = structureSig(actor);
  const d = prepareDerived(actor);
  ctx.w.setTitle(actor.nome);
  const pagina = { acoes: pageAcoes, atributos: pageAtributos, equipamento: pageEquipamento, habilidades: pageHabilidades, poderes: pagePoderes, bio: pageBio }[ctx.tab] || pageAcoes;
  ctx.w.body.innerHTML = `${cabecalho(actor, d)}
    <nav class="ficha-abas" role="tablist">${ABAS.map(([id, n]) => `<button role="tab" data-tab="${id}" aria-selected="${ctx.tab === id}">${n}</button>`).join('')}</nav>
    <div class="warnings"></div>
    <div class="ficha-pagina">${pagina(actor, d)}</div>`;
  ctx.w.body.querySelector('.ficha-pagina').scrollTop = scroll;
  renderWarnings(ctx.w.body, d);
  applyReadonly(ctx, actor);
}

function renderWarnings(body, d) {
  const el = body.querySelector('.warnings');
  el.innerHTML = d.avisos.map(a => `<div>⚠ ${esc(a)}</div>`).join('');
}

// ---------- peças ----------
const inp = (path, val, { type = 'text', cls = '', min, max, ph = '', title = '' } = {}) =>
  `<input class="${cls}" data-path="${path}" ${type === 'number' ? 'data-num inputmode="numeric"' : ''} type="${type}" value="${esc(val ?? '')}" ${min != null ? `min="${min}"` : ''} ${max != null ? `max="${max}"` : ''} placeholder="${esc(ph)}" title="${esc(title)}" aria-label="${esc(title || ph || path)}">`;
const calc = (key, d, a) => `<output data-calc="${key}">${esc(calcValue(d, key, a))}</output>`;
/** Número com − e + (bom no toque). */
const step = (path, val, { min, max, title = '' } = {}) =>
  `<span class="stp"><button type="button" class="stp-b" data-step="-1" data-for="${path}" ${min != null ? `data-min="${min}"` : ''} aria-label="Diminuir ${esc(title)}">−</button>${inp(path, val, { type: 'number', min, max, title, cls: 'stp-v' })}<button type="button" class="stp-b" data-step="1" data-for="${path}" ${max != null ? `data-max="${max}"` : ''} aria-label="Aumentar ${esc(title)}">+</button></span>`;
const iniciais = nome => (nome || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();

function cabecalho(a, d) {
  const s = a.system, r = s.recursos;
  const retrato = safeUrl(a.token) || safeUrl(a.imagem);
  const recurso = (rotulo, path, val, max, extra = '') => `<div class="rc"><span class="rc-l">${rotulo}</span><span class="rc-v">${step(path, val, { min: 0, title: rotulo })}${max != null ? `<span class="rc-max">/ ${max}</span>` : ''}</span>${extra}</div>`;
  const barra = (k, rotulo, cur, maxKey, half) => `<div class="rb rb-${k}">
      <div class="rb-top"><span class="rc-l">${rotulo}</span><span class="rc-v">${step(`system.recursos.${cur}`, r[cur], { min: 0, title: rotulo })}<span class="rc-max">/ ${calc(maxKey, d, a)}</span></span></div>
      <div class="rb-trilho"><i data-bar="${k}" style="width:${pct(a, d, k)}%"></i><span class="rb-metade" title="50%: ${d[half]}" style="left:${(d[half] / Math.max(1, d[maxKey])) * 100}%"></span></div></div>`;
  const conds = Object.entries(s.condicoes).map(([id, lvl]) => {
    const c = CONFIG.condicaoById[id];
    return `<span class="chip chip-cond" title="${esc(c?.descricao || '')}">${c?.icone || ''} ${esc(c?.nome || id)}${c?.maxNivel ? ` ${lvl}` : ''}<button class="chip-x" data-act="del-cond" data-id="${esc(id)}" aria-label="Tirar ${esc(c?.nome || id)}">✕</button></span>`;
  }).join('');
  const condOptions = CONFIG.condicoes.condicoes.filter(c => !(c.id in s.condicoes)).map(c => `<option value="${c.id}">${c.icone || ''} ${c.nome}</option>`).join('');
  return `<header class="ficha-topo">
    <button class="ft-retrato" data-act="imagem" title="Trocar o retrato">${retrato ? `<img src="${esc(retrato)}" alt="">` : `<span style="background:${esc(a.cor)}">${esc(iniciais(a.nome))}</span>`}</button>
    <div class="ft-id">
      ${inp('nome', a.nome, { cls: 'ft-nome', title: 'Nome' })}
      <div class="ft-sub">${calc('nivelTxt', d, a)} · ${a.tipo === 'npc' ? 'NPC' : 'Personagem'}</div>
    </div>
    <div class="ft-botoes">
      <button data-act="rolar" class="primary" title="Rolagem livre">🎲 Rolar</button>
      <button data-act="dano" title="Dano, cura e sanidade">❤ Dano/Cura</button>
      <button data-act="descanso" title="Recuperação rápida, curta ou prolongada">☾ Descanso</button>
    </div>
  </header>
  <section class="ft-recursos">
    ${barra('vida', 'Vida', 'vida', 'vidaMax', 'metadeVida')}
    ${barra('sanidade', 'Sanidade', 'sanidade', 'sanidadeMax', 'metadeSanidade')}
    <div class="rc"><span class="rc-l">Pontos de Tempo</span><span class="rc-v rc-num">${calc('pontosTempoMax', d, a)}<small>+${calc('pontosCriticosMax', d, a)} crít.</small></span></div>
    ${recurso('Cansaço', 'system.recursos.cansaco', r.cansaco, '6')}
    ${recurso('Heroicos', 'system.recursos.heroicos', r.heroicos, calc('heroicosMax', d, a))}
    ${recurso('Conjuração', 'system.recursos.conjuracao', r.conjuracao, calc('conjuracaoMax', d, a))}
    ${recurso('Especiais', 'system.recursos.pontosEspeciais', r.pontosEspeciais, calc('pontosEspeciaisMax', d, a))}
  </section>
  <section class="ft-chips">
    <span class="chip" title="ND para acertar este personagem (7 − Fortitude)">Evasão <b>${calc('evasao', d, a)}</b></span>
    <span class="chip" title="Reduz todo dano exceto mental">Res. Geral <b>${calc('resistenciaGeral', d, a)}</b></span>
    <span class="chip" title="Reduz dano e efeitos mentais">Res. Mental <b>${calc('resistenciaMental', d, a)}</b></span>
    <span class="chip" title="1º movimento da rodada Longe, os demais Distante">Movimento <b>Longe</b>${d.movimentoPT ? ` <small>+${d.movimentoPT} PT</small>` : ''}</span>
    ${d.imobilidade ? `<span class="chip" title="Desvantagem na esquiva e +1 PT no movimento por nível">Imobilidade <b>${d.imobilidade}</b></span>` : ''}
    ${conds}
    <select class="chip chip-add" data-new="cond" aria-label="Pôr condição"><option value="">＋ condição</option>${condOptions}</select>
  </section>
  ${r.portasDaMorte ? `<section class="ft-morte">${r.morto ? '☠️ <b>Morto</b>' : `💀 <b>Nas portas da morte</b>
      <label>Grau ${step('system.recursos.grauMorte', r.grauMorte, { min: 0, title: 'Grau de morte' })}</label>
      <label>Sucessos ${step('system.recursos.sucessosMorte', r.sucessosMorte, { min: 0, title: 'Sucessos de morte' })}</label>
      <button class="primary" data-acao="morte">Rolagem de morte</button>`}</section>` : ''}`;
}

// ---------- abas ----------
function pageAcoes(a) {
  const atalhos = atalhosDoPersonagem(a);
  const fixados = new Set(atalhos.map(x => x.id));
  const card = x => `<div class="ac ${x.destaque ? 'ac-destaque' : ''}">
      <button class="ac-btn" data-acao="${esc(x.id)}" title="${esc(x.ref || '')}"><span class="ac-ic">${x.icone}</span><span class="ac-tx"><b>${esc(x.nome)}</b><small>${esc(x.resumo || '')}</small></span></button>
      <button class="ac-pin" data-pin="${esc(x.id)}" aria-pressed="${fixados.has(x.id)}" title="${fixados.has(x.id) ? 'Tirar da barra de atalhos' : 'Fixar na barra de atalhos do mapa'}">${fixados.has(x.id) ? '★' : '☆'}</button></div>`;
  return `<section class="ac-grupo ac-atalhos"><h3>Atalhos <small>na barra do mapa · teclas 1–9 com o token selecionado</small></h3>
      <div class="ac-chips">${atalhos.map((x, i) => `<span class="chip"><button class="link" data-acao="${esc(x.id)}">${i < 9 ? `<kbd>${i + 1}</kbd> ` : ''}${x.icone} ${esc(x.nome)}</button>
        <button class="chip-x" data-mover="${esc(x.id)}" title="Passar para a frente">↑</button><button class="chip-x" data-pin="${esc(x.id)}" aria-label="Tirar">✕</button></span>`).join('') || '<span class="hint">Nenhum atalho. Use ☆ nas ações abaixo ou “☆ Atalho” no diálogo de rolagem.</span>'}
      ${Array.isArray(a.system.atalhos) ? '<button class="link" data-act="atalhos-padrao">restaurar os atalhos sugeridos</button>' : ''}</div></section>
    ${listarAcoes(a).filter(g => g.acoes.length).map(g => `<section class="ac-grupo"><h3>${esc(g.nome)}</h3><div class="ac-lista">${g.acoes.map(card).join('')}</div></section>`).join('')}
    <p class="hint">Ataques usam a Evasão do alvo marcado (botão direito no token) como ND e a distância no mapa; em combate, cada ação cobra os Pontos de Tempo. Condições (Distraído, Restringido, Cego, Deitado…) entram sozinhas na rolagem.</p>`;
}

function pageAtributos(a, d) {
  const s = a.system, A = CONFIG.sistema.atributos;
  const doms = CONFIG.sistema.dominios.map(dom => `<section class="card dom-card">
      <header><h3>${dom.nome}</h3><span class="dado">${calc('dado.' + dom.id, d, a)}</span>${step(`system.dominios.${dom.id}`, s.dominios[dom.id], { min: -1, max: 6, title: dom.nome })}</header>
      ${dom.atributos.map(k => `<div class="attr-row"><button class="link" data-acao="attr:${k}" title="Rolar ${A[k].nome}">${A[k].nome}</button>
        <span class="pool">${calc('pool.' + k, d, a)}</span>${step(`system.atributos.${k}`, s.atributos[k], { min: 0, max: 9, title: A[k].nome })}</div>`).join('')}
      ${dom.id === 'mental' ? `<label class="mini-campo">Determinação <select data-path="system.determinacao"><option value="raciocinio" ${s.determinacao !== 'instinto' ? 'selected' : ''}>Raciocínio</option><option value="instinto" ${s.determinacao === 'instinto' ? 'selected' : ''}>Instinto</option></select></label>` : ''}
    </section>`).join('');

  const aptOptions = CONFIG.aptidoes.aptidoes.map(ap => `<option value="${ap.id}">${ap.nome}</option>`).join('');
  const apts = s.aptidoes.map((ap, i) => `<div class="lin">
      <button class="link lin-nome" data-acao="apt:${i}" title="Rolar com esta aptidão">${esc(CONFIG.aptidaoById[ap.id]?.nome || ap.id)}</button>
      ${CONFIG.aptidaoById[ap.id]?.especializavel || ap.nativo ? inp(`system.aptidoes.${i}.especializacao`, ap.especializacao, { ph: 'especialização', cls: 'lin-esp' }) : '<span class="lin-esp"></span>'}
      ${step(`system.aptidoes.${i}.nivel`, ap.nivel, { min: 0, max: 5, title: 'Nível' })}
      ${ap.nativo ? '<span class="tag">nativo</span>' : `<button class="icon-btn" data-act="del" data-list="aptidoes" data-i="${i}" title="Remover">✕</button>`}</div>`).join('');

  const listVF = (key, titulo, icon) => `<div class="vf-col"><h4>${titulo}</h4>${s[key].map((v, i) => `
      <div class="lin">${inp(`system.${key}.${i}.nome`, v.nome, { ph: titulo.slice(0, -1), cls: 'lin-grow' })}
      <label class="tp-check" title="Usada neste arco">${icon}<input type="checkbox" data-path="system.${key}.${i}.usada" ${v.usada ? 'checked' : ''}></label>
      <button class="icon-btn" data-act="del" data-list="${key}" data-i="${i}" title="Remover">✕</button></div>`).join('')}
      ${s[key].length < 3 ? `<button class="add" data-act="add" data-list="${key}">＋ ${titulo.slice(0, -1).toLowerCase()}</button>` : ''}</div>`;

  // D40: Fixa = substitui a Resistência se for maior · Mod. = soma (pode ser negativo)
  const absFixa = s.absorcaoFixa || {};
  const absKeys = [...new Set(['geral', 'fisico', 'elemental', ...Object.keys(s.absorcao), ...Object.keys(absFixa)])];
  const absTypes = Object.values(CONFIG.tipoDano).filter(t => !absKeys.includes(t.id));
  const absRows = `<div class="lin abs-cab"><span class="lin-grow"></span><span title="Valor fixo: substitui a Resistência se for maior">Fixa</span><span title="Modificador: soma depois">Mod. ±</span><span class="icon-btn"></span></div>` + absKeys.map(k => {
    const nome = nomeAbsorcao(k);
    const base = ['geral', 'fisico', 'elemental'].includes(k);
    return `<div class="lin"><span class="lin-grow">${nome}</span>${step(`system.absorcaoFixa.${k}`, absFixa[k] ?? 0, { min: 0, title: `Absorção ${nome} (valor fixo)` })}${step(`system.absorcao.${k}`, s.absorcao[k] ?? 0, { title: `Absorção ${nome} (modificador)` })}${base ? '<span class="icon-btn"></span>' : `<button class="icon-btn" data-act="del-abs" data-id="${k}">✕</button>`}</div>`;
  }).join('');

  return `<div class="dom-grid">${doms}</div>
    <div class="cards-2">
      <section class="card"><h3>Aptidões</h3>${apts}
        <div class="add-row"><select data-new="apt">${aptOptions}</select><button data-act="add-apt">＋ aptidão</button></div>
        <label class="mini-campo">Língua nativa ${inp('system.dados.idiomaNativo', s.dados.idiomaNativo, { ph: 'ex.: Português' })}</label></section>
      <div class="col">
        <section class="card vf">${listVF('virtudes', 'Virtudes', '⇧')}${listVF('falhas', 'Falhas', '⇩')}</section>
        <section class="card"><h3>Absorção <small>Res. Geral ${calc('resistenciaGeral', d, a)} · Mental ${calc('resistenciaMental', d, a)}</small></h3>
          <p class="hint">Fixa: substitui a Resistência se for maior (armaduras são sempre fixas) · Mod.: soma depois.</p>${absRows}
          <div class="add-row"><select data-new="abs">${absTypes.map(t => `<option value="${t.id}">${t.nome}</option>`).join('')}</select><button data-act="add-abs">＋ absorção</button></div></section>
      </div>
    </div>`;
}

function pageEquipamento(a, d) {
  const s = a.system;
  const tipos = sel => Object.values(CONFIG.tipoDano).map(t => `<option value="${t.id}" ${sel === t.id ? 'selected' : ''}>${t.nome}</option>`).join('');
  const attrOpts = sel => Object.entries(CONFIG.sistema.atributos).map(([k, v]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${v.nome}</option>`).join('');
  const aptOpts = sel => `<option value="">—</option>` + s.aptidoes.map((ap, i) => `<option value="${i}" ${String(sel) === String(i) ? 'selected' : ''}>${esc(aptidaoLabel(ap))}</option>`).join('');
  const campo = (rot, html, title = '') => `<label title="${esc(title)}">${rot}${html}</label>`;
  const armas = s.armas.map((w, i) => {
    const ap = w.aptIndex !== '' && w.aptIndex != null ? s.aptidoes[w.aptIndex] : null;
    const linha = [`${CONFIG.sistema.atributos[w.atributo]?.nome || w.atributo}${ap ? ' + ' + aptidaoLabel(ap) : ''}`, `Impacto ${num(w.impacto)}`,
      num(w.brutal) && `Brutal ${w.brutal}`, num(w.letal) && `Letal ${w.letal}`, num(w.bloqueio) && `Bloqueio ${w.bloqueio}`, CONFIG.tipoDano[w.dano]?.nome, w.palavrasChave].filter(Boolean).join(' · ');
    return `<article class="card item">
      <header>${inp(`system.armas.${i}.nome`, w.nome, { ph: 'Arma', cls: 'item-nome' })}
        <button class="primary" data-acao="ataque:${i}" title="Atacar">⚔ Atacar</button><button data-acao="bloqueio:${i}" title="Bloquear">🛡</button>
        <button class="icon-btn" data-act="del" data-list="armas" data-i="${i}" title="Remover">✕</button></header>
      <p class="item-resumo">${esc(linha)}</p>
      <details><summary>Editar</summary><div class="item-campos">
        ${campo('Atributo', `<select data-path="system.armas.${i}.atributo">${attrOpts(w.atributo)}</select>`)}
        ${campo('Aptidão', `<select data-path="system.armas.${i}.aptIndex" data-num>${aptOpts(w.aptIndex)}</select>`)}
        ${campo('Apt. exigida', step(`system.armas.${i}.aptExigida`, w.aptExigida, { min: 0, max: 5, title: 'Aptidão exigida' }))}
        ${campo('Impacto', step(`system.armas.${i}.impacto`, w.impacto, { min: 0, title: 'Impacto' }))}
        ${campo('Brutal', step(`system.armas.${i}.brutal`, w.brutal, { min: 0, title: 'Brutal' }))}
        ${campo('Letal', step(`system.armas.${i}.letal`, w.letal, { min: 0, title: 'Letal' }))}
        ${campo('Bloqueio', step(`system.armas.${i}.bloqueio`, w.bloqueio, { min: 0, title: 'Bloqueio' }))}
        ${campo('Manuseio', step(`system.armas.${i}.manuseio`, w.manuseio, { min: 0, title: 'Manuseio' }))}
        ${campo('PT extra', step(`system.armas.${i}.tempoExtra`, w.tempoExtra, { min: 0, title: 'Pontos de tempo extras' }))}
        ${campo('Dano', `<select data-path="system.armas.${i}.dano">${tipos(w.dano)}</select>`)}
        ${campo('Palavras-chave', inp(`system.armas.${i}.palavrasChave`, w.palavrasChave, { ph: 'ex.: Distância(L)' }), 'ex.: Distância(L), Arma de fogo(3), Disparo(1)')}
      </div></details></article>`;
  }).join('');
  const catalogo = CONFIG.equipamentos.armas.filter(x => !x.incompleto).map(x => `<option value="${x.id}">${x.nome} (${x.raridade})</option>`).join('');
  const absTxt = ab => Object.entries(ab || {}).map(([k, v]) => `${CONFIG.tipoDano[k]?.nome || k} ${v}`).join(', ');
  const pesoOpts = sel => Object.entries(CONFIG.sistema.pesoArmadura).map(([k, v]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${v.nome}</option>`).join('');
  const armads = (s.armaduras || []).map((ar, i) => `<article class="card item ${ar.equipada ? '' : 'item-guardado'}">
      <header><label class="tp-check" title="Equipada">${'<input type="checkbox" data-path="system.armaduras.' + i + '.equipada" ' + (ar.equipada ? 'checked' : '') + '>'} vestida</label>
        ${inp(`system.armaduras.${i}.nome`, ar.nome, { ph: 'Armadura', cls: 'item-nome' })}
        <button class="icon-btn" data-act="del" data-list="armaduras" data-i="${i}" title="Remover">✕</button></header>
      <div class="item-campos">
        ${campo('Peso', `<select data-path="system.armaduras.${i}.peso">${pesoOpts(ar.peso)}</select>`)}
        ${campo('Imobilidade', step(`system.armaduras.${i}.imobilidade`, ar.imobilidade, { min: 0, title: 'Imobilidade' }))}
        <label class="item-largo" title="Valor fixo por tipo: substitui a Resistência Geral naquele tipo se for maior">Absorção<input data-armor-abs="${i}" value="${esc(absTxt(ar.absorcao))}" placeholder="ex.: Cortante 7, Perfurante 7"></label>
      </div></article>`).join('');
  const catArm = CONFIG.equipamentos.armaduras.map(x => `<option value="${x.id}">${x.nome} (${x.raridade})</option>`).join('');
  const inv = s.inventario.map((it, i) => `<div class="lin">${inp(`system.inventario.${i}.nome`, it.nome, { ph: 'Item', cls: 'lin-grow' })}
      <label class="mini-campo">qtd ${step(`system.inventario.${i}.quantidade`, it.quantidade, { min: 0, title: 'Quantidade' })}</label>
      <label class="mini-campo">slots ${step(`system.inventario.${i}.slots`, it.slots, { min: 0, title: 'Slots' })}</label>
      <button class="icon-btn" data-act="del" data-list="inventario" data-i="${i}" title="Remover">✕</button></div>`).join('');
  return `<section class="secao"><h3>Armas</h3><div class="itens">${armas || '<p class="hint">Nenhuma arma.</p>'}</div>
      <div class="add-row"><select data-new="arma"><option value="">Arma em branco</option>${catalogo}</select><button data-act="add-arma">＋ arma</button></div></section>
    <section class="secao"><h3>Armaduras</h3><div class="itens">${armads || '<p class="hint">Nenhuma armadura.</p>'}</div>
      <div class="add-row"><select data-new="armadura"><option value="">Armadura em branco</option>${catArm}</select><button data-act="add-armadura">＋ armadura</button></div></section>
    <section class="card"><h3>Inventário <small>slots ${calc('slotsTxt', d, a)}</small></h3>
      <div class="rb-trilho fino"><i data-bar="slots" style="width:${pct(a, d, 'slots')}%"></i></div>
      ${inv || '<p class="hint">Vazio.</p>'}<button class="add" data-act="add" data-list="inventario">＋ item</button></section>`;
}

const HAB_CATS = [['defeito', 'Defeitos'], ['fator', 'Fatores Hereditários'], [1, 'Básico'], [2, 'Intermediário'], [3, 'Avançado'], [4, 'Lendário']];

function pageHabilidades(a) {
  const s = a.system;
  const byCat = Object.fromEntries(HAB_CATS.map(([k]) => [k, []]));
  s.habilidades.forEach((h, i) => {
    const def = CONFIG.habilidadeById[h.ref];
    const k = def?.pacote === 'defeito' ? 'defeito' : def?.pacote === 'fator' ? 'fator' : Math.min(4, Math.max(1, Number(h.nivel) || 1));
    byCat[k].push({ h, i, def });
  });
  const habRow = ({ h, i, def }) => {
    const nome = def?.nome || h.nomeLivre || '(sem nome)';
    let ctrl = '';
    if (def?.pacote === 'defeito') ctrl = `<select data-path="system.habilidades.${i}.grau">${(def.graus || []).map(g => `<option ${h.grau === g ? 'selected' : ''}>${g}</option>`).join('')}</select>`;
    else if (def?.pacote !== 'fator') ctrl = step(`system.habilidades.${i}.nivel`, h.nivel, { min: def?.nivelMinimo || 1, max: def?.nivelMaximo || 4, title: 'Nível' });
    const desc = def ? def.descricao + (def.niveis ? '\n' + Object.entries(def.niveis).map(([n, t]) => `Nível ${n}: ${t}`).join('\n') : '') : (h.descricao || '');
    return `<details class="hab"><summary><b>${esc(nome)}</b> ${ctrl}
      <button class="icon-btn" data-act="del" data-list="habilidades" data-i="${i}" title="Remover">✕</button></summary>
      ${def ? `<p class="desc">${esc(desc).replace(/\n/g, '<br>')}</p>` : `<textarea data-path="system.habilidades.${i}.descricao" placeholder="Descrição">${esc(h.descricao || '')}</textarea>`}</details>`;
  };
  const groups = { defeito: 'Defeitos', fator: 'Fatores Hereditários', humana: 'Humanas', criatura: 'Criaturas Naturais', mistico: 'Místico', arcano: 'Arcano' };
  const catalog = Object.entries(groups).map(([g, n]) => `<optgroup label="${n}">${CONFIG.habilidades.habilidades.filter(h => h.pacote === g)
    .map(h => `<option value="${h.id}">${esc(h.nome)}${h.nivelMinimo ? ` (nv ${h.nivelMinimo}+)` : h.grau ? ` (${h.grau})` : ''}</option>`).join('')}</optgroup>`).join('');
  const usados = HAB_CATS.filter(([k]) => byCat[k].length);
  return `<div class="add-row topo"><select data-new="hab">${catalog}</select><button data-act="add-hab">＋ do livro</button><button data-act="add-hab-livre">＋ personalizada</button></div>
    ${usados.map(([k, n]) => `<section class="secao"><h3>${n}</h3>${byCat[k].map(habRow).join('')}</section>`).join('') || '<p class="hint">Nenhuma habilidade. Escolha uma do livro acima.</p>'}`;
}

function pagePoderes(a) {
  const s = a.system;
  const poderes = s.poderes.map((p, i) => `<article class="card poder">
      <header>${inp(`system.poderes.${i}.nome`, p.nome, { ph: 'Nome do poder', cls: 'item-nome' })}
        <label class="mini-campo">Nível ${step(`system.poderes.${i}.nivel`, p.nivel, { min: 1, max: 4, title: 'Nível' })}</label>
        <button class="primary" data-acao="conjurar:${i}">✦ Conjurar</button>
        <button class="icon-btn" data-act="del" data-list="poderes" data-i="${i}" title="Remover">✕</button></header>
      <div class="item-campos">
        <label>Duração ${inp(`system.poderes.${i}.duracao`, p.duracao)}</label>
        <label>Alcance ${inp(`system.poderes.${i}.alcance`, p.alcance)}</label>
        <label>Componentes ${inp(`system.poderes.${i}.componentes`, p.componentes)}</label>
        <label>Aptidão ${inp(`system.poderes.${i}.aptidao`, p.aptidao, { ph: 'ex.: Destruição' })}</label>
        <label class="item-largo">Variantes ${inp(`system.poderes.${i}.variantes`, p.variantes)}</label>
      </div>
      <textarea data-path="system.poderes.${i}.descricao" placeholder="Descrição">${esc(p.descricao || '')}</textarea>
      <footer>
        <label class="tp-check"><input type="checkbox" data-path="system.poderes.${i}.falha" ${p.falha ? 'checked' : ''}> Pode falhar</label>
        <label class="tp-check"><input type="checkbox" data-path="system.poderes.${i}.passivo" ${p.passivo ? 'checked' : ''}> Passivo</label>
        <label class="tp-check"><input type="checkbox" data-path="system.poderes.${i}.gratuito" ${p.gratuito ? 'checked' : ''}> Gratuito</label>
        <label class="mini-campo" title="Variantes compradas (1 ponto cada)">Var. compradas ${step(`system.poderes.${i}.variantesCompradas`, p.variantesCompradas || 0, { min: 0, title: 'Variantes compradas' })}</label>
      </footer></article>`).join('');
  return `<div class="itens">${poderes || '<p class="hint">Nenhum poder ou magia.</p>'}</div>
    <button class="add" data-act="add" data-list="poderes">＋ poder / magia</button>`;
}

function pageBio(a, d) {
  const s = a.system;
  return `<div class="cards-2">
    <section class="card"><h3>Dados</h3><div class="campos">
      <label>Altura ${inp('system.dados.altura', s.dados.altura)}</label>
      <label>Peso ${inp('system.dados.peso', s.dados.peso)}</label>
      <label>Idade ${inp('system.dados.idade', s.dados.idade)}</label>
      <label>Família ${inp('system.dados.familia', s.dados.familia)}</label>
      <label>Dinheiro ${inp('system.dados.dinheiro', s.dados.dinheiro)}</label>
      <label>Tipo <select data-path="tipo"><option value="personagem" ${a.tipo === 'personagem' ? 'selected' : ''}>Personagem</option><option value="npc" ${a.tipo === 'npc' ? 'selected' : ''}>NPC</option></select></label>
      <label>Cor do token <input type="color" data-path="cor" value="${esc(a.cor)}"></label>
      <div class="bio-retrato">${safeUrl(a.imagem) ? `<img src="${esc(safeUrl(a.imagem))}" alt="Retrato">` : ''}${safeUrl(a.token) ? `<img class="tok" src="${esc(safeUrl(a.token))}" alt="Token">` : ''}
        <button data-act="imagem">Trocar retrato…</button>${a.token ? '<button data-act="sem-token" class="link">tirar o token com borda</button>' : ''}</div>
    </div></section>
    <section class="card"><h3>Progressão</h3><div class="campos">
      <label>Pontos iniciais ${step('system.progressao.inicial', s.progressao.inicial, { min: 0, title: 'Pontos iniciais' })}</label>
      <label>Pontos ganhos ${step('system.progressao.ganhos', s.progressao.ganhos, { min: 0, title: 'Pontos ganhos' })}</label>
      <div class="kv"><span>Gastos</span>${calc('pontosGastos', d, a)}</div>
      <div class="kv"><span>Reserva</span>${calc('pontosReserva', d, a)}</div>
      <div class="kv"><span>Nível</span>${calc('nivel', d, a)}</div>
      <div class="kv"><span>Categoria</span>${calc('categoriaNome', d, a)}</div>
    </div></section>
  </div>
  <section class="card"><h3>Anotações do personagem</h3><textarea class="notes" data-path="system.notas.personagem">${esc(s.notas.personagem)}</textarea></section>
  <section class="card"><h3>História</h3><textarea class="notes tall" data-path="system.notas.historia">${esc(s.notas.historia)}</textarea></section>`;
}

// ---------- eventos ----------
function onChange(actorId, e) {
  const el = e.target;
  const actor = getActor(actorId);
  if (!ownsActor(actor)) return;
  if (el.matches('[data-new="cond"]')) { // pôr condição direto do cabeçalho
    const id = el.value;
    if (id) update(() => { actor.system.condicoes[id] = 1; });
    return;
  }
  if (el.dataset.armorAbs != null) {
    // "Cortante 7, Perfurante 7" -> { cortante: 7, perfurante: 7 }
    const byName = Object.fromEntries(Object.values(CONFIG.tipoDano).map(t => [t.nome.toLowerCase(), t.id]));
    const ab = {};
    for (const part of el.value.split(',')) {
      const m = part.trim().match(/^(.+?)\s+(\d+)$/);
      const id = m && (byName[m[1].toLowerCase()] || CONFIG.tipoDano[m[1].toLowerCase()]?.id);
      if (id) ab[id] = Number(m[2]);
    }
    update(() => { actor.system.armaduras[+el.dataset.armorAbs].absorcao = ab; });
    return;
  }
  if (!el.dataset.path) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.num !== undefined) v = v === '' ? null : Number(v);
  update(() => {
    setPath(actor, el.dataset.path, v);
    if (el.dataset.path.startsWith('system.condicoes.') && !v) delete actor.system.condicoes[el.dataset.path.split('.')[2]];
  });
}

/** Lista de atalhos editável (cria a partir dos sugeridos na primeira mudança). */
function editarAtalhos(actor, fn) {
  update(() => {
    const s = actor.system;
    if (!Array.isArray(s.atalhos)) s.atalhos = atalhosPadrao(actor);
    fn(s.atalhos);
  });
}
const idDe = x => (typeof x === 'object' ? x.id : x);

function onClick(actorId, e) {
  const b = e.target.closest('button');
  if (!b) return;
  const ctx = sheets.get(actorId), actor = getActor(actorId), s = actor.system, body = ctx.w.body;
  if (b.dataset.tab) { ctx.tab = b.dataset.tab; render(actorId); return; }
  if (!ownsActor(actor)) return;
  if (b.dataset.step) { // − / +
    const path = b.dataset.for, atual = num(getPath(actor, path));
    let v = atual + Number(b.dataset.step);
    const campo = b.parentElement.querySelector('input');
    const min = campo.min !== '' ? Number(campo.min) : -Infinity, max = campo.max !== '' ? Number(campo.max) : Infinity;
    v = Math.max(min, Math.min(max, v));
    if (v !== atual) update(() => setPath(actor, path, v));
    return;
  }
  if (b.dataset.acao) { executarAcao(actorId, b.dataset.acao); return; }
  if (b.dataset.pin) {
    const id = b.dataset.pin;
    const fixado = atalhosDoPersonagem(actor).some(x => x.id === id);
    editarAtalhos(actor, lista => {
      const i = lista.findIndex(x => idDe(x) === id);
      if (fixado && i >= 0) lista.splice(i, 1);
      else if (!fixado) lista.push(acharAcao(actor, id)?.custom || id);
    });
    return;
  }
  if (b.dataset.mover) {
    editarAtalhos(actor, lista => {
      const i = lista.findIndex(x => idDe(x) === b.dataset.mover);
      if (i > 0) lista.splice(i - 1, 0, ...lista.splice(i, 1));
    });
    return;
  }
  const act = b.dataset.act;
  const sel = name => body.querySelector(`[data-new="${name}"]`)?.value;
  const blank = {
    virtudes: { nome: '', usada: false }, falhas: { nome: '', usada: false },
    poderes: { nome: '', nivel: 1, duracao: '', alcance: '', componentes: '', aptidao: '', descricao: '', variantes: '', falha: false, passivo: false },
    inventario: { nome: '', quantidade: 1, slots: 1 },
    armaduras: { nome: '', peso: 'leve', imobilidade: 0, absorcao: {}, equipada: true },
  };
  switch (act) {
    case 'add': update(() => s[b.dataset.list].push(structuredClone(blank[b.dataset.list]))); break;
    case 'del': update(() => s[b.dataset.list].splice(+b.dataset.i, 1)); break;
    case 'add-apt': update(() => s.aptidoes.push({ id: sel('apt'), especializacao: '', nivel: 1 })); break;
    case 'del-cond': update(() => delete s.condicoes[b.dataset.id]); break;
    case 'add-abs': { const id = sel('abs'); if (id) update(() => { s.absorcao[id] = 0; }); break; }
    case 'del-abs': update(() => { delete s.absorcao[b.dataset.id]; if (s.absorcaoFixa) delete s.absorcaoFixa[b.dataset.id]; }); break;
    case 'add-hab': {
      const def = CONFIG.habilidadeById[sel('hab')];
      if (def) update(() => s.habilidades.push({ ref: def.id, nivel: def.nivelMinimo || 1, grau: def.graus?.[0] }));
      break;
    }
    case 'add-hab-livre': update(() => s.habilidades.push({ nomeLivre: prompt('Nome da habilidade:') || 'Habilidade', nivel: 1, descricao: '' })); break;
    case 'add-arma': {
      const ref = CONFIG.equipamentos.armas.find(x => x.id === sel('arma'));
      update(() => s.armas.push(weaponFromCatalog(ref)));
      break;
    }
    case 'add-armadura': {
      const ref = CONFIG.equipamentos.armaduras.find(x => x.id === sel('armadura'));
      update(() => (s.armaduras ||= []).push(armorFromCatalog(ref)));
      break;
    }
    case 'atalhos-padrao': update(() => { delete s.atalhos; }); break;
    case 'rolar': openRollDialog(actorId); break;
    case 'dano': openDamageDialog(actorId); break;
    case 'descanso': openRestDialog(actorId); break;
    case 'sem-token': update(() => { actor.token = ''; }); break;
    case 'imagem': // o retrato também entra na Biblioteca > Personagens (de onde sai o token)
      pickFile('image/png,image/jpeg,image/webp,image/gif').then(async f => {
        if (!f) return;
        try {
          const { url, mini } = await guardarImagem(f);
          addToLibrary({ tipo: 'personagem', nome: actor.nome, url, mini, mime: f.type });
          update(() => { actor.imagem = url; });
        } catch (err) { toast('Não consegui enviar a imagem: ' + err.message); }
      });
      break;
  }
}

function weaponFromCatalog(ref) {
  if (!ref) return { nome: '', atributo: 'forca', aptIndex: '', aptExigida: 1, impacto: 2, brutal: 0, letal: 0, bloqueio: 0, manuseio: 1, tempoExtra: 1, dano: 'cortante', palavrasChave: '' };
  const p = CONFIG.sistema.pesoArma[ref.peso];
  const rar = CONFIG.sistema.raridades.find(r => r.id === ref.raridade);
  return { nome: ref.nome, ref: ref.id, atributo: p.atributo, aptIndex: '', aptExigida: ref.aptidao ?? 1, impacto: p.impacto,
    brutal: ref.brutal || 0, letal: ref.letal || 0, bloqueio: ref.bloqueio || 0, manuseio: rar?.manuseio || 0,
    tempoExtra: p.tempoExtra, dano: ref.dano[0], alcance: ref.alcance || null, distancia: ref.distancia || null,
    palavrasChave: [ref.distancia ? '' : `Alcance ${ref.alcance}`, ref.palavrasChaveTexto || ''].filter(Boolean).join(' · ') };
}

function armorFromCatalog(ref) {
  if (!ref) return { nome: '', peso: 'leve', imobilidade: 0, absorcao: {}, equipada: true };
  return { nome: ref.nome, ref: ref.id, peso: ref.peso, imobilidade: ref.imobilidade, absorcao: { ...ref.absorcao }, equipada: true };
}

// ---------- dano / cura ----------
export function openDamageDialog(actorId) {
  const actor = getActor(actorId);
  const w = makeWindow('dmg-' + actorId, `Dano / Cura — ${actor.nome}`, { width: 340 });
  const tipos = CONFIG.tiposDano.categorias.map(c => `<optgroup label="${c.nome}">${c.tipos.map(t => `<option value="${t.id}">${t.nome}</option>`).join('')}</optgroup>`).join('');
  w.body.innerHTML = `<form class="roll-form">
    <label class="full">Quantidade <input type="number" name="qtd" min="0" value="1"></label>
    <label class="full">Tipo de dano <select name="tipo">${tipos}</select></label>
    <label>Letal <input type="number" name="letal" min="0" value="0"></label>
    <label title="Modificador só contra este dano (ex.: sucessos do bloqueio × Impacto + Bloqueio)">Absorção extra (bloqueio) <input type="number" name="absExtra" min="0" value="0"></label>
    <label class="full"><input type="checkbox" name="ignRes"> Ignorar Resistência</label>
    <div class="row full"><button type="submit" class="primary" name="acao" value="dano">Aplicar dano</button>
      <button type="submit" name="acao" value="cura">Curar Vida</button>
      <button type="submit" name="acao" value="sanidade">Perder Sanidade</button></div></form>`;
  const f = w.body.querySelector('form');
  f.addEventListener('submit', e => {
    e.preventDefault();
    const acao = e.submitter?.value || 'dano';
    const q = Number(f.qtd.value) || 0;
    let msgs = [];
    update(() => {
      if (acao === 'dano') msgs = applyDamage(actor, q, f.tipo.value, { letal: Number(f.letal.value) || 0, absorcaoExtra: Number(f.absExtra.value) || 0, ignorarResistencia: f.ignRes.checked }).msgs;
      else if (acao === 'cura') msgs = heal(actor, q);
      else msgs = loseSanity(actor, q);
    });
    if (acao === 'sanidade' && msgs.some(m => m.includes('trauma'))) {
      const t = rollFormula(1, 10).total;
      msgs.push(`Trauma (1d10 = ${t}): <i>${esc(CONFIG.tabelas.traumas.resultados[t - 1])}</i>`);
    }
    postSystem(msgs.join('<br>'), { atorId: actorId });
    w.close();
  });
}

// ---------- descanso ----------
export function openRestDialog(actorId) {
  const actor = getActor(actorId);
  const w = makeWindow('rest-' + actorId, `Descanso — ${actor.nome}`, { width: 330 });
  w.body.innerHTML = `<div class="rest">
    <button data-r="rapida">Recuperação rápida <small>alguns minutos</small></button>
    <button data-r="curta">Recuperação curta <small>horas / 1 dia</small></button>
    <button data-r="prolongada">Recuperação prolongada <small>dias / semanas</small></button>
    <p class="hint">Rápida: só estado leve. Curta: leve +3, grave +1, letal não recupera.</p>
    <p class="muted">Pontos Heroicos voltam no início de cada sessão: <button data-r="sessao" class="link">nova sessão</button></p></div>`;
  w.body.addEventListener('click', e => {
    const k = e.target.closest('[data-r]')?.dataset.r;
    if (!k) return;
    let msgs = [];
    update(() => { msgs = rest(actor, k); });
    const nomes = { rapida: 'rápida', curta: 'curta', prolongada: 'prolongada', sessao: 'nova sessão' };
    postSystem(`<b>Descanso (${nomes[k]})</b>: ${msgs.join(' ')}`, { atorId: actorId });
    w.close();
  });
}
