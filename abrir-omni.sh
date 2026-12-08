#!/bin/sh
# Abre o Omni como aplicativo (Linux/macOS): liga o servidor se preciso e abre a tela de Mesas.
cd "$(dirname "$0")"
PORTA=8000
if ! curl -s -m 2 "http://localhost:$PORTA/api/ping" >/dev/null 2>&1; then
  nohup python3 servidor.py --porta "$PORTA" "$@" >/dev/null 2>&1 &
  for i in $(seq 1 20); do curl -s -m 1 "http://localhost:$PORTA/api/ping" >/dev/null 2>&1 && break; sleep 0.5; done
fi
URL="http://localhost:$PORTA/vtt/inicio.html"
for nav in google-chrome chromium microsoft-edge; do
  command -v "$nav" >/dev/null 2>&1 && exec "$nav" --app="$URL"
done
command -v xdg-open >/dev/null 2>&1 && exec xdg-open "$URL"
exec open "$URL"
