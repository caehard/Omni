@echo off
rem Abre o Omni como aplicativo no PC: liga o servidor (se ainda nao estiver ligado, minimizado)
rem e abre a tela de Mesas numa janela propria do Edge. Argumentos vao para o servidor (ex.: --online).
rem Atalho com icone na area de trabalho: powershell -ExecutionPolicy Bypass -File tools\criar-atalho.ps1
cd /d "%~dp0"
set PORTA=8000
curl -s -m 2 http://localhost:%PORTA%/api/ping >nul 2>nul
if errorlevel 1 (
  where python >nul 2>nul && (start "Omni - servidor" /min python servidor.py --porta %PORTA% %*) || (start "Omni - servidor" /min py -3 servidor.py --porta %PORTA% %*)
  rem espera o servidor responder (ate ~10 s)
  for /l %%i in (1,1,20) do (
    curl -s -m 1 http://localhost:%PORTA%/api/ping >nul 2>nul && goto pronto
    ping -n 2 127.0.0.1 >nul
  )
)
:pronto
start "" msedge --app=http://localhost:%PORTA%/vtt/inicio.html 2>nul || start "" http://localhost:%PORTA%/vtt/inicio.html
