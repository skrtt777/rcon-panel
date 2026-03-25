#!/bin/bash
# =============================================================
# update.sh — Atualiza o Painel RCON e reinicia o serviço
# Execute:  sudo bash deploy/update.sh
# =============================================================
set -e

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SERVICE_NAME="rcon-panel"

echo ""
echo "╔══════════════════════════════════════╗"
echo "║      Atualizando Painel RCON         ║"
echo "╚══════════════════════════════════════╝"
echo ""

cd "$APP_DIR"

# ── 1. Atualiza o código ───────────────────────────────────────
echo "[1/4] Baixando atualizações do git..."
git pull

# ── 2. Atualiza dependências Python ───────────────────────────
echo "[2/4] Atualizando dependências Python..."
"$APP_DIR/venv/bin/pip" install -q --upgrade pip
"$APP_DIR/venv/bin/pip" install -q -r requirements.txt

# ── 3. Rebuild do frontend ─────────────────────────────────────
echo "[3/4] Buildando frontend React..."
cd "$APP_DIR/frontend"
npm install --silent
npm run build

# ── 4. Reinicia o serviço ──────────────────────────────────────
echo "[4/4] Reiniciando serviço..."
systemctl restart $SERVICE_NAME

echo ""
echo "✓ Atualização concluída!"
echo "  Status: sudo systemctl status rcon-panel"
echo "  Logs:   sudo journalctl -u rcon-panel -f"
echo ""
