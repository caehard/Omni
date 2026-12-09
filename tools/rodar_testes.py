#!/usr/bin/env python3
"""Roda todos os testes do Omni de uma vez: servidor, gerador/biblioteca, navegador (regras, sincronização...),
multiplayer (dois mestres + um jogador) e o modo local (python -m http.server). Precisa do Edge ou Chrome.

Uso: python tools/rodar_testes.py
"""
import json
import os
import socket
import subprocess
import sys
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)
from navegador import Navegador  # noqa: E402

falhas = 0


def titulo(t):
    print(f'\n== {t} ==', flush=True)


def python_testes(arquivo):
    global falhas
    r = subprocess.run([sys.executable, os.path.join(AQUI, arquivo)], cwd=RAIZ, capture_output=True, text=True, encoding='utf-8', errors='replace')
    linhas = [l for l in r.stderr.splitlines() if l.startswith(('Ran ', 'OK', 'FAILED', 'FAIL:', 'ERROR:'))]
    print('\n'.join(linhas))
    falhas += r.returncode != 0


def porta_livre():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def subir(args, porta):
    p = subprocess.Popen([sys.executable, *args], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            socket.create_connection(('127.0.0.1', porta), timeout=0.5).close()
            return p
        except OSError:
            time.sleep(0.1)
    return p


def main():
    for f in (sys.stdout, sys.stderr):
        try: f.reconfigure(encoding='utf-8', errors='replace')
        except Exception: pass
    global falhas
    titulo('servidor (python)')
    python_testes('testar_servidor.py')
    titulo('gerador e biblioteca (python, ComfyUI de mentira)')
    python_testes('testar_gerador.py')

    tinha_mesas = os.path.isdir(os.path.join(RAIZ, 'mesas'))
    porta = porta_livre()
    srv = subir(['servidor.py', '--host', '127.0.0.1', '--porta', str(porta)], porta)
    try:
        titulo('regras, sincronização e interface (navegador)')
        nav = Navegador(f'http://127.0.0.1:{porta}/vtt/tests/', 1400, 900)
        try:
            resumo = nav.esperar("document.querySelector('#out p b') && document.querySelector('#out p').textContent", 60)
            print(resumo or 'sem resultado (tempo esgotado)')
            for f in nav.js("[...document.querySelectorAll('#out .fail')].map(p => p.textContent)") or []:
                print('  ✗', f)
            ok = bool(resumo) and resumo.split('/')[0].strip() == resumo.split('/')[1].split()[0]
            falhas += not ok
        finally:
            nav.fechar()

        titulo('multiplayer (dois mestres + um jogador)')
        res = os.path.join(RAIZ, 'mesas', 'resultado-teste.json')
        if os.path.exists(res):
            os.remove(res)
        nav = Navegador(f'http://127.0.0.1:{porta}/vtt/tests/multiplayer.html?relatar=1', 2400, 1000)
        try:
            fim = time.time() + 120
            while not os.path.exists(res) and time.time() < fim:
                time.sleep(0.5)
        finally:
            nav.fechar()
        if os.path.exists(res):
            with open(res, encoding='utf-8') as f:
                r = json.load(f)['estado']['results']
            print(f"{sum(x['ok'] for x in r)}/{len(r)} passaram")
            for x in r:
                if not x['ok']:
                    print('  ✗', x['name'], x.get('extra', ''))
            falhas += any(not x['ok'] for x in r)
            os.remove(res)
        else:
            print('sem resultado (tempo esgotado)')
            falhas += 1

        titulo('app: tela de início e mesa no celular')
        nav = Navegador(f'http://127.0.0.1:{porta}/vtt/inicio.html', 400, 860, celular=True)
        try:
            inicio = nav.esperar("!!document.querySelector('.ap-heroi h1') && document.querySelectorAll('#abas a').length === 5", 20)
            telas = {}
            for aba, sel in (('personagens', '.ap-cab h1'), ('agenda', '.ap-agendar'), ('livro', '.livro-texto h1'), ('aparelhos', '.invite input'),
                             ('livro/02-combate', ".livro-texto[data-cap='02-combate'] h2")):
                nav.js(f"location.hash = '#{aba}'; true")
                telas[aba] = bool(nav.esperar(f'!!document.querySelector("{sel}")', 10))
            nav.js("const f = document.querySelector('[data-busca-livro]'); f.q.value = 'absorcao fixa'; f.requestSubmit(); true")
            telas['busca no livro'] = bool(nav.esperar("document.querySelectorAll('.livro-res li mark').length", 10))
            nav.js("location.hash = '#campanhas'; true")
            mesas = inicio and nav.esperar("!!document.querySelector('#f-nova input')", 10) and all(telas.values())
            if not mesas:
                print('  telas:', telas)
            nome = 'app-' + str(porta)
            nav.js("localStorage.setItem('omni-nome', 'Teste'); true")
            nav.js(f"document.querySelector('#f-nova input').value = '{nome}'; document.querySelector('#f-nova button').click(); true")
            entrou = nav.esperar(f"location.search.includes('mesa={nome}') && window.omni && omni.state.atores.length", 20)
            secoes = nav.js("['mapa','fichas','registro'].map(v => { document.querySelector(`.cel-nav [data-vista=${v}]`).click(); "
                            "return [document.querySelector('.board-wrap'), document.querySelector('.left'), document.querySelector('.right')]"
                            ".map(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 300); })")
            erros = nav.js("[...document.querySelectorAll('.err-box')].map(e => e.textContent).join(' | ')") or ''
            erros = ' | '.join(filter(None, [erros, *nav.erros]))
            ok_secoes = secoes == [[True, False, False], [True, True, False], [True, False, True]]
            print(f"início, abas e livro: {'ok' if mesas else 'falhou'} · criar e entrar: {'ok' if entrou else 'falhou'} · "
                  f"Mapa/Fichas/Registro no celular: {'ok' if ok_secoes else secoes} · erros: {erros or 'nenhum'}")
            falhas += not (mesas and entrou and ok_secoes) or bool(erros)
        finally:
            nav.fechar()
        arq = os.path.join(RAIZ, 'mesas', f'app-{porta}.json')
        if os.path.exists(arq):
            os.remove(arq)
    finally:
        srv.kill()

    titulo('modo local (python -m http.server)')
    porta = porta_livre()
    plain = subir(['-m', 'http.server', str(porta), '--bind', '127.0.0.1'], porta)
    try:
        nav = Navegador(f'http://127.0.0.1:{porta}/vtt/', 1400, 900)
        try:
            nav.esperar('window.omni', 20)
            fichas = nav.js("window.omni ? omni.state.atores.map(a => a.nome).join(', ') : ''")
            erros = nav.js("[...document.querySelectorAll('.err-box')].map(e => e.textContent).join(' | ')") or ''
            erros = ' | '.join(filter(None, [erros, *nav.erros]))
            print('fichas:', fichas or '(nenhuma)')
            print('erros na tela:', erros or 'nenhum')
            falhas += bool(erros) or not fichas
        finally:
            nav.fechar()
    finally:
        plain.kill()

    if not tinha_mesas:  # só apaga mesas/ se foi o teste que criou
        import shutil
        shutil.rmtree(os.path.join(RAIZ, 'mesas'), ignore_errors=True)
    titulo('RESULTADO')
    print('tudo certo' if not falhas else f'{falhas} conjunto(s) com falha')
    return 1 if falhas else 0


if __name__ == '__main__':
    sys.exit(main())
