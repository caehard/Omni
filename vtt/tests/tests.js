// Testes das regras do Omni (abrir /vtt/tests/ no navegador via servidor local).
import { loadConfig, CONFIG } from '../js/system/config.js';
import { rollPool, setRandom, applyMaestria, dieForDomain, addHeroicDie, applyVirtue, applyFlaw } from '../js/system/dice.js';
import { createActor, prepareDerived, spentPoints, levelFromPoints } from '../js/system/actor.js';
import { applyDamage, deathRoll, spendAction, processRoundStart, roundDurationSeconds, loseSanity, rest, actionCost } from '../js/system/combat.js';
import { defesaContra } from '../js/system/actor.js';
import { parseExtra } from '../js/ui/roll-dialog.js';
import { diff, applyOps, clone, keyOf } from '../js/core/sync-ops.js';
import { SyncClient } from '../js/core/sync-client.js';
import { emptyState, migrate, state, local, update, replaceState, setSyncHook, remoteApplied, ownsActor, sheetAccess } from '../js/core/store.js';
import { sanitize } from '../js/ui/chat.js';
import { insideArea, tokensInArea, areaExtent, pathBlocks, tokenVisible, hitDrawing, zoneBlocks, fixedArea } from '../js/ui/layers.js';
import { initHistory, undo, redo, checkpoint } from '../js/core/history.js';
import { blockDistance } from '../js/ui/board.js';
import { normalizarMusica, posicaoNaFila, ondeNaFila, inicioDaFaixa, embaralhar, formatarDuracao, faixaDoItem } from '../js/system/musica.js';
import { traduzir, mencoes, trocarMencoes, montarPedido, generoDoTexto, tracosDoTexto, chaveDuracao } from '../js/system/prompt.js';
import { desenharToken } from '../js/ui/token-maker.js';
import { danoQueda, mitigacaoQueda, resultadoCabeca, margemDesarme, atalhosPadrao, atalhosDoPersonagem, listarAcoes, acharAcao, contextoDaAcao } from '../js/system/acoes.js';
import { autoPenalties, contextoDaAptidao } from '../js/system/actor.js';
import { markdown, inline, ancora, textoPuro } from '../js/ui/markdown.js';

const results = [];
const eq = (name, got, exp) => results.push({ name, ok: JSON.stringify(got) === JSON.stringify(exp), got, exp });
/** gerador que devolve os valores de dado informados, para um dado de `faces` faces */
const seq = (faces, values) => { let i = 0; setRandom(() => (values[i++ % values.length] - 1) / faces + 1e-9); };

await loadConfig('../../data/');

// --- dados ---
eq('dado por domínio 0 = d20', dieForDomain(0), 20);
eq('dado por domínio 2 = d10', dieForDomain(2), 10);
eq('dado por domínio -1 = d100', dieForDomain(-1), 100);

seq(10, [3, 7, 1, 9]);
let r = rollPool({ count: 4, faces: 10, nd: 5, ns: 2 });
eq('sucessos simples (3,7,1,9 vs ND5)', r.successes, 2);
eq('críticos', r.crits, 1);
eq('teste passa com NS 2', r.passed, true);

seq(10, [6, 8, 9]);
r = rollPool({ count: 3, faces: 10, nd: 5, maestria: 4 });
eq('maestria 4 converte 6 e 8 (custos 1 e 3)', r.successes, 2);
eq('dado reduzido não é crítico', r.dice.some(d => d.reduced && d.crit), false);

seq(10, [2, 2, 9]);
r = rollPool({ count: 3, faces: 10, nd: 5, vantagem: 1, desvantagem: 3 });
eq('vantagem/desvantagem líquidas (2 + 1 − 3 = 0)', r.successes, 0);

seq(20, [1, 20]);
r = rollPool({ count: 2, faces: 20, nd: 1 });
eq('crítico sempre é sucesso mesmo com ND 1', r.successes, 1);

seq(10, [1, 9]);
r = rollPool({ count: 2, faces: 10, nd: 4 });
seq(10, [3]);
r = addHeroicDie(r);
eq('ponto heroico adiciona dado', r.dice.length, 3);
eq('dado heroico conta sucesso', r.successes, 2);
eq('virtude transforma o pior dado em crítico', applyVirtue(r).successes, 3);
eq('falha transforma o melhor dado em falha', applyFlaw(r).successes, 1);

// --- personagem ---
const a = createActor({ system: { dominios: { fortitude: 2, resiliencia: 2, mental: 1, controle: 1 },
  atributos: { forca: 1, destreza: 2, vitalidade: 2, ritmo: 1, raciocinio: 1, instinto: 0, potencia: 0, reserva: 1 } } });
let d = prepareDerived(a);
eq('vida = 1 + Resiliência + 2×Vitalidade', d.vidaMax, 1 + 2 + 4);
eq('sanidade = Determinação(Raciocínio) + 1', d.sanidadeMax, 2);
eq('PT = 1 + Ritmo + Resiliência', d.pontosTempoMax, 4);
eq('evasão = 7 − Fortitude', d.evasao, 5);
eq('resistência geral = triangular(Resiliência 2)', d.resistenciaGeral, 3);
eq('resistência mental = triangular(Mental 1)', d.resistenciaMental, 1);
eq('pontos especiais = 1 + Reserva', d.pontosEspeciaisMax, 2);
eq('slots = Força + 5', d.slotsMax, 6);
// domínios: soma 6 − 3 grátis = 3 níveis × 6 = 18; atributos 8 × 3 = 24; idioma nativo 3 grátis
eq('pontos gastos', spentPoints(a), 18 + 24);
eq('nível com 0 pontos ganhos', levelFromPoints(0), 1);
eq('nível com 50 pontos ganhos', levelFromPoints(50), 5);

a.system.recursos.cansaco = 2;
eq('cansaço 2 reduz PT em 2', prepareDerived(a).pontosTempoMax, 2);
a.system.recursos.cansaco = 0;

