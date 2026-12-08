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
