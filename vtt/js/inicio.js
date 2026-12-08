// Tela de início (app no PC e no celular): lista as mesas do servidor, cria, entra e arquiva.
// Quem está no PC do servidor é mestre direto; de outro aparelho, o mestre usa a "chave do servidor"
// (vale em todas as mesas). O link de conexão (…/vtt/inicio.html#chave=…) configura um aparelho num toque.
import { esc } from './ui/dom.js';

const CHAVE = 'omni-chave-servidor';
const corpo = document.getElementById('corpo');
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* modo privado */ } },
};
const app = window.OmniApp; // ponte do app Android (android/), se estiver dentro dele
let info = null;
let mostrarTestes = false;

// ---- link de conexão: #chave=… guarda a chave e some do endereço ----
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('chave')) { ls.set(CHAVE, hash.get('chave')); history.replaceState(null, '', location.pathname); }

function aviso(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.role = 'status'; t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); }
  catch {
    const i = Object.assign(document.createElement('textarea'), { value: texto });
    document.body.append(i); i.select(); document.execCommand('copy'); i.remove();
  }
  aviso('Copiado.');
}

async function api(caminho, corpoPost) {
  const r = await fetch(caminho, corpoPost ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpoPost) } : { cache: 'no-store' });
  const dados = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, dados };
}

const quando = ms => {
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return 'agora';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d < 31 ? `há ${d} dia${d > 1 ? 's' : ''}` : new Date(ms).toLocaleDateString('pt-BR');
};

/** Endereços pelos quais outros aparelhos chegam a este servidor (o primeiro é o melhor). */
function enderecos() {
  const lista = [], porta = info.porta;
  const add = (url, nota, destaque) => { if (!lista.some(l => l.url === url)) lista.push({ url, nota, destaque }); };
  if (info.publico) add(info.publico, '🌐 internet (túnel) — muda a cada vez que o servidor abre', true);
  if (info.tailscale) add(`http://${info.tailscale.nome || info.tailscale.ip}:${porta}`, '🔒 Tailscale — de qualquer lugar, nos seus aparelhos com Tailscale (fixo)', !info.publico);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!local) add(location.origin, 'endereço que você está usando');
  for (const ip of info.enderecos || []) if (!ip.startsWith('100.')) add(`http://${ip}:${porta}`, 'mesma rede (Wi-Fi/cabo)');
  return lista;
}

const linha = (l, extra = '') => `<div class="invite ${l.destaque ? 'destaque' : ''}"><input readonly value="${esc(l.url + extra)}"><button data-copiar="${esc(l.url + extra)}">Copiar</button><small>${esc(l.nota)}</small></div>`;

function telaChave(erro) {
  corpo.innerHTML = `<section class="card ini-cartao">
      <h3>Mestre</h3>
      <p>Para criar e mestrar mesas deste aparelho, cole a <b>chave do servidor</b> (ou abra o <b>link de conexão</b>).
      Os dois aparecem na tela de início do PC onde o servidor roda e no terminal do servidor.</p>
      ${erro ? `<p class="ini-erro">${esc(erro)}</p>` : ''}
      <form id="f-chave" class="ini-form"><input name="chave" placeholder="chave do servidor" autocomplete="off" autocapitalize="off" spellcheck="false" required>
      <button>Entrar como mestre</button></form>
    </section>
    <section class="card ini-cartao">
      <h3>Jogador</h3>
      <p>Recebeu um convite? Abra o link do mestre — ou digite o nome da mesa:</p>
      <form id="f-jogador" class="ini-form"><input name="mesa" placeholder="nome-da-mesa" autocapitalize="off" required><button>Entrar</button></form>
    </section>`;
  corpo.querySelector('#f-chave').addEventListener('submit', e => {
    e.preventDefault();
    ls.set(CHAVE, e.target.chave.value.trim());
    carregar();
  });
  corpo.querySelector('#f-jogador').addEventListener('submit', e => {
    e.preventDefault();
    location.href = `./?mesa=${encodeURIComponent(e.target.mesa.value.trim())}`;
  });
}