// --- dano ---
a.system.recursos.vida = 7;
a.system.absorcao.cortante = 1;
let res = applyDamage(a, 6, 'cortante');
eq('dano 6 − resist 3 − absorção +1 = 2', res.final, 2);
eq('vida após dano', a.system.recursos.vida, 5);
res = applyDamage(a, 6, 'fogo');
eq('dano de fogo ignora absorção cortante (6 − 3 = 3)', res.final, 3);
eq('cruzar 50% da vida dá +1 cansaço', a.system.recursos.cansaco, 1);
res = applyDamage(a, 8, 'contundente');
eq('vida chega a 0 → portas da morte', a.system.recursos.portasDaMorte, true);
eq('excesso vira grau de morte (8−3=5; vida 2 → excesso 3)', a.system.recursos.grauMorte, 3);
eq('0 de vida dá mais +1 cansaço', a.system.recursos.cansaco, 2);
res = applyDamage(a, 5, 'mental');
eq('dano mental usa resistência mental e não tira vida', [res.final, a.system.recursos.vida], [4, 0]);

seq(10, [1, 1, 1]);
const dr = deathRoll(a);
eq('rolagem de morte soma sucessos', a.system.recursos.sucessosMorte, 3);
eq('estabiliza com sucessos ≥ grau', !!a.system.condicoes.estabilizado, true);

// --- pontos de tempo ---
const b = createActor({ system: { dominios: { fortitude: 1, resiliencia: 1, mental: 1, controle: 0 }, atributos: { ritmo: 1 } } });
const cb = { acoes: 0, ptGastos: 0, criticosUsados: 0 };
eq('1ª ação custa 1 + extra 1', spendAction(cb, b, 1).cost, 2);
eq('2ª ação custa 2 + extra 1', spendAction(cb, b, 1).cost, 3);
eq('passou do máximo (3) → 2 críticos', cb.criticosUsados, 2);
processRoundStart(cb, b);
eq('críticos usados → +1 cansaço', b.system.recursos.cansaco, 1);
eq('PT na rodada seguinte: 3 − 1 cansaço − 2 penalidade', prepareDerived(b).pontosTempoMax, 0);
processRoundStart(cb, b);
eq('rodada sem críticos remove penalidade', prepareDerived(b).pontosTempoMax, 2);

b.system.condicoes.sangramento = 2; b.system.recursos.vida = 5;
processRoundStart(cb, b);
eq('sangramento tira vida e reduz 1', [b.system.recursos.vida, b.system.condicoes.sangramento], [3, 1]);

eq('duração: rodadas 1,2,3,5,7', [1, 2, 3, 5, 7].map(roundDurationSeconds), [5, 5, 10, 20, 40]);

b.system.recursos.sanidade = 2; b.system.condicoes.concentracao = 1;
const sm = loseSanity(b, 1);
eq('perder sanidade quebra concentração', !!b.system.condicoes.concentracao, false);

// --- absorção fixa × modificador (D40) ---
const c = createActor({ system: { dominios: { fortitude: 1, resiliencia: 2, mental: 1, controle: 0 } } });
const fisica = v => ({ cortante: v, contundente: v, compressao: v, perfurante: v, lacerante: v });
c.system.armaduras = [{ nome: 'Couraça', peso: 'leve', imobilidade: 1, absorcao: fisica(5), equipada: true }];
c.system.recursos.vida = 20;
eq('exemplo do autor: Física(5) no lugar da Res. Geral 3 → 8 − 5 = 3', applyDamage(c, 8, 'cortante').final, 3);
c.system.absorcao.fogo = 3;
eq('exemplo do autor: Fogo(+3) com Res. Geral 3 → 9 − 3 − 3 = 3', applyDamage(c, 9, 'fogo').final, 3);
eq('fixa menor que a Resistência não muda nada', (c.system.armaduras[0].absorcao = fisica(2), defesaContra(c, 'cortante').base), 3);
c.system.absorcaoFixa = { fisico: 4 };
eq('fixa da habilidade (Física 4) vale para cortante', defesaContra(c, 'cortante').base, 4);
c.system.armaduras[0].absorcao = fisica(6);
eq('entre várias fixas vale a maior', [defesaContra(c, 'cortante').base, defesaContra(c, 'cortante').fonteFixa], [6, 'Couraça']);
c.system.absorcao.fisico = 1;
eq('modificador soma em cima da fixa (6 + 1)', defesaContra(c, 'perfurante').total, 7);
eq('bloqueio entra como modificador', defesaContra(c, 'perfurante', { extra: 4 }).total, 11);
c.system.absorcao.fisico = -2;
eq('modificador negativo diminui (6 − 2)', defesaContra(c, 'perfurante').total, 4);
eq('fixa física não cobre fogo (Res. 3 + 3)', defesaContra(c, 'fogo').total, 6);
eq('ignorar Resistência mantém a fixa', defesaContra(c, 'cortante', { ignorarResistencia: true }).base, 6);
eq('imobilidade da armadura', prepareDerived(c).imobilidade, 1);
c.system.armaduras[0].equipada = false;
eq('armadura desequipada não conta (fica a fixa 4 da habilidade)', defesaContra(c, 'cortante').base, 4);

// --- recuperação ---
const e = createActor({ system: { dominios: { fortitude: 1, resiliencia: 2, mental: 1, controle: 0 }, atributos: { vitalidade: 3, raciocinio: 3 } } });
let dm = prepareDerived(e); // vida 9, sanidade 4
e.system.recursos.vida = 3; e.system.recursos.sanidade = 4;
rest(e, 'curta');
eq('curta em estado grave: +1 vida', e.system.recursos.vida, 4);
e.system.recursos.vida = 6; rest(e, 'curta');
eq('curta em estado leve: +3 vida', e.system.recursos.vida, 9);
e.system.recursos.vida = 0; e.system.recursos.portasDaMorte = true; rest(e, 'curta');
eq('curta em estado letal: não recupera', e.system.recursos.vida, 0);
e.system.recursos.portasDaMorte = false; e.system.recursos.vida = 3; rest(e, 'rapida');
eq('rápida em estado grave: não recupera', e.system.recursos.vida, 3);
e.system.recursos.vida = 7; e.system.recursos.cansaco = 2; rest(e, 'rapida');
eq('rápida em leve: +1 vida e −1 cansaço', [e.system.recursos.vida, e.system.recursos.cansaco], [8, 1]);
e.system.recursos.cansaco = 4; rest(e, 'curta');
eq('curta: cansaço 4 → 3', e.system.recursos.cansaco, 3);

