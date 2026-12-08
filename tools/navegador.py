"""Controla o Edge (ou Chrome) sem tela pelo protocolo de depuração (CDP), só com a biblioteca padrão do Python.

Usado pelos testes de interface e para tirar capturas de tela da mesa:
    from navegador import Navegador
    nav = Navegador('http://127.0.0.1:8000/vtt/', 1600, 1000)
    nav.js('omni.state.atores.length'); nav.foto('tela.png'); nav.fechar()
"""
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request


def achar_navegador():
    candidatos = [os.environ.get('OMNI_NAVEGADOR')]
    for base in (os.environ.get('ProgramFiles(x86)'), os.environ.get('ProgramFiles'), os.environ.get('LOCALAPPDATA')):
        if base:
            candidatos += [os.path.join(base, r'Microsoft\Edge\Application\msedge.exe'), os.path.join(base, r'Google\Chrome\Application\chrome.exe')]
    candidatos += [shutil.which(n) for n in ('msedge', 'google-chrome', 'chromium', 'chromium-browser')]
    return next((c for c in candidatos if c and os.path.isfile(c)), None)


class _WS:
    """WebSocket mínimo (cliente, texto) para falar com o navegador."""

    def __init__(self, url):
        host, resto = url[len('ws://'):].split('/', 1)
        h, p = host.rsplit(':', 1)
        self.s = socket.create_connection((h, int(p)))
        chave = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f'GET /{resto} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        f'Sec-WebSocket-Key: {chave}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        resp = b''
        while b'\r\n\r\n' not in resp:
            resp += self.s.recv(4096)
        self.buf = resp.split(b'\r\n\r\n', 1)[1]

    def enviar(self, texto):
        dados = texto.encode()
        cab = bytearray([0x81])
        n = len(dados)
        if n < 126:
            cab.append(0x80 | n)
        elif n < 65536:
            cab += bytes([0x80 | 126]) + struct.pack('>H', n)
        else:
            cab += bytes([0x80 | 127]) + struct.pack('>Q', n)
        mask = os.urandom(4)
        self.s.sendall(bytes(cab) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(dados)))

    def _ler(self, n):
        while len(self.buf) < n:
            parte = self.s.recv(1 << 20)
            if not parte:
                raise ConnectionError('o navegador fechou a conexão')
            self.buf += parte
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def receber(self):
        msg = b''
        while True:
            b1, b2 = self._ler(2)
            n = b2 & 0x7f
            if n == 126:
                n = struct.unpack('>H', self._ler(2))[0]
            elif n == 127:
                n = struct.unpack('>Q', self._ler(8))[0]
            msg += self._ler(n)
            if b1 & 0x80:
                return msg.decode('utf-8', 'replace')


def _porta_livre():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class Navegador:
    def __init__(self, url, largura=1600, altura=1000, celular=False):
        exe = achar_navegador()
        if not exe:
            raise RuntimeError('Edge/Chrome não encontrado (defina OMNI_NAVEGADOR)')
        porta = _porta_livre()
        self.perfil = tempfile.mkdtemp(prefix='omni-nav-')
        self.erros = []
        self.proc = subprocess.Popen([exe, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
                                      f'--remote-debugging-port={porta}', f'--user-data-dir={self.perfil}',
                                      f'--window-size={largura},{altura}', 'about:blank'],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        pag = None
        for _ in range(150):
            try:
                alvos = json.load(urllib.request.urlopen(f'http://127.0.0.1:{porta}/json', timeout=2))
                pag = next(a for a in alvos if a['type'] == 'page')
                break
            except Exception:
                time.sleep(0.2)
        if not pag:
            self.fechar()
            raise RuntimeError('o navegador não abriu a porta de depuração')
        self.ws = _WS(pag['webSocketDebuggerUrl'])
        self.n = 0
        self.cmd('Page.enable')
        self.cmd('Runtime.enable')
        self.cmd('Emulation.setDeviceMetricsOverride', width=largura, height=altura, deviceScaleFactor=2 if celular else 1, mobile=celular)
        if celular:
            self.cmd('Emulation.setTouchEmulationEnabled', enabled=True)
        self.ir(url)

    def cmd(self, metodo, **params):
        self.n += 1
        meu = self.n
        self.ws.enviar(json.dumps({'id': meu, 'method': metodo, 'params': params}))
        while True:
            m = json.loads(self.ws.receber())
            if m.get('method') == 'Runtime.exceptionThrown':
                d = m['params']['exceptionDetails']
                self.erros.append(d.get('exception', {}).get('description') or d.get('text', ''))
            if m.get('id') == meu:
                if 'error' in m:
                    raise RuntimeError(m['error'])
                return m.get('result', {})

    def ir(self, url, espera=3):
        self.cmd('Page.navigate', url=url)
        time.sleep(espera)

    def js(self, expr, esperar=True):
        """Avalia `expr` (dentro de um bloco, para const/let não vazarem) e devolve o valor."""
        r = self.cmd('Runtime.evaluate', expression='{' + expr + '}', awaitPromise=esperar, returnByValue=True)
        if 'exceptionDetails' in r:
            raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description', r['exceptionDetails']))
        return r.get('result', {}).get('value')

    def esperar(self, expr, tempo=30, passo=0.3):
        fim = time.time() + tempo
        while time.time() < fim:
            v = self.js(expr)
            if v:
                return v
            time.sleep(passo)
        return None

    def foto(self, caminho):
        r = self.cmd('Page.captureScreenshot', format='png')
        with open(caminho, 'wb') as f:
            f.write(base64.b64decode(r['data']))

    def fechar(self):
        try:
            self.cmd('Browser.close')
        except Exception:
            pass
        try:
            self.proc.kill()
        except Exception:
            pass
        shutil.rmtree(self.perfil, ignore_errors=True)


if __name__ == '__main__':  # python tools/navegador.py URL saida.png [largura altura]
    nav = Navegador(sys.argv[1], *(int(x) for x in sys.argv[3:5]))
    try:
        time.sleep(2)
        nav.foto(sys.argv[2])
    finally:
        nav.fechar()
