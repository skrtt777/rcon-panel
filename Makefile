# Makefile — atalhos para gerenciar o Painel RCON na VPS
# Uso: make <comando>

.PHONY: start stop restart status logs update build

start:
	systemctl start rcon-panel

stop:
	systemctl stop rcon-panel

restart:
	systemctl restart rcon-panel

status:
	systemctl status rcon-panel

logs:
	journalctl -u rcon-panel -f

update:
	bash deploy/update.sh

build:
	cd frontend && npm run build
