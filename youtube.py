"""Busca de músicas no YouTube para a biblioteca da mesa (só a biblioteca padrão do Python).

Dois caminhos:
- com a chave da API oficial (YouTube Data API v3, grátis no Google Cloud; ~100 buscas por dia): mais estável;
- sem chave: lê a página pública de resultados (o mesmo JSON que o site usa). Funciona sem configurar nada,
  mas depende do formato da página do YouTube (se ele mudar, a busca avisa e o link colado continua funcionando).
Links colados (youtu.be, watch?v=, shorts, music.youtube) usam o oEmbed público.

A chave fica em youtube.local.json (fora do git). A música toca pelo player oficial do YouTube (incorporado,
visível) em cada aparelho — nada é baixado.
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

RAIZ = os.path.dirname(os.path.abspath(__file__))
CONFIG_LOCAL = os.path.join(RAIZ, 'youtube.local.json')
NAVEGADOR = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
ID_VIDEO = re.compile(r'^[A-Za-z0-9_-]{11}$')
_cache, _lock = {}, threading.Lock()
CACHE_S, CACHE_MAX = 900, 100


class ErroBusca(Exception):
    """Erro com mensagem para mostrar ao usuário."""


# ---------------------------------------------------------------------------
# Funções puras (testadas em tools/testar_servidor.py)
# ---------------------------------------------------------------------------

def id_do_link(texto):
    """ID do vídeo a partir de um link (youtu.be/ID, watch?v=ID, /shorts/ID, /embed/ID, music.youtube) ou None."""
    texto = (texto or '').strip()
    if ID_VIDEO.match(texto):
        return None  # 11 letras soltas são uma busca, não um link
    try:
        u = urllib.parse.urlparse(texto if '://' in texto else 'https://' + texto)
    except ValueError:
        return None
    host = (u.hostname or '').lower()
    if host.endswith('youtu.be'):
        cand = u.path.strip('/').split('/')[0]
    elif host.endswith('youtube.com') or host.endswith('youtube-nocookie.com'):
        q = urllib.parse.parse_qs(u.query)
        cand = (q.get('v') or [''])[0]
        partes = [p for p in u.path.split('/') if p]
        if not cand and len(partes) >= 2 and partes[0] in ('shorts', 'embed', 'live', 'v'):
            cand = partes[1]
    else:
        return None
    return cand if ID_VIDEO.match(cand or '') else None


def segundos(texto):
    """'3:45' -> 225 · '1:02:03' -> 3723 · 'PT1H2M3S' -> 3723 · senão None."""
    texto = (texto or '').strip()
    if re.match(r'^\d+(:\d{1,2}){1,2}$', texto):
        s = 0
        for p in texto.split(':'):
            s = s * 60 + int(p)
        return s
    m = re.match(r'^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$', texto)
    if m and any(m.groups()):
        d, h, mi, s = (int(x or 0) for x in m.groups())
        return ((d * 24 + h) * 60 + mi) * 60 + s
    return None


def _texto(no):
    if not isinstance(no, dict):
        return ''
    if 'simpleText' in no:
        return str(no['simpleText'])
    return ''.join(str(r.get('text', '')) for r in no.get('runs') or [] if isinstance(r, dict))


def _miniatura(vid):
    return f'https://i.ytimg.com/vi/{vid}/mqdefault.jpg'


def resultados_da_pagina(html, maximo=15):
    """Vídeos da página de resultados (ytInitialData). Ao vivo e sem duração ficam de fora."""
    m = re.search(r'(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*(\{.*?\});\s*</script>', html, re.S)
    if not m:
        raise ErroBusca('o YouTube mudou a página de resultados — cole o link do vídeo ou configure a chave da API')
    try:
        dados = json.loads(m.group(1))
    except ValueError:
        raise ErroBusca('não entendi a resposta do YouTube — cole o link do vídeo ou configure a chave da API') from None
    achados, vistos = [], set()

    def andar(no):
        if len(achados) >= maximo:
            return
        if isinstance(no, dict):
            v = no.get('videoRenderer')
            if isinstance(v, dict) and ID_VIDEO.match(str(v.get('videoId', ''))):
                dur = segundos(_texto(v.get('lengthText')))
                if dur and v['videoId'] not in vistos:
                    vistos.add(v['videoId'])
                    achados.append({'videoId': v['videoId'], 'titulo': _texto(v.get('title'))[:200],
                                    'canal': _texto(v.get('ownerText') or v.get('longBylineText'))[:100],
                                    'duracao': dur, 'mini': _miniatura(v['videoId'])})
                return
            for x in no.values():
                andar(x)
        elif isinstance(no, list):
            for x in no:
                andar(x)

    andar(dados)
    return achados


def resultados_da_api(busca, videos):
    """Junta search.list (títulos) e videos.list (durações) da API oficial."""
    dur = {v.get('id'): segundos((v.get('contentDetails') or {}).get('duration')) for v in videos.get('items') or []}
    out = []
    for it in busca.get('items') or []:
        vid = (it.get('id') or {}).get('videoId')
        sn = it.get('snippet') or {}
        if vid and ID_VIDEO.match(vid) and dur.get(vid):
            out.append({'videoId': vid, 'titulo': _desescapar(sn.get('title', ''))[:200], 'canal': _desescapar(sn.get('channelTitle', ''))[:100],
                        'duracao': dur[vid], 'mini': _miniatura(vid)})
    return out


def _desescapar(s):
    return (str(s).replace('&amp;', '&').replace('&quot;', '"').replace('&#39;', "'").replace('&lt;', '<').replace('&gt;', '>'))


# ---------------------------------------------------------------------------
# Rede
# ---------------------------------------------------------------------------

def chave_api():
    try:
        with open(CONFIG_LOCAL, encoding='utf-8') as f:
            return (json.load(f).get('chave_api') or '').strip()
    except (OSError, ValueError):
        return ''


def gravar_chave_api(chave):
    chave = (chave or '').strip()[:100]
    if chave and not re.match(r'^[A-Za-z0-9_-]{20,100}$', chave):
        raise ErroBusca('chave da API inválida')
    with open(CONFIG_LOCAL, 'w', encoding='utf-8') as f:
        json.dump({'chave_api': chave}, f)
    with _lock:
        _cache.clear()


def _baixar(url, tempo=12):
    req = urllib.request.Request(url, headers={'User-Agent': NAVEGADOR, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.6', 'Cookie': 'CONSENT=YES+1; SOCS=CAI'})
    try:
        with urllib.request.urlopen(req, timeout=tempo) as r:
            return r.read(4_000_000).decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        if e.code in (400, 403):
            raise ErroBusca('o YouTube recusou o pedido (chave da API errada ou cota do dia esgotada?)') from None
        raise ErroBusca(f'o YouTube respondeu {e.code}') from None
    except (OSError, ValueError):
        raise ErroBusca('sem acesso ao YouTube a partir do servidor (internet do PC?)') from None


def buscar(q):
    """Lista de vídeos para a busca (cache de 15 min)."""
    q = ' '.join((q or '').split())[:120]
    if not q:
        return []
    chave = chave_api()
    k = (bool(chave), q.lower())
    with _lock:
        c = _cache.get(k)
        if c and time.time() - c[0] < CACHE_S:
            return c[1]
    if chave:
        base = 'https://www.googleapis.com/youtube/v3/'
        busca = json.loads(_baixar(base + 'search?' + urllib.parse.urlencode(
            {'part': 'snippet', 'type': 'video', 'videoEmbeddable': 'true', 'maxResults': 15, 'q': q, 'key': chave})))
        ids = ','.join((it.get('id') or {}).get('videoId', '') for it in busca.get('items') or [])
        videos = json.loads(_baixar(base + 'videos?' + urllib.parse.urlencode({'part': 'contentDetails', 'id': ids, 'key': chave}))) if ids else {}
        res = resultados_da_api(busca, videos)
    else:
        res = resultados_da_pagina(_baixar('https://www.youtube.com/results?' + urllib.parse.urlencode({'search_query': q, 'sp': 'EgIQAQ=='})))
    with _lock:
        if len(_cache) >= CACHE_MAX:
            _cache.pop(min(_cache, key=lambda x: _cache[x][0]))
        _cache[k] = (time.time(), res)
    return res


def do_link(link):
    """Um vídeo a partir de um link colado: título e canal pelo oEmbed; duração pela página do vídeo (se der)."""
    vid = id_do_link(link)
    if not vid:
        raise ErroBusca('não reconheci o link do YouTube')
    url = f'https://www.youtube.com/watch?v={vid}'
    try:
        o = json.loads(_baixar('https://www.youtube.com/oembed?' + urllib.parse.urlencode({'url': url, 'format': 'json'})))
    except ErroBusca:
        raise ErroBusca('vídeo não encontrado, privado ou com incorporação desativada') from None
    dur = None
    try:
        m = re.search(r'"lengthSeconds"\s*:\s*"(\d+)"', _baixar(url))
        dur = int(m.group(1)) if m else None
    except ErroBusca:
        pass
    return {'videoId': vid, 'titulo': str(o.get('title', ''))[:200], 'canal': str(o.get('author_name', ''))[:100], 'duracao': dur, 'mini': _miniatura(vid)}
