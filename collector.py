"""
Loop contínuo de coleta — equivalente ao loop.py + recorder.py do CRCON.

Responsabilidades:
  - Polls players a cada PLAYER_POLL_INTERVAL segundos
  - Detecta CONNECT / DISCONNECT comparando snapshots
  - Polls admin logs a cada LOG_POLL_INTERVAL segundos
  - Parseia linhas de log (KILL, TEAM KILL, CHAT, CONNECTED, DISCONNECTED...)
  - Persiste tudo no banco via database.py
  - Atualiza o server_state em memória para o dashboard
"""

from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Any

import database as db
from commands import HllRconCommands
from client import RconCommandFailedError, RconProtocolError

logger = logging.getLogger("collector")

PLAYER_POLL_INTERVAL = 15   # segundos entre polls de jogadores
LOG_POLL_INTERVAL    = 20   # segundos entre polls de logs
LOG_LOOKBACK_MIN     = 2    # quantos minutos de log buscar por poll

# ------------------------------------------------------------------
# Regex de parse (mesma lógica do rcon.py do CRCON)
# ------------------------------------------------------------------
_RE_KILL = re.compile(
    r"^(KILL|TEAM KILL): (.+)\((\w+)/([^\)]+)\) -> (.+)\((\w+)/([^\)]+)\) with (.+)$"
)
_RE_CONNECT = re.compile(r"^(CONNECTED|DISCONNECTED) (.+)\(([^\)]+)\)$")
_RE_CHAT = re.compile(
    r"^(CHAT\[(?:Team|Unit)\]\[(?:Allies|Axis)\])\[(.+)\((\w+)/([^\)]+)\)\]: (.*)$"
)
_RE_ENTRY = re.compile(r"^\[(\d+) ms \((\d+)\)\] (.+)$")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


_RE_KILL      = re.compile(r"^(KILL|TEAM KILL): (.+)\((\w+)/([^\)]+)\) -> (.+)\((\w+)/([^\)]+)\) with (.+)$")
_RE_CONNECT   = re.compile(r"^(CONNECTED|DISCONNECTED) (.+)\(([^\)]+)\)$")
_RE_CHAT      = re.compile(r"^(CHAT\[(?:Team|Unit)\]\[(?:Allies|Axis)\])\[(.+)\((\w+)/([^\)]+)\)\]: (.*)$")
_RE_TEAMSWITCH= re.compile(r"^TEAMSWITCH (.+) \((.+)\)$", re.IGNORECASE)
_RE_KICK_BAN  = re.compile(r"^(KICK|BAN): \[(.+)\] (.*)\[(.*)\]", re.DOTALL)
_RE_VOTE_STARTED  = re.compile(r"VOTESYS: Player \[(.+)\] Started a vote.*against \[(.+)\]")
_RE_VOTE_PASSED   = re.compile(r"VOTESYS: Vote Kick \{(.+)\} successfully passed")
_RE_VOTE_COMPLETED= re.compile(r"VOTESYS: Vote \[\d+\] completed")
_RE_VOTE_EXPIRED  = re.compile(r"VOTESYS: Vote \[\d+\] expired")
_RE_VOTE_VOTED    = re.compile(r"VOTESYS: Player \[(.+)\] voted")
_RE_CAMERA    = re.compile(r"^Player \[(.+) \(([^\)]+)\)\] (.+)$", re.IGNORECASE)
_RE_MESSAGE   = re.compile(r"^MESSAGE: player \[(.+)\], steamid \[([^\]]+)\], message: (.+)$", re.IGNORECASE | re.DOTALL)


