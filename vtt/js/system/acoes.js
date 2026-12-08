// Ações automatizadas da ficha, tiradas do livro seção a seção (puro: sem interface, testado em tests.js).
// Cada ação vira um botão na aba "Ações" da ficha e pode ser fixada como atalho na barra de ações rápidas.
//   2.2 Rolagens: testes de atributo e de aptidão, ajudar/atrapalhar (vantagem/desvantagem no diálogo)
//   2.3 Combate: ataque (normal, preciso, extrema precisão), bloqueio, esquiva, ações simultâneas, movimento,
//       variações (empurrão, agarrar, desarmar, salto, improvisada), dano por queda, rolagem de morte, estabilizar
//   2.6 Palavras-chave: condições que mudam rolagens (Distraído, Deitado, Restringido, Cego, Danificado)
//   2.8 Poderes: conjurar (custo e teste de falha)
//   4.4 Apêndice: noites em claro, doenças, venenos e ataques psicológicos
import { CONFIG } from './config.js';
import { aptidaoLabel, prepareDerived } from './actor.js';

const num = v => Number(v) || 0;
const nomeAttr = k => CONFIG.sistema.atributos[k]?.nome || k;

/** Índice da aptidão do personagem com este id (ou ''), para pré-selecionar no diálogo. */
export function aptIndexPorId(actor, id) {
  const i = actor.system.aptidoes.findIndex(a => a.id === id);
  return i >= 0 ? i : '';
}

/** Atributo sugerido para um teste da aptidão (o livro não prende aptidão a atributo: é só o padrão do botão; P2). */
export function atributoSugerido(aptId) {
  if (CONFIG.aptidoes?.magicas?.some(m => m.id === aptId)) return 'potencia'; // aptidões mágicas: Potência (Controle)
  return CONFIG.aptidaoById?.[aptId]?.atributoSugerido || 'raciocinio';
}

/** Dano por queda (2.3): até 2 m nada; depois 1 por metro, até 200 m (velocidade terminal). */
export function danoQueda(metros) {
  return Math.max(0, Math.min(200, Math.floor(num(metros))) - 2);
}
/** Quanto o teste de Destreza (ND 6) evita: 2 por sucesso, +1 por sucesso para cada redução de ND escolhida. */
export const mitigacaoQueda = (sucessos, reducoesND = 0) => num(sucessos) * (2 + num(reducoesND));

/** Cabeça danificada (2.6): ND = vida restante; 0 sucessos nocauteia, senão Atordoado por 3 − sucessos rodadas. */
export function resultadoCabeca(sucessos) {
  return sucessos <= 0 ? { nocaute: true, rodadas: 0 } : { nocaute: false, rodadas: Math.max(0, 3 - sucessos) };
}

/** Diferença de sucessos que o desarme precisa contra este alvo (Antidesarme: 5; nível 3: impossível — D23). */
export function margemDesarme(alvo) {
  const h = alvo?.system?.habilidades?.find(x => x.ref === 'humana-antidesarme');
  if (!h) return 3;
  return num(h.nivel) >= 3 ? Infinity : num(h.nivel) >= 2 ? 7 : 5;
}

const resumoArma = (actor, w) => {
  const ap = w.aptIndex !== '' && w.aptIndex != null ? actor.system.aptidoes[w.aptIndex] : null;
  const partes = [`${nomeAttr(w.atributo)}${ap ? ' + ' + aptidaoLabel(ap) : ''}`, `Impacto ${num(w.impacto)}`];
  if (num(w.brutal)) partes.push(`Brutal ${w.brutal}`);
  if (num(w.letal)) partes.push(`Letal ${w.letal}`);
  partes.push(CONFIG.tipoDano[w.dano]?.nome || w.dano || '');
  return partes.filter(Boolean).join(' · ');
};

/**
 * Ações disponíveis para o personagem, em grupos. Cada ação: { id, nome, icone, resumo, ref (seção do livro), destaque? }.
 * O id diz o que fazer (ui/acoes.js executa): ataque:i[:preciso|extrema], bloqueio:i, esquiva, empurrao:i, agarrar,
 * desarmar:i, improvisada:i, mover, reagir, salto, queda, morte, estabilizar, veneno, doenca, psicologico, noite,
 * cabeca, conjurar:i, attr:<atributo>, apt:i.
 */