function telaMesas() {
  const testes = info.mesas.filter(m => m.nome.startsWith('teste-'));
  const mesas = mostrarTestes ? info.mesas : info.mesas.filter(m => !m.nome.startsWith('teste-'));
  const ends = enderecos();
  const base = ends[0]?.url || location.origin;
  const chave = ls.get(CHAVE);
  const conexao = chave ? `${base}/vtt/inicio.html#chave=${encodeURIComponent(chave)}` : '';
  corpo.innerHTML = `
    <section class="ini-secao">
      <div class="ini-titulo"><h2>Mesas</h2>
        <form id="f-nova" class="ini-form ini-nova"><input name="nome" placeholder="nome da nova mesa" maxlength="40" required><button>＋ Criar mesa</button></form></div>
      <div class="ini-mesas">${mesas.map(m => `
        <article class="card ini-mesa">
          <header><b>${esc(m.nome)}</b>${m.online ? `<span class="ini-online">● ${m.online} na mesa</span>` : ''}</header>
          <p class="ini-meta">${m.personagens} personagem${m.personagens === 1 ? '' : 's'} · ${m.npcs} NPC${m.npcs === 1 ? '' : 's'}${m.cena ? ` · cena “${esc(m.cena)}”` : ''}${m.combate ? ' · ⚔ em combate' : ''}<br><small>${quando(m.atualizada)}</small></p>
          <footer>
            <a class="botao primario" href="./?mesa=${encodeURIComponent(m.nome)}">Abrir como mestre</a>
            <button data-copiar="${esc(`${base}/vtt/?mesa=${encodeURIComponent(m.nome)}`)}" title="Link para os jogadores">Copiar convite</button>
            <button class="ini-arquivar" data-arquivar="${esc(m.nome)}" title="Tira da lista (o arquivo vai para mesas/arquivadas)">Arquivar</button>
          </footer>
        </article>`).join('') || '<p class="hint">Nenhuma mesa ainda. Crie a primeira acima.</p>'}</div>
      ${testes.length ? `<button class="link ini-testes" data-testes>${mostrarTestes ? 'Esconder' : 'Mostrar'} ${testes.length} mesa(s) de teste</button>` : ''}
    </section>

    <section class="ini-secao ini-grade">
      <div class="card ini-cartao">
        <h3>Outros aparelhos</h3>
        <p>Endereços deste servidor. Abra no celular ou em outro PC (no app Android: ⇄ Servidor).</p>
        ${ends.map(l => linha(l, '/vtt/inicio.html')).join('') || '<p class="hint">Nenhum endereço de rede encontrado.</p>'}
        ${info.tailscale ? '' : '<p class="hint">Para entrar de <b>qualquer lugar</b> com endereço fixo, instale o <b>Tailscale</b> (grátis) no PC e no celular, com a mesma conta.</p>'}
        ${conexao ? `<details><summary>Link de conexão do mestre (contém a chave — só para os seus aparelhos)</summary>
          ${linha({ url: conexao, nota: 'abra no outro aparelho: ele vira mestre em todas as mesas' })}
          <p class="ini-chave">Chave do servidor: <code>${esc(chave)}</code></p></details>` : ''}
      </div>
      <div class="card ini-cartao">
        <h3>App</h3>
        <p><b>PC:</b> ${instalar ? 'use ⤓ Instalar app (no alto) para ter o Omni como programa, com ícone próprio.' : 'no Edge ou Chrome, menu ⋯ › Aplicativos › Instalar o Omni. Ou rode <code>abrir-omni.bat</code>, que liga o servidor e abre a janela do app.'}</p>
        <p><b>Android:</b> ${info.apk ? `<a class="botao" href="/app/omni.apk" download>⤓ Baixar omni.apk</a> — abra no celular e permita instalar.` : 'o app ainda não foi montado neste PC: rode <code>python tools/montar_apk.py</code> (baixa as ferramentas na primeira vez).'}</p>
        <p class="hint">No app, informe o endereço deste servidor (o do Tailscale funciona de qualquer lugar) e a chave — ou cole o link de conexão do mestre.</p>
      </div>
    </section>`;
  corpo.querySelector('#f-nova').addEventListener('submit', async e => {
    e.preventDefault();
    const r = await api('/api/mesas', { chave: ls.get(CHAVE), acao: 'criar', nome: e.target.nome.value });
    if (!r.ok) return aviso(r.dados.erro || 'Não foi possível criar.');
    if (!r.dados.nova && !confirm(`Já existe a mesa “${r.dados.nome}”. Abrir?`)) return;
    location.href = `./?mesa=${encodeURIComponent(r.dados.nome)}`;
  });
}

let instalar = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  instalar = e;
  const b = document.getElementById('btn-instalar');
  b.hidden = false;
  b.onclick = async () => { b.hidden = true; await instalar.prompt(); instalar = null; };
});

corpo.addEventListener('click', async e => {
  const c = e.target.closest('[data-copiar]');
  if (c) return copiar(c.dataset.copiar);
  if (e.target.closest('[data-testes]')) { mostrarTestes = !mostrarTestes; return telaMesas(); }
  const a = e.target.closest('[data-arquivar]');
  if (a) {
    const nome = a.dataset.arquivar;
    if (!confirm(`Arquivar a mesa “${nome}”?\n\nEla sai da lista; o arquivo vai para mesas/arquivadas/ no PC do servidor (dá para trazer de volta).`)) return;
    const r = await api('/api/mesas', { chave: ls.get(CHAVE), acao: 'arquivar', nome });
    if (!r.ok) return aviso(r.dados.erro || 'Não foi possível arquivar.', 4000);
    carregar();
  }
});

async function carregar() {
  const servidor = document.getElementById('servidor');
  servidor.textContent = location.host;
  if (app?.trocarServidor) {
    const b = document.getElementById('btn-trocar');
    b.hidden = false;
    b.onclick = () => app.trocarServidor();
  }
  const ping = await api('/api/ping').catch(() => null);
  if (!ping?.ok || !ping.dados.omni) {
    corpo.innerHTML = `<section class="card ini-cartao"><h3>Modo local</h3>
      <p>Este endereço não tem o servidor da mesa (só os arquivos). A mesa funciona neste navegador, sem multiplayer.</p>
      <p><a class="botao primario" href="./">Abrir a mesa</a></p>
      <p class="hint">Para várias mesas e jogar com amigos, rode <code>python servidor.py</code> (ou <code>abrir-omni.bat</code>).</p></section>`;
    return;
  }
  const r = await api('/api/mesas?chave=' + encodeURIComponent(ls.get(CHAVE) || '')).catch(() => null);
  if (!r) return telaChave('Sem resposta do servidor.');
  if (r.status === 403) {
    const tinha = ls.get(CHAVE);
    ls.set(CHAVE, null);
    return telaChave(tinha ? 'Chave errada (ou o servidor trocou de chave).' : '');
  }
  info = r.dados;
  if (info.chave) ls.set(CHAVE, info.chave); // neste PC o servidor entrega a chave
  telaMesas();
}

if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
carregar();
setInterval(() => { if (info && document.visibilityState === 'visible' && !document.querySelector('input:focus')) carregar(); }, 15000);