def _parse_entry(entry: dict[str, Any]) -> dict[str, Any] | None:
    """Converte uma entrada raw do GetAdminLog em estrutura interna."""
    raw_msg = entry.get("message", "")
    ts_raw  = entry.get("timestamp", 0)

    try:
        event_time = datetime.utcfromtimestamp(int(ts_raw))
    except Exception:
        event_time = _utcnow()

    action = player1 = id1 = player2 = id2 = weapon = message = None

    if raw_msg.startswith("KILL") or raw_msg.startswith("TEAM KILL"):
        m = _RE_KILL.match(raw_msg)
        if m:
            action  = m.group(1)
            player1 = m.group(2)
            id1     = m.group(4)
            player2 = m.group(5)
            id2     = m.group(7)
            weapon  = m.group(8)

    elif raw_msg.startswith("CONNECTED") or raw_msg.startswith("DISCONNECTED"):
        m = _RE_CONNECT.match(raw_msg)
        if m:
            action  = m.group(1)
            player1 = m.group(2)
            id1     = m.group(3)

    elif raw_msg.startswith("CHAT"):
        m = _RE_CHAT.match(raw_msg)
        if m:
            side    = m.group(3)
            scope   = m.group(1).split("[")[1].rstrip("]")
            action  = f"CHAT[{side}][{scope}]"
            player1 = m.group(2)
            id1     = m.group(4)
            message = m.group(5)

    elif raw_msg.upper().startswith("TEAMSWITCH"):
        action = "TEAMSWITCH"
        m = _RE_TEAMSWITCH.match(raw_msg)
        if m:
            player1 = m.group(1)
            message = m.group(2)

    elif raw_msg.startswith("KICK") or raw_msg.startswith("BAN"):
        m = _RE_KICK_BAN.match(raw_msg)
        type_ = "MISC"
        if m:
            player1 = m.group(2)
            reason  = m.group(4).strip()
            if "PERMANENTLY" in reason:    type_ = "BANNED"
            elif "YOU" in reason:          type_ = "IDLE"
            elif "Anti-Cheat" in reason:   type_ = "ANTI-CHEAT"
            elif "KICKED" in reason:       type_ = "KICKED"
            elif "BANNED" in reason:       type_ = "BANNED"
            if "FOR TEAM KILLING" in raw_msg:
                action = f"TK AUTO {type_}"
            else:
                action = f"ADMIN {type_}".strip()

    elif raw_msg.startswith("VOTESYS") or "VOTESYS" in raw_msg:
        action = "VOTE"
        if _RE_VOTE_STARTED.search(raw_msg):
            action = "VOTE STARTED"
            m = _RE_VOTE_STARTED.search(raw_msg)
            if m: player1, player2 = m.group(1), m.group(2)
        elif _RE_VOTE_PASSED.search(raw_msg):
            action = "VOTE PASSED"
        elif _RE_VOTE_COMPLETED.search(raw_msg):
            action = "VOTE COMPLETED"
        elif _RE_VOTE_EXPIRED.search(raw_msg):
            action = "VOTE EXPIRED"
        elif _RE_VOTE_VOTED.search(raw_msg):
            m = _RE_VOTE_VOTED.search(raw_msg)
            if m: player1 = m.group(1)
        message = raw_msg

    elif raw_msg.upper().startswith("PLAYER"):
        action = "CAMERA"
        m = _RE_CAMERA.match(raw_msg[7:].strip())
        if m:
            player1 = m.group(1)
            id1     = m.group(2)
            message = m.group(3)

    elif raw_msg.upper().startswith("MATCH START"):
        action  = "MATCH START"
        message = raw_msg.replace("MATCH START ", "", 1)

    elif raw_msg.upper().startswith("MATCH ENDED"):
        action  = "MATCH ENDED"
        message = raw_msg.replace("MATCH ENDED ", "", 1)

    elif raw_msg.upper().startswith("MESSAGE"):
        action = "MESSAGE"
        m = _RE_MESSAGE.match(raw_msg)
        if m:
            player1 = m.group(1)
            id1     = m.group(2)
            message = m.group(3)

    if not action:
        action  = "LOG"
        message = raw_msg

    return {
        "event_time": event_time,
        "action": action,
        "player1": player1,
        "id1": id1,
        "player2": player2,
        "id2": id2,
        "weapon": weapon,
        "message": message,
        "raw": raw_msg,
    }


# ------------------------------------------------------------------
# Player tracking
# ------------------------------------------------------------------
def _extract_player_map(players: list[dict[str, Any]]) -> dict[str, str]:
    """Retorna {player_id: player_name} da lista de jogadores."""
    out: dict[str, str] = {}
    for p in players:
        pid  = p.get("iD") or p.get("id") or p.get("player_id") or ""
        name = p.get("name") or ""
        if pid:
            out[str(pid)] = str(name)
    return out


