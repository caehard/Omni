#!/usr/bin/env python3
"""Gera os ícones do app (PWA, Android e Windows) a partir do logo do Omni, com o Edge/Chrome sem tela.

Uso: python tools/icones.py
Saída: vtt/icones/*.png (PWA e Android) e vtt/icones/omni.ico (atalho do Windows).
"""
import base64
import os
import struct
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)
from navegador import Navegador  # noqa: E402

PASTA = os.path.join(RAIZ, 'vtt', 'icones')
TINTA, PAPEL, DESTAQUE = '#141414', '#f6f3ec', '#d0573d'


def svg(cantos, escala):
    """Logo (círculo + triângulo, o mesmo do cabeçalho) sobre fundo escuro. escala = fração do quadro ocupada pelo logo."""
    r = 44 * escala / 0.88
    k = r / 44
    tri = ' '.join(f'{50 + (x - 50) * k:.2f},{50 + (y - 50) * k:.2f}' for x, y in ((50, 22), (24, 74), (76, 74)))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">
  <rect width="100" height="100" rx="{cantos}" fill="{TINTA}"/>
  <circle cx="50" cy="50" r="{r:.2f}" fill="none" stroke="{PAPEL}" stroke-width="{8 * k:.2f}"/>
  <polygon points="{tri}" fill="none" stroke="{DESTAQUE}" stroke-width="{8 * k:.2f}" stroke-linejoin="round"/>
</svg>'''


# nome: (tamanho, cantos arredondados (0–50), fração ocupada pelo logo)
ICONES = {
    'icone-192.png': (192, 22, 0.70),
    'icone-512.png': (512, 22, 0.70),
    'icone-mascara-512.png': (512, 0, 0.56),   # "maskable": o sistema recorta; o logo fica na zona segura
    'apple-touch-icon.png': (180, 0, 0.66),
    'favicon-32.png': (32, 20, 0.86),
    'android-48.png': (48, 50, 0.70),          # ícone redondo do inicializador (mipmap)
    'android-72.png': (72, 50, 0.70),
    'android-96.png': (96, 50, 0.70),
    'android-144.png': (144, 50, 0.70),
    'android-192.png': (192, 50, 0.70),
    'ico-256.png': (256, 22, 0.74),
}


def ico(pngs, destino):
    """Arquivo .ico com PNGs dentro (aceito pelo Windows Vista em diante)."""
    cab = struct.pack('<HHH', 0, 1, len(pngs))
    entradas, dados, pos = b'', b'', 6 + 16 * len(pngs)
    for tam, png in pngs:
        lado = 0 if tam >= 256 else tam
        entradas += struct.pack('<BBBBHHII', lado, lado, 0, 0, 1, 32, len(png), pos)
        dados += png
        pos += len(png)
    with open(destino, 'wb') as f:
        f.write(cab + entradas + dados)


def main():
    os.makedirs(PASTA, exist_ok=True)
    nav = Navegador('about:blank', 600, 600)
    feitos = {}
    try:
        for nome, (tam, cantos, escala) in ICONES.items():
            html = f'<html><body style="margin:0;background:transparent">{svg(cantos, escala)}</body></html>'
            nav.cmd('Emulation.setDefaultBackgroundColorOverride', color={'r': 0, 'g': 0, 'b': 0, 'a': 0})
            nav.ir('data:text/html;base64,' + base64.b64encode(html.encode()).decode(), 0.6)
            r = nav.cmd('Page.captureScreenshot', format='png', clip={'x': 0, 'y': 0, 'width': 512, 'height': 512, 'scale': tam / 512})
            png = base64.b64decode(r['data'])
            feitos[nome] = png
            with open(os.path.join(PASTA, nome), 'wb') as f:
                f.write(png)
            print('ícone', nome, tam)
    finally:
        nav.fechar()
    ico([(256, feitos['ico-256.png']), (32, feitos['favicon-32.png'])], os.path.join(PASTA, 'omni.ico'))
    os.remove(os.path.join(PASTA, 'ico-256.png'))
    print('ícone omni.ico')


if __name__ == '__main__':
    main()
