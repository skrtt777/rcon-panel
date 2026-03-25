import asyncio
import os
import random
import secrets
import time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from dotenv import load_dotenv

from client import HllRconClient, RconCommandFailedError, RconProtocolError
from commands import HllRconCommands
import database as db
from collector import start_collector


class MessagePlayerPayload(BaseModel):
    player_id: str
    message: str

class MessageAllPayload(BaseModel):
    message: str


class PunishPlayerPayload(BaseModel):
    player_id: str
    reason: str

class TempBanPayload(BaseModel):
    player_id: str
    duration_hours: int = 2
    reason: str = ""
    admin_name: str = ""

class PermaBanPayload(BaseModel):
    player_id: str
    reason: str = ""
    admin_name: str = ""

class RemoveBanPayload(BaseModel):
    player_id: str


class KickPlayerPayload(BaseModel):
    player_id: str
    reason: str


class RawCommandPayload(BaseModel):
    name: str
    version: int = 2
    content: dict[str, Any] | str = Field(default_factory=dict)


def _get_api_key() -> str:
    api_key = os.getenv("MY_RCON_API_KEY", "")
    if not api_key:
        raise ValueError("Defina MY_RCON_API_KEY")
    return api_key


def _build_rcon_client() -> HllRconClient:
    host = os.getenv("HLL_HOST", "")
    port = int(os.getenv("HLL_PORT", "0"))
    password = os.getenv("HLL_PASSWORD", "")

    if not host or not port or not password:
        raise ValueError("Defina HLL_HOST, HLL_PORT e HLL_PASSWORD")

    timeout = float(os.getenv("RCON_TIMEOUT_SECONDS", "20"))
    retries = int(os.getenv("RCON_MAX_RETRIES", "2"))
    retry_delay = float(os.getenv("RCON_RETRY_DELAY_SECONDS", "0.8"))

    return HllRconClient(
        host=host,
        port=port,
        password=password,
        timeout=timeout,
        max_retries=retries,
        retry_delay_seconds=retry_delay,
    )


_ROLES = (
    "rifleman",          # 0
    "assault",           # 1
    "automaticrifleman", # 2
    "medic",             # 3
    "spotter",           # 4
    "support",           # 5
    "heavymachinegunner",# 6
    "antitank",          # 7
    "engineer",          # 8
    "officer",           # 9
    "sniper",            # 10
    "crewman",           # 11
    "tankcommander",     # 12
    "armycommander",     # 13
    "artilleryobserver", # 14
    "artilleryengineer", # 15
    "artillerysupport",  # 16
)
# faction IDs from HLL RCON v2: 0=Heer, 1=US, 2=GB, 3=CW, 4=RUS, 5=SS, 6=DAK
_ALLIED_FACTIONS: set[int] = {1, 2, 3, 4}
_AXIS_FACTIONS: set[int] = {0, 5, 6, 7}


def _normalize_player(p: dict[str, Any]) -> dict[str, Any]:
    """Converte campos numéricos do RCON v2 para strings legíveis."""
    role_idx = p.get("role")
    role_str = _ROLES[role_idx] if isinstance(role_idx, int) and 0 <= role_idx < len(_ROLES) else str(role_idx or "")

    team_idx = p.get("team")
    if team_idx in _ALLIED_FACTIONS:
        team_str = "allies"
    elif team_idx in _AXIS_FACTIONS:
        team_str = "axis"
    else:
        team_str = str(team_idx) if team_idx is not None else ""

    stats = p.get("stats") or {}
    score_data = p.get("scoreData") or {}

    kills  = stats.get("infantryKills", 0) or 0
    deaths = stats.get("deaths", 0) or 0
    tks    = stats.get("teamKills", 0) or 0
    score  = sum([
        score_data.get("cOMBAT", 0) or 0,
        score_data.get("offense", 0) or 0,
        score_data.get("defense", 0) or 0,
        score_data.get("support", 0) or 0,
    ])

    return {
        **p,
        "role":       role_str,
        "team":       team_str,
        "kills":      kills,
        "deaths":     deaths,
        "team_kills": tks,
        "score":      score,
        "kd":         round(kills / max(deaths, 1), 2),
    }


def _now_stamp() -> str:
    return datetime.now().strftime("%H:%M:%S")


def _to_number(value: Any, default: float = 0) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    return parsed


def _pick_number(record: dict[str, Any], keys: list[str], default: float = 0) -> float:
    for key in keys:
        if key in record:
            return _to_number(record.get(key), default)
    return default


def _append_feed(feed: list[dict[str, str]], text: str, max_items: int = 100) -> None:
    feed.insert(0, {"stamp": _now_stamp(), "text": text})
    del feed[max_items:]


def _build_ai_suggestion(players: list[dict[str, Any]]) -> str:
    for player in players:
        team_kills = _pick_number(player, ["team_kills", "teamkills", "tk"], 0)
        if team_kills >= 3:
            return f"Risco de team kill abusivo: {player.get('name', 'player')} (TK={int(team_kills)})."
    return "Nenhum padrão crítico detectado no momento."


