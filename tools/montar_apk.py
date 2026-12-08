#!/usr/bin/env python3
"""Monta o app Android do Omni (dist/omni.apk) sem Android Studio nem Gradle.

Uso: python tools/montar_apk.py

Na primeira vez baixa as ferramentas (~330 MB) para ~/Omni-Android:
  - JDK 17 (Eclipse Temurin, adoptium.net)            javac, keytool
  - Android build-tools 34 e plataforma android-34    aapt2, d8, zipalign, apksigner, android.jar
    (dl.google.com; ao usar, você aceita a licença do Android SDK: https://developer.android.com/studio/terms)
Depois: aapt2 (recursos) → javac → d8 (dex) → zipalign → apksigner (chave própria em ~/Omni-Android/omni.keystore).
A mesma chave assina as próximas versões, então o celular aceita atualizar por cima. Não apague o keystore.

O servidor oferece o APK em /app/omni.apk e na tela de início (Mesas › App).
"""
import glob
import hashlib
import json
import os
import platform
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTE = os.path.join(RAIZ, 'android')
SAIDA = os.path.join(RAIZ, 'dist', 'omni.apk')
FERRAMENTAS = os.path.join(os.path.expanduser('~'), 'Omni-Android')
REPO_ANDROID = 'https://dl.google.com/android/repository/'
BUILD_TOOLS, PLATAFORMA = 'build-tools;34.0.0', 'platforms;android-34'
WIN = os.name == 'nt'
SO = {'Windows': 'windows', 'Darwin': 'macosx'}.get(platform.system(), 'linux')


def abrir(url):
    """urlopen com um User-Agent genérico (alguns servidores recusam o padrão do Python)."""
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'omni-montar-apk/1.0'}), timeout=60)


def baixar(url, destino, hash_esperado=None, algoritmo='sha1'):
    print(f'  baixando {url.rsplit("/", 1)[-1]} …', flush=True)
    tmp = destino + '.parcial'
    h = hashlib.new(algoritmo)
    with abrir(url) as r, open(tmp, 'wb') as f:
        total, feito, marca = int(r.headers.get('Content-Length') or 0), 0, time.time()
        while True:
            bloco = r.read(1 << 20)
            if not bloco:
                break
            f.write(bloco)
            h.update(bloco)
            feito += len(bloco)
            if time.time() - marca > 5 and total:
                print(f'    {feito * 100 // total}%', flush=True)
                marca = time.time()
    if hash_esperado and h.hexdigest().lower() != hash_esperado.lower():
        os.remove(tmp)
        raise SystemExit(f'Arquivo corrompido ({url}): {algoritmo} não confere.')
    os.replace(tmp, destino)


def extrair(arquivo_zip, pasta):
    """Extrai num diretório novo e vazio (os arquivos baixados não se misturam a nada)."""
    if os.path.isdir(pasta):
        shutil.rmtree(pasta)
    os.makedirs(pasta)
    with zipfile.ZipFile(arquivo_zip) as z:
        for info in z.infolist():
            alvo = os.path.realpath(os.path.join(pasta, info.filename))
            if not alvo.startswith(os.path.realpath(pasta) + os.sep):
                raise SystemExit(f'Caminho suspeito dentro de {arquivo_zip}: {info.filename}')
        z.extractall(pasta)
        # zipfile não guarda permissão de execução (Linux/macOS)
        if not WIN:
            for info in z.infolist():
                modo = info.external_attr >> 16
                if modo:
                    os.chmod(os.path.join(pasta, info.filename), modo)


def achar(pasta, nome):
    r = glob.glob(os.path.join(pasta, '**', nome), recursive=True)
    return r[0] if r else None


def pacote_android(raiz_xml, caminho):
    for p in raiz_xml.iter('remotePackage'):
        if p.get('path') != caminho:
            continue
        for a in p.iter('archive'):
            os_ = a.findtext('host-os')
            if os_ in (None, SO):
                return a.findtext('complete/url'), a.findtext('complete/checksum')
    raise SystemExit(f'{caminho} não encontrado no repositório do Android.')


def preparar_ferramentas():
    os.makedirs(FERRAMENTAS, exist_ok=True)
    jdk = os.path.join(FERRAMENTAS, 'jdk')
    if not achar(jdk, 'javac.exe' if WIN else 'javac'):
        print('JDK 17 (Temurin):')
        so = {'windows': 'windows', 'macosx': 'mac'}.get(SO, 'linux')
        arq = {'AMD64': 'x64', 'x86_64': 'x64', 'arm64': 'aarch64', 'aarch64': 'aarch64'}.get(platform.machine(), 'x64')
        api = f'https://api.adoptium.net/v3/assets/latest/17/hotspot?os={so}&architecture={arq}&image_type=jdk'
        with abrir(api) as r:
            pacote = json.load(r)[0]['binary']['package']
        z = os.path.join(FERRAMENTAS, pacote['name'])
        baixar(pacote['link'], z, pacote['checksum'], 'sha256')
        if z.endswith('.zip'):
            extrair(z, jdk)
        else:
            os.makedirs(jdk, exist_ok=True)
            subprocess.run(['tar', '-xzf', z, '-C', jdk], check=True)
        os.remove(z)
    sdk = os.path.join(FERRAMENTAS, 'sdk')
    precisa_bt = not achar(os.path.join(sdk, 'build-tools'), 'aapt2.exe' if WIN else 'aapt2')
    precisa_pl = not achar(os.path.join(sdk, 'platform'), 'android.jar')
    if precisa_bt or precisa_pl:
        with abrir(REPO_ANDROID + 'repository2-3.xml') as r:
            repo = ET.fromstring(r.read())
        for caminho, pasta, precisa in ((BUILD_TOOLS, 'build-tools', precisa_bt), (PLATAFORMA, 'platform', precisa_pl)):
            if not precisa:
                continue
            print(f'Android {caminho}:')
            url, sha1 = pacote_android(repo, caminho)
            z = os.path.join(FERRAMENTAS, url)
            baixar(REPO_ANDROID + url, z, sha1)
            extrair(z, os.path.join(sdk, pasta))
            os.remove(z)
    bt = os.path.dirname(achar(os.path.join(sdk, 'build-tools'), 'aapt2.exe' if WIN else 'aapt2'))
    java_home = os.path.dirname(os.path.dirname(achar(jdk, 'javac.exe' if WIN else 'javac')))
    return {
        'java_home': java_home,
        'javac': os.path.join(java_home, 'bin', 'javac'),
        'keytool': os.path.join(java_home, 'bin', 'keytool'),
        'aapt2': os.path.join(bt, 'aapt2'),
        'zipalign': os.path.join(bt, 'zipalign'),
        'd8': os.path.join(bt, 'd8.bat' if WIN else 'd8'),
        'apksigner': os.path.join(bt, 'apksigner.bat' if WIN else 'apksigner'),
        'android_jar': achar(os.path.join(sdk, 'platform'), 'android.jar'),
    }