// --- Grande Guerreiro e Mente de Ferro ---
const g = createActor({ system: { dominios: { fortitude: 1, resiliencia: 1, mental: 1, controle: 0 }, atributos: { ritmo: 2 } } });
g.system.recursos.cansaco = 5;
g.system.habilidades.push({ ref: 'humana-grande-guerreiro', nivel: 4 });
eq('Grande Guerreiro ignora redução de PT do cansaço', prepareDerived(g).pontosTempoMax, 4);
eq('Grande Guerreiro ignora Atordoado do cansaço 5', actionCost({ acoes: 0 }, g), 1);
g.system.habilidades.push({ ref: 'fator-mente-de-ferro' });
g.system.recursos.sanidade = 1;
const mf = loseSanity(g, 3);
eq('Mente de Ferro perde 1 a menos', g.system.recursos.sanidade, -1);

// --- Extra ---
eq('Extra(2) sem dado usa o dado do domínio', parseExtra('2', 8), [{ count: 2, faces: 8 }]);
eq('Extra(2d4) usa o dado indicado', parseExtra('2d4', 8), [{ count: 2, faces: 4 }]);
eq('Extras combinados', parseExtra('1d6 + 2', 10), [{ count: 1, faces: 6 }, { count: 2, faces: 10 }]);

// --- sincronização multiplayer ---
const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(c => [c, x[c]])) : x));
const same = (name, got, exp) => results.push({ name, ok: canon(got) === canon(exp), got, exp });

// casos compartilhados com o servidor (tools/testar_servidor.py roda os mesmos em Python)
const casos = await (await fetch('./sync-casos.json')).json();
for (const c of casos) same(`sync: ${c.nome}`, applyOps(clone(c.inicial), c.ops), c.esperado);

// diff + apply reproduz o estado novo
{
  const a = createActor({ nome: 'A' }), b = structuredClone(a);
  b.nome = 'B'; b.system.recursos.vida = 3; b.system.aptidoes.push({ id: 'atletismo', especializacao: '', nivel: 2 }); delete b.system.dados;
  const pares = [
    [{ atores: [a], chat: [] }, { atores: [b], chat: [{ id: 'm1', texto: 'oi' }] }],
    [{ l: [{ id: 'x' }, { id: 'y' }, { id: 'z' }] }, { l: [{ id: 'z' }, { id: 'x' }] }],          // reordenada: substitui
    [{ l: [{ id: 'x', v: 1 }, { id: 'y' }] }, { l: [{ id: 'w' }, { id: 'x', v: 2 }, { id: 'q' }] }],
    [{ l: [1, 2, 3] }, { l: [1, 5, 3, 4] }], [{ l: [{ v: 1 }, { v: 2 }] }, { l: [{ v: 1 }, { v: 3 }] }],
    [{ x: 1, y: { z: [] } }, { x: null, y: 'texto' }],
  ];
  pares.forEach(([x, y], i) => same(`diff+apply par ${i + 1}`, applyOps(clone(x), diff(x, y)), y));
  eq('sem mudança, sem operação', diff(clone(pares[0][1]), clone(pares[0][1])).length, 0);
  const ops = diff({ cena: { tokens: [{ id: 't', x: 1, y: 1 }] } }, { cena: { tokens: [{ id: 't', x: 4, y: 1 }] } });
  eq('mover token gera uma operação só no campo x', ops, [{ op: 'set', path: ['cena', 'tokens', { id: 't' }, 'x'], value: 4 }]);
  eq('mensagem nova no chat vira inserção identificada', diff({ chat: [{ id: 'a' }] }, { chat: [{ id: 'a' }, { id: 'b' }] })[0].op, 'ins');
  eq('ids repetidos: lista tratada por posição', keyOf([{ id: 'x' }, { id: 'x' }]), null);
}

// simulação de servidor + clientes (mesma regra do servidor.py)
function simServer() { return { estado: null, v: 0, lotes: {}, log: [] }; }
function srvReceive(srv, cliente, b) {
  if (b.lote <= (srv.lotes[cliente] || 0)) return;
  srv.lotes[cliente] = b.lote;
  for (const op of b.ops) {
    if (srv.estado == null) { if (op.op === 'set' && !op.path.length) srv.estado = clone(op.value); continue; }
    applyOps(srv.estado, [op]);
  }
  b.enviado = true;
  srv.log.push({ tipo: 'ops', v: ++srv.v, origem: cliente, lote: b.lote, ops: clone(b.ops) });
}
const sendAll = (srv, c) => { let b; while ((b = c.nextUnsent())) srvReceive(srv, c.cliente, b); };
const deliver = (srv, c) => { while (c.v < srv.v) c.receive(srv.log[c.v]); };
const join = (srv, cliente) => { const c = new SyncClient({}, cliente); c.start({ v: srv.v, estado: srv.estado }); return c; };
{
  const srv = simServer();
  const A = new SyncClient(emptyState(), 'A');
  eq('mesa nova: cliente envia o estado inicial', A.start({ v: 0, estado: null }), false);
  sendAll(srv, A); deliver(srv, A);
  A.state.cenas[0].tokens.push({ id: 't1', atorId: 'a1', x: 0, y: 0 }); A.flush(); sendAll(srv, A); deliver(srv, A);
  const B = join(srv, 'B');
  same('quem entra recebe a mesa', B.state, A.state);

  // os dois escrevem no chat ao mesmo tempo; o servidor recebe B antes de A
  A.state.chat.push({ id: 'mA', texto: 'oi' }); A.flush();
  B.state.chat.push({ id: 'mB', texto: 'olá' }); B.flush();
  sendAll(srv, B); sendAll(srv, A);
  deliver(srv, A); deliver(srv, B);
  eq('mensagens simultâneas: nenhuma se perde', srv.estado.chat.map(m => m.id).sort(), ['mA', 'mB']);
  same('mensagens simultâneas: A igual ao servidor', A.state, srv.estado);
  same('mensagens simultâneas: B igual ao servidor', B.state, srv.estado);

  // mesmo campo: o último que chega ao servidor vale para todos
  A.state.cenas[0].tokens[0].x = 3; A.flush();
  B.state.cenas[0].tokens[0].x = 5; B.flush();
  sendAll(srv, A); sendAll(srv, B);
  B.state.cenas[0].tokens[0].y = 2; // B continua mexendo antes de receber A
  deliver(srv, B);
  eq('B mantém a própria mudança pendente ao receber a de A', B.state.cenas[0].tokens[0].x, 5);
  B.flush(); sendAll(srv, B); deliver(srv, A); deliver(srv, B);
  same('conflito no mesmo campo: A converge', A.state, srv.estado);
  same('conflito no mesmo campo: B converge', B.state, srv.estado);
  eq('conflito no mesmo campo: vale o último recebido pelo servidor', [srv.estado.cenas[0].tokens[0].x, srv.estado.cenas[0].tokens[0].y], [5, 2]);

  // lote devolvido só sai da fila; reenvio duplicado é ignorado pelo servidor
  A.state.regras.teste = true; const lote = A.flush();
  srvReceive(srv, 'A', lote); srvReceive(srv, 'A', { ...lote });
  deliver(srv, A); deliver(srv, B);
  eq('reenvio do mesmo lote não duplica', srv.log.filter(m => m.origem === 'A' && m.lote === lote.lote).length, 1);
  eq('lote devolvido sai dos pendentes', A.pending.length, 0);

  // reconexão: o servidor já tinha recebido o lote, mas a devolução se perdeu
  B.state.atores.push({ id: 'n1', nome: 'NPC' }); const lb = B.flush(); srvReceive(srv, 'B', lb);
  B.state.atores[0].nome = 'NPC 2'; B.flush(); // ainda não enviado
  B.resync({ v: srv.v, estado: clone(srv.estado), lote: srv.lotes.B });
  eq('reconexão: lote já recebido sai dos pendentes', B.pending.map(b => b.lote), [lb.lote + 1]);
  eq('reconexão: mudança não enviada continua na tela', B.state.atores[0].nome, 'NPC 2');
  sendAll(srv, B); deliver(srv, A); deliver(srv, B);
  same('reconexão: A converge', A.state, srv.estado);
  same('reconexão: B converge', B.state, srv.estado);
  eq('mensagem fora de ordem pede o estado inteiro', A.receive({ tipo: 'ops', v: A.v + 2, ops: [] }), 'lacuna');
}

