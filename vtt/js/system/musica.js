// Música da mesa: linha do tempo da fila (funções puras, testadas em tests.js).
// state.musica = { fila: [{ itemId, nome, fonte: 'arquivo'|'youtube', url?, videoId?, duracao? }], nome, playlistId?,
//                  tocando, desde (ms), pausadoEm (s), volume, repetir, aleatorio }
// Todo aparelho calcula a mesma faixa e o mesmo ponto a partir de `desde` e das durações: ninguém precisa avisar
// quando uma faixa acaba.

/** Aceita o formato antigo ({ url, nome, itemId, ... }, uma música só) e devolve sempre { fila: [...] , ... }. */
export function normalizarMusica(m) {
  if (!m || typeof m !== 'object') return null;
  if (Array.isArray(m.fila)) return m.fila.length ? m : null;
  if (!m.url) return null;
  return { ...m, fila: [{ itemId: m.itemId, nome: m.nome, fonte: 'arquivo', url: m.url }] };
}

/** Posição (s) na linha do tempo da fila. */
export function posicaoNaFila(m, agora = Date.now()) {
  if (!m) return 0;
  if (!m.tocando) return Math.max(0, Number(m.pausadoEm) || 0);
  return Math.max(0, (agora - (Number(m.desde) || agora)) / 1000);
}

/** Duração de cada faixa (s): a gravada na fila ou a medida neste aparelho (durLocal[itemId]); null se ninguém sabe ainda. */
export const duracoesDaFila = (m, durLocal = {}) => m.fila.map(f => (Number(f.duracao) > 0 ? Number(f.duracao) : Number(durLocal[f.itemId]) > 0 ? Number(durLocal[f.itemId]) : null));

/**
 * Onde a fila está na posição `pos`: { i, offset, fim }.
 * Uma faixa só com duração desconhecida fica nela (o player repete pela duração real). Com várias, uma duração
 * desconhecida segura a fila naquela faixa até alguém medir.
 */
export function ondeNaFila(m, pos, durLocal = {}) {
  const d = duracoesDaFila(m, durLocal);
  if (m.fila.length === 1) {
    if (d[0] == null) return { i: 0, offset: pos, fim: false };
    if (m.repetir !== false) return { i: 0, offset: pos % d[0], fim: false };
    return pos >= d[0] ? { i: 0, offset: d[0], fim: true } : { i: 0, offset: pos, fim: false };
  }
  const total = d.every(x => x != null) ? d.reduce((a, b) => a + b, 0) : null;
  let p = pos;
  if (total != null) {
    if (m.repetir !== false) p = total > 0 ? pos % total : 0;
    else if (pos >= total) return { i: m.fila.length - 1, offset: d[d.length - 1], fim: true };
  }
  for (let i = 0; i < m.fila.length; i++) {
    if (d[i] == null || p < d[i]) return { i, offset: p, fim: false };
    p -= d[i];
  }
  return { i: m.fila.length - 1, offset: 0, fim: true };
}

/** Posição (s) em que a faixa i começa (durações desconhecidas contam 0). */
export function inicioDaFaixa(m, i, durLocal = {}) {
  const d = duracoesDaFila(m, durLocal);
  let s = 0;
  for (let k = 0; k < i && k < d.length; k++) s += d[k] || 0;
  return s;
}

/** Embaralha (Fisher–Yates) mantendo `primeiro` (índice) na frente, se dado. rnd = Math.random por padrão. */
export function embaralhar(lista, primeiro = -1, rnd = Math.random) {
  const a = lista.slice();
  const fixo = primeiro >= 0 ? a.splice(primeiro, 1) : [];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return [...fixo, ...a];
}

/** "3:05" / "1:02:03". */
export function formatarDuracao(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}

/** Faixa da fila a partir de um item da biblioteca. */
export const faixaDoItem = it => ({
  itemId: it.id, nome: it.nome || 'Música', fonte: it.fonte === 'youtube' ? 'youtube' : 'arquivo',
  ...(it.fonte === 'youtube' ? { videoId: it.videoId } : { url: it.url }),
  ...(Number(it.duracao) > 0 && { duracao: Number(it.duracao) }),
});
