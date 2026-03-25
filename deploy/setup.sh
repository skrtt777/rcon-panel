#!/bin/bash
# =============================================================
# setup.sh — Instalação inicial do Painel RCON na VPS Ubuntu
# Execute como root ou com sudo:  sudo bash deploy/setup.sh
# =============================================================
set -e

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SERVICE_NAME="rcon-panel"

echo ""
echo "╔══════════════════════════════════════╗"
echo "║      Setup do Painel RCON            ║"
echo "╚══════════════════════════════════════╝"
echo ""
echo "Diretório da aplicação: $APP_DIR"
echo ""

# ── 1. Dependências do sistema ─────────────────────────────────
echo "[1/5] Instalando dependências do sistema..."
apt-get update -qq
apt-get install -y -qq python3 python3-pip python3-venv nodejs npm git

# ── 2. Python venv + deps ──────────────────────────────────────
echo "[2/5] Criando venv Python e instalando dependências..."
python3 -m venv "$APP_DIR/venv"
"$APP_DIR/venv/bin/pip" install -q --upgrade pip
"$APP_DIR/venv/bin/pip" install -q -r "$APP_DIR/requirements.txt"

# ── 3. Build do frontend ───────────────────────────────────────
echo "[3/5] Buildando frontend React..."
cd "$APP_DIR/frontend"
npm install --silent
npm run build

# ── 4. Arquivo .env ────────────────────────────────────────────
if [ ! -f "$APP_DIR/.env" ]; then
    echo "[4/5] Criando .env a partir do exemplo..."
    cp "$APP_DIR/.env.example" "$APP_DIR/.env"
    echo ""
    echo "  ATENÇÃO: Edite o arquivo .env antes de iniciar o serviço:"
    echo "    nano $APP_DIR/.env"
    echo ""
else
    echo "[4/5] .env já existe, pulando..."
fi

# ── 5. Systemd service ─────────────────────────────────────────
echo "[5/5] Configurando serviço systemd..."

CURRENT_USER=$(whoami)

# O service lê APP_PORT do EnvironmentFile — mude no .env e faça systemctl restart
cat > /etc/systemd/system/${SERVICE_NAME}.service <<SVCEOF
[Unit]
Description=Painel RCON (HLL)
After=network.target

[Service]
Type=simple
User=${CURRENT_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=${APP_DIR}/venv/bin/uvicorn api:app --host 0.0.0.0 --port $APP_PORT
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
SVCEOF

systemctl daemon-reload
systemctl enable $SERVICE_NAME

echo ""
echo "╔══════════════════════════════════════════════════════════╗"
echo "║  Setup concluído!                                        ║"
echo "║                                                          ║"
echo "║  1. Edite o .env:   nano $APP_DIR/.env"
echo "║  2. Inicie:         sudo systemctl start rcon-panel      ║"
echo "║  3. Status:         sudo systemctl status rcon-panel     ║"
echo "║  4. Logs:           sudo journalctl -u rcon-panel -f     ║"
echo "║  5. Atualizar:      sudo bash deploy/update.sh           ║"
echo "╚══════════════════════════════════════════════════════════╝"
echo ""