def rodar(cmd, env):
    r = subprocess.run(cmd, env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
    if r.returncode:
        print(r.stdout, r.stderr, sep='\n')
        raise SystemExit(f'Falhou: {os.path.basename(cmd[0])}')
    return r.stdout


def chave_de_assinatura(f, env):
    ks = os.path.join(FERRAMENTAS, 'omni.keystore')
    senha_arq = os.path.join(FERRAMENTAS, 'omni.keystore.senha')
    if not os.path.exists(ks):
        senha = secrets.token_urlsafe(18)
        rodar([f['keytool'], '-genkeypair', '-keystore', ks, '-alias', 'omni', '-keyalg', 'RSA', '-keysize', '3072',
               '-validity', '20000', '-storepass', senha, '-keypass', senha, '-dname', 'CN=Omni Mesa Virtual'], env)
        with open(senha_arq, 'w', encoding='utf-8') as arq:
            arq.write(senha)
        print(f'  chave nova de assinatura: {ks} (guarde: sem ela o app não atualiza por cima)')
    with open(senha_arq, encoding='utf-8') as arq:
        return ks, arq.read().strip()


def montar(f):
    env = dict(os.environ, JAVA_HOME=f['java_home'], PATH=os.path.join(f['java_home'], 'bin') + os.pathsep + os.environ.get('PATH', ''))
    versao_codigo = int(time.time() // 60) - 29_000_000  # cresce a cada montagem (o Android exige para atualizar)
    versao_nome = time.strftime('%Y.%m.%d')
    with tempfile.TemporaryDirectory(prefix='omni-apk-') as tmp:
        # ícones do inicializador a partir dos gerados por tools/icones.py
        res = os.path.join(tmp, 'res')
        shutil.copytree(os.path.join(FONTE, 'res'), res)
        for dpi, tam in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
            os.makedirs(os.path.join(res, f'mipmap-{dpi}'), exist_ok=True)
            shutil.copy(os.path.join(RAIZ, 'vtt', 'icones', f'android-{tam}.png'), os.path.join(res, f'mipmap-{dpi}', 'ic_launcher.png'))
        print('aapt2: recursos')
        compilados = os.path.join(tmp, 'res.zip')
        rodar([f['aapt2'], 'compile', '--dir', res, '-o', compilados], env)
        base = os.path.join(tmp, 'base.apk')
        rodar([f['aapt2'], 'link', '-o', base, '-I', f['android_jar'], '--manifest', os.path.join(FONTE, 'AndroidManifest.xml'),
               '-A', os.path.join(FONTE, 'assets'), '--min-sdk-version', '24', '--target-sdk-version', '34',
               '--version-code', str(versao_codigo), '--version-name', versao_nome, compilados], env)
        print('javac + d8: código')
        classes = os.path.join(tmp, 'classes')
        fontes = glob.glob(os.path.join(FONTE, 'src', '**', '*.java'), recursive=True)
        rodar([f['javac'], '--release', '11', '-encoding', 'UTF-8', '-classpath', f['android_jar'], '-d', classes, *fontes], env)
        dex = os.path.join(tmp, 'dex')
        os.makedirs(dex)
        rodar([f['d8'], '--release', '--min-api', '24', '--lib', f['android_jar'], '--output', dex,
               *glob.glob(os.path.join(classes, '**', '*.class'), recursive=True)], env)
        with zipfile.ZipFile(base, 'a', zipfile.ZIP_DEFLATED) as z:
            z.write(os.path.join(dex, 'classes.dex'), 'classes.dex')
        print('zipalign + apksigner: assinatura')
        alinhado = os.path.join(tmp, 'alinhado.apk')
        rodar([f['zipalign'], '-p', '-f', '4', base, alinhado], env)
        ks, senha = chave_de_assinatura(f, env)
        os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
        rodar([f['apksigner'], 'sign', '--ks', ks, '--ks-key-alias', 'omni', '--ks-pass', 'pass:' + senha,
               '--key-pass', 'pass:' + senha, '--out', SAIDA, alinhado], env)
        rodar([f['apksigner'], 'verify', SAIDA], env)
        badging = rodar([f['aapt2'], 'dump', 'badging', SAIDA], env).splitlines()[0]
    print(f'\nPronto: {SAIDA} ({os.path.getsize(SAIDA) // 1024} KB)\n  {badging}')
    print('No celular: abra a tela Mesas deste servidor e toque em “Baixar omni.apk” (ou copie o arquivo).')


if __name__ == '__main__':
    montar(preparar_ferramentas())
