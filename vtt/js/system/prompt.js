// Gerador de imagens: monta o pedido a partir do que o mestre escreveu (funções puras, testadas em tests.js).
// Calibração em data/gerador.json. O servidor (gerador.py) transforma o pedido num fluxo do ComfyUI.

const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const IRREGULARES = { man: 'men', woman: 'women', child: 'children', wolf: 'wolves', elf: 'elves', dwarf: 'dwarves', knife: 'knives', mouse: 'mice', foot: 'feet', tooth: 'teeth', thief: 'thieves', leaf: 'leaves', shelf: 'shelves', undead: 'undead', armor: 'armor', fish: 'fish', sheep: 'sheep' };
/** Plural da \u00faltima palavra de uma tradu\u00e7\u00e3o ("elf woman" -> "elf women"); adjetivos/vazios ficam como est\u00e3o. */
function pluralIngles(t) {
  if (!t || /\s(and|with|in)\s/.test(t)) return t;
  return t.replace(/(\w+)$/, w => IRREGULARES[w] || (/(s|x|ch|sh)$/.test(w) ? w + 'es' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's'));
}

/** Tradução palavra a palavra (o SDXL entende bem só inglês). Palavras desconhecidas passam como estão. */
export function traduzir(texto, glossario) {
  if (!glossario) return texto;
  const exp = Object.entries(glossario.expressoes || {}).filter(([k]) => !k.startsWith('_'))
    .map(([k, v]) => [semAcento(k), v]).sort((a, b) => b[0].length - a[0].length);
  const mapa = o => new Map(Object.entries(o || {}).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [semAcento(k), v]));
  const pal = mapa(glossario.palavras), adj = mapa(glossario.adjetivos);
  // [forma em português, é plural?]: plural em português vira plural em inglês (mesas -> tables); adjetivo não varia
  const materiais = new Set((glossario.materiais || []).map(semAcento));
  // -> { t: tradução, tipo: 'adj' | 'subst' | 'de' | 'outro', pt } ou null
  const achar = w => {
    for (const t of [w, w.replace(/s$/, ''), w.replace(/a$/, 'o'), w.replace(/as$/, 'o'), w.replace(/es$/, ''), w.replace(/eis$/, 'el'), w.replace(/is$/, 'l')]) if (adj.has(t)) return { t: adj.get(t), tipo: 'adj' };
    if (w === 'de') return { t: '', tipo: 'de' };
    const tentativas = [[w, false], [w.replace(/a$/, 'o'), false], [w.replace(/s$/, ''), true], [w.replace(/es$/, ''), true], [w.replace(/as$/, 'os'), false],
      [w.replace(/as$/, 'o'), true], [w.replace(/oes$/, 'ao'), true], [w.replace(/aes$/, 'ao'), true], [w.replace(/ais$/, 'al'), true], [w.replace(/eis$/, 'el'), true], [w.replace(/is$/, 'l'), true]];
    for (const [t, plural] of tentativas) if (t !== w || !plural) {
      if (!pal.has(t)) continue;
      const v = pal.get(t);
      return { t: plural && t !== w ? pluralIngles(v) : v, tipo: !v ? 'outro' : /^(with|and|in|on|of|at|holding|wearing|the|a|an|or|by|from|to|under|over|near)$/.test(v) ? 'outro' : 'subst', pt: t };
    }
    return null;
  };
  /** Ordem do inglês: "chapéu preto" → "black hat"; "machado de batalha" → "battle axe"; "mago de túnica preta" → "wizard with black tunic". */
  const ordenar = toks => {
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      let x = toks[i];
      if (x.tipo === 'subst' && toks[i + 1]?.tipo === 'de' && toks[i + 2]?.tipo === 'subst') {
        const n2 = toks[i + 2], comAdj = toks[i + 3]?.tipo === 'adj';
        if (materiais.has(n2.pt) && !comAdj) { x = { t: `${n2.t} ${x.t}`, tipo: 'subst' }; i += 2; }
        else { out.push(x, { t: 'with', tipo: 'outro' }); i += 1; continue; }
      }
      if (x.tipo === 'subst') { // adjetivos depois do substantivo vão para antes dele
        if (toks[i + 1]?.tipo === 'de' && toks[i + 2]?.tipo === 'adj') i++; // "mesas de madeira" (wooden) → "wooden tables"
        const adjs = [];
        while (toks[i + 1]?.tipo === 'adj') adjs.push(toks[++i].t);
        if (adjs.length) x = { t: [...adjs.reverse(), x.t].filter(Boolean).join(' '), tipo: 'subst' };
      }
      out.push(x);
    }
    return out;
  };
  return texto.split(/([,.;:!?()\n]+)/).map(trecho => {
    if (/^[,.;:!?()\n]+$/.test(trecho)) return ', ';
    let t = ' ' + semAcento(trecho).replace(/\s+/g, ' ') + ' ';
    const orig = ' ' + trecho.replace(/\s+/g, ' ') + ' ';
    // expressões: troca no texto sem acento, mantendo um marcador para não traduzir de novo
    const feitas = [];
    for (const [k, v] of exp) {
      const re = new RegExp(`(?<=\\s)${k.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?=\\s)`, 'g');
      t = t.replace(re, () => { feitas.push([v, k.startsWith('de ') ? 'adj' : 'subst']); return `\u0001${feitas.length - 1}\u0001`; });
    }
    const palavrasOrig = orig.trim().split(' ');
    const semOrig = palavrasOrig.map(semAcento);
    const toks = t.trim().split(' ').map(w => {
      const m = /^\u0001(\d+)\u0001$/.exec(w);
      if (m) return { t: feitas[+m[1]][0], tipo: feitas[+m[1]][1] }; // "de madeira" (wooden) age como adjetivo
      if (w.startsWith('@')) return { t: palavrasOrig[semOrig.indexOf(w)] ?? w, tipo: 'outro' }; // menção: o nome fica como está
      const tr = achar(w);
      if (tr != null) return tr;
      const i = semOrig.indexOf(w);
      return { t: i >= 0 ? palavrasOrig[i] : w, tipo: 'outro' }; // nome próprio ou palavra em inglês: mantém como foi escrito
    });
    return ordenar(toks).map(x => x.t).filter(Boolean).join(' ');
  }).join('').replace(/\s+,/g, ',').replace(/,\s*,+/g, ',').replace(/\s{2,}/g, ' ').trim().replace(/^,|,$/g, '').trim();
}