def _build_top_players(players: list[dict[str, Any]]) -> list[dict[str, Any]]:
    ranked: list[dict[str, Any]] = []
    for player in players:
        kills = _pick_number(player, ["kills", "k", "Kills"], 0)
        deaths = max(1.0, _pick_number(player, ["deaths", "d", "Deaths"], 1))
        score = _pick_number(player, ["score", "Score", "combat_score"], 0)
        playtime = _pick_number(player, ["playtime", "play_time", "time_minutes"], 0)
        ranked.append(
            {
                "name": player.get("name", "Desconhecido"),
                "kd": round(kills / deaths, 2),
                "score": int(score),
                "played_minutes": int(playtime),
                "vip": bool(player.get("vip") or player.get("is_vip")),
            }
        )
    ranked.sort(key=lambda item: item["score"], reverse=True)
    return ranked[:8]


def _compute_admins_online(players: list[dict[str, Any]]) -> int:
    admins = 0
    for player in players:
        role = str(player.get("role", "")).lower()
        unit = str(player.get("unit", "")).lower()
        if "commander" in role or "officer" in role or "admin" in unit:
            admins += 1
    return admins


def _server_state() -> dict[str, Any]:
    return app.state.server_state


async def _run_db(fn, *args, default=None, timeout: float = 8.0):
    """Roda uma função síncrona de DB em thread pool com timeout."""
    loop = asyncio.get_event_loop()
    try:
        return await asyncio.wait_for(
            loop.run_in_executor(None, fn, *args),
            timeout=timeout,
        )
    except Exception:
        return default


# ------------------------------------------------------------------
# VoteGarantido — estado global e worker
# ------------------------------------------------------------------
_vg: dict[str, Any] = {
    "enabled":        False,
    "maps":           [],       # IDs dos mapas favoritos
    "saved_wl":       [],       # whitelist original antes da ativação
    "current_pick":   None,     # mapa sorteado atualmente garantido
    "phase":          "idle",   # idle | applied | voting
    "log":            [],       # histórico das últimas ações (max 20)
}


async def _crcon_post(path: str, payload: dict) -> Any:
    """POST autenticado ao CRCON."""
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        login = await client.post(f"{crcon_url}/api/login",
                                  json={"username": crcon_user, "password": crcon_pass})
        resp = await client.post(f"{crcon_url}/api/{path}",
                                 json=payload, cookies=login.cookies)
        resp.raise_for_status()
        return resp.json().get("result")


def _vg_log(msg: str) -> None:
    ts = datetime.utcnow().strftime("%H:%M:%S")
    _vg["log"] = ([f"[{ts}] {msg}"] + _vg["log"])[:20]


async def _vg_worker() -> None:
    """Poleia o votemap a cada 20s e aplica VoteGarantido automaticamente."""
    await asyncio.sleep(10)   # aguarda inicialização
    while True:
        await asyncio.sleep(20)
        if not _vg["enabled"] or not _vg["maps"]:
            continue
        try:
            votes = await _crcon_get("get_votemap_status")
            has_votes = isinstance(votes, list) and len(votes) > 0

            if _vg["phase"] == "idle" and not has_votes:
                # Entre votos: sorteia e aplica
                pick = random.choice(_vg["maps"])
                _vg["saved_wl"] = list(await _crcon_get("get_votemap_whitelist") or [])
                await _crcon_post("set_votemap_whitelist", {"map_names": [pick]})
                _vg["current_pick"] = pick
                _vg["phase"] = "applied"
                _vg_log(f"Aplicado: {pick}")

            elif _vg["phase"] == "applied" and has_votes:
                # Vote iniciou — garanta funcionou, restaura whitelist completa
                await _crcon_post("set_votemap_whitelist", {"map_names": _vg["saved_wl"]})
                _vg["phase"] = "voting"
                _vg_log(f"Whitelist restaurada. Votação ativa.")

            elif _vg["phase"] == "voting" and not has_votes:
                # Vote terminou — volta para idle, próximo ciclo vai sortear de novo
                _vg["phase"] = "idle"
                _vg["current_pick"] = None
                _vg_log("Vote encerrado. Aguardando próxima rodada.")

        except Exception as exc:  # noqa: BLE001
            _vg_log(f"Erro worker: {exc}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await _run_db(db.init_db, default=None, timeout=10.0)
    client = _build_rcon_client()
    commands = HllRconCommands(client)
    api_key = _get_api_key()
    app.state.rcon_client = client
    app.state.commands = commands
    app.state.api_key = api_key
    server_number = int(os.getenv("HLL_SERVER_NUMBER", "1"))
    app.state.server_state = {
        "player_history": await _run_db(db.get_recent_snapshots, 288, default=[]),
        "ping_history": [],
        "event_log":       await _run_db(db.get_logs, "event", 60, default=[]),
        "match_timeline":  await _run_db(db.get_logs, "match", 30, default=[]),
        "moderation_log":  await _run_db(db.get_logs, "moderation", 30, default=[]),
        "last_map": None,
        "last_allied_score": None,
        "last_axis_score": None,
        "active_bans_today": await _run_db(db.count_bans_today, default=0),
        "kicks_today": 0,
        "open_reports": 0,
    }
    await start_collector(commands, app.state.server_state, server_number)
    asyncio.create_task(_vg_worker())
    yield
    client.close()


app = FastAPI(title="My RCON API", version="0.1.0", lifespan=lifespan)
BASE_DIR = Path(__file__).resolve().parent
PANEL_FILE = BASE_DIR / "web" / "index.html"
FRONTEND_DIST_DIR = BASE_DIR / "frontend" / "dist"
FRONTEND_DIST_INDEX = FRONTEND_DIST_DIR / "index.html"
load_dotenv(BASE_DIR / ".env")

cors_origins_raw = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:18080,http://127.0.0.1:18080",
)
cors_origins = [origin.strip() for origin in cors_origins_raw.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST_DIR / "assets"), name="assets")

