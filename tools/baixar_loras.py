#!/usr/bin/env python3
"""Baixa os LoRAs do gerador de imagens (catálogo em data/gerador.json, "loras") para ComfyUI/models/loras.

O Civitai só libera download com uma chave de API (conta grátis › Account Settings › API Keys):
ela fica em gerador.local.json ("civitai"), fora do git. Rode de novo quando o catálogo mudar;
o que já foi baixado é pulado e downloads interrompidos continuam de onde pararam.

Uso: python tools/baixar_loras.py [--chave SUA_CHAVE]
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL = os.path.join(RAIZ, 'gerador.local.json')


def ler_local():
    try:
        with open(LOCAL, encoding='utf-8-sig') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def baixar(url, destino, tentativas=6):
    """Baixa com retomada (Range): o Civitai às vezes corta arquivos grandes no meio."""
    parte = destino + '.part'
    for n in range(1, tentativas + 1):
        feito = os.path.getsize(parte) if os.path.exists(parte) else 0
        req = urllib.request.Request(url, headers={'User-Agent': 'Omni/1.0', **({'Range': f'bytes={feito}-'} if feito else {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                total = feito + int(r.headers.get('Content-Length') or 0)
                if feito and r.status != 206:  # o servidor ignorou o Range: recomeça
                    feito = 0
                with open(parte, 'ab' if feito else 'wb') as f:
                    while True:
                        bloco = r.read(1 << 20)
                        if not bloco:
                            break
                        f.write(bloco)
                        feito += len(bloco)
                        if total:
                            print(f'\r  {feito / 2**20:,.0f} de {total / 2**20:,.0f} MB', end='', flush=True)
            print()
            if not total or feito >= total:
                with open(parte, 'rb') as f:
                    if len(f.read(16)) < 16:
                        raise ValueError('arquivo vazio')
                os.replace(parte, destino)
                return
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                raise SystemExit('  o Civitai recusou: confira a chave de API (gerador.local.json › "civitai" ou --chave)') from None
            if e.code == 416:  # já estava completo
                os.replace(parte, destino)
                return
            print(f'\n  erro {e.code}; tentando de novo ({n}/{tentativas})')
        except (OSError, ValueError) as e:
            print(f'\n  {e}; tentando de novo ({n}/{tentativas})')
        time.sleep(3)
    raise SystemExit(f'  não consegui baixar {os.path.basename(destino)}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--chave', help='chave de API do Civitai (fica guardada em gerador.local.json)')
    args = ap.parse_args()
    local = ler_local()
    if args.chave:
        local['civitai'] = args.chave.strip()
        with open(LOCAL, 'w', encoding='utf-8') as f:
            json.dump(local, f, indent=2, ensure_ascii=False)
    if not local.get('comfyui'):
        raise SystemExit('ComfyUI não instalado: rode antes tools/instalar-gerador.ps1')
    pasta = os.path.join(local['comfyui'], 'ComfyUI', 'models', 'loras')
    os.makedirs(pasta, exist_ok=True)
    with open(os.path.join(RAIZ, 'data', 'gerador.json'), encoding='utf-8') as f:
        catalogo = {k: v for k, v in json.load(f).get('loras', {}).items() if isinstance(v, dict)}
    for lid, l in catalogo.items():
        destino = os.path.join(pasta, l['arquivo'])
        if os.path.exists(destino):
            print(f'✓ {l["nome"]} (já baixado)')
            continue
        if l.get('civitai'):
            if not local.get('civitai'):
                raise SystemExit('Falta a chave de API do Civitai: python tools/baixar_loras.py --chave SUA_CHAVE\n'
                                 '(crie em civitai.com › Account Settings › API Keys)')
            url = f'https://civitai.com/api/download/models/{l["civitai"]}?token={local["civitai"]}'
        else:
            url = l['url']
        print(f'↓ {l["nome"]} → {l["arquivo"]}')
        baixar(url, destino)
    print('Pronto. Os LoRAs aparecem no gerador sem reiniciar o ComfyUI.')


if __name__ == '__main__':
    for f in (sys.stdout, sys.stderr):
        try:
            f.reconfigure(encoding='utf-8', errors='replace')
        except AttributeError:
            pass
    main()