/** @Nome no texto -> personagens da biblioteca citados (na ordem em que aparecem). Nomes com espaço funcionam. */
export function mencoes(texto, personagens) {
  const lista = [...personagens].filter(p => p.nome).sort((a, b) => b.nome.length - a.nome.length);
  const achados = [];
  const s = semAcento(texto);
  for (let i = s.indexOf('@'); i >= 0; i = s.indexOf('@', i + 1)) {
    const resto = s.slice(i + 1);
    const p = lista.find(p => resto.startsWith(semAcento(p.nome)) && !/[a-z0-9]/.test(resto[p.nome.length] || ''));
    if (p && !achados.includes(p)) achados.push(p);
  }
  return achados;
}

/** Troca @Nome por um texto (ex.: "Aria (the character in Picture 1)"). */
export function trocarMencoes(texto, personagens, fn) {
  const lista = [...personagens].filter(p => p.nome).sort((a, b) => b.nome.length - a.nome.length);
  let out = '', i = 0;
  while (i < texto.length) {
    if (texto[i] === '@') {
      const resto = semAcento(texto.slice(i + 1));
      const p = lista.find(p => resto.startsWith(semAcento(p.nome)) && !/[a-z0-9]/.test(resto[p.nome.length] || ''));
      if (p) { out += fn(p); i += 1 + p.nome.length; continue; }
    }
    out += texto[i++];
  }
  return out;
}

const preencher = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** Gênero pelo texto em português ('feminino' | 'masculino' | null se não der para saber ou se houver os dois). */
export function generoDoTexto(texto, cal) {
  const pal = new Set(semAcento(texto || '').split(/[^a-z-]+/).filter(Boolean));
  const tem = g => (cal?.genero?.[g]?.palavras || []).some(p => pal.has(p));
  const f = tem('feminino'), m = tem('masculino');
  return f === m ? null : f ? 'feminino' : 'masculino';
}

