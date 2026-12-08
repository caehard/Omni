// Executa as ações da ficha (aba Ações e barra de ações rápidas). Catálogo e regras puras em system/acoes.js.
import { CONFIG } from '../system/config.js';
import { prepareDerived, aptidaoLabel } from '../system/actor.js';
import { applyDamage, deathRoll, spendAction } from '../system/combat.js';
import { aptIndexPorId, atributoSugerido, danoQueda, mitigacaoQueda, resultadoCabeca, margemDesarme, textoDesarme, contextoDaAcao, acharAcao } from '../system/acoes.js';
import { state, local, scene, update, getActor, ownsActor } from '../core/store.js';
import { blockDistance, zoneForBlocks } from './board.js';
import { makeWindow, esc, toast } from './dom.js';
import { openRollDialog } from './roll-dialog.js';
import { post, postSystem } from './chat.js';

const num = v => Number(v) || 0;

/** Executa a ação `id` (ver listarAcoes) do personagem. */
export function executarAcao(actorId, id) {
  const actor = getActor(actorId);
  if (!actor) return;
  if (!ownsActor(actor)) { toast('Esta ficha não é sua.'); return; }
  if (!acharAcao(actor, id)) { toast('Esta ação não existe mais (a arma ou o poder foi removido?).'); return; }
  const [tipo, a1, a2] = id.split(':');
  const contexto = contextoDaAcao(id);
  const s = actor.system;
  switch (tipo) {
    case 'ataque': return attack(actor, +a1, { variante: a2, contexto });
    case 'empurrao': return attack(actor, +a1, { variante: 'empurrao', contexto });
    case 'improvisada': return attack(actor, +a1, { variante: 'improvisada', contexto });
    case 'bloqueio': return block(actor, +a1, contexto);
    case 'esquiva': return dodge(actor, contexto);
    case 'desarmar': return desarmar(actor, +a1, contexto);
    case 'agarrar': return agarrar(actor, contexto);
    case 'mover': return mover(actor);
    case 'reagir': return openRollDialog(actor.id, { attr: 'destreza', tipo: 'disputa', titulo: 'Agir primeiro (ações simultâneas)', ns: 0 });
    case 'salto': return openRollDialog(actor.id, { attr: 'destreza', aptIndex: aptIndexPorId(actor, 'esportes'), titulo: 'Salto' });
    case 'queda': return queda(actor);
    case 'morte': return morte(actor);
    case 'estabilizar': return estabilizar(actor);
    case 'cabeca': return cabeca(actor);
    case 'veneno': return openRollDialog(actor.id, { attr: 'vitalidade', aptIndex: aptIndexPorId(actor, 'venenos'), nd: 6, ns: 5, titulo: 'Resistir a veneno (ND: comum 6 · séria 5 · grave 4)' });
    case 'doenca': return openRollDialog(actor.id, { attr: 'vitalidade', nd: 6, ns: 5, titulo: 'Resistir a doença (ND: comum 6 · séria 5 · grave 4)' });
    case 'psicologico': return openRollDialog(actor.id, { attr: s.determinacao === 'instinto' ? 'instinto' : 'raciocinio', nd: 6, ns: 5, titulo: 'Resistir a ataque psicológico (Determinação)' });
    case 'noite': return openRollDialog(actor.id, { attr: 'vitalidade', nd: 3, ns: 1, titulo: 'Noite em claro (NS +1 a cada 6 h)' });
    case 'conjurar': return cast(actor, +a1);
    case 'apt': {
      const ap = s.aptidoes[+a1];
      return openRollDialog(actor.id, { attr: atributoSugerido(ap?.id), aptIndex: +a1, titulo: `Teste de ${ap ? aptidaoLabel(ap) : 'aptidão'}` });
    }
    case 'attr': return openRollDialog(actor.id, { attr: a1 });
    case 'custom': {
      const c = (s.atalhos || []).find(x => typeof x === 'object' && x.id === id);
      return c && openRollDialog(actor.id, { ...c.preset, titulo: c.preset.titulo || c.nome });
    }
  }
}