// diff: os mesmos casos que o servidor testa em Python (diff dos dois lados reproduz o estado novo)
const diffCasos = await (await fetch('./diff-casos.json')).json();
for (const c of diffCasos) same(`diff: ${c.nome}`, applyOps(clone(c.a), diff(c.a, c.b)), c.b);

// --- papéis e segurança ---
eq('HTML de mensagem: scripts e eventos somem', sanitize('<b>ok</b><img src=x onerror="alert(1)"><script>alert(2)</script><div class="effect" onclick="x()">d</div>'),
  '<b>ok</b>alert(2)<div class="effect">d</div>');
eq('HTML de mensagem: links viram texto', sanitize('<a href="javascript:x">clique</a>'), 'clique');
{
  const antes = { ...local };
  Object.assign(local, { mestre: false, jogadorId: 'ana' });
  const meu = { tipo: 'personagem', donos: ['ana'] }, outroPj = { tipo: 'personagem' }, npc = { tipo: 'npc' };
  eq('jogador: dono edita a ficha', [ownsActor(meu), sheetAccess(meu)], [true, 'editar']);
  eq('jogador: personagem de outro é só leitura', sheetAccess(outroPj), 'ver');
  eq('jogador: NPC fica fechado por padrão', sheetAccess(npc), 'nenhum');
  eq('jogador: mestre pode liberar a ficha do NPC', sheetAccess({ ...npc, permissao: 'ver' }), 'ver');
  local.mestre = true;
  eq('mestre edita tudo', sheetAccess(npc), 'editar');
  Object.assign(local, antes);
}

// --- cenas e tokens ---
{
  const velha = { versao: 1, atores: [], cena: { fundo: 'x', tamanhoQuadrado: 40, colunas: 10, linhas: 8, tokens: [{ id: 't', atorId: 'a', x: 1, y: 1 }], alvoId: 'a' }, chat: [] };
  const m = migrate(structuredClone(velha));
  eq('mesa antiga: vira uma cena só', [m.cenas.length, m.cenas[0].fundo, m.cenas[0].tokens.length, m.cenas[0].colunas], [1, 'x', 1, 10]);
  eq('mesa antiga: cena ativa definida e campos antigos removidos', [m.cenaAtiva === m.cenas[0].id, 'cena' in m, 'alvoId' in m.cenas[0]], [true, false, false]);
  eq('migrar de novo não muda nada', canon(migrate(structuredClone(m))), canon(m));
}
eq('distância: tokens 1×1 vizinhos de bloco', blockDistance({ x: 0, y: 0 }, { x: 2, y: 0 }), 1);
eq('distância: token 2×2 conta da borda', blockDistance({ x: 0, y: 0, tamanho: 2 }, { x: 2, y: 0 }), 1);
eq('distância: token 4×4 encostado = mesmo bloco (Curto)', blockDistance({ x: 0, y: 0, tamanho: 4 }, { x: 3, y: 3 }), 0);
eq('distância: token 4×4 até 2 blocos à direita', blockDistance({ x: 0, y: 0, tamanho: 4 }, { x: 6, y: 1 }), 2);