/** Traços de raça/idade pela tradução em inglês: { positivo: [], negativo: [] } (chaves mais longas primeiro). */
export function tracosDoTexto(ingles, racas) {
  let resto = ` ${(ingles || '').toLowerCase()} `;
  const pos = [], neg = [];
  const chaves = Object.keys(racas || {}).filter(k => !k.startsWith('_')).sort((a, b) => b.length - a.length);
  for (const k of chaves) {
    const re = new RegExp(`(?<![\\w-])${k.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?![\\w-])`);
    if (!re.test(resto)) continue;
    resto = resto.replace(re, ' ');
    if (racas[k].positivo) pos.push(racas[k].positivo);
    if (racas[k].negativo) neg.push(racas[k].negativo);
  }
  return { positivo: pos, negativo: neg };
}

/** Tira do negativo os termos que o próprio pedido cita (ex.: pediu "horns" → não evita "horns"). */
function semConflito(negativos, pedido) {
  const p = ` ${pedido.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  return negativos.join(', ').split(/\s*,\s*/).filter(t => t && !t.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2).some(w => p.includes(` ${w} `) || p.includes(` ${w}s `)));
}

/** Modo Personagem (SDXL): o pedido primeiro e com peso, depois gênero, traços e o enquadramento. */
function textoDePersonagem(texto, assunto, enq, estilo, cal) {
  const pc = cal.personagens || {};
  const gen = generoDoTexto(texto, pc), g = gen ? pc.genero[gen] : null;
  const tr = tracosDoTexto(assunto, pc.racas);
  const positivo = [`(${assunto}:${pc.peso || 1.3})`, g?.positivo, ...tr.positivo, enq.prefixo, enq.sufixo, estilo.sdxl].filter(Boolean).join(', ');
  const negativo = [...new Set(semConflito([g?.negativo, ...tr.negativo, enq.negativo].filter(Boolean), assunto))].join(', ');
  return { positivo, negativo };
}

/**
 * Monta o pedido para o servidor.
 * escolha: { modo, enquadramento, estilo, proporcao, texto, personagens (itens da biblioteca citáveis),
 *            cenarioRef (item ou null), extraRefs (itens escolhidos sem @), quantidade, semente, nome, negativoExtra, positivoFinal }
 * Devolve { pedido, item, refs, avisos }.
 */
export function montarPedido(escolha, cal) {
  const modo = cal.modos.find(m => m.id === escolha.modo) || cal.modos[0];
  const enq = modo.enquadramentos.find(e => e.id === escolha.enquadramento) || modo.enquadramentos[0];
  const estilo = cal.estilos.find(e => e.id === escolha.estilo) || cal.estilos[0];
  const avisos = [];
  const texto = (escolha.texto || '').trim();

  // referências (só no modo Cenário e personagem): citados com @, escolhidos à mão e um cenário opcional
  let refs = [];
  if (modo.id === 'cena') {
    const citados = mencoes(texto, escolha.personagens || []);
    for (const p of [...citados, ...(escolha.extraRefs || [])]) if (p.url && !refs.includes(p)) refs.push(p);
    const max = escolha.cenarioRef ? 2 : 3;
    if (refs.length > max) { avisos.push(`Só cabem ${max} personagens de referência${escolha.cenarioRef ? ' com um cenário' : ''}; os outros ficam de fora.`); refs = refs.slice(0, max); }
  }
  const usaQwen = modo.id === 'cena' && (refs.length > 0 || !!escolha.cenarioRef);
  const modelo = usaQwen ? 'qwen' : 'sdxl';
  const prop = cal.proporcoes.find(p => p.id === (escolha.proporcao || enq.proporcao || modo.proporcao)) || cal.proporcoes[0];
  const [largura, altura] = prop[modelo];
  const amostra = cal.amostragem[modelo];

  let positivo, negativo;
  if (usaQwen) {
    const q = modo.qwen;
    const imagens = [...refs];
    if (escolha.cenarioRef) imagens.push(escolha.cenarioRef);
    const n = p => imagens.indexOf(p) + 1;
    const cena = trocarMencoes(texto, refs, p => `${p.nome} (the character in Picture ${n(p)})`);
    positivo = [
      preencher(q.abertura, { estilo: estilo.qwen, proporcao: prop.id === 'retrato' ? 'portrait' : prop.id === 'quadrado' ? 'square' : 'landscape' }),
      ...refs.map(p => preencher(q.personagem, { n: n(p), nome: p.nome, descricao: p.descricao ? ` (${p.descricao.trim().replace(/\.$/, '')})` : '' })),
      escolha.cenarioRef ? preencher(q.cenario, { n: n(escolha.cenarioRef) }) : '',
      refs.length ? q.manter : '',
      preencher(q.cena, { texto: cena || 'the characters together in this place' }),
    ].filter(Boolean).join(' ');
    negativo = enq.negativo;
  } else {
    const assunto = traduzir(texto, cal.glossario) || 'an interesting place';
    if (enq.ordem === 'sujeito' && texto) ({ positivo, negativo } = textoDePersonagem(texto, assunto, enq, estilo, cal));
    else {
      positivo = [enq.prefixo + ' ' + assunto, enq.sufixo, estilo.sdxl].filter(Boolean).join(', ');
      negativo = enq.negativo;
    }
  }
  // LoRAs (só SDXL): do enquadramento (ex.: mapa de batalha) e do estilo; cada um com a sua palavra-gatilho no começo
  const loras = [];
  if (!usaQwen) {
    for (const l of [...(enq.loras || []), ...(estilo.loras || [])]) if (cal.loras?.[l.id] && !loras.some(x => x.id === l.id)) loras.push({ id: l.id, peso: l.peso });
    const antes = [enq.antes, estilo.antes].filter(Boolean).join(', ');
    if (antes) positivo = `${antes}, ${positivo}`;
  }
  if (escolha.positivoFinal?.trim()) positivo = escolha.positivoFinal.trim(); // o mestre editou o texto final
  if (escolha.negativoExtra?.trim()) negativo = [negativo, escolha.negativoExtra.trim()].filter(Boolean).join(', ');

  const semente = escolha.semente === '' || escolha.semente == null ? null : Number(escolha.semente);
  // segunda passada de refinamento (só SDXL): padrão do modo, o mestre pode ligar/desligar
  const propria = (!usaQwen && enq.amostragem) || {}; // o enquadramento pode pedir outra amostragem (o LoRA de mapas quer 30 passos)
  const refinar = modelo === 'sdxl' && (escolha.refinar ?? enq.refinar ?? modo.refinar) && amostra.refinar
    ? { escala: amostra.refinar.escala, denoise: amostra.refinar.denoise, passos: amostra.refinar.passos } : null;
  const imagensRef = [...refs, ...(usaQwen && escolha.cenarioRef ? [escolha.cenarioRef] : [])];
  return {
    pedido: {
      modelo, positivo, negativo, largura, altura, semente,
      passos: propria.passos ?? amostra.passos, cfg: propria.cfg ?? amostra.cfg, sampler: amostra.sampler, scheduler: amostra.scheduler, shift: amostra.shift,
      quantidade: Math.max(1, Math.min(4, Number(escolha.quantidade) || 1)),
      refs: imagensRef.map(r => r.url),
      refinar,
      loras,
    },
    item: {
      tipo: modo.tipo,
      nome: (escolha.nome || '').trim() || (texto ? texto.replace(/@/g, '').slice(0, 48) : modo.nome),
      descricao: modo.id === 'personagem' ? texto.replace(/@/g, '') : '',
      origem: { modo: modo.id, enquadramento: enq.id, estilo: estilo.id, proporcao: prop.id, texto, refs: imagensRef.map(r => r.id).filter(Boolean) },
    },
    refs: imagensRef,
    avisos,
  };
}

/** Tipo de pedido para a estimativa de tempo (espelha chave_duracao do gerador.py). */
export const chaveDuracao = p => `${p.modelo}${p.refinar ? '+refinar' : ''}+${p.passos}p`;