// ---------- combate ----------
/** Zona entre os tokens do atacante e do alvo (ou null se algum não estiver no mapa). */
function zoneBetween(a, b) {
  const tokens = scene().tokens;
  const ta = tokens.find(t => t.atorId === a.id), tb = b && tokens.find(t => t.atorId === b.id);
  if (!ta || !tb) return null;
  return zoneForBlocks(blockDistance(ta, tb));
}

/** Desvantagem por distância (palavra-chave Distância) ou aviso de alcance corpo a corpo. */
function rangeCheck(w, zona) {
  if (!zona) return { desv: 0, nota: '' };
  const ids = CONFIG.sistema.zonas.map(z => z.id), idx = ids.indexOf(zona.id);
  if (w.distancia?.length) {
    const desv = Math.min(...w.distancia.map(z => Math.abs(ids.indexOf(z) - idx)));
    return { desv, nota: desv ? `alvo a ${zona.nome}: Desvantagem(${desv}) por distância` : `alvo a ${zona.nome}` };
  }
  const max = w.alcance === 'distante' ? 1 : 0;
  return { desv: 0, nota: idx > max ? `⚠ alvo a ${zona.nome}: fora do alcance da arma` : `alvo a ${zona.nome}` };
}

const combatantFor = actorId => (state.combate.ativo ? state.combate.combatentes.find(c => c.atorId === actorId) : null);

/** Cobra os Pontos de Tempo da ação se o personagem está no combate. false = não deu (sem pontos). */
function chargeTime(actor, extra, label) {
  const c = combatantFor(actor.id);
  if (!c) return true;
  let res;
  update(() => { res = spendAction(c, actor, extra); });
  if (!res.ok) { toast(res.msg); return false; }
  postSystem(`${esc(label)}: ${res.msg}`, { atorId: actor.id });
  return true;
}

const VARIANTES = {
  preciso: { nome: 'Ataque de precisão', nd: -1 },
  extrema: { nome: 'Extrema precisão', nd: -2 },
  empurrao: { nome: 'Empurrão', semDano: true },
  improvisada: { nome: 'Ação improvisada', desv: 1, pt: 1 },
};

export function attack(actor, i, { variante, contexto = ['ataque'] } = {}) {
  const w = actor.system.armas[i];
  if (!w) return;
  const v = VARIANTES[variante] || {};
  if (!chargeTime(actor, num(w.tempoExtra) + (v.pt || 0), `${v.nome || 'Ataque'} com ${w.nome || 'arma'}`)) return;
  const limite = Number((w.palavrasChave || '').match(/arma de fogo\s*\((\d+)\)/i)?.[1]) || 0;
  const disparo = Number((w.palavrasChave || '').match(/disparo\s*\((\d+)\)/i)?.[1]) || 0;
  const alvo = getActor(local.alvoId); // ND do ataque = Evasão do alvo
  const rc = rangeCheck(w, alvo && zoneBetween(actor, alvo));
  if (rc.nota.startsWith('⚠')) toast(rc.nota);
  const nd = Math.max(1, (alvo ? prepareDerived(alvo).evasao : 6) + (v.nd || 0));
  openRollDialog(actor.id, {
    attr: w.atributo, aptIndex: w.aptIndex, aptExigida: w.aptExigida, manuseio: w.manuseio, contexto,
    titulo: `${v.nome || 'Ataque'}: ${w.nome}${alvo ? ' → ' + alvo.nome : ''}${rc.nota ? ` (${rc.nota})` : ''}`, nd,
    desvantagem: rc.desv + (v.desv || 0),
    dano: v.semDano ? undefined : { impacto: (Number(w.impacto) || 1) + disparo, brutal: Number(w.brutal) || 0, letal: Number(w.letal) || 0, limite, tipo: CONFIG.tipoDano[w.dano]?.nome || w.dano },
    onRolled: variante === 'empurrao' ? roll => postSystem(`Empurrão: <b>${roll.successes}</b> sucesso(s). Cada sucesso empurra o alvo uma distância Curta; a cada dois sucessos a zona aumenta.`, { atorId: actor.id }) : undefined,
  });
}

export function dodge(actor, contexto = ['reacao']) {
  if (!chargeTime(actor, 0, 'Esquiva')) return;
  const d = prepareDerived(actor);
  openRollDialog(actor.id, { attr: 'destreza', titulo: 'Esquiva', nd: d.evasao, tipo: 'disputa', desvantagem: d.imobilidade, contexto });
}