// --- áreas de efeito, régua e névoa ---
{
  const tok = (x, y, tamanho = 1) => ({ id: `${x},${y}`, x, y, tamanho });
  const circ = { forma: 'circulo', a: { x: 5.5, y: 5.5 }, b: { x: 7.5, y: 5.5 } }; // raio 2 quadrados
  eq('círculo: atinge quem tem o centro dentro', tokensInArea(circ, [tok(5, 5), tok(7, 5), tok(8, 5), tok(6, 6), tok(6, 7)]).map(t => t.id), ['5,5', '7,5', '6,6']);
  eq('círculo: token grande atingido pela ponta', tokensInArea(circ, [tok(8, 4, 2)]).length, 0);
  eq('círculo: token grande com um quadrado dentro', tokensInArea(circ, [tok(7, 4, 2)]).length, 1);
  const cone = { forma: 'cone', a: { x: 0.5, y: 0.5 }, b: { x: 6.5, y: 0.5 } }; // 45° no total
  eq('cone: em frente, dentro do alcance', [insideArea(cone, { x: 5.5, y: 0.5 }), insideArea(cone, { x: 5.5, y: 2.5 })], [true, true]);
  eq('cone: fora dos 22,5° de cada lado e além do alcance', [insideArea(cone, { x: 3.5, y: 3.5 }), insideArea(cone, { x: 7.5, y: 0.5 }), insideArea(cone, { x: -1.5, y: 0.5 })], [false, false, false]);
  const linha = { forma: 'linha', a: { x: 0.5, y: 0.5 }, b: { x: 0.5, y: 6.5 } };
  eq('linha: um quadrado de largura', [insideArea(linha, { x: 0.5, y: 3.5 }), insideArea(linha, { x: 1.5, y: 3.5 })], [true, false]);
  eq('quadrado: lado pelo maior deslocamento', [insideArea({ forma: 'quadrado', a: { x: 4.5, y: 4.5 }, b: { x: 6.5, y: 5.5 } }, { x: 2.5, y: 6.5 })], [true]);
  eq('área: tamanho medido como a régua (diâmetro 4 quadrados = 2 blocos)', areaExtent(circ), 2);
  // D37: tamanho em zona = limite de cima (as pontas ficam N blocos distantes)
  eq('zona → blocos pelo limite de cima', ['C', 'D', 'L', 'ML', 'EL'].map(zoneBlocks), [0, 1, 3, 7, 15]);
  const cL = { forma: 'circulo', ...fixedArea('circulo', 'L', { x: 9.3, y: 8.6 }) };
  eq('círculo diâmetro L: 4 blocos, centro num canto de bloco', [cL.a, cL.b.x - cL.a.x, areaExtent(cL)], [{ x: 10, y: 8 }, 4, 3]);
  const qC = { forma: 'quadrado', ...fixedArea('quadrado', 'C', { x: 4.2, y: 4.9 }) };
  const qCatinge = [];
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) if (insideArea(qC, { x: x + 0.5, y: y + 0.5 })) qCatinge.push(`${x},${y}`);
  eq('quadrado lado C: exatamente um bloco', qCatinge, ['4,4', '4,5', '5,4', '5,5']);
  const qD = { forma: 'quadrado', ...fixedArea('quadrado', 'D', { x: 4.6, y: 4.6 }) };
  eq('quadrado lado D: 2×2 blocos alinhados', [qD.a, [{ x: 1.5, y: 1.5 }, { x: 2.5, y: 4.5 }, { x: 5.5, y: 5.5 }].map(p => insideArea(qD, p))], [{ x: 4, y: 4 }, [false, true, true]]);
  const lL = { forma: 'linha', ...fixedArea('linha', 'L', { x: 0.7, y: 0.4 }, { x: 20.7, y: 0.4 }) };
  const lLatinge = [];
  for (let x = 0; x < 12; x++) for (let y = 0; y < 4; y++) if (insideArea(lL, { x: x + 0.5, y: y + 0.5 })) lLatinge.push(`${x},${y}`);
  eq('linha distância L: uma fileira de 4 blocos inteiros a partir do bloco clicado', [lL.a, lL.b, areaExtent(lL), lLatinge.length, lLatinge.includes('0,0'), lLatinge.includes('7,1'), lLatinge.includes('8,0')], [{ x: 0, y: 1 }, { x: 8, y: 1 }, 3, 16, true, true, false]);
  const coneD = { forma: 'cone', ...fixedArea('cone', 'D', { x: 2.2, y: 2.2 }, { x: 2.2, y: 2.2 }) };
  eq('cone sem arrasto aponta para a direita, altura D', [coneD.a, coneD.b, insideArea(coneD, { x: 5.5, y: 3.5 }), insideArea(coneD, { x: 6.5, y: 3.5 })], [{ x: 3, y: 3 }, { x: 6, y: 3 }, true, false]);
  eq('régua com vários pontos soma os trechos', pathBlocks([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 6 }]), 5);
  const nv = { ativa: true, revelado: { '3,3': 1 } };
  eq('névoa: token só aparece com algum quadrado revelado', [tokenVisible(nv, tok(3, 3)), tokenVisible(nv, tok(2, 2, 2)), tokenVisible(nv, tok(5, 5)), tokenVisible({ ativa: false }, tok(5, 5))], [true, true, false, true]);
  eq('borracha acerta a linha perto e erra longe', [hitDrawing({ tipo: 'linha', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }, { x: 2, y: 0.2 }), hitDrawing({ tipo: 'linha', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }, { x: 2, y: 1 })], [true, false]);
  eq('borracha no desenho livre', hitDrawing({ tipo: 'livre', pts: [0, 0, 1, 1, 2, 1] }, { x: 1.5, y: 1.1 }), true);
}