export function listarAcoes(actor) {
  const s = actor.system, r = s.recursos, c = s.condicoes || {};
  const d = prepareDerived(actor);
  const armas = s.armas.map((w, i) => ({ w, i })).filter(({ w }) => w.nome || w.impacto);
  const grupos = [];

  const atk = [];
  for (const { w, i } of armas) {
    atk.push({ id: `ataque:${i}`, nome: `Atacar · ${w.nome || 'arma'}`, icone: '⚔', resumo: resumoArma(actor, w), ref: '2.3 Ataque Físico' });
    atk.push({ id: `bloqueio:${i}`, nome: `Bloquear · ${w.nome || 'arma'}`, icone: '🛡', resumo: `absorção física +${num(w.impacto) + num(w.bloqueio)} por sucesso · ND = sua Evasão (${d.evasao})`, ref: '2.3 Bloquear' });
  }
  atk.push({ id: 'esquiva', nome: 'Esquiva', icone: '💨', resumo: `Destreza, disputa · ND = sua Evasão (${d.evasao})${d.imobilidade ? ` · Imobilidade(${d.imobilidade})` : ''}`, ref: '2.3 Esquiva' });
  grupos.push({ id: 'combate', nome: 'Ataque e defesa', acoes: atk });

  const man = [];
  if (armas.length) {
    const { w, i } = armas[0];
    man.push({ id: `ataque:${i}:preciso`, nome: 'Ataque de precisão', icone: '🎯', resumo: `mira num ponto (cabeça, mão…): ND −1 · ${w.nome || 'arma'}`, ref: '2.3 Ataques de Precisão', arma: true });
    man.push({ id: `ataque:${i}:extrema`, nome: 'Extrema precisão', icone: '🎯', resumo: `junta, olho, fivela…: ND −2 · ${w.nome || 'arma'}`, ref: '2.3 Ataques de Precisão', arma: true });
    man.push({ id: `empurrao:${i}`, nome: 'Empurrão', icone: '↦', resumo: 'variação do ataque: cada sucesso empurra o alvo', ref: '2.3 Variações', arma: true });
    man.push({ id: `desarmar:${i}`, nome: 'Desarmar', icone: '✋', resumo: 'disputa com o atributo da arma; vence por 3+ sucessos', ref: '2.3 Variações', arma: true });
    man.push({ id: `improvisada:${i}`, nome: 'Ação improvisada', icone: '✳', resumo: 'ataque diferente do comum: Desvantagem(1) e +1 PT (ajuste)', ref: '2.3 Ações Improvisadas', arma: true });
  }
  man.push({ id: 'agarrar', nome: 'Agarrar', icone: '🤼', resumo: 'disputa de Força; a diferença vira Restringido (máx. 3)', ref: '2.3 Variações' });
  grupos.push({ id: 'manobras', nome: 'Manobras', acoes: man });

  const esportes = aptIndexPorId(actor, 'esportes');
  grupos.push({ id: 'movimento', nome: 'Movimento e reação', acoes: [
    { id: 'mover', nome: 'Movimentar-se', icone: '👣', resumo: `1º movimento Longe, depois Distante${d.movimentoPT ? ` · +${d.movimentoPT} PT` : ''}`, ref: '2.3 Movimento' },
    { id: 'reagir', nome: 'Agir primeiro', icone: '⚡', resumo: 'ações simultâneas: disputa de Destreza', ref: '2.3 Ações Simultâneas' },
    { id: 'salto', nome: 'Salto', icone: '⤴', resumo: `Destreza${esportes !== '' ? ' + Esportes' : ''} · ND pela dificuldade do salto`, ref: '2.3 Salto' },
    { id: 'queda', nome: 'Queda', icone: '⬇', resumo: '1 dano por metro após 2 m; Destreza ND 6 reduz', ref: '2.3 Dano por Queda' },
  ] });

  const res = [];
  if (r.portasDaMorte && !r.morto) res.push({ id: 'morte', nome: 'Rolagem de morte', icone: '💀', resumo: `Vitalidade + Resist. a Condições, ND 1 · grau ${num(r.grauMorte)}, sucessos ${num(r.sucessosMorte)}`, ref: '2.3 Nas Portas da Morte', destaque: true });
  res.push({ id: 'estabilizar', nome: 'Estabilizar alguém', icone: '✚', resumo: 'ação +3 PT: sua Medicina vira maestria na próxima rolagem de morte do alvo', ref: '2.3 Tentando estabilizar' });
  if (c.danificado) res.push({ id: 'cabeca', nome: 'Cabeça danificada', icone: '🤕', resumo: 'Vitalidade + Resist. a Condições, ND = vida restante', ref: '2.6 Danificado', destaque: true });
  res.push({ id: 'veneno', nome: 'Resistir a veneno', icone: '☠', resumo: 'Vitalidade + Venenos · ND/NS pelo veneno', ref: '4.4 Venenos', destaque: !!c.envenenado });
  res.push({ id: 'doenca', nome: 'Resistir a doença', icone: '🦠', resumo: 'Vitalidade a cada 12 h · ND/NS pela doença', ref: '4.4 Doenças' });
  res.push({ id: 'psicologico', nome: 'Ataque psicológico', icone: '🌀', resumo: `${nomeAttr(s.determinacao === 'instinto' ? 'instinto' : 'raciocinio')} (Determinação) · ND/NS pelo efeito`, ref: '4.4 Ataques Psicológicos' });
  res.push({ id: 'noite', nome: 'Noite em claro', icone: '🌙', resumo: `após ${18 + 2 * num(s.dominios.resiliencia)} h sem dormir: Vitalidade ND 3, NS 1 (+1 a cada 6 h)`, ref: '4.4 Noites em Claro' });
  grupos.push({ id: 'resistir', nome: 'Resistir', acoes: res });

  if (s.poderes.length) grupos.push({ id: 'poderes', nome: 'Poderes', acoes: s.poderes.map((p, i) => ({
    id: `conjurar:${i}`, nome: `Conjurar · ${p.nome || 'poder'}`, icone: '✦', ref: '2.8 Ativando os Poderes',
    resumo: `nível ${Math.max(1, num(p.nivel))}: −${Math.max(1, num(p.nivel))} conjuração e pontos especiais${p.falha ? ' · teste de falha' : ''}${p.passivo ? ' · passivo' : ''}`,
  })) });

  grupos.push({ id: 'aptidoes', nome: 'Testes de aptidão', acoes: s.aptidoes.map((ap, i) => ({
    id: `apt:${i}`, nome: aptidaoLabel(ap), icone: '◆', ref: '2.2 Aptidões',
    resumo: `${nomeAttr(atributoSugerido(ap.id))} + nível ${num(ap.nivel)}`,
  })) });

  grupos.push({ id: 'atributos', nome: 'Testes de atributo', acoes: Object.keys(CONFIG.sistema.atributos).map(k => ({
    id: `attr:${k}`, nome: nomeAttr(k), icone: '🎲', ref: '2.2 Rolagem',
    resumo: `${num(s.atributos[k]) + 1}d${d.dados[CONFIG.sistema.atributos[k].dominio]}`,
  })) });
  return grupos;
}