def _detect_changes(
    prev: dict[str, str],
    curr: dict[str, str],
) -> tuple[dict[str, str], dict[str, str]]:
    """Retorna (joined, left) como dicts {player_id: name}."""
    joined = {pid: name for pid, name in curr.items() if pid not in prev}
    left   = {pid: name for pid, name in prev.items() if pid not in curr}
    return joined, left


# ------------------------------------------------------------------
# Loops assíncronos
# ------------------------------------------------------------------
async def player_loop(
    commands: HllRconCommands,
    server_state: dict[str, Any],
    server_number: int = 1,
) -> None:
    """Detecta joins/disconnects e salva snapshots de player count."""
    prev_players: dict[str, str] = {}
    logger.info("[collector] player_loop iniciado")

    while True:
        try:
            players = commands.get_players()
            curr_players = _extract_player_map(players)

            joined, left = _detect_changes(prev_players, curr_players)

            for pid, name in joined.items():
                db.open_session(pid, name, server_number)
                msg = f"CONNECTED {name}"
                server_state["event_log"].insert(0, {"stamp": _utcnow().strftime("%H:%M:%S"), "text": msg})
                del server_state["event_log"][100:]
                logger.debug(f"[collector] + {name} ({pid})")

            for pid, name in left.items():
                db.close_session(pid)
                msg = f"DISCONNECTED {name}"
                server_state["event_log"].insert(0, {"stamp": _utcnow().strftime("%H:%M:%S"), "text": msg})
                del server_state["event_log"][100:]
                logger.debug(f"[collector] - {name} ({pid})")

            # Snapshot de player count
            total = len(curr_players)
            stamp = _utcnow().strftime("%H:%M")
            server_state["player_history"].append({"stamp": stamp, "value": total})
            del server_state["player_history"][:-288]

            prev_players = curr_players

        except (RconProtocolError, RconCommandFailedError) as exc:
            logger.warning(f"[collector] player_loop RCON error: {exc}")
        except Exception as exc:
            logger.exception(f"[collector] player_loop unexpected: {exc}")

        await asyncio.sleep(PLAYER_POLL_INTERVAL)


async def log_loop(
    commands: HllRconCommands,
    server_state: dict[str, Any],
) -> None:
    """Coleta logs do servidor, parseia e persiste."""
    seen_raws: set[str] = set()
    logger.info("[collector] log_loop iniciado")

    while True:
        try:
            entries = commands.get_admin_logs(since_minutes=LOG_LOOKBACK_MIN)

            for entry in entries:
                parsed = _parse_entry(entry)
                if not parsed:
                    continue

                raw = parsed["raw"]
                if raw in seen_raws:
                    continue
                seen_raws.add(raw)
                if len(seen_raws) > 5000:
                    seen_raws.clear()

                # Persiste no banco (ignora duplicatas via unique constraint)
                db.save_log_line(
                    event_time  = parsed["event_time"],
                    action      = parsed["action"],
                    raw         = raw,
                    player_name1= parsed["player1"],
                    player_id1  = parsed["id1"],
                    player_name2= parsed["player2"],
                    player_id2  = parsed["id2"],
                    weapon      = parsed["weapon"],
                    message     = parsed["message"],
                )

                # Atualiza feed em memória para o dashboard
                action = parsed["action"]
                if action in ("KILL", "TEAM KILL") or action.startswith("CHAT"):
                    feed_text = raw
                    server_state["event_log"].insert(0, {
                        "stamp": parsed["event_time"].strftime("%H:%M:%S"),
                        "text": feed_text,
                    })
                    del server_state["event_log"][100:]

        except (RconProtocolError, RconCommandFailedError) as exc:
            logger.warning(f"[collector] log_loop RCON error: {exc}")
        except Exception as exc:
            logger.exception(f"[collector] log_loop unexpected: {exc}")

        await asyncio.sleep(LOG_POLL_INTERVAL)


async def start_collector(
    commands: HllRconCommands,
    server_state: dict[str, Any],
    server_number: int = 1,
) -> None:
    """Inicia os dois loops como tasks asyncio."""
    asyncio.create_task(
        player_loop(commands, server_state, server_number),
        name="player_loop",
    )
    asyncio.create_task(
        log_loop(commands, server_state),
        name="log_loop",
    )
    logger.info("[collector] Tasks iniciadas: player_loop + log_loop")