export function block(actor, i, contexto = ['reacao']) {
  const w = actor.system.armas[i];
  if (!w || !chargeTime(actor, w.tempoExtra, `Bloqueio com ${w.nome || 'arma'}`)) return;
  const d = prepareDerived(actor);
  openRollDialog(actor.id, { attr: w.atributo, aptIndex: w.aptIndex, aptExigida: w.aptExigida, manuseio: w.manuseio, contexto,
    titulo: `Bloqueio: ${w.nome}`, nd: d.evasao, tipo: 'disputa', bloqueio: (Number(w.impacto) || 1) + (Number(w.bloqueio) || 0) });
}

function desarmar(actor, i, contexto) {
  const w = actor.system.armas[i];
  if (!w || !chargeTime(actor, w.tempoExtra, `Desarmar com ${w.nome || 'arma'}`)) return;
  const alvo = getActor(local.alvoId), margem = margemDesarme(alvo);
  openRollDialog(actor.id, { attr: w.atributo, aptIndex: w.aptIndex, aptExigida: w.aptExigida, manuseio: w.manuseio, contexto, tipo: 'disputa',
    nd: Math.max(1, (alvo ? prepareDerived(alvo).evasao : 6) - 1), // mira na mão: ataque preciso
    titulo: `Desarmar${alvo ? ' ' + alvo.nome : ''} (${textoDesarme(margem)})` });
}

function agarrar(actor, contexto) {
  if (!chargeTime(actor, 0, 'Agarrar')) return;
  const alvo = getActor(local.alvoId);
  openRollDialog(actor.id, { attr: 'forca', tipo: 'disputa', contexto,
    nd: Math.max(1, (alvo ? prepareDerived(alvo).evasao : 6) - 1),
    titulo: `Agarrar${alvo ? ' ' + alvo.nome : ''} (alvo rola Força ou Destreza; a diferença vira Restringido, máx. 3)` });
}

function mover(actor) {
  const d = prepareDerived(actor), c = combatantFor(actor.id);
  if (!chargeTime(actor, d.movimentoPT, 'Movimento')) return;
  let zona = 'Longe';
  if (c) { update(() => { c.movs = num(c.movs) + 1; }); if (c.movs > 1) zona = 'Distante'; }
  postSystem(`<b>${esc(actor.nome)}</b> se move até <b>${zona}</b>${c && c.movs > 1 ? ' (movimentos seguidos de Distante somam: dois = Longe)' : ''}.`, { atorId: actor.id });
}

// ---------- resistir ----------
function morte(actor) {
  update(() => {
    const r = deathRoll(actor);
    post({ tipo: 'roll', atorId: actor.id, roll: r.result, titulo: 'Rolagem de Morte — Vitalidade (Resiliência)', extraHtml: `<div class="effect">${r.msgs.join(' ')}</div>` });
  });
}

function estabilizar(actor) {
  const alvo = getActor(local.alvoId);
  if (!alvo || alvo.id === actor.id) { toast('Marque como alvo (botão direito no token) quem está nas portas da morte.'); return; }
  if (!alvo.system.recursos.portasDaMorte || alvo.system.recursos.morto) { toast(`${alvo.nome} não está nas portas da morte.`); return; }
  if (!chargeTime(actor, 3, `Estabilizar ${alvo.nome}`)) return;
  const med = num(actor.system.aptidoes.find(a => a.id === 'medicina-humana')?.nivel);
  update(() => { alvo.system.recursos.ajudaMedicina = med; });
  postSystem(`<b>${esc(actor.nome)}</b> tenta estabilizar <b>${esc(alvo.nome)}</b>: Maestria(${med}) (Medicina) na próxima rolagem de morte.`, { atorId: actor.id });
}

