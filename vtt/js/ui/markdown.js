// Markdown → HTML (o suficiente para o livro de regras em docs/livro): títulos com âncora, parágrafos, negrito,
// itálico, código, links, listas, citações, tabelas e linhas. Escapa todo o HTML do texto. Puro e testado.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);
export const semAcento = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Âncora de um título: "2.3 Resistência Geral" → "2-3-resistencia-geral". */
export const ancora = s => semAcento(s).toLowerCase().replace(/[*_`[\]()]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'secao';

/**
 * Texto de uma linha. `link(href)` decide o destino dos links (ex.: capítulos do livro viram rotas internas);
 * devolve '' para mostrar só o texto.
 */
export function inline(txt, link = h => h) {
  const codigos = [];
  let s = esc(txt).replace(/`([^`]+)`/g, (_, c) => { codigos.push(c); return `\u0000${codigos.length - 1}\u0000`; });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, h) => {
    const destino = link(h.replace(/&amp;/g, '&'));
    return destino ? `<a href="${esc(destino)}"${/^https?:/.test(destino) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>` : t;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>').replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<i>$2</i>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codigos[+i]}</code>`);
}

const celulas = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

/** → { html, titulos: [{ nivel, texto, id }] } */
export function markdown(md, { link } = {}) {
  const linhas = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [], titulos = [], usados = new Map();
  let i = 0;
  const idUnico = t => { const b = ancora(t); const n = usados.get(b) || 0; usados.set(b, n + 1); return n ? `${b}-${n + 1}` : b; };
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^```/.exec(l))) {
      const bloco = [];
      for (i++; i < linhas.length && !/^```/.test(linhas[i]); i++) bloco.push(linhas[i]);
      i++;
      out.push(`<pre><code>${esc(bloco.join('\n'))}</code></pre>`);
    } else if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) {
      const nivel = m[1].length, texto = m[2].replace(/[*_`]/g, ''), id = idUnico(texto);
      titulos.push({ nivel, texto, id });
      out.push(`<h${nivel} id="${id}">${inline(m[2], link)}</h${nivel}>`);
      i++;
    } else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push('<hr>'); i++; }
    else if (/^\s*\|/.test(l) && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1] || '')) {
      const cab = celulas(l);
      const alin = celulas(linhas[i + 1]).map(c => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
      const corpo = [];
      for (i += 2; i < linhas.length && /^\s*\|/.test(linhas[i]); i++) corpo.push(celulas(linhas[i]));
      const td = (tag, c, k) => `<${tag}${alin[k] ? ` style="text-align:${alin[k]}"` : ''}>${inline(c, link)}</${tag}>`;
      out.push(`<div class="md-tabela"><table><thead><tr>${cab.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${corpo.map(r => `<tr>${r.map((c, k) => td('td', c, k)).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (/^\s*>/.test(l)) {
      const bloco = [];
      for (; i < linhas.length && /^\s*>/.test(linhas[i]); i++) bloco.push(linhas[i].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${markdown(bloco.join('\n'), { link }).html}</blockquote>`);
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordenada = /^\s*\d/.test(l), itens = [];
      for (; i < linhas.length && /^\s*([-*+]|\d+[.)])\s+/.test(linhas[i]); i++) {
        let item = linhas[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '');
        while (i + 1 < linhas.length && /^\s{2,}\S/.test(linhas[i + 1]) && !/^\s*([-*+]|\d+[.)])\s+/.test(linhas[i + 1])) item += ' ' + linhas[++i].trim();
        itens.push(`<li>${inline(item, link)}</li>`);
      }
      out.push(ordenada ? `<ol>${itens.join('')}</ol>` : `<ul>${itens.join('')}</ul>`);
    } else {
      const par = [];
      for (; i < linhas.length && linhas[i].trim() && !/^(#{1,6}\s|```|\s*>|\s*\||\s*([-*+]|\d+[.)])\s+|\s*(-{3,}|\*{3,})\s*$)/.test(linhas[i]); i++) par.push(linhas[i].trim());
      if (!par.length) { par.push(l.trim()); i++; }
      out.push(`<p>${inline(par.join(' '), link)}</p>`);
    }
  }
  return { html: out.join('\n'), titulos };
}

/** Texto puro de um trecho de markdown (para a busca). */
export const textoPuro = md => String(md || '').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_#>|]/g, ' ').replace(/\s+/g, ' ').trim();
