# My RCON PoC (HLL)

Base mínima para você criar seu próprio RCON cliente.

## O que já faz

- Conexão TCP com o servidor HLL RCON
- Handshake `ServerConnect`
- Login `Login`
- Envio de comandos com `authToken`
- Leitura de resposta com header binário (`<II`) + body JSON
- XOR no payload (encrypt/decrypt)
- Retry/reconnect automático em falhas de socket/protocolo
- Camada de comandos semânticos (`message_player`, `punish_player`, `kick_player`)
- Comandos úteis portados do CRCON (`players`, `gamestate`, `message all`, `ban/unban`)
- API REST com FastAPI para integração com painel

## Arquivos

- `client.py`: biblioteca mínima do protocolo
- `commands.py`: camada de comandos de alto nível
- `api.py`: API REST (FastAPI)
- `frontend/`: novo painel React (Vite)
- `web/index.html`: painel web simples para acompanhar e testar comandos
- `example.py`: exemplo usando camada de comandos
- `requirements.txt`: dependências da API

## Como rodar

No PowerShell:

```powershell
$env:HLL_HOST="SEU_IP"
$env:HLL_PORT="27230"
$env:HLL_PASSWORD="SUA_SENHA"
python .\example.py
```

## Rodar API REST (FastAPI)

No PowerShell:

```powershell
Copy-Item .\.env.example .\.env
python -m pip install -r .\requirements.txt
python -m uvicorn api:app --host 0.0.0.0 --port 8080
```

Se der erro de bind/porta ocupada (`WinError 10013`), tente uma porta alta livre:

```powershell
python -m uvicorn api:app --host 127.0.0.1 --port 18080
```

Edite o arquivo `.env` com:

- `HLL_HOST`
- `HLL_PORT`
- `HLL_PASSWORD`
- `MY_RCON_API_KEY`

### Início rápido (1 comando)

```powershell
.\start.ps1
```

## Abrir o painel web

- Com a API rodando, abra: `http://localhost:8080/` (ou a porta que você escolheu, ex: `http://127.0.0.1:18080/`)
- O painel agora é organizado por abas:
	- `Home`: dashboard completo (header, cards, partida live, analytics, moderação e event log)
	- `Jogadores`: lista ao vivo com filtro por nome/id
	- `Ações`: message, punish, kick, ban/unban
	- `Raw`: execução manual de comandos
	- Seletor de tema visual: `Default SaaS`, `Military Ops`, `Neon Command` (persistido no browser)
	- Preview visual do mapa atual usando imagens reais do CRCON (`frontend/public/crcon-assets/maps`)
- Atualização automática ao vivo (polling), com:
	- botão para pausar/retomar
	- intervalo configurável em segundos

## Rodar painel React (recomendado)

### Desenvolvimento (hot reload)

Terminal 1 (API):

```powershell
python -m uvicorn api:app --host 127.0.0.1 --port 18080
```

Terminal 2 (React):

```powershell
cd frontend
npm install
npm run dev
```

Abra `http://127.0.0.1:5173/`

### Build para produção (servido pela FastAPI)

```powershell
cd frontend
npm install
npm run build
cd ..
python -m uvicorn api:app --host 127.0.0.1 --port 18080
```

Após build, a API passa a servir o React em `http://127.0.0.1:18080/`.

### Endpoints

- `GET /health`
- `GET /session`
- `GET /gamestate`
- `GET /players`
- `GET /dashboard/home` (endpoint agregado para o Home)
- `POST /message-all`
- `POST /message-player`
- `POST /punish-player`
- `POST /kick-player`
- `POST /temp-ban-player`
- `POST /perma-ban-player`
- `POST /remove-temp-ban`
- `POST /remove-perma-ban`
- `POST /raw-command`

### Autenticação da API

- Todos os endpoints, exceto `GET /health`, exigem header `X-API-Key`.
- A chave é lida de `MY_RCON_API_KEY` no startup.

Exemplo PowerShell:

```powershell
$headers = @{ "X-API-Key" = "SUA_CHAVE_FORTE" }
Invoke-RestMethod -Uri "http://localhost:8080/session" -Headers $headers -Method Get
```

### Variáveis opcionais para dashboard Home

- `HLL_MAX_PLAYERS` (padrão: `100`)
- `SERVER_TICKRATE` (padrão: `0`)
- `SERVER_CPU_USAGE` (padrão: `0`)
- `SERVER_RAM_USAGE` (padrão: `0`)
- `HLL_NEXT_MAPS` (CSV, ex.: `Carentan Warfare,Sainte-Marie-Du-Mont,Utah Beach Offensive`)
- `HLL_MOST_PLAYED_MAP` (padrão: `n/d`)
- `HLL_MOST_QUIT_MAP` (padrão: `n/d`)

## Próximos passos recomendados

1. Adicionar JWT opcional além de API key
2. Adicionar pool de conexões por thread (se quiser alta concorrência)
3. Log estruturado de requests/responses para debug
4. Adicionar métricas (Prometheus) e healthchecks avançados
5. Criar testes automatizados para comandos críticos

## Observação importante

No seeding, o limite é tratado como `min <= players < max`.
Se a regra é "até 39", configure `max_players = 40`.