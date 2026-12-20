#!/bin/bash
# Install (or update) the Baize table server and its Cloudflare Tunnel on a Prized box.
# Run on the box by the "Deploy the table server to Prized" workflow, from the unpacked
# bundle folder:  bash setup-box.sh [port]
#
# - The game goes to ~/baize; the previous copy is kept as ~/baize-old.
# - The game server listens on 127.0.0.1 only; the tunnel is its one way in.
# - Both run as systemd services that restart by themselves and start at boot.
# - The tunnel token arrives as ~/baize-upload/tunnel.env and is moved to
#   /etc/baize/tunnel.env (root only). It is never printed or put on a command line.
set -euo pipefail
PORT="${1:-8080}"
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/baize"
USER_NAME="$(id -un)"
NODE="$(command -v node)"
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo -n"

echo "Box: $(uname -srm), user $USER_NAME, node $($NODE --version)"

# 1. cloudflared, from Cloudflare's own release.
if ! command -v cloudflared >/dev/null 2>&1; then
  arch="$(dpkg --print-architecture)"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/cloudflared.deb" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}.deb"
  $SUDO dpkg -i "$tmp/cloudflared.deb" >/dev/null
  rm -rf "$tmp"
fi
echo "cloudflared: $(cloudflared --version 2>&1 | head -n 1)"

# 2. The tunnel token, kept readable by root only.
$SUDO mkdir -p /etc/baize
token_changed=no
if [ -f "$HOME/baize-upload/tunnel.env" ]; then
  chmod 600 "$HOME/baize-upload/tunnel.env"
  if ! $SUDO cmp -s "$HOME/baize-upload/tunnel.env" /etc/baize/tunnel.env 2>/dev/null; then token_changed=yes; fi
  $SUDO install -m 600 -o root -g root "$HOME/baize-upload/tunnel.env" /etc/baize/tunnel.env
  rm -f "$HOME/baize-upload/tunnel.env"
fi
$SUDO test -s /etc/baize/tunnel.env || { echo "No tunnel token on the box"; exit 1; }

# 3. The new copy of the game, keeping the log.
rm -rf "$APP-next"
cp -a "$HERE" "$APP-next"
if [ -f "$APP/server.log" ]; then cp "$APP/server.log" "$APP-next/server.log"; fi

if [ ! -d /run/systemd/system ]; then
  echo "This box has no systemd; cannot install the services."; exit 1
fi

# 4. The services.
$SUDO tee /etc/systemd/system/baize.service >/dev/null <<UNIT
[Unit]
Description=Baize bridge table server
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$APP
ExecStart=$NODE $APP/baize-server.mjs --port $PORT --host 127.0.0.1 --static $APP/public
Restart=always
RestartSec=2
StandardOutput=append:$APP/server.log
StandardError=append:$APP/server.log

[Install]
WantedBy=multi-user.target
UNIT

$SUDO tee /etc/systemd/system/baize-tunnel.service >/dev/null <<UNIT
[Unit]
Description=Cloudflare Tunnel for the Baize table server
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=/etc/baize/tunnel.env
ExecStart=$(command -v cloudflared) --no-autoupdate tunnel run
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
$SUDO systemctl daemon-reload

# 5. Swap in the new copy and restart the game server (this closes open tables).
$SUDO systemctl stop baize.service 2>/dev/null || true
pkill -u "$USER_NAME" -f "baize-server.mjs" 2>/dev/null || true
rm -rf "$APP-old"
if [ -d "$APP" ]; then mv "$APP" "$APP-old"; fi
mv "$APP-next" "$APP"
$SUDO systemctl enable --now baize.service >/dev/null 2>&1
$SUDO systemctl restart baize.service

# The tunnel restarts only when its token changed or it is not running.
$SUDO systemctl enable baize-tunnel.service >/dev/null 2>&1
if [ "$token_changed" = yes ] || ! systemctl is-active --quiet baize-tunnel.service; then
  $SUDO systemctl restart baize-tunnel.service
fi

# 6. Check both.
for i in $(seq 1 20); do
  if curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "Game server: $(curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" || echo 'not answering')"
echo "Version: $(cat "$APP/VERSION" 2>/dev/null || echo unknown)"
sleep 3
echo "Services: baize $(systemctl is-active baize.service), tunnel $(systemctl is-active baize-tunnel.service)"
$SUDO journalctl -u baize-tunnel.service -n 8 --no-pager -o cat 2>/dev/null | grep -v -i token || true
systemctl is-active --quiet baize.service && systemctl is-active --quiet baize-tunnel.service