# Serve ícones/imagens do HLL
# Prioridade: dist/hll-assets (vite build copia de public/) → HLL_ASSETS_DIR env → fallback dev
_hll_assets_mounted = False
if (FRONTEND_DIST_DIR / "hll-assets").exists():
    app.mount("/hll-assets", StaticFiles(directory=FRONTEND_DIST_DIR / "hll-assets"), name="hll-assets")
    _hll_assets_mounted = True
if not _hll_assets_mounted:
    _hll_env = os.getenv("HLL_ASSETS_DIR", "").strip()
    _hll_dir = Path(_hll_env).expanduser() if _hll_env else BASE_DIR.parent / "hll_rcon_tool" / "assets" / "images"
    if _hll_dir.exists():
        app.mount("/hll-assets", StaticFiles(directory=_hll_dir), name="hll-assets")


def _commands(app_ref: FastAPI) -> HllRconCommands:
    return app_ref.state.commands


def _require_api_key(x_api_key: str | None = Header(default=None)) -> None:
    expected_key = app.state.api_key
    if x_api_key is None or not secrets.compare_digest(x_api_key, expected_key):
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True}


@app.get("/")
def panel() -> FileResponse:
    headers = {"Cache-Control": "no-cache, no-store, must-revalidate"}
    if FRONTEND_DIST_INDEX.exists():
        return FileResponse(FRONTEND_DIST_INDEX, headers=headers)
    if not PANEL_FILE.exists():
        raise HTTPException(status_code=404, detail="Painel não encontrado")
    return FileResponse(PANEL_FILE, headers=headers)