/** Ação pelo id (ou null se não existe mais, ex.: arma removida). */
export function acharAcao(actor, id) {
  for (const g of listarAcoes(actor)) for (const a of g.acoes) if (a.id === id) return a;
  const c = (actor.system.atalhos || []).find(x => typeof x === 'object' && x.id === id);
  return c ? { id: c.id, nome: c.nome, icone: '★', resumo: 'rolagem salva', custom: c } : null;
}

/** Atalhos que a ficha mostra na barra: os escolhidos, ou os mais usados por padrão (ataques, defesa, poderes, percepção). */
export function atalhosDoPersonagem(actor) {
  const s = actor.system;
  let ids = Array.isArray(s.atalhos) ? s.atalhos.map(x => (typeof x === 'object' ? x.id : x)) : atalhosPadrao(actor);
  if (s.recursos.portasDaMorte && !s.recursos.morto && !ids.includes('morte')) ids = ['morte', ...ids];
  return ids.map(id => acharAcao(actor, id)).filter(Boolean);
}

export function atalhosPadrao(actor) {
  const s = actor.system, ids = [];
  const armas = s.armas.map((w, i) => ({ w, i })).filter(({ w }) => w.nome || w.impacto);
  armas.slice(0, 3).forEach(({ i }) => ids.push(`ataque:${i}`));
  const bloq = armas.find(({ w }) => num(w.bloqueio) > 0) || armas[0];
  if (bloq) ids.push(`bloqueio:${bloq.i}`);
  ids.push('esquiva');
  s.poderes.slice(0, 2).forEach((p, i) => { if (!p.passivo) ids.push(`conjurar:${i}`); });
  const perc = aptIndexPorId(actor, 'percepcao');
  if (perc !== '') ids.push(`apt:${perc}`);
  return ids;
}

/** Contexto de uma ação para as penalidades automáticas de condição (autoPenalties). */
export function contextoDaAcao(id) {
  const tipo = id.split(':')[0];
  if (['bloqueio', 'esquiva'].includes(tipo)) return ['reacao'];
  if (['ataque', 'empurrao', 'desarmar', 'improvisada', 'agarrar'].includes(tipo)) return ['ataque'];
  return [];
}

/** Texto da condição de vitória do desarme. */
export function textoDesarme(margem) {
  return margem === Infinity ? 'o alvo tem Antidesarme 3: não pode ser desarmado por meios não mágicos'
    : `desarma se vencer por ${margem}+ sucessos${margem > 3 ? ' (alvo com Antidesarme)' : ''}`;
}