// --- gerador de imagens: texto do pedido ---
{
  const cal = (await import('../js/system/config.js')).CONFIG.gerador;
  eq('glossário: português vira inglês, nomes ficam', traduzir('Taverna escura com lareira acesa, Valdric e mesas de madeira', cal.glossario),
    'dark tavern with lit fireplace, Valdric and wooden tables');
  eq('glossário: expressões primeiro e plural/feminino', traduzir('elfa arqueira de cabelo prateado no pôr do sol. Floresta sombria', cal.glossario),
    'elf woman archer with silver hair in sunset, dark forest');
  eq('glossário: plural de substantivo, adjetivo não', traduzir('elfas guerreiras, lobos cinzentos e ruínas antigas', cal.glossario), 'elf women warriors, grey wolves and ancient ruins');
  eq('glossário: ordem do inglês (material vira prefixo; o resto vira "with")', traduzir('machado de batalha, mago de túnica preta, escudo de madeira, taverna de pedra', cal.glossario),
    'battle axe, wizard with black tunic, wooden shield, stone tavern');
  const pers = [{ id: 'p1', nome: 'Aria', url: '/a.png', descricao: 'elfa de capa verde.' }, { id: 'p2', nome: 'Bandido Caolho', url: '/b.png' }, { id: 'p3', nome: 'Ari', url: '/c.png' }];
  eq('menções: @Nome com espaço, sem confundir Ari com Aria', mencoes('@Aria luta com @bandido caolho e @Ari; e-mail@x', pers).map(p => p.id), ['p1', 'p2', 'p3']);
  eq('trocar menções', trocarMencoes('@Aria e @Bandido Caolho', pers, p => `[${p.id}]`), '[p1] e [p2]');
  const cen = montarPedido({ modo: 'cenario', texto: 'taverna escura', estilo: 'aquarela', quantidade: 2 }, cal);
  eq('cenário: SDXL em paisagem com o texto-base', [cen.pedido.modelo, cen.pedido.largura, cen.pedido.altura, cen.pedido.quantidade, cen.pedido.positivo.startsWith('fantasy environment concept art, wide establishing shot of dark tavern'), /watercolor/.test(cen.pedido.positivo), /people/.test(cen.pedido.negativo)],
    ['sdxl', 1344, 768, 2, true, true, true]);
  const mapa = montarPedido({ modo: 'cenario', enquadramento: 'mapa', texto: 'masmorra' }, cal);
  eq('cenário › mapa visto de cima: quadrado e vista de cima', [mapa.pedido.largura, mapa.pedido.altura, /top-down battle map/.test(mapa.pedido.positivo)], [1024, 1024, true]);
  eq('mapa de batalha: LoRA de mapas com gatilho, 30 passos e CFG 3,5', [mapa.pedido.loras, mapa.pedido.positivo.startsWith('dnd battle map, top down view, 2d, '), mapa.pedido.passos, mapa.pedido.cfg, mapa.pedido.refinar, chaveDuracao(mapa.pedido)],
    [[{ id: 'battlemaps', peso: 0.8 }], true, 30, 3.5, null, 'sdxl+30p']);
  const cidade = montarPedido({ modo: 'cenario', enquadramento: 'cidade', texto: 'vila com muralhas' }, cal);
  eq('cidade vista de cima: LoRA de vilas, amostragem normal', [cidade.pedido.loras.map(l => l.id), cidade.pedido.passos, /top-down fantasy town map/.test(cidade.pedido.positivo)], [['vila'], 6, true]);
  eq('cenário comum: sem LoRA', cen.pedido.loras, []);
  const rpg = montarPedido({ modo: 'personagem', texto: 'meio-orc ladino', estilo: 'rpg' }, cal);
  eq('estilo Retrato de RPG: LoRA de NPC com o gatilho npcp no começo', [rpg.pedido.loras.map(l => l.id), rpg.pedido.positivo.startsWith('npcp, '), rpg.pedido.passos, chaveDuracao(rpg.pedido)], [['npc'], true, 6, 'sdxl+refinar+6p']);
  const mapaRpg = montarPedido({ modo: 'cenario', enquadramento: 'mapa', texto: 'x', estilo: 'dnd' }, cal);
  eq('LoRA do enquadramento e do estilo juntos', mapaRpg.pedido.loras.map(l => l.id), ['battlemaps', 'dnd']);
  const per = montarPedido({ modo: 'personagem', texto: 'anão ferreiro', nome: 'Borin' }, cal);
  eq('personagem: retrato, vira item "personagem" com a aparência', [per.pedido.modelo, per.pedido.altura > per.pedido.largura, per.item.tipo, per.item.nome, per.item.descricao, /plain light grey studio background/.test(per.pedido.positivo)],
    ['sdxl', true, 'personagem', 'Borin', 'anão ferreiro', true]);
  const sem = montarPedido({ modo: 'cena', texto: 'uma batalha', personagens: pers }, cal);
  eq('cena sem referência: usa o SDXL', sem.pedido.modelo, 'sdxl');
  const cena = montarPedido({ modo: 'cena', texto: '@Aria enfrenta @Bandido Caolho na ponte', personagens: pers, cenarioRef: { id: 'i1', nome: 'Ponte', url: '/p.png' } }, cal);
  eq('Qwen não usa LoRA de SDXL', montarPedido({ modo: 'cena', texto: '@Aria', personagens: pers, estilo: 'rpg' }, cal).pedido.loras, []);
  eq('cena com @: Qwen, refs na ordem e cenário por último', [cena.pedido.modelo, cena.pedido.refs, cena.pedido.passos, cena.pedido.cfg], ['qwen', ['/a.png', '/b.png', '/p.png'], 4, 1]);
  eq('cena com @: o texto cita cada imagem', [/Picture 1 shows Aria \(elfa de capa verde\)/.test(cena.pedido.positivo), /Bandido Caolho \(the character in Picture 2\)/.test(cena.pedido.positivo),
    /Picture 3 shows the location/.test(cena.pedido.positivo), /Keep each character's face/.test(cena.pedido.positivo)], [true, true, true, true]);
  const muitos = montarPedido({ modo: 'cena', texto: '@Aria @Ari @Bandido Caolho', personagens: pers, cenarioRef: { id: 'i1', url: '/p.png' } }, cal);
  eq('cena: no máximo 3 imagens (2 personagens + cenário)', [muitos.pedido.refs.length, muitos.avisos.length], [3, 1]);
  eq('texto final editado à mão vale', montarPedido({ modo: 'cenario', texto: 'x', positivoFinal: 'my own prompt' }, cal).pedido.positivo, 'my own prompt');
  eq('semente fixa', montarPedido({ modo: 'cenario', texto: 'x', semente: '42' }, cal).pedido.semente, 42);

  // personagem: pedido primeiro e com peso, gênero e traços de raça (testado no ComfyUI em 2026-12-09)
  const pc = cal.personagens;
  eq('gênero pelo português', ['elfa arqueira', 'mago elfo', 'anã guerreira', 'elfa e anão', 'druida'].map(t => generoDoTexto(t, pc)),
    ['feminino', 'masculino', 'feminino', null, null]);
  eq('traços: half-elf não conta como elf', tracosDoTexto('half-elf bard', pc.racas).positivo.length, 1);
  eq('traços: anão ganha corpo atarracado e evita orelha de elfo', [/stocky/.test(tracosDoTexto('dwarf smith', pc.racas).positivo[0]), /pointed ears/.test(tracosDoTexto('dwarf smith', pc.racas).negativo[0])], [true, true]);
  const elfo = montarPedido({ modo: 'personagem', texto: 'Um mago elfo, com túnica preta e chapéu preto' }, cal);
  eq('personagem: o pedido vem primeiro, com peso', /^\(.*wizard elf.*:1\.3\), \(male, man:1\.2\), \(pointed elf ears/.test(elfo.pedido.positivo), true);
  const ana = montarPedido({ modo: 'personagem', texto: 'anã guerreira com machado' }, cal);
  eq('personagem feminina evita barba; anã evita orelha de elfo', [/beard/.test(ana.pedido.negativo), /pointed ears/.test(ana.pedido.negativo), /female, woman/.test(ana.pedido.positivo)], [true, true, true]);
  const chifres = montarPedido({ modo: 'personagem', texto: 'anã com chifres' }, cal);
  eq('negativo não briga com o pedido (pediu chifres)', /horns/.test(chifres.pedido.negativo), false);
  eq('refinamento: ligado no Personagem, desligado no Cenário, desligável', [!!elfo.pedido.refinar, !!cen.pedido.refinar, !!montarPedido({ modo: 'personagem', texto: 'x', refinar: false }, cal).pedido.refinar, cena.pedido.refinar],
    [true, false, false, null]);
}

// --- música: fila e linha do tempo (todos calculam a mesma faixa) ---
{
  const f = (id, duracao) => ({ itemId: id, nome: id, fonte: 'arquivo', url: '/x.mp3', ...(duracao && { duracao }) });
  const m = { fila: [f('a', 10), f('b', 20), f('c', 30)], tocando: true, desde: 1000, repetir: true };
  eq('formato antigo vira fila de uma', normalizarMusica({ url: '/x.mp3', nome: 'X', itemId: 'i', tocando: true }).fila, [{ itemId: 'i', nome: 'X', fonte: 'arquivo', url: '/x.mp3' }]);
  eq('sem música', [normalizarMusica(null), normalizarMusica({ fila: [] })], [null, null]);
  eq('posição: tocando conta do início; pausada fica parada', [posicaoNaFila(m, 16000), posicaoNaFila({ ...m, tocando: false, pausadoEm: 7 }, 99999)], [15, 7]);
  eq('faixa pela posição', [ondeNaFila(m, 5), ondeNaFila(m, 15), ondeNaFila(m, 59)].map(w => [w.i, w.offset]), [[0, 5], [1, 5], [2, 29]]);
  eq('repetir: dá a volta na lista', [ondeNaFila(m, 65).i, ondeNaFila(m, 65).offset], [0, 5]);
  eq('sem repetir: termina', ondeNaFila({ ...m, repetir: false }, 65).fim, true);
  eq('duração desconhecida segura a fila naquela faixa', [ondeNaFila({ ...m, fila: [f('a', 10), f('b'), f('c', 30)] }, 35).i, ondeNaFila({ ...m, fila: [f('a', 10), f('b'), f('c', 30)] }, 35, { b: 20 }).i], [1, 2]);
  eq('uma faixa só, sem duração: o player repete', ondeNaFila({ ...m, fila: [f('a')] }, 500), { i: 0, offset: 500, fim: false });
  eq('início de cada faixa', [0, 1, 2].map(i => inicioDaFaixa(m, i)), [0, 10, 30]);
  const ordem = embaralhar([1, 2, 3, 4, 5], 2, () => 0.3);
  eq('aleatório mantém a escolhida na frente e não perde nenhuma', [ordem[0], [...ordem].sort().join()], [3, '1,2,3,4,5']);
  eq('duração legível', [formatarDuracao(65), formatarDuracao(3723), formatarDuracao(0)], ['1:05', '1:02:03', '0:00']);
  eq('faixa do YouTube guarda o vídeo, não a URL', faixaDoItem({ id: 'y', nome: 'T', fonte: 'youtube', videoId: 'abc', url: 'https://youtube.com/watch?v=abc', duracao: 90 }),
    { itemId: 'y', nome: 'T', fonte: 'youtube', videoId: 'abc', duracao: 90 });
}

// --- criação de token ---
{
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const img = document.createElement('canvas'); img.width = 40; img.height = 80;
  const ic = img.getContext('2d'); ic.fillStyle = '#00ff00'; ic.fillRect(0, 0, 40, 80);
  Object.assign(img, { naturalWidth: 40, naturalHeight: 80 }); // como se fosse uma <img> carregada
  desenharToken(ctx, 128, img, { forma: 'circulo', estilo: 'ornada', cor: 'ouro', espessura: 0.08, zoom: 1, dx: 0, dy: 0, fundo: '#000' });
  const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
  eq('token: centro mostra a imagem', px(64, 64).slice(0, 3), [0, 255, 0]);
  eq('token: canto fica transparente (fora do círculo)', px(2, 2)[3], 0);
  const borda = px(64, 3);
  eq('token: a borda é opaca e dourada', [borda[3], borda[0] > borda[2]], [255, true]);
}

// --- desfazer / refazer ---
{
  setSyncHook(() => {}); // não salvar nada no navegador durante os testes
  replaceState(emptyState());
  initHistory();
  const sc = () => state.cenas[0];
  update(() => sc().tokens.push({ id: 'h1', atorId: 'a', x: 0, y: 0, tamanho: 1 })); checkpoint();
  update(() => { sc().tokens[0].x = 5; }); checkpoint();
  update(() => state.chat.push({ id: 'c1', texto: 'rolagem' }));
  // mudança de outro jogador: não entra no meu desfazer
  const remota = [{ op: 'set', path: ['regras', 'remota'], value: true }];
  applyOps(state, remota); remoteApplied(remota);
  undo();
  eq('desfazer: volta a posição do token', sc().tokens[0]?.x, 0);
  undo();
  eq('desfazer de novo: remove o token adicionado', sc().tokens.length, 0);
  eq('desfazer não apaga o chat', state.chat.length, 1);
  eq('desfazer não mexe no que outro jogador mudou', state.regras.remota, true);
  eq('nada mais para desfazer', undo(), false);
  redo(); redo();
  eq('refazer: token volta na posição nova', [sc().tokens.length, sc().tokens[0]?.x], [1, 5]);
  update(() => { sc().tokens[0].y = 3; });
  eq('mudança nova limpa o refazer', redo(), false);
  update(() => { sc().tokens[0].y = 4; }); // junta com a anterior (digitação/arrasto seguidos)
  undo();
  eq('mudanças seguidas viram um passo só', sc().tokens[0].y, 0);
}

// --- ações automatizadas da ficha (system/acoes.js) ---
{
  eq('queda: até 2 m não fere', [danoQueda(0), danoQueda(2)], [0, 0]);
  eq('queda: 1 por metro depois de 2 m', danoQueda(10), 8);
  eq('queda: limite de 200 m', danoQueda(5000), 198);
  eq('queda: 2 evitados por sucesso', mitigacaoQueda(3), 6);
  eq('queda: cada redução de ND soma 1 por sucesso', mitigacaoQueda(3, 2), 12);
  eq('cabeça: 0 sucessos nocauteia', resultadoCabeca(0), { nocaute: true, rodadas: 0 });
  eq('cabeça: 1 sucesso = Atordoado 2 rodadas', resultadoCabeca(1), { nocaute: false, rodadas: 2 });
  eq('cabeça: 3+ sucessos não atordoa', resultadoCabeca(4).rodadas, 0);
  const comAnti = n => ({ system: { habilidades: [{ ref: 'humana-antidesarme', nivel: n }] } });
  eq('desarme: margem normal 3', margemDesarme({ system: { habilidades: [] } }), 3);
  eq('desarme: Antidesarme 1 e 2', [margemDesarme(comAnti(1)), margemDesarme(comAnti(2))], [5, 7]);
  eq('desarme: Antidesarme 3 impede', margemDesarme(comAnti(3)), Infinity);
  eq('contexto: bloqueio e esquiva são reação', [contextoDaAcao('bloqueio:0'), contextoDaAcao('esquiva')], [['reacao'], ['reacao']]);
  eq('contexto: variações do ataque são ataque', contextoDaAcao('ataque:1:preciso'), ['ataque']);
  eq('D38: nenhuma aptidão tem atributo padrão', Object.values(CONFIG.aptidaoById).some(a => 'atributoSugerido' in a), false);

  const g = createActor({ system: { dominios: { fortitude: 2, resiliencia: 1, mental: 1, controle: 0 } } });
  g.system.armas = [{ nome: 'Espada', atributo: 'forca', impacto: 2, bloqueio: 0, dano: 'cortante', aptIndex: '' },
    { nome: 'Escudo', atributo: 'forca', impacto: 1, bloqueio: 2, dano: 'contundente', aptIndex: '' }];
  g.system.aptidoes.push({ id: 'percepcao', nivel: 1 });
  const pIdx = g.system.aptidoes.length - 1;
  eq('atalhos padrão: ataques, bloqueio com escudo, esquiva, percepção', atalhosPadrao(g), ['ataque:0', 'ataque:1', 'bloqueio:1', 'esquiva', `apt:${pIdx}`]);
  const ids = listarAcoes(g).flatMap(x => x.acoes.map(a => a.id));
  eq('manobras usam a primeira arma', ['ataque:0:preciso', 'ataque:0:extrema', 'empurrao:0', 'desarmar:0', 'agarrar'].every(i => ids.includes(i)), true);
  eq('lista tem um teste por atributo', ids.filter(i => i.startsWith('attr:')).length, Object.keys(CONFIG.sistema.atributos).length);
  eq('rolagem de morte só nas portas da morte', ids.includes('morte'), false);
  g.system.recursos.portasDaMorte = true;
  eq('nas portas da morte o atalho de morte vem primeiro', atalhosDoPersonagem(g)[0].id, 'morte');
  g.system.recursos.portasDaMorte = false;
  g.system.atalhos = ['esquiva', { id: 'custom:x', nome: 'Meu teste', preset: {} }, 'ataque:9'];
  eq('atalhos escolhidos (os que não existem mais somem)', atalhosDoPersonagem(g).map(a => a.id), ['esquiva', 'custom:x']);
  eq('atalho salvo do diálogo de rolagem', acharAcao(g, 'custom:x').nome, 'Meu teste');

  g.system.condicoes = { distraido: true };
  eq('Distraído: desvantagem só em reação/percepção', [autoPenalties(g, 'fortitude', ['reacao']).desvantagem, autoPenalties(g, 'fortitude', ['ataque']).desvantagem], [1, 0]);
  g.system.condicoes = { restringido: 2 };
  eq('Restringido 2: desvantagem em ataque', autoPenalties(g, 'fortitude', ['ataque']).desvantagem, 1);
  g.system.condicoes = { restringido: 1 };
  eq('Restringido 1: sem desvantagem', autoPenalties(g, 'fortitude', ['ataque']).desvantagem, 0);
  g.system.condicoes = { deitado: 0 };
  eq('Deitado: Vantagem(1) em furtividade', autoPenalties(g, 'fortitude', contextoDaAptidao('furtividade')).vantagem, 1);
  g.system.condicoes = { cego: 3 };
  eq('Cego 3: Desvantagem(2) em percepção', autoPenalties(g, 'mental', contextoDaAptidao('percepcao')).desvantagem, 2);
}

// --- livro de regras (markdown da tela de início) ---
{
  eq('âncora sem acento', ancora('2.3 Resistência Geral'), '2-3-resistencia-geral');
  eq('inline: negrito, itálico e código', inline('**a** *b* `c*d*`'), '<b>a</b> <i>b</i> <code>c*d*</code>');
  eq('inline: HTML do texto é escapado', inline('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  eq('inline: link de capítulo vira rota interna', inline('[Combate](02-combate.md#absorcao)', h => '#livro/' + h.replace('.md#', '/')), '<a href="#livro/02-combate/absorcao">Combate</a>');
  eq('inline: link recusado vira texto', inline('[x](javascript:void)', () => ''), 'x');
  const r = markdown('# Título\n\nUm parágrafo\ncontinua.\n\n## Seção\n## Seção\n\n- um\n- dois\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n> nota');
  eq('markdown: títulos com âncora única', r.titulos.map(t => t.id), ['titulo', 'secao', 'secao-2']);
  eq('markdown: parágrafo junta as linhas', r.html.includes('<p>Um parágrafo continua.</p>'), true);
  eq('markdown: lista', r.html.includes('<ul><li>um</li><li>dois</li></ul>'), true);
  eq('markdown: tabela com alinhamento', r.html.includes('<td style="text-align:right">2</td>'), true);
  eq('markdown: citação', r.html.includes('<blockquote><p>nota</p></blockquote>'), true);
  eq('texto puro para a busca', textoPuro('**Dano** [fixo](x.md) | `d6`'), 'Dano fixo d6');
}

// --- saída ---
const fails = results.filter(x => !x.ok);
document.title = fails.length ? `FALHOU ${fails.length}` : `OK ${results.length}`;
document.getElementById('out').innerHTML = `<p><b>${results.length - fails.length}/${results.length}</b> testes passaram.</p>` +
  results.map(x => `<pre class="${x.ok ? 'ok' : 'fail'}">${x.ok ? '✓' : '✗'} ${x.name}${x.ok ? '' : ` — obtido ${JSON.stringify(x.got)}, esperado ${JSON.stringify(x.exp)}`}</pre>`).join('');