@app.get("/session")
def get_session(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        return _commands(app).get_session()
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.get("/gamestate")
def get_gamestate(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        return _commands(app).get_gamestate()
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.get("/players")
def get_players(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        players = [_normalize_player(p) for p in _commands(app).get_players()]
        return {"count": len(players), "players": players}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/debug/players-raw")
def debug_players_raw(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    """Retorna a resposta bruta do RCON para 'players' e 'session' para diagnóstico."""
    try:
        cmds = _commands(app)
        raw_players = cmds._get_server_information("players")
        raw_session = cmds._get_server_information("session")
        player_list = raw_players.get("players", [])
        team_values = {}
        for p in player_list:
            tv = str(p.get("team"))
            team_values[tv] = team_values.get(tv, 0) + 1
        return {
            "rcon_players_count": len(player_list),
            "session_allied": raw_session.get("alliedPlayerCount"),
            "session_axis": raw_session.get("axisPlayerCount"),
            "session_queue": raw_session.get("queueCount"),
            "raw_player_keys": list(player_list[0].keys()) if player_list else [],
            "raw_players_response_keys": list(raw_players.keys()),
            "team_value_distribution": team_values,
            "sample_players": player_list[:5],
        }
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/dashboard/home")
def dashboard_home(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        started_at = time.perf_counter()
        gamestate = _commands(app).get_gamestate()
        players = [_normalize_player(p) for p in _commands(app).get_players()]
        request_latency_ms = int((time.perf_counter() - started_at) * 1000)

        state = _server_state()
        allied_players = int(_pick_number(gamestate, ["allied_players"], 0))
        axis_players = int(_pick_number(gamestate, ["axis_players"], 0))
        total_players = allied_players + axis_players
        max_slots = int(_to_number(os.getenv("HLL_MAX_PLAYERS", "100"), 100))

        player_history = state["player_history"]
        ping_history = state["ping_history"]
        player_history.append({"stamp": _now_stamp(), "value": total_players})
        ping_history.append({"stamp": _now_stamp(), "value": request_latency_ms})
        del player_history[:-288]
        del ping_history[:-288]
        db.save_snapshot(
            player_count=total_players,
            allied=allied_players,
            axis=axis_players,
            map_id=gamestate.get("map_id"),
        )

        current_map = gamestate.get("map_id")
        if state["last_map"] and current_map and state["last_map"] != current_map:
            msg_match = f"Início de nova rodada em {current_map}"
            msg_event = f"Troca de mapa: {state['last_map']} -> {current_map}"
            _append_feed(state["match_timeline"], msg_match)
            _append_feed(state["event_log"], msg_event)
            db.save_log("match", msg_match)
            db.save_log("event", msg_event)
        if current_map:
            state["last_map"] = current_map

        allied_score = int(_pick_number(gamestate, ["allied_score"], 0))
        axis_score = int(_pick_number(gamestate, ["axis_score"], 0))
        if state["last_allied_score"] is not None and state["last_axis_score"] is not None:
            if allied_score != state["last_allied_score"] or axis_score != state["last_axis_score"]:
                msg_score = f"Pontuação atualizada: Allies {allied_score} x {axis_score} Axis"
                _append_feed(state["match_timeline"], msg_score)
                db.save_log("match", msg_score)
        state["last_allied_score"] = allied_score
        state["last_axis_score"] = axis_score

        cpu_usage = _to_number(os.getenv("SERVER_CPU_USAGE", "0"), 0)
        ram_usage = _to_number(os.getenv("SERVER_RAM_USAGE", "0"), 0)

        return {
            "header": {
                "server_name": gamestate.get("server_name"),
                "online": True,
                "avg_ping": request_latency_ms,
                "tickrate": int(_to_number(os.getenv("SERVER_TICKRATE", "0"), 0)),
                "map": gamestate.get("map_id"),
                "mode": gamestate.get("game_mode"),
                "remaining_match_time": gamestate.get("remaining_match_time"),
            },
            "cards": {
                "online_players": total_players,
                "occupied_slots": f"{total_players}/{max_slots}",
                "queue": int(_pick_number(gamestate, ["queue_count"], 0)),
                "admins_online": _compute_admins_online(players),
                "active_bans_today": int(state["active_bans_today"]),
                "kicks_today": int(state.get("kicks_today", 0)),
                "open_reports": int(state["open_reports"]),
            },
            "match": {
                "map": gamestate.get("map_id"),
                "allies": allied_players,
                "axis": axis_players,
                "allied_score": allied_score,
                "axis_score": axis_score,
                "remaining_time": gamestate.get("remaining_match_time"),
                "timeline": state["match_timeline"][:30],
            },
            "analytics": {
                "players_24h": player_history,
                "ping_stability": ping_history,
                "cpu_ram": {
                    "cpu": cpu_usage,
                    "ram": ram_usage,
                },
            },
            "top_players": _build_top_players(players),
            "moderation": state["moderation_log"][:30],
            "event_log": state["event_log"][:60],
            "map_rotation": {
                "next_maps": [
                    item.strip()
                    for item in os.getenv(
                        "HLL_NEXT_MAPS",
                        "Carentan Warfare,Sainte-Marie-Du-Mont,Utah Beach Offensive",
                    ).split(",")
                    if item.strip()
                ],
                "most_played_map": os.getenv("HLL_MOST_PLAYED_MAP", "n/d"),
                "most_quit_map": os.getenv("HLL_MOST_QUIT_MAP", "n/d"),
            },
            "ai": {
                "suggestion": _build_ai_suggestion(players),
                "toxicity_detection": "monitorando",
                "teamkill_detection": "monitorando",
            },
        }
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.post("/message-all")
def message_all(payload: MessageAllPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).message_all_players(payload.message)
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/message-player")
def message_player(payload: MessagePlayerPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).message_player(payload.player_id, payload.message)
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/punish-player")
def punish_player(payload: PunishPlayerPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).punish_player(payload.player_id, payload.reason)
        msg = f"Punish em {payload.player_id} | motivo: {payload.reason}"
        _append_feed(_server_state()["moderation_log"], msg)
        _append_feed(_server_state()["event_log"], f"Punish aplicado em {payload.player_id}")
        db.save_log("moderation", msg)
        db.save_log("event", f"Punish aplicado em {payload.player_id}")
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/kick-player")
def kick_player(payload: KickPlayerPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).kick_player(payload.player_id, payload.reason)
        msg = f"Kick em {payload.player_id} | motivo: {payload.reason}"
        state = _server_state()
        state["kicks_today"] = int(state.get("kicks_today", 0)) + 1
        _append_feed(state["moderation_log"], msg)
        _append_feed(state["event_log"], f"Kick executado em {payload.player_id}")
        db.save_log("moderation", msg)
        db.save_log("event", f"Kick executado em {payload.player_id}")
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/raw-command")
def raw_command(payload: RawCommandPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        response = _commands(app).raw(payload.name, payload.content, version=payload.version)
        return {
            "request_id": response.request_id,
            "name": response.name,
            "version": response.version,
            "status_code": response.status_code,
            "status_message": response.status_message,
            "content_body": response.content_body,
        }
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.post("/temp-ban-player")
def temp_ban_player(payload: TempBanPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).temp_ban_player(
            player_id=payload.player_id,
            duration_hours=payload.duration_hours,
            reason=payload.reason,
            admin_name=payload.admin_name,
        )
        state = _server_state()
        state["active_bans_today"] = int(state["active_bans_today"]) + 1
        msg = f"Temp Ban em {payload.player_id} ({payload.duration_hours}h)"
        _append_feed(state["moderation_log"], msg)
        _append_feed(state["event_log"], f"Temp Ban aplicado em {payload.player_id}")
        db.save_ban(payload.player_id, "temp", payload.duration_hours, payload.reason, payload.admin_name)
        db.save_log("moderation", msg)
        db.save_log("event", f"Temp Ban aplicado em {payload.player_id}")
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.post("/perma-ban-player")
def perma_ban_player(payload: PermaBanPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).perma_ban_player(
            player_id=payload.player_id,
            reason=payload.reason,
            admin_name=payload.admin_name,
        )
        state = _server_state()
        state["active_bans_today"] = int(state["active_bans_today"]) + 1
        msg = f"Perma Ban em {payload.player_id}"
        _append_feed(state["moderation_log"], msg)
        _append_feed(state["event_log"], f"Perma Ban aplicado em {payload.player_id}")
        db.save_ban(payload.player_id, "perma", reason=payload.reason, admin_name=payload.admin_name)
        db.save_log("moderation", msg)
        db.save_log("event", f"Perma Ban aplicado em {payload.player_id}")
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.post("/remove-temp-ban")
def remove_temp_ban(payload: RemoveBanPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).remove_temp_ban(payload.player_id)
        msg = f"Temp Ban removido de {payload.player_id}"
        _append_feed(_server_state()["moderation_log"], msg)
        _append_feed(_server_state()["event_log"], f"Reversão de Temp Ban em {payload.player_id}")
        db.deactivate_ban(payload.player_id)
        db.save_log("moderation", msg)
        db.save_log("event", f"Reversão de Temp Ban em {payload.player_id}")
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

@app.post("/remove-perma-ban")
def remove_perma_ban(payload: RemoveBanPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    try:
        ok = _commands(app).remove_perma_ban(payload.player_id)
        msg = f"Perma Ban removido de {payload.player_id}"
        _append_feed(_server_state()["moderation_log"], msg)
        _append_feed(_server_state()["event_log"], f"Reversão de Perma Ban em {payload.player_id}")
        db.deactivate_ban(payload.player_id)
        db.save_log("moderation", msg)
        db.save_log("event", f"Reversão de Perma Ban em {payload.player_id}")
        return {"ok": ok}
    except (RconProtocolError, RconCommandFailedError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# ------------------------------------------------------------------
# Analytics endpoint – histórico de jogadores por período
# ------------------------------------------------------------------
@app.get("/analytics/player-history")
def player_history_analytics(
    period: str = Query("7d", regex="^(7d|1m|3m)$"),
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    days_map = {"7d": 7, "1m": 30, "3m": 90}
    days = days_map[period]
    stats = db.aggregate_snapshots(days)
    snapshots = db.get_snapshots_since(days)
    return {
        "period": period,
        "days": days,
        "stats": stats,
        "snapshots": snapshots,
    }


# ------------------------------------------------------------------
# CRCON player records — proxy paginado
# ------------------------------------------------------------------
@app.get("/crcon-players")
async def crcon_players(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    search: str = Query(""),
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    if not crcon_url or not crcon_user or not crcon_pass:
        raise HTTPException(status_code=400, detail="Defina CRCON_API_URL, CRCON_USERNAME e CRCON_PASSWORD no .env")

    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        login_resp = await client.post(
            f"{crcon_url}/api/login",
            json={"username": crcon_user, "password": crcon_pass},
        )
        if login_resp.status_code not in (200, 201):
            raise HTTPException(status_code=502, detail=f"CRCON login falhou: HTTP {login_resp.status_code}")
        cookies = login_resp.cookies

        params: dict[str, Any] = {"page": page, "page_size": page_size}
        if search.strip():
            params["player_name"] = search.strip()

        hist_resp = await client.get(
            f"{crcon_url}/api/get_players_history",
            params=params,
            cookies=cookies,
        )
        if hist_resp.status_code != 200:
            raise HTTPException(status_code=502, detail=f"CRCON error: HTTP {hist_resp.status_code}")

        data = hist_resp.json()
        result = data.get("result", data)
        raw_players = result.get("players", []) if isinstance(result, dict) else []
        total = result.get("total", len(raw_players)) if isinstance(result, dict) else len(raw_players)

        normalized = []
        for p in raw_players:
            names = p.get("names") or []
            name = names[0]["name"] if names else "—"
            penalties = p.get("penalty_count") or {}
            first_ms = p.get("first_seen_timestamp_ms")
            last_ms  = p.get("last_seen_timestamp_ms")
            normalized.append({
                "player_id":   p.get("player_id", ""),
                "name":        name,
                "sessions":    p.get("sessions_count", 0),
                "playtime_s":  p.get("total_playtime_seconds", 0),
                "kicks":       penalties.get("KICK", 0),
                "punishes":    penalties.get("PUNISH", 0),
                "tempbans":    penalties.get("TEMPBAN", 0),
                "permabans":   penalties.get("PERMABAN", 0),
                "watchlist":   bool(p.get("watchlist")),
                "blacklisted": bool(p.get("is_blacklisted")),
                "vip":         bool(p.get("vips")),
                "flags":       p.get("flags") or [],
                "first_seen":  first_ms,
                "last_seen":   last_ms,
            })

        return {"players": normalized, "total": total, "page": page, "page_size": page_size}


# ------------------------------------------------------------------
# CRCON list endpoints — watchlist, VIPs, bans
# ------------------------------------------------------------------
async def _crcon_get(path: str, params: dict | None = None) -> Any:
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        login_resp = await client.post(f"{crcon_url}/api/login", json={"username": crcon_user, "password": crcon_pass})
        cookies = login_resp.cookies
        resp = await client.get(f"{crcon_url}/api/{path}", params=params or {}, cookies=cookies)
        resp.raise_for_status()
        return resp.json().get("result", [])


@app.get("/crcon-list/watchlist")
async def crcon_list_watchlist(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_players_history", {"page": 1, "page_size": 100, "is_watched": "true"})
    players = result.get("players", []) if isinstance(result, dict) else []
    items = []
    for p in players:
        names = p.get("names") or []
        w = p.get("watchlist") or {}
        items.append({
            "player_id": p.get("player_id", ""),
            "name": names[0]["name"] if names else "—",
            "reason": w.get("reason", ""),
            "by": w.get("by", ""),
            "modified": w.get("modified", ""),
            "count": w.get("count", 0),
        })
    return {"items": items}


@app.get("/crcon-list/vips")
async def crcon_list_vips(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_vip_ids")
    items = []
    for v in (result if isinstance(result, list) else []):
        items.append({
            "player_id": v.get("player_id", ""),
            "name": v.get("name", "—"),
            "expiration": v.get("vip_expiration", ""),
        })
    return {"items": items}


@app.get("/crcon-list/temp-bans")
async def crcon_list_temp_bans(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_temp_bans")
    items = []
    for b in (result if isinstance(result, list) else []):
        items.append({
            "player_id": b.get("player_id", ""),
            "name": b.get("name", "—"),
            "reason": b.get("reason", ""),
            "by": b.get("by", ""),
            "ban_time": b.get("ban_time", ""),
        })
    return {"items": items}


@app.get("/crcon-list/perma-bans")
async def crcon_list_perma_bans(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_perma_bans")
    items = []
    for b in (result if isinstance(result, list) else []):
        items.append({
            "player_id": b.get("player_id", ""),
            "name": b.get("name", "—"),
            "reason": b.get("reason", ""),
            "by": b.get("by", ""),
            "ban_time": b.get("ban_time", ""),
        })
    return {"items": items}


# ------------------------------------------------------------------
# Maps endpoints
# ------------------------------------------------------------------
@app.get("/maps/current")
async def maps_current(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_map")
    return {"map": result}

@app.get("/maps/available")
async def maps_available(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_maps")
    maps = result if isinstance(result, list) else []
    return {"maps": sorted(maps, key=lambda m: m.get("pretty_name", ""))}

@app.get("/maps/rotation")
async def maps_rotation(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_map_rotation")
    return result if isinstance(result, dict) else {"maps": result, "current_index": 0, "next_index": 0}

@app.get("/maps/votemap/status")
async def maps_votemap_status(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_votemap_status")
    return {"votes": result if isinstance(result, list) else []}

@app.get("/maps/votemap/config")
async def maps_votemap_config(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_votemap_config")
    return {"config": result}

@app.get("/maps/votemap/whitelist")
async def maps_votemap_whitelist(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_votemap_whitelist")
    wl = result if isinstance(result, list) else []
    return {"whitelist": wl}

@app.get("/maps/objectives")
async def maps_objectives(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    result = await _crcon_get("get_objective_rows")
    rows = result if isinstance(result, list) else []
    return {"rows": rows}


# ------------------------------------------------------------------
# VoteGarantido endpoints
# ------------------------------------------------------------------
class VGConfigPayload(BaseModel):
    enabled: bool
    maps: list[str] = []


@app.get("/vg/status")
async def vg_status(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    return {
        "enabled":      _vg["enabled"],
        "maps":         _vg["maps"],
        "current_pick": _vg["current_pick"],
        "phase":        _vg["phase"],
        "log":          _vg["log"],
    }


@app.post("/vg/config")
async def vg_config(payload: VGConfigPayload, _: None = Depends(_require_api_key)) -> dict[str, Any]:
    if payload.enabled and payload.maps:
        _vg["enabled"] = True
        _vg["maps"]    = payload.maps
        _vg["phase"]   = "idle"   # reinicia ciclo
        _vg_log(f"Automático ATIVADO com {len(payload.maps)} mapa(s).")
    else:
        # Desativar: restaura whitelist se aplicada
        if _vg["phase"] in ("applied",) and _vg["saved_wl"]:
            try:
                await _crcon_post("set_votemap_whitelist", {"map_names": _vg["saved_wl"]})
                _vg_log("Whitelist restaurada ao desativar.")
            except Exception:  # noqa: BLE001
                pass
        _vg["enabled"]      = False
        _vg["phase"]        = "idle"
        _vg["current_pick"] = None
        _vg_log("Automático DESATIVADO.")
    return {"ok": True, "state": _vg["phase"], "enabled": _vg["enabled"]}


# ------------------------------------------------------------------
# CRCON API discovery
# ------------------------------------------------------------------
@app.get("/crcon-endpoints")
async def crcon_endpoints(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    async with httpx.AsyncClient(timeout=20, follow_redirects=True) as client:
        login_resp = await client.post(f"{crcon_url}/api/login", json={"username": crcon_user, "password": crcon_pass})
        cookies = login_resp.cookies
        resp = await client.get(f"{crcon_url}/api/", cookies=cookies)
        try:
            return {"status": resp.status_code, "result": resp.json()}
        except Exception:
            return {"status": resp.status_code, "raw": resp.text[:2000]}


# ------------------------------------------------------------------
# CRCON action proxy — punições, VIP, watchlist, etc.
# ------------------------------------------------------------------
_CRCON_ALLOWED_ACTIONS: set[str] = {
    "watch_player", "unwatch_player",
    "add_vip", "remove_vip",
    "temp_ban", "perma_ban", "unban",
    "flag_player", "unflag_player",
    "post_player_comment", "add_admin",
    # maps
    "set_map",
    "add_map_to_rotation", "remove_map_from_rotation", "set_map_rotation",
    "set_votemap_config", "reset_votemap_state", "set_votemap_whitelist",
    # objectives
    "set_game_layout",
    # general server settings
    "get_server_settings",
    "get_votekick_autotoggle_config",
    "set_team_switch_cooldown",
    "set_autobalance_enabled",
    "set_autobalance_threshold",
    "set_max_ping_autokick",
    "set_queue_length",
    "set_vip_slots_num",
    "set_idle_autokick_time",
    "set_votekick_enabled",
    "set_votekick_thresholds",
    "set_votekick_autotoggle_config",
}

class CrconActionPayload(BaseModel):
    endpoint: str
    payload: dict[str, Any] = Field(default_factory=dict)

@app.post("/crcon-action")
async def crcon_action(
    body: CrconActionPayload,
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    if body.endpoint not in _CRCON_ALLOWED_ACTIONS:
        raise HTTPException(status_code=400, detail=f"Ação não permitida: {body.endpoint}")
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    if not crcon_url or not crcon_user or not crcon_pass:
        raise HTTPException(status_code=400, detail="CRCON não configurado no .env")
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        login_resp = await client.post(
            f"{crcon_url}/api/login",
            json={"username": crcon_user, "password": crcon_pass},
        )
        if login_resp.status_code not in (200, 201):
            raise HTTPException(status_code=502, detail="CRCON login falhou")
        cookies = login_resp.cookies
        resp = await client.post(
            f"{crcon_url}/api/{body.endpoint}",
            json=body.payload,
            cookies=cookies,
        )
        try:
            result = resp.json()
        except Exception:
            result = {}
        return {"ok": resp.status_code in (200, 201), "status": resp.status_code, "result": result}


# ------------------------------------------------------------------
# Match history — importar do CRCON e consultar
# ------------------------------------------------------------------
def _parse_crcon_dt(s: Any) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception:
        return None


@app.post("/import/match-history")
async def import_match_history(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    if not crcon_url or not crcon_user or not crcon_pass:
        raise HTTPException(
            status_code=400,
            detail="Defina CRCON_API_URL, CRCON_USERNAME e CRCON_PASSWORD no .env",
        )

    def _extract_list(obj: Any) -> list | None:
        if isinstance(obj, list):
            return obj
        if isinstance(obj, dict):
            for key in ("maps", "result", "data", "scoreboard_maps"):
                val = obj.get(key)
                if isinstance(val, list):
                    return val
                if isinstance(val, dict):
                    inner = _extract_list(val)
                    if inner is not None:
                        return inner
        return None

    async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
        # 1. Login
        login_resp = await client.post(
            f"{crcon_url}/api/login",
            json={"username": crcon_user, "password": crcon_pass},
        )
        if login_resp.status_code not in (200, 201):
            raise HTTPException(
                status_code=502,
                detail=f"CRCON login falhou: HTTP {login_resp.status_code}",
            )
        cookies = login_resp.cookies

        # 2. Buscar todas as páginas de partidas
        records: list[Any] = []
        page = 1
        total_reported = None

        while True:
            maps_resp = await client.get(
                f"{crcon_url}/api/get_scoreboard_maps",
                params={"limit": 100, "page": page},
                cookies=cookies,
            )
            if maps_resp.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"get_scoreboard_maps falhou: HTTP {maps_resp.status_code} (página {page})",
                )

            raw = maps_resp.json()
            # Extrai metadados de paginação do result
            result_obj = raw.get("result") if isinstance(raw, dict) else None
            if isinstance(result_obj, dict):
                if total_reported is None:
                    total_reported = result_obj.get("total")
                page_maps = result_obj.get("maps") or []
            else:
                page_maps = _extract_list(raw) or []

            if not page_maps:
                break

            records.extend(page_maps)

            # Para se já coletamos o total informado pelo CRCON
            if total_reported is not None and len(records) >= total_reported:
                break
            # Para se a página retornou menos de 100 (última página)
            if len(page_maps) < 100:
                break

            page += 1

        # 3. Salvar partidas e coletar IDs novos para buscar stats
        imported = skipped = 0
        new_crcon_ids: list[int] = []

        for rec in records:
            crcon_id = rec.get("id")

            # map_name pode vir direto (Maps.to_dict) ou aninhado (formato antigo)
            map_name_raw = rec.get("map_name") or ""
            map_data     = rec.get("map") or {}
            inner_map    = map_data.get("map") or {}
            map_id       = inner_map.get("id") or map_data.get("id") or rec.get("map_id") or map_name_raw
            map_name     = inner_map.get("pretty_name") or map_data.get("pretty_name") or map_name_raw or map_id

            result       = rec.get("result") or {}
            allied_score = result.get("allied")
            axis_score   = result.get("axis")

            embedded_stats = rec.get("player_stats") or []
            player_count   = len(embedded_stats) if embedded_stats else rec.get("player_count")

            ok = db.save_match(
                crcon_id=crcon_id,
                map_id=map_id,
                map_name=map_name,
                start=_parse_crcon_dt(rec.get("start")),
                end=_parse_crcon_dt(rec.get("end")),
                allied_score=allied_score,
                axis_score=axis_score,
                player_count=player_count,
            )
            if ok:
                imported += 1
                if crcon_id is not None:
                    new_crcon_ids.append(crcon_id)
            else:
                skipped += 1

        # 4. Buscar stats: novas partidas + existentes sem stats
        ids_without_stats = db.get_matches_without_stats()
        all_need_stats = list(dict.fromkeys(new_crcon_ids + ids_without_stats))  # unique, order preservada

        stats_imported = 0
        BATCH = 20
        for i in range(0, len(all_need_stats), BATCH):
            batch = all_need_stats[i : i + BATCH]
            tasks = [
                client.get(
                    f"{crcon_url}/api/get_map_scoreboard",
                    params={"map_id": cid},
                    cookies=cookies,
                )
                for cid in batch
            ]
            responses = await asyncio.gather(*tasks, return_exceptions=True)
            for cid, resp in zip(batch, responses):
                if isinstance(resp, Exception):
                    continue
                if resp.status_code == 200:
                    detail = resp.json().get("result") or {}
                    detail_stats = detail.get("player_stats") or []
                    if detail_stats:
                        db.save_player_stats(cid, detail_stats)
                        stats_imported += len(detail_stats)

    return {
        "imported": imported,
        "skipped": skipped,
        "total": imported + skipped,
        "crcon_total": total_reported,
        "pages_fetched": page,
        "stats_updated": len(all_need_stats),
        "stats_imported": stats_imported,
    }


@app.get("/analytics/match-history")
def get_match_history(
    limit: int = Query(1000, ge=1, le=2000),
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    return {"matches": db.get_matches(limit)}


@app.get("/analytics/match-detail/{crcon_id}")
def get_match_detail(
    crcon_id: int,
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    players = db.get_match_player_stats(crcon_id)
    return {"crcon_id": crcon_id, "players": players}


@app.get("/analytics/match-avg")
def get_match_avg(
    period: str = Query("7d", regex="^(7d|1m|3m)$"),
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    days_map = {"7d": 7, "1m": 30, "3m": 90}
    stats = db.get_match_player_averages(days_map[period])
    return {"period": period, "stats": stats}


@app.get("/analytics/player-stats")
def get_player_stats(
    limit: int = Query(500, ge=1, le=2000),
    _: None = Depends(_require_api_key),
) -> dict[str, Any]:
    return {"players": db.get_player_leaderboard(limit)}


@app.get("/analytics/peak-hours")
def get_peak_hours(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    return {"hours": db.get_peak_hours()}


@app.get("/server-status")
async def get_server_status(_: None = Depends(_require_api_key)) -> dict[str, Any]:
    """Busca uso de CPU/RAM/Disco do servidor via CRCON /api/get_system_usage."""
    crcon_url  = os.getenv("CRCON_API_URL", "").rstrip("/")
    crcon_user = os.getenv("CRCON_USERNAME", "")
    crcon_pass = os.getenv("CRCON_PASSWORD", "")
    if not crcon_url or not crcon_user or not crcon_pass:
        raise HTTPException(status_code=400, detail="Defina CRCON_API_URL, CRCON_USERNAME e CRCON_PASSWORD no .env")

    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
            login_resp = await client.post(
                f"{crcon_url}/api/login",
                json={"username": crcon_user, "password": crcon_pass},
            )
            if login_resp.status_code not in (200, 201):
                raise HTTPException(status_code=502, detail=f"CRCON login falhou: HTTP {login_resp.status_code}")
            cookies = login_resp.cookies

            status_resp = await client.get(f"{crcon_url}/api/get_system_usage", cookies=cookies)
            if status_resp.status_code != 200:
                raise HTTPException(status_code=502, detail=f"CRCON get_system_usage falhou: HTTP {status_resp.status_code}")

            data = status_resp.json()
            result = data.get("result") or data
            cpu  = result.get("cpu_usage")  or result.get("cpu",  {})
            ram  = result.get("ram_usage")  or result.get("ram",  {})
            disk = result.get("disk_usage") or result.get("disk", {})
            return {
                "online": True,
                "cpu":  {"percent": round(cpu.get("percent", 0), 1),  "cores": cpu.get("cores", "?")},
                "ram":  {"percent": round(ram.get("percent", 0), 1),  "used": round(ram.get("used", 0), 1),  "total": round(ram.get("total", 0), 1)},
                "disk": {"percent": round(disk.get("percent", 0), 1), "used": round(disk.get("used", 0), 1), "total": round(disk.get("total", 0), 1)},
            }
    except httpx.RequestError as exc:
        return {"online": False, "cpu": {}, "ram": {}, "disk": {}, "error": str(exc)}