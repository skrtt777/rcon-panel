"""
Camada de persistência.

Usa o mesmo HLL_DB_URL que o CRCON usa (PostgreSQL).
Se HLL_DB_URL não estiver definido, cai para SQLite local (dev).

Lê da tabela server_counts do CRCON para histórico real de jogadores.
Escreve nas próprias tabelas (ban_records, log_entries) que coexistem no mesmo banco.
"""

from __future__ import annotations

import os
import re
import socket
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from sqlalchemy import Boolean, Column, DateTime, Integer, String, Text, create_engine, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# ------------------------------------------------------------------
# Engine — mesma lógica do CRCON: usa HLL_DB_URL se disponível
# ------------------------------------------------------------------
def _pg_tcp_ok(db_url: str, timeout: float = 4.0) -> bool:
    """Testa conectividade TCP com o PostgreSQL antes do SQLAlchemy, evitando hang."""
    m = re.search(r"@([^:@/]+):(\d+)/", db_url)
    if not m:
        return False
    host, port = m.group(1), int(m.group(2))
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
        sock.close()
        return True
    except OSError:
        return False


def _build_engine():
    """Tenta PostgreSQL primeiro; se falhar, cai para SQLite local."""
    db_url = os.getenv("HLL_DB_URL", "")
    if db_url:
        if not _pg_tcp_ok(db_url, timeout=4.0):
            print(f"[DB] PostgreSQL TCP inalcançável — usando SQLite local")
        else:
            if "connect_timeout" not in db_url:
                sep = "&" if "?" in db_url else "?"
                db_url_timed = f"{db_url}{sep}connect_timeout=5"
            else:
                db_url_timed = db_url
            try:
                from sqlalchemy import text as _text
                eng = create_engine(db_url_timed, echo=False, future=True, pool_pre_ping=False)
                with eng.connect() as conn:
                    conn.execute(_text("SELECT 1"))
                print(f"[DB] PostgreSQL -> {db_url.split('@')[-1]}")
                return eng, True
            except Exception as exc:
                print(f"[DB] PostgreSQL indisponivel ({exc}) — usando SQLite local")

    sqlite_path = os.getenv("DB_PATH", str(BASE_DIR / "rcon_data.db"))
    print(f"[DB] SQLite -> {sqlite_path}")
    return create_engine(
        f"sqlite:///{sqlite_path}",
        echo=False,
        future=True,
        connect_args={"check_same_thread": False, "timeout": 15},
    ), False

engine, _USING_PG = _build_engine()

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

_SERVER_NUMBER = int(os.getenv("HLL_SERVER_NUMBER", "1"))


# ------------------------------------------------------------------
# Modelos — nossas próprias tabelas (coexistem com as do CRCON)
# ------------------------------------------------------------------
class Base(DeclarativeBase):
    pass


class PlayerSnapshot(Base):
    """Snapshot de jogadores online — nossa própria tabela (equivale ao server_counts do CRCON)."""
    __tablename__ = "2rb_player_snapshots"

    id           = Column(Integer, primary_key=True, autoincrement=True)
    ts           = Column(DateTime, nullable=False, index=True)
    player_count = Column(Integer, nullable=False)
    allied       = Column(Integer, nullable=True)
    axis         = Column(Integer, nullable=True)
    map_id       = Column(String(120), nullable=True)


class PlayerSession(Base):
    """Sessão de um jogador no servidor (entrada + saída)."""
    __tablename__ = "2rb_player_sessions"

    id          = Column(Integer, primary_key=True, autoincrement=True)
    player_id   = Column(String(80), nullable=False, index=True)
    player_name = Column(String(120), nullable=True)
    start       = Column(DateTime, nullable=False, index=True)
    end         = Column(DateTime, nullable=True)
    server_number = Column(Integer, nullable=False, default=1)


class GameLogLine(Base):
    """Linha de log de evento do jogo (kill, chat, connect, TK...)."""
    __tablename__ = "2rb_log_lines"

    id           = Column(Integer, primary_key=True, autoincrement=True)
    event_time   = Column(DateTime, nullable=False, index=True)
    action       = Column(String(40), nullable=False, index=True)
    player_name1 = Column(String(120), nullable=True)
    player_id1   = Column(String(80), nullable=True, index=True)
    player_name2 = Column(String(120), nullable=True)
    player_id2   = Column(String(80), nullable=True)
    weapon       = Column(String(80), nullable=True)
    message      = Column(Text, nullable=True)
    raw          = Column(Text, nullable=False, unique=True)


class BanRecord(Base):
    __tablename__ = "2rb_ban_records"

    id          = Column(Integer, primary_key=True, autoincrement=True)
    ts          = Column(DateTime, nullable=False, index=True)
    player_id   = Column(String(80), nullable=False, index=True)
    ban_type    = Column(String(10), nullable=False)   # "temp" | "perma"
    duration_hours = Column(Integer, nullable=True)
    reason      = Column(Text, nullable=True)
    admin_name  = Column(String(80), nullable=True)
    active      = Column(Boolean, nullable=False, default=True)


class LogEntry(Base):
    __tablename__ = "2rb_log_entries"

    id       = Column(Integer, primary_key=True, autoincrement=True)
    ts       = Column(DateTime, nullable=False, index=True)
    category = Column(String(20), nullable=False, index=True)  # moderation|event|match
    text     = Column(Text, nullable=False)


class MatchRecord(Base):
    """Partida importada do CRCON via get_scoreboard_maps."""
    __tablename__ = "2rb_match_records"

    id           = Column(Integer, primary_key=True, autoincrement=True)
    crcon_id     = Column(Integer, nullable=True, unique=True, index=True)
    map_id       = Column(String(120), nullable=True)
    map_name     = Column(String(180), nullable=True)
    start        = Column(DateTime, nullable=True, index=True)
    end          = Column(DateTime, nullable=True)
    allied_score = Column(Integer, nullable=True)
    axis_score   = Column(Integer, nullable=True)
    player_count = Column(Integer, nullable=True)


class MatchPlayerStat(Base):
    """Stats de um jogador em uma partida específica."""
    __tablename__ = "2rb_match_player_stats"

    id             = Column(Integer, primary_key=True, autoincrement=True)
    crcon_match_id = Column(Integer, nullable=False, index=True)
    player_id      = Column(String(80), nullable=True, index=True)
    player_name    = Column(String(120), nullable=True)
    team           = Column(String(20), nullable=True)
    kills          = Column(Integer, nullable=True, default=0)
    deaths         = Column(Integer, nullable=True, default=0)
    teamkills      = Column(Integer, nullable=True, default=0)
    kd             = Column(Integer, nullable=True, default=0)
    combat         = Column(Integer, nullable=True, default=0)
    offense        = Column(Integer, nullable=True, default=0)
    defense        = Column(Integer, nullable=True, default=0)
    support        = Column(Integer, nullable=True, default=0)
    level          = Column(Integer, nullable=True, default=0)
    time_seconds   = Column(Integer, nullable=True, default=0)
    weapons_json   = Column(Text, nullable=True)


# ------------------------------------------------------------------
# Init
# ------------------------------------------------------------------
def init_db() -> None:
    """Cria nossas tabelas se não existirem (não toca nas tabelas do CRCON)."""
    Base.metadata.create_all(engine)


# ------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------
def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _cutoff(days: int) -> datetime:
    return _utcnow() - timedelta(days=days)


# ------------------------------------------------------------------
# Histórico de jogadores — lê da tabela server_counts do CRCON
# ------------------------------------------------------------------
def aggregate_snapshots(days: int) -> dict[str, float | int]:
    """
    Lê server_counts do CRCON e retorna avg/peak/low/samples.
    Funciona com PostgreSQL (dados reais) e SQLite (sem dados históricos).
    """
    cutoff = _cutoff(days)

    if _USING_PG:
        sql = text("""
            SELECT count
            FROM server_counts
            WHERE server_number = :srv
              AND datapoint_time >= :cutoff
        """)
    else:
        # SQLite não tem server_counts — retorna vazio
        return {"avg": 0, "peak": 0, "low": 0, "samples": 0}

    with SessionLocal() as db:
        rows = db.execute(sql, {"srv": _SERVER_NUMBER, "cutoff": cutoff}).fetchall()

    counts = [r[0] for r in rows if r[0] is not None]
    if not counts:
        return {"avg": 0, "peak": 0, "low": 0, "samples": 0}

    return {
        "avg": round(sum(counts) / len(counts), 1),
        "peak": max(counts),
        "low": min(counts),
        "samples": len(counts),
    }


def get_snapshots_since(days: int) -> list[dict[str, Any]]:
    """Retorna pontos da série temporal para o gráfico."""
    cutoff = _cutoff(days)

    if not _USING_PG:
        return []

    sql = text("""
        SELECT datapoint_time, count, vip_count
        FROM server_counts
        WHERE server_number = :srv
          AND datapoint_time >= :cutoff
        ORDER BY datapoint_time
    """)

    with SessionLocal() as db:
        rows = db.execute(sql, {"srv": _SERVER_NUMBER, "cutoff": cutoff}).fetchall()

    return [
        {
            "ts": row[0].isoformat() if row[0] else None,
            "player_count": row[1],
            "vip_count": row[2],
        }
        for row in rows
    ]


def get_recent_snapshots(limit: int = 288) -> list[dict[str, Any]]:
    """Últimos pontos para pré-popular o gráfico de sessão atual."""
    if not _USING_PG:
        return []

    sql = text("""
        SELECT datapoint_time, count
        FROM server_counts
        WHERE server_number = :srv
        ORDER BY datapoint_time DESC
        LIMIT :lim
    """)

    with SessionLocal() as db:
        rows = db.execute(sql, {"srv": _SERVER_NUMBER, "lim": limit}).fetchall()

    rows = list(reversed(rows))
    return [
        {
            "stamp": row[0].strftime("%H:%M") if row[0] else "--:--",
            "value": row[1],
        }
        for row in rows
    ]


# ------------------------------------------------------------------
# Player snapshots
# ------------------------------------------------------------------
def save_snapshot(
    player_count: int,
    allied: int | None = None,
    axis: int | None = None,
    map_id: str | None = None,
) -> None:
    with SessionLocal() as db:
        db.add(PlayerSnapshot(
            ts=_utcnow(),
            player_count=player_count,
            allied=allied,
            axis=axis,
            map_id=map_id,
        ))
        db.commit()


def get_recent_snapshots(limit: int = 288) -> list[dict[str, Any]]:
    """Últimos snapshots para pré-popular o gráfico de sessão. Prioriza server_counts do CRCON."""
    if _USING_PG:
        sql = text("""
            SELECT datapoint_time, count
            FROM server_counts
            WHERE server_number = :srv
            ORDER BY datapoint_time DESC
            LIMIT :lim
        """)
        with SessionLocal() as db:
            rows = db.execute(sql, {"srv": _SERVER_NUMBER, "lim": limit}).fetchall()
        rows = list(reversed(rows))
        return [{"stamp": r[0].strftime("%H:%M") if r[0] else "--:--", "value": r[1]} for r in rows]

    with SessionLocal() as db:
        rows = (
            db.query(PlayerSnapshot)
            .order_by(PlayerSnapshot.ts.desc())
            .limit(limit)
            .all()
        )
    rows = list(reversed(rows))
    return [{"stamp": r.ts.strftime("%H:%M"), "value": r.player_count} for r in rows]


def get_snapshots_since(days: int) -> list[dict[str, Any]]:
    cutoff = _cutoff(days)
    if _USING_PG:
        sql = text("""
            SELECT datapoint_time, count, vip_count
            FROM server_counts
            WHERE server_number = :srv AND datapoint_time >= :cutoff
            ORDER BY datapoint_time
        """)
        with SessionLocal() as db:
            rows = db.execute(sql, {"srv": _SERVER_NUMBER, "cutoff": cutoff}).fetchall()
        return [{"ts": r[0].isoformat(), "player_count": r[1], "vip_count": r[2]} for r in rows]

    with SessionLocal() as db:
        rows = (
            db.query(PlayerSnapshot)
            .filter(PlayerSnapshot.ts >= cutoff)
            .order_by(PlayerSnapshot.ts)
            .all()
        )
    return [{"ts": r.ts.isoformat(), "player_count": r.player_count} for r in rows]


def aggregate_snapshots(days: int) -> dict[str, float | int]:
    cutoff = _cutoff(days)
    if _USING_PG:
        sql = text("""
            SELECT count FROM server_counts
            WHERE server_number = :srv AND datapoint_time >= :cutoff
        """)
        with SessionLocal() as db:
            rows = db.execute(sql, {"srv": _SERVER_NUMBER, "cutoff": cutoff}).fetchall()
        counts = [r[0] for r in rows if r[0] is not None]
    else:
        with SessionLocal() as db:
            rows = db.query(PlayerSnapshot.player_count).filter(PlayerSnapshot.ts >= cutoff).all()
        counts = [r[0] for r in rows]

    if not counts:
        return {"avg": 0, "peak": 0, "low": 0, "samples": 0}
    return {"avg": round(sum(counts) / len(counts), 1), "peak": max(counts), "low": min(counts), "samples": len(counts)}


def get_peak_hours() -> list[dict[str, Any]]:
    """Retorna média e pico de jogadores por hora do dia (0-23), usando todos os snapshots disponíveis."""
    if _USING_PG:
        sql = text("""
            SELECT EXTRACT(HOUR FROM datapoint_time) AS hour,
                   ROUND(AVG(count)) AS avg_players,
                   MAX(count) AS peak_players,
                   COUNT(*) AS samples
            FROM server_counts
            WHERE server_number = :srv AND count > 0
            GROUP BY EXTRACT(HOUR FROM datapoint_time)
            ORDER BY hour
        """)
        with SessionLocal() as db:
            rows = db.execute(sql, {"srv": _SERVER_NUMBER}).fetchall()
        return [{"hour": int(r[0]), "avg": int(r[1] or 0), "peak": int(r[2] or 0), "samples": int(r[3])} for r in rows]

    from sqlalchemy import func
    with SessionLocal() as db:
        rows = (
            db.query(
                func.strftime("%H", PlayerSnapshot.ts).label("hour"),
                func.round(func.avg(PlayerSnapshot.player_count)).label("avg_players"),
                func.max(PlayerSnapshot.player_count).label("peak_players"),
                func.count(PlayerSnapshot.id).label("samples"),
            )
            .filter(PlayerSnapshot.player_count > 0)
            .group_by(func.strftime("%H", PlayerSnapshot.ts))
            .order_by("hour")
            .all()
        )
    return [{"hour": int(r.hour), "avg": int(r.avg_players or 0), "peak": int(r.peak_players or 0), "samples": int(r.samples)} for r in rows]


# ------------------------------------------------------------------
# Player sessions
# ------------------------------------------------------------------
def open_session(player_id: str, player_name: str, server_number: int = 1) -> None:
    with SessionLocal() as db:
        db.add(PlayerSession(
            player_id=player_id,
            player_name=player_name,
            start=_utcnow(),
            server_number=server_number,
        ))
        db.commit()


def close_session(player_id: str) -> None:
    with SessionLocal() as db:
        sess = (
            db.query(PlayerSession)
            .filter(PlayerSession.player_id == player_id, PlayerSession.end == None)  # noqa: E711
            .order_by(PlayerSession.start.desc())
            .first()
        )
        if sess:
            sess.end = _utcnow()
            db.commit()


def get_online_time_minutes(player_id: str, days: int = 30) -> int:
    """Total de minutos jogados nos últimos `days` dias."""
    cutoff = _cutoff(days)
    with SessionLocal() as db:
        sessions = (
            db.query(PlayerSession)
            .filter(PlayerSession.player_id == player_id, PlayerSession.start >= cutoff)
            .all()
        )
    total = 0
    for s in sessions:
        end = s.end or _utcnow()
        total += int((end - s.start).total_seconds() / 60)
    return total


# ------------------------------------------------------------------
# Game log lines
# ------------------------------------------------------------------
def save_log_line(
    event_time: datetime,
    action: str,
    raw: str,
    player_name1: str | None = None,
    player_id1: str | None = None,
    player_name2: str | None = None,
    player_id2: str | None = None,
    weapon: str | None = None,
    message: str | None = None,
) -> bool:
    """Salva uma linha de log. Retorna False se já existia (duplicada)."""
    with SessionLocal() as db:
        exists = db.query(GameLogLine).filter(GameLogLine.raw == raw).first()
        if exists:
            return False
        db.add(GameLogLine(
            event_time=event_time,
            action=action,
            player_name1=player_name1,
            player_id1=player_id1,
            player_name2=player_name2,
            player_id2=player_id2,
            weapon=weapon,
            message=message,
            raw=raw,
        ))
        db.commit()
    return True


def get_recent_log_lines(limit: int = 100, action: str | None = None) -> list[dict[str, Any]]:
    with SessionLocal() as db:
        q = db.query(GameLogLine)
        if action:
            q = q.filter(GameLogLine.action == action)
        rows = q.order_by(GameLogLine.event_time.desc()).limit(limit).all()
    return [
        {
            "ts": row.event_time.strftime("%H:%M:%S"),
            "action": row.action,
            "player1": row.player_name1,
            "player2": row.player_name2,
            "weapon": row.weapon,
            "message": row.message,
        }
        for row in rows
    ]


# ------------------------------------------------------------------
# Bans
# ------------------------------------------------------------------
def save_ban(
    player_id: str,
    ban_type: str,
    duration_hours: int | None = None,
    reason: str = "",
    admin_name: str = "",
) -> None:
    with SessionLocal() as db:
        db.add(BanRecord(
            ts=_utcnow(),
            player_id=player_id,
            ban_type=ban_type,
            duration_hours=duration_hours,
            reason=reason,
            admin_name=admin_name,
            active=True,
        ))
        db.commit()


def count_bans_today() -> int:
    cutoff = _cutoff(1)
    with SessionLocal() as db:
        return db.query(BanRecord).filter(BanRecord.ts >= cutoff).count()


def deactivate_ban(player_id: str) -> None:
    with SessionLocal() as db:
        db.query(BanRecord).filter(
            BanRecord.player_id == player_id,
            BanRecord.active == True,  # noqa: E712
        ).update({"active": False})
        db.commit()


# ------------------------------------------------------------------
# Logs
# ------------------------------------------------------------------
def save_log(category: str, text_: str) -> None:
    with SessionLocal() as db:
        db.add(LogEntry(ts=_utcnow(), category=category, text=text_))
        db.commit()


def get_logs(category: str | None = None, limit: int = 60) -> list[dict[str, Any]]:
    with SessionLocal() as db:
        q = db.query(LogEntry)
        if category:
            q = q.filter(LogEntry.category == category)
        rows = q.order_by(LogEntry.ts.desc()).limit(limit).all()
    return [
        {"stamp": row.ts.strftime("%H:%M:%S"), "text": row.text, "category": row.category}
        for row in rows
    ]


# ------------------------------------------------------------------
# Match records (importados do CRCON via get_scoreboard_maps)
# ------------------------------------------------------------------
def save_match(
    crcon_id: int | None,
    map_id: str | None,
    map_name: str | None,
    start: datetime | None,
    end: datetime | None,
    allied_score: int | None,
    axis_score: int | None,
    player_count: int | None,
) -> bool:
    """Salva uma partida. Retorna False se crcon_id já existe (duplicata)."""
    with SessionLocal() as session:
        if crcon_id is not None:
            if session.query(MatchRecord).filter(MatchRecord.crcon_id == crcon_id).first():
                return False
        session.add(MatchRecord(
            crcon_id=crcon_id,
            map_id=map_id,
            map_name=map_name,
            start=start,
            end=end,
            allied_score=allied_score,
            axis_score=axis_score,
            player_count=player_count,
        ))
        session.commit()
    return True


def save_player_stats(crcon_match_id: int, stats: list[dict[str, Any]]) -> int:
    """Salva stats de jogadores de uma partida. Apaga os existentes antes de reinserir."""
    import json as _json
    if not stats:
        return 0

    def _i(v: Any) -> int:
        try: return int(v or 0)
        except: return 0

    def _f(v: Any) -> float:
        try: return float(v or 0)
        except: return 0.0

    with SessionLocal() as session:
        session.query(MatchPlayerStat).filter(
            MatchPlayerStat.crcon_match_id == crcon_match_id
        ).delete()
        for s in stats:
            pid   = str(s.get("player_id") or s.get("steam_id") or s.get("steamid") or "")
            name  = str(s.get("player") or s.get("player_name") or s.get("name") or "")
            team  = str(s.get("team") or "").lower()
            kills = _i(s.get("kills"))
            deaths= _i(s.get("deaths"))
            tks   = _i(s.get("teamkills") or s.get("team_kills"))
            kd    = _f(s.get("kill_death_ratio") or s.get("kd") or (kills / max(deaths, 1)))
            weapons = s.get("weapons") or {}
            session.add(MatchPlayerStat(
                crcon_match_id = crcon_match_id,
                player_id      = pid,
                player_name    = name,
                team           = team,
                kills          = kills,
                deaths         = deaths,
                teamkills      = tks,
                kd             = kd,
                combat         = _i(s.get("combat")),
                offense        = _i(s.get("offense")),
                defense        = _i(s.get("defense")),
                support        = _i(s.get("support")),
                level          = _i(s.get("level")),
                time_seconds   = _i(s.get("time_seconds")),
                weapons_json   = _json.dumps(weapons) if weapons else None,
            ))
        session.commit()
    return len(stats)


def get_match_player_stats(crcon_match_id: int) -> list[dict[str, Any]]:
    import json as _json
    with SessionLocal() as session:
        rows = (
            session.query(MatchPlayerStat)
            .filter(MatchPlayerStat.crcon_match_id == crcon_match_id)
            .order_by(MatchPlayerStat.kills.desc())
            .all()
        )
    result = []
    for r in rows:
        weapons: dict = {}
        if r.weapons_json:
            try: weapons = _json.loads(r.weapons_json)
            except: pass
        result.append({
            "player_id":   r.player_id,
            "player_name": r.player_name,
            "team":        r.team,
            "kills":       r.kills or 0,
            "deaths":      r.deaths or 0,
            "teamkills":   r.teamkills or 0,
            "kd":          r.kd or 0,
            "combat":      r.combat or 0,
            "offense":     r.offense or 0,
            "defense":     r.defense or 0,
            "support":     r.support or 0,
            "score":       (r.combat or 0) + (r.offense or 0) + (r.defense or 0) + (r.support or 0),
            "level":       r.level or 0,
            "time_seconds":r.time_seconds or 0,
            "weapons":     weapons,
        })
    return result


def get_player_leaderboard(limit: int = 300) -> list[dict[str, Any]]:
    """Agrega stats de todos os jogadores em todas as partidas."""
    from sqlalchemy import func
    with SessionLocal() as session:
        rows = (
            session.query(
                MatchPlayerStat.player_id,
                MatchPlayerStat.player_name,
                func.count(MatchPlayerStat.crcon_match_id.distinct()).label("matches"),
                func.sum(MatchPlayerStat.kills).label("kills"),
                func.sum(MatchPlayerStat.deaths).label("deaths"),
                func.sum(MatchPlayerStat.teamkills).label("teamkills"),
                func.sum(MatchPlayerStat.combat + MatchPlayerStat.offense + MatchPlayerStat.defense + MatchPlayerStat.support).label("score"),
                func.avg(MatchPlayerStat.kd).label("avg_kd"),
                func.max(MatchPlayerStat.kills).label("best_kills"),
            )
            .filter(MatchPlayerStat.player_id.isnot(None), MatchPlayerStat.player_id != "")
            .group_by(MatchPlayerStat.player_id, MatchPlayerStat.player_name)
            .order_by(func.sum(MatchPlayerStat.kills).desc())
            .limit(limit)
            .all()
        )
    return [
        {
            "player_id":   r.player_id,
            "player_name": r.player_name,
            "matches":     r.matches or 0,
            "kills":       int(r.kills or 0),
            "deaths":      int(r.deaths or 0),
            "teamkills":   int(r.teamkills or 0),
            "score":       int(r.score or 0),
            "avg_kd":      round(float(r.avg_kd or 0), 2),
            "best_kills":  int(r.best_kills or 0),
        }
        for r in rows
    ]


def get_match_player_averages(days: int) -> dict[str, Any]:
    """
    Calcula média/pico/mínimo de jogadores por partida, baseado nas
    partidas importadas no período informado (usa MatchPlayerStat count).
    """
    from sqlalchemy import func
    cutoff = _utcnow() - __import__("datetime").timedelta(days=days)
    with SessionLocal() as session:
        # Conta jogadores por partida (join com MatchRecord para filtrar por data)
        sub = (
            session.query(
                MatchPlayerStat.crcon_match_id.label("mid"),
                func.count(MatchPlayerStat.id).label("cnt"),
            )
            .join(MatchRecord, MatchRecord.crcon_id == MatchPlayerStat.crcon_match_id)
            .filter(MatchRecord.start >= cutoff)
            .group_by(MatchPlayerStat.crcon_match_id)
            .all()
        )
    counts = [r.cnt for r in sub if r.cnt and r.cnt > 0]
    if not counts:
        return {"avg": 0, "peak": 0, "low": 0, "total_matches": 0}
    return {
        "avg":           round(sum(counts) / len(counts)),
        "peak":          max(counts),
        "low":           min(counts),
        "total_matches": len(counts),
    }


def get_matches_without_stats(limit: int = 1000) -> list[int]:
    """Retorna crcon_ids de partidas que não têm nenhum player stat salvo."""
    with SessionLocal() as session:
        rows = session.query(MatchRecord.crcon_id).filter(
            MatchRecord.crcon_id.isnot(None)
        ).all()
        all_ids = {r[0] for r in rows}

        rows_with_stats = session.query(MatchPlayerStat.crcon_match_id).distinct().all()
        ids_with_stats = {r[0] for r in rows_with_stats}

    return list(all_ids - ids_with_stats)[:limit]


def get_matches(limit: int = 200) -> list[dict[str, Any]]:
    with SessionLocal() as session:
        rows = (
            session.query(MatchRecord)
            .order_by(MatchRecord.start.desc())
            .limit(limit)
            .all()
        )
    return [
        {
            "id":           r.id,
            "crcon_id":     r.crcon_id,
            "map_id":       r.map_id,
            "map_name":     r.map_name,
            "start":        r.start.isoformat() if r.start else None,
            "end":          r.end.isoformat() if r.end else None,
            "allied_score": r.allied_score,
            "axis_score":   r.axis_score,
            "player_count": r.player_count,
        }
        for r in rows
    ]