function cabeca(actor) {
  const vida = Math.max(1, num(actor.system.recursos.vida));
  openRollDialog(actor.id, { attr: 'vitalidade', aptIndex: aptIndexPorId(actor, 'resistencia-a-condicoes'), nd: vida, ns: 1,
    titulo: 'Cabeça danificada (ND = vida restante)',
    onRolled: roll => {
      const r = resultadoCabeca(roll.successes);
      update(() => { if (r.nocaute) actor.system.condicoes.inconsciente = 1; else if (r.rodadas) actor.system.condicoes.atordoado = 1; });
      postSystem(r.nocaute ? `<b>${esc(actor.nome)}</b> é <b>nocauteado</b> (inconsciente).` : r.rodadas ? `<b>${esc(actor.nome)}</b> fica <b>Atordoado</b> por ${r.rodadas} rodada(s).` : `<b>${esc(actor.nome)}</b> resiste sem efeito.`, { atorId: actor.id });
    } });
}

function queda(actor) {
  const w = makeWindow('queda-' + actor.id, `Queda — ${actor.nome}`, { width: 320 });
  w.body.innerHTML = `<form class="roll-form">
    <label class="full">Altura da queda (metros) <input type="number" name="h" min="0" max="1000" value="5" autofocus></label>
    <label class="full">Reduzir o ND do teste <input type="number" name="red" min="0" max="5" value="0"
      title="Cada redução torna o teste mais fácil, mas cada sucesso evita 1 dano a mais"></label>
    <p class="hint full" data-prev></p>
    <div class="row full"><button class="primary">Rolar Destreza</button></div></form>`;
  const f = w.body.querySelector('form');
  const prev = () => { f.querySelector('[data-prev]').textContent = `Dano: ${danoQueda(f.h.value)} (antes do teste). Teste ND ${Math.max(1, 6 - num(f.red.value))}; cada sucesso evita ${2 + num(f.red.value)}.`; };
  f.addEventListener('input', prev); prev();
  f.addEventListener('submit', e => {
    e.preventDefault();
    const h = num(f.h.value), red = Math.min(5, num(f.red.value)), dano = danoQueda(h);
    w.close();
    if (!dano) { postSystem(`<b>${esc(actor.nome)}</b> cai ${h} m sem se machucar.`, { atorId: actor.id }); return; }
    openRollDialog(actor.id, { attr: 'destreza', nd: Math.max(1, 6 - red), ns: 0, titulo: `Queda de ${h} m (dano ${dano})`,
      onRolled: roll => {
        const evitado = mitigacaoQueda(roll.successes, red), final = Math.max(0, dano - evitado);
        let msgs = [];
        if (final) update(() => { msgs = applyDamage(actor, final, 'contundente').msgs; });
        postSystem(`Queda: ${dano} de dano, ${evitado} evitado(s) → <b>${final}</b>. ${msgs.join(' ')}`, { atorId: actor.id });
      } });
  });
}

// ---------- poderes ----------
export function cast(actor, i) {
  const p = actor.system.poderes[i], r = actor.system.recursos;
  if (!p) return;
  const lvl = Math.max(1, Number(p.nivel) || 1);
  if (p.passivo) { toast('Poder passivo: reduza os Pontos Especiais máximos enquanto ativo.'); return; }
  if ((r.conjuracao || 0) < lvl) { toast(`Pontos de Conjuração insuficientes (${r.conjuracao}/${lvl}).`); return; }
  const usaVida = (r.pontosEspeciais || 0) < lvl;
  if (usaVida && !confirm('Pontos Especiais insuficientes. Pagar a diferença com Vida?')) return;
  if (!chargeTime(actor, lvl, `Conjurar ${p.nome || 'poder'}`)) return;
  update(() => {
    r.conjuracao -= lvl;
    const mana = Math.min(r.pontosEspeciais || 0, lvl);
    r.pontosEspeciais -= mana;
    if (lvl - mana > 0) r.vida = Math.max(0, (r.vida || 0) - (lvl - mana));
  });
  postSystem(`Conjurou <b>${esc(p.nome || 'poder')}</b> (nível ${lvl}): −${lvl} conjuração, −${lvl} pontos especiais${usaVida ? ' (parte paga com Vida)' : ''}.`, { atorId: actor.id });
  if (p.falha) {
    const t = CONFIG.sistema.falhaMagia.find(x => x.nivel === lvl) || CONFIG.sistema.falhaMagia[0];
    openRollDialog(actor.id, { attr: 'potencia', nd: t.nd, ns: t.ns, aptExigida: lvl, titulo: `Conjuração (falha): ${p.nome}` });
  }
}
