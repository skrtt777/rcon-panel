import { useEffect, useState } from "react";
import {
  LineChart, Line, BarChart, Bar, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";

const HLL = "/hll-assets/icons";

const MENU_ITEMS = [
  { key: "overview",    label: "Dashboard",      icon: `${HLL}/metrics/avg_level.png` },
  { key: "players",     label: "Jogadores",      icon: `${HLL}/metrics/vips.png` },
  { key: "moderation",  label: "Moderação",      icon: `${HLL}/metrics/deaths.png` },
  { key: "matches",     label: "Partidas",       icon: `${HLL}/metrics/kills.png` },
  { key: "records",     label: "Logs",           icon: `${HLL}/metrics/defense.png` },
  { key: "mapsmgr",     label: "Mapas",          icon: `${HLL}/roles/armycommander.png` },
  { key: "maps",        label: "Estatísticas",   icon: `${HLL}/roles/armycommander.png` },
  { key: "webhooks",    label: "Chat",           icon: `${HLL}/metrics/support.png` },
  { key: "others",      label: "Banimentos",     icon: `${HLL}/metrics/offense.png` },
  { key: "actions",     label: "Automod",        icon: `${HLL}/metrics/offense.png` },
  { key: "settings",    label: "Configurações",  icon: `${HLL}/efficiency.png` },
];

const ROLE_ICON = {
  officer:            `${HLL}/roles/officer.png`,
  rifleman:           `${HLL}/roles/rifleman.png`,
  sniper:             `${HLL}/roles/sniper.png`,
  medic:              `${HLL}/roles/medic.png`,
  support:            `${HLL}/roles/support.png`,
  assault:            `${HLL}/roles/assault.png`,
  engineer:           `${HLL}/roles/engineer.png`,
  antitank:           `${HLL}/roles/antitank.png`,
  automaticrifleman:  `${HLL}/roles/automaticrifleman.png`,
  heavymachinegunner: `${HLL}/roles/heavymachinegunner.png`,
  armycommander:      `${HLL}/roles/armycommander.png`,
  tankcommander:      `${HLL}/roles/tankcommander.png`,
  crewman:            `${HLL}/roles/crewman.png`,
  armor:              `${HLL}/roles/armor.png`,
  artillery:          `${HLL}/roles/artillery.png`,
  recon:              `${HLL}/roles/recon.png`,
  spotter:            `${HLL}/roles/spotter.png`,
  infantry:           `${HLL}/roles/infantry.png`,
};

function resolveRoleIcon(role) {
  const key = String(role || "").toLowerCase().replace(/[^a-z]/g, "");
  return ROLE_ICON[key] || null;
}

const IMPLEMENTED_PANELS = new Set(["overview", "players", "moderation", "mapsmgr", "matches", "maps", "actions", "raw", "settings"]);


function safeJsonParse(value) {
  try { return JSON.parse(value); } catch { return value; }
}

function pretty(value) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function pickNumber(obj, keys, fallback = 0) {
  for (const key of keys) {
    const value = toNumber(obj?.[key], Number.NaN);
    if (Number.isFinite(value)) return value;
  }
  return fallback;
}

function formatClock(value) {
  if (!value && value !== 0) return "--:--";
  const n = Number(value);
  if (!Number.isFinite(n) || isNaN(n)) return String(value);
  const totalSec = Math.round(Math.abs(n));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const DOW_PT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function matchDuration(start, end) {
  if (!start || !end) return "—";
  const diff = (new Date(end) - new Date(start)) / 1000;
  if (diff <= 0) return "—";
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = Math.floor(diff % 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function parseMapMode(mapId) {
  if (!mapId) return "—";
  const l = mapId.toLowerCase();
  if (l.includes("offensive_us"))  return "Offensive (US)";
  if (l.includes("offensive_ger")) return "Offensive (GER)";
  if (l.includes("offensive"))     return "Offensive";
  if (l.includes("warfare"))       return "Warfare";
  if (l.includes("skirmish"))      return "Skirmish";
  return "—";
}

function matchDow(dateStr) {
  if (!dateStr) return "—";
  return DOW_PT[new Date(dateStr).getDay()] ?? "—";
}

function mapClima(mapId) {
  if (!mapId) return "☀";
  const l = mapId.toLowerCase();
  return (l.includes("_night") || l.includes("dawn")) ? "🌙" : "☀";
}

const WEAPON_CAT_LABELS = {
  infantry: "Infantaria", mg: "Metralhadora", sniper: "Atirador",
  armor: "Blindagem", artillery: "Artilharia", spaa: "Self-propelled artillery",
  grenade: "Granada", bazooka: "Bazuca", satchel: "Carga explosiva",
  mine: "Mina", pak: "PAK", commander: "Comandante",
};
const WEAPON_CAT_KEYS = ["infantry","mg","sniper","armor","artillery","spaa","grenade","bazooka","satchel","mine","pak","commander"];

function guessWeaponCat(name) {
  const l = name.toLowerCase();
  if (["mg34","mg42","mg 34","mg 42","m1919","browning b","vickers","bren","dp-27","dp27","maxim","mg-42","mg-34"].some(k => l.includes(k))) return "mg";
  if (["sniper"].some(k => l.includes(k))) return "sniper";
  if (["tank","panzer","sherman","churchill","panther","tiger","stug","t-34","t34","m10","cromwell","hellcat","wolverine","greyhound","sdkfz 251"].some(k => l.includes(k))) return "armor";
  if (["howitzer","artillery strike","precision strike","smoke bombardment","straf"].some(k => l.includes(k))) return "artillery";
  if (["flak 38","bofors","ostwind","m16 halftrack","m15 halftrack"].some(k => l.includes(k))) return "spaa";
  if (["grenade","stielhand","mk2 frag","f1 grenade","s24","m39"].some(k => l.includes(k))) return "grenade";
  if (["bazooka","panzerschreck","panzerfaust","piat"].some(k => l.includes(k))) return "bazooka";
  if (["satchel","demolition"].some(k => l.includes(k))) return "satchel";
  if (["mine","s-mine","tmi ","r-mine"].some(k => l.includes(k))) return "mine";
  if (["pak","anti-tank gun","57mm gun","75mm pak","6 pounder","17 pounder","50mm pak"].some(k => l.includes(k))) return "pak";
  if (["commander","supply"].some(k => l.includes(k))) return "commander";
  return "infantry";
}

function buildWeaponStats(players) {
  const result = { allies: {}, axis: {} };
  for (const p of players) {
    const teamRaw = (p.team || "").toLowerCase();
    let side = null;
    if (teamRaw.includes("alli") || teamRaw === "1") side = "allies";
    else if (teamRaw.includes("axis") || teamRaw === "2") side = "axis";
    else {
      // Detectar time pelo nome das armas
      const weapons = p.weapons || {};
      let axisScore = 0, alliesScore = 0;
      for (const w of Object.keys(weapons)) {
        const wl = w.toLowerCase();
        if (["k98","karabiner","mp40","mp44","stg44","g43","fg42","mg34","mg42","p38","luger","walther","gewehr","kar98"].some(k => wl.includes(k))) axisScore += (weapons[w] || 1);
        else if (["m1 garand","thompson","m1 carbine","bar ","springfield","garand","ppsh","mosin","sten","lee-enfield","bren","m1903","grease gun"].some(k => wl.includes(k))) alliesScore += (weapons[w] || 1);
      }
      side = axisScore > alliesScore ? "axis" : alliesScore > 0 ? "allies" : null;
    }
    if (!side) continue;
    const weapons = p.weapons || {};
    for (const [weaponName, count] of Object.entries(weapons)) {
      const cat = guessWeaponCat(weaponName);
      result[side][cat] = (result[side][cat] || 0) + count;
    }
  }
  return result;
}

function guessLogType(text) {
  const t = String(text);
  const tl = t.toLowerCase();

  // Exact-prefix matches (most specific first)
  if (t.startsWith("TEAM KILL:"))           return "TK";
  if (t.startsWith("KILL:"))                return "KILL";
  if (t.startsWith("CHAT["))                return "CHAT";
  if (t.startsWith("CONNECTED "))           return "CONNECT";
  if (t.startsWith("DISCONNECTED "))        return "DISCONNECT";
  if (t.startsWith("TEAMSWITCH ") || tl.startsWith("teamswitch ")) return "SWITCH";
  if (t.startsWith("VOTESYS:") || tl.includes("votesys")) return "VOTE";
  if (t.startsWith("MATCH START"))          return "MATCH";
  if (t.startsWith("MATCH ENDED"))          return "MATCH";
  if (t.startsWith("MESSAGE:") || tl.startsWith("message:")) return "MSG";
  if (t.startsWith("Player [") || tl.startsWith("player [")) return "CAMERA";
  if (t.startsWith("KICK:") || t.startsWith("BAN:") || tl.startsWith("admin")) return "ADMIN";

  // Fallback legacy patterns
  if (tl.includes("mapa") || tl.includes("map") || tl.includes("population") || tl.includes("📈") || tl.includes("📉") || tl.includes("🗺️")) return "SYS";
  return "LOG";
}

export default function App() {
  const [menuKey, setMenuKey] = useState("overview");
  const [apiBase, setApiBase] = useState(localStorage.getItem("my_rcon_api_base") || "http://127.0.0.1:18080");
  const [apiKey, setApiKey] = useState(localStorage.getItem("my_rcon_api_key") || "");
  const [refreshSeconds, setRefreshSeconds] = useState(Number(localStorage.getItem("my_rcon_refresh_seconds") || "5"));
  const [liveEnabled, setLiveEnabled] = useState(true);

  // ── General Settings ──────────────────────────────────────────────
  const [settingsSubTab, setSettingsSubTab] = useState("connection");
  const [genSettings, setGenSettings]       = useState(null);
  const [vkAutoConfig, setVkAutoConfig]     = useState(null);
  const [genLoading, setGenLoading]         = useState(false);
  const [genMsg, setGenMsg]                 = useState("");
  const [genOk, setGenOk]                   = useState(true);
  // votekick thresholds edit state (array of [players, votes])
  const [vkThresh, setVkThresh]             = useState([]);

  const [apiStatus, setApiStatus] = useState("Não testada");
  const [lastOutput, setLastOutput] = useState("Pronto");

  const [overview, setOverview] = useState({});
  const [session, setSession] = useState({});
  const [players, setPlayers] = useState([]);

  const [messageAll, setMessageAll] = useState("");
  const [msgPlayerId, setMsgPlayerId] = useState("");
  const [msgText, setMsgText] = useState("");

  const [pkPlayerId, setPkPlayerId] = useState("");
  const [pkReason, setPkReason] = useState("");

  const [banPlayerId, setBanPlayerId] = useState("");
  const [banReason, setBanReason] = useState("");
  const [banHours, setBanHours] = useState(2);

  const [rawName, setRawName] = useState("GetServerInformation");
  const [rawVersion, setRawVersion] = useState(2);
  const [rawContent, setRawContent] = useState('{"Name":"session","Value":""}');

  const [dashboard, setDashboard] = useState(null);
  const [liveHistory, setLiveHistory] = useState([]);
  const [avgPeriod, setAvgPeriod] = useState("7d");
  const [eventLog, setEventLog] = useState([]);
  const [, setMatchTimeline] = useState([]);
  const [moderationLog, setModerationLog] = useState([]);
  const [previousSnapshot, setPreviousSnapshot] = useState(null);
  const [lastSuccessAt, setLastSuccessAt] = useState(null);

  const [matches, setMatches] = useState([]);
  const [importStatus, setImportStatus] = useState("");
  const [selectedMatch, setSelectedMatch] = useState(null);
  const [matchPlayers, setMatchPlayers] = useState([]);
  const [matchPage, setMatchPage] = useState(1);
  const [matchDetailView, setMatchDetailView] = useState("players"); // "players" | "stats"
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardSearch, setLeaderboardSearch] = useState("");
  const [peakHours, setPeakHours] = useState([]);
  const [serverStatus, setServerStatus] = useState(null);

  // CRCON player records (Jogadores tab)
  const [crconPlayers, setCrconPlayers] = useState([]);
  const [crconTotal, setCrconTotal] = useState(0);
  const [crconPage, setCrconPage] = useState(1);
  const [crconSearch, setCrconSearch] = useState("");
  const [crconLoading, setCrconLoading] = useState(false);
  const CRCON_PAGE_SIZE = 50;

  // Aba Moderação
  const [modSearch, setModSearch] = useState("");
  const [modResults, setModResults] = useState([]);
  const [modLoading, setModLoading] = useState(false);
  const [modSection, setModSection] = useState("monitor");
  const [modList, setModList] = useState([]);
  const [modListLoading, setModListLoading] = useState(false);

  async function searchModPlayer() {
    if (!modSearch.trim()) return;
    setModLoading(true);
    try {
      const params = new URLSearchParams({ page: 1, page_size: 10, search: modSearch.trim() });
      const res = await fetch(`${apiBase}/crcon-players?${params}`, { headers: { "x-api-key": apiKey } });
      const data = await res.json();
      setModResults(data.players || []);
    } catch { setModResults([]); }
    finally { setModLoading(false); }
  }

  async function loadModList(section) {
    const pathMap = { monitor: "watchlist", vip: "vips", ban: "temp-bans", perma: "perma-bans" };
    const path = pathMap[section];
    if (!path) { setModList([]); return; }
    setModListLoading(true);
    try {
      const res = await fetch(`${apiBase}/crcon-list/${path}`, { headers: { "x-api-key": apiKey } });
      const data = await res.json();
      setModList(data.items || []);
    } catch { setModList([]); }
    finally { setModListLoading(false); }
  }

  // Aba Mapas
  const [mapsSection, setMapsSection]       = useState("change");
  const [mapsAvailable, setMapsAvailable]   = useState([]);
  const [mapsRotation, setMapsRotation]     = useState({ maps: [], current_index: 0, next_index: 0 });
  const [mapsCurrent, setMapsCurrent]       = useState(null);
  const [mapsVoteStatus, setMapsVoteStatus] = useState([]);
  const [mapsVoteConfig, setMapsVoteConfig] = useState(null);
  const [mapsVoteWL, setMapsVoteWL]         = useState([]);
  const [mapsLoading, setMapsLoading]       = useState(false);
  const [mapsMsg, setMapsMsg]               = useState("");
  const [mapsOk, setMapsOk]                 = useState(true);
  const [mapsSearch, setMapsSearch]         = useState("");
  const [mapsSelectedId, setMapsSelectedId] = useState("");
  const [mapsGameModes, setMapsGameModes]   = useState(new Set(["warfare"]));
  const [mapsWeathers, setMapsWeathers]     = useState(new Set());
  const [mapsVoteTab, setMapsVoteTab]       = useState("status");
  // Aba Mapas — Objetivos
  const [objRows, setObjRows]         = useState([]);   // [[name,name,name], ...] × 5
  const [objGrid, setObjGrid]         = useState(      // 5×5: null=bloqueado, false=disponível, true=selecionado
    Array(5).fill(null).map(() => [null, false, false, false, null])
  );
  const [objMsg, setObjMsg]           = useState("");
  const [objOk, setObjOk]             = useState(true);
  const [objConfirm, setObjConfirm]   = useState(false);
  const [objAdjacent, setObjAdjacent] = useState(true);
  const [objNoLine, setObjNoLine]     = useState(false);
  const [objZoom, setObjZoom]         = useState(0);   // passos: 0=padrão, +N=maior

  const [voteGarantido, setVoteGarantidoRaw] = useState(() => {
    try { return JSON.parse(localStorage.getItem("vg_maps") || "[]"); } catch { return []; }
  });
  const [vgPicked, setVgPicked]             = useState(null);
  const [vgSavedWL, setVgSavedWL]          = useState(null);
  const [vgStatus, setVgStatus]            = useState(null);   // status do backend
  const [vgAutoLoading, setVgAutoLoading]  = useState(false);

  function setVoteGarantido(list) {
    localStorage.setItem("vg_maps", JSON.stringify(list));
    setVoteGarantidoRaw(list);
  }

  async function loadMapsData(section) {
    setMapsLoading(true);
    setMapsMsg("");
    const h = { "x-api-key": apiKey };
    try {
      if (section === "change") {
        const [cur, avail, rot] = await Promise.all([
          fetch(`${apiBase}/maps/current`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/available`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/rotation`, { headers: h }).then(r => r.json()),
        ]);
        setMapsCurrent(cur.map || null);
        setMapsAvailable(avail.maps || []);
        setMapsRotation(rot);
      } else if (section === "rotation") {
        const [rot, avail] = await Promise.all([
          fetch(`${apiBase}/maps/rotation`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/available`, { headers: h }).then(r => r.json()),
        ]);
        setMapsRotation(rot);
        setMapsAvailable(avail.maps || []);
      } else if (section === "votemap") {
        const [status, config, wl, avail, vgs] = await Promise.all([
          fetch(`${apiBase}/maps/votemap/status`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/votemap/config`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/votemap/whitelist`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/available`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/vg/status`, { headers: h }).then(r => r.json()).catch(() => null),
        ]);
        setMapsVoteStatus(status.votes || []);
        setMapsVoteConfig(config.config || null);
        setMapsVoteWL(wl.whitelist || []);
        setMapsAvailable(avail.maps || []);
        if (vgs) setVgStatus(vgs);
      } else if (section === "objectives") {
        const [cur, rows] = await Promise.all([
          fetch(`${apiBase}/maps/current`, { headers: h }).then(r => r.json()),
          fetch(`${apiBase}/maps/objectives`, { headers: h }).then(r => r.json()),
        ]);
        setMapsCurrent(cur.map || null);
        setObjRows(rows.rows || []);
        const orient = cur.map?.map?.orientation || "vertical";
        setObjGrid(Array.from({length: 5}, (_, ri) =>
          Array.from({length: 5}, (_, ci) => {
            if (orient === "vertical") return (ci === 0 || ci === 4) ? null : false;
            return (ri === 0 || ri === 4) ? null : false;
          })
        ));
        setObjMsg("");
        setObjConfirm(false);
      }
    } catch { /* ignore */ }
    finally { setMapsLoading(false); }
  }

  async function mapsAction(endpoint, payload, successMsg) {
    setMapsMsg("");
    try {
      const res = await fetch(`${apiBase}/crcon-action`, {
        method: "POST",
        headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint, payload }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.result?.error || "Erro");
      setMapsOk(true);
      setMapsMsg(successMsg || "OK");
      await loadMapsData(mapsSection);
    } catch (e) {
      setMapsOk(false);
      setMapsMsg(e.message);
    }
  }

  // Modal de ações do jogador
  const [actionTarget, setActionTarget] = useState(null); // player object
  const [actionType, setActionType]     = useState(null); // action key
  const [actionReason, setActionReason] = useState("");
  const [actionHours, setActionHours]   = useState(2);
  const [actionFlag, setActionFlag]     = useState("");
  const [actionRole, setActionRole]     = useState("support");
  const [actionStatus, setActionStatus] = useState("idle"); // idle|loading|ok|error
  const [actionMsg, setActionMsg]       = useState("");

  const tab = IMPLEMENTED_PANELS.has(menuKey) ? menuKey : "overview";
  const header = dashboard?.header || {};
  const cards = dashboard?.cards || {};
  const match = dashboard?.match || {};

  const alliedPlayers = Number(overview.allied_players ?? 0);
  const axisPlayers = Number(overview.axis_players ?? 0);
  const totalPlayers = alliedPlayers + axisPlayers;
  const maxPlayers = Number(overview.max_players ?? 100);
  const currentMapName = match.map || header.map || overview.map_id;
  const versionInfo = session.version || session.server_version || "desconhecida";
  const isOnline = Boolean(header.online ?? lastSuccessAt);
  const tickrate = Number(header.tickrate ?? pickNumber(overview, ["tickrate", "tick_rate", "server_tickrate"], 0));
  const bansToday = Number(cards.active_bans_today ?? pickNumber(overview, ["active_bans_today", "bans_today"], 0));

  const uptimeLabel = String(session.uptime || session.server_uptime || "14d 6h");
  const modeLabel = header.mode || overview.game_mode || "Warfare";
  const alliesScore = match.allied_score ?? overview.allied_score ?? 0;
  const axisScore = match.axis_score ?? overview.axis_score ?? 0;
  const alliesCount = match.allies ?? overview.allied_players ?? 0;
  const axisCount = match.axis ?? overview.axis_players ?? 0;
const MATCH_PAGE_SIZE = 50;
  const matchTotalPages = Math.max(1, Math.ceil(matches.length / MATCH_PAGE_SIZE));
  const pagedMatches = matches.slice((matchPage - 1) * MATCH_PAGE_SIZE, matchPage * MATCH_PAGE_SIZE);
  const serverLogs = eventLog.length
    ? eventLog
    : [{ stamp: "--:--:--", text: "Aguardando eventos do servidor..." }];


  function appendFeed(setter, text, max = 40) {
    const stamp = new Date().toLocaleTimeString("pt-BR", { hour12: false });
    setter((prev) => [{ stamp, text }, ...prev].slice(0, max));
  }

  function ingestSnapshot(overviewData, playersData) {
    const nextPlayers = Array.isArray(playersData?.players) ? playersData.players : [];
    const nextAllies = pickNumber(overviewData, ["allied_players"], 0);
    const nextAxis = pickNumber(overviewData, ["axis_players"], 0);
    const nextTotal = nextAllies + nextAxis;
    const now = Date.now();
    const timeLabel = new Date(now).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    setLiveHistory((prev) => [...prev.slice(-119), { ts: now, time: timeLabel, players: nextTotal }]);

    if (previousSnapshot) {
      const prevTotal =
        pickNumber(previousSnapshot.overview, ["allied_players"], 0) +
        pickNumber(previousSnapshot.overview, ["axis_players"], 0);
      const prevMap = String(previousSnapshot.overview?.map_id || "");
      const nextMap = String(overviewData?.map_id || "");
      const prevAlliedScore = pickNumber(previousSnapshot.overview, ["allied_score"], 0);
      const prevAxisScore = pickNumber(previousSnapshot.overview, ["axis_score"], 0);
      const nextAlliedScore = pickNumber(overviewData, ["allied_score"], 0);
      const nextAxisScore = pickNumber(overviewData, ["axis_score"], 0);

      if (prevTotal !== nextTotal)
        appendFeed(setEventLog, `${nextTotal > prevTotal ? "📈" : "📉"} População: ${prevTotal} → ${nextTotal}`);
      if (prevMap && nextMap && prevMap !== nextMap) {
        appendFeed(setEventLog, `🗺️ Troca de mapa: ${prevMap} → ${nextMap}`);
        appendFeed(setMatchTimeline, `Início de nova rodada em ${nextMap}`);
      }
      if (nextAlliedScore !== prevAlliedScore || nextAxisScore !== prevAxisScore)
        appendFeed(setMatchTimeline, `Placar: Allies ${nextAlliedScore} x ${nextAxisScore} Axis`);
    }

    if (nextPlayers.length > 0 && !previousSnapshot)
      appendFeed(setEventLog, `✅ Conectado. ${nextPlayers.length} jogadores carregados.`);

    setPreviousSnapshot({ overview: overviewData, players: nextPlayers, ts: now });
  }

  async function apiCall(path, method = "GET", body = undefined) {
    const base = apiBase.trim();
    const key = apiKey.trim();
    if (!base) throw new Error("API Base URL vazio");
    if (!key) throw new Error("X-API-Key vazio");
    const headers = { "X-API-Key": key };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const parsed = safeJsonParse(text);
    if (!res.ok) {
      setApiStatus(`Erro ${res.status}`);
      throw new Error(typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2));
    }
    setApiStatus("Conectada");
    setLastSuccessAt(Date.now());
    return parsed;
  }

  function writeOutput(data) { setLastOutput(pretty(data)); }

  function saveConfig() {
    localStorage.setItem("my_rcon_api_base", apiBase.trim());
    localStorage.setItem("my_rcon_api_key", apiKey.trim());
    localStorage.setItem("my_rcon_refresh_seconds", String(refreshSeconds));
    writeOutput("Configuração salva");
  }

  async function loadGenSettings() {
    setGenLoading(true); setGenMsg("");
    const h = { "x-api-key": apiKey, "Content-Type": "application/json" };
    try {
      const [ss, vk] = await Promise.all([
        fetch(`${apiBase}/crcon-action`, { method: "POST", headers: h,
          body: JSON.stringify({ endpoint: "get_server_settings", payload: {} }) }).then(r => r.json()),
        fetch(`${apiBase}/crcon-action`, { method: "POST", headers: h,
          body: JSON.stringify({ endpoint: "get_votekick_autotoggle_config", payload: {} }) }).then(r => r.json()),
      ]);
      const s = ss.result?.result || {};
      setGenSettings(s);
      setVkAutoConfig(vk.result?.result || {});
      // parse votekick_thresholds: JSON string or array
      let thresh = s.votekick_thresholds || [];
      if (typeof thresh === "string") {
        try { thresh = JSON.parse(thresh); } catch {
          thresh = thresh.trim().split(/[\n;]+/).map(line => {
            const [a, b] = line.split(",").map(x => Number(x.trim()));
            return [a ?? 0, b ?? 1];
          }).filter(([a, b]) => !isNaN(a) && !isNaN(b));
        }
      }
      setVkThresh(Array.isArray(thresh) ? thresh : []);
    } catch(e) {
      setGenMsg(e.message); setGenOk(false);
    } finally {
      setGenLoading(false);
    }
  }

  async function saveGenSetting(endpoint, payload, label) {
    setGenMsg(""); setGenOk(true);
    const h = { "x-api-key": apiKey, "Content-Type": "application/json" };
    try {
      const res = await fetch(`${apiBase}/crcon-action`, {
        method: "POST", headers: h,
        body: JSON.stringify({ endpoint, payload }),
      });
      const data = await res.json();
      if (!res.ok || data.result?.failed) throw new Error(data.result?.error || data.detail || JSON.stringify(data.result?.result) || "Erro");
      setGenOk(true);
      setGenMsg(`${label || "Configuração"} salva!`);
      setTimeout(() => setGenMsg(""), 3000);
    } catch(e) {
      setGenOk(false);
      setGenMsg(`${label || "Erro"}: ${e.message}`);
    }
  }

  async function loadSession() {
    const data = await apiCall("/session");
    setSession(data);
    return data;
  }

  async function loadOverview() {
    const data = await apiCall("/gamestate");
    setOverview(data);
    return data;
  }

  async function loadMatches() {
    const data = await apiCall("/analytics/match-history?limit=1000");
    setMatches(Array.isArray(data.matches) ? data.matches : []);
    setMatchPage(1);
    return data;
  }

  async function loadMatchDetail(match) {
    setSelectedMatch(match);
    setMatchPlayers([]);
    setMatchDetailView("players");
    if (!match?.crcon_id) return;
    try {
      const data = await apiCall(`/analytics/match-detail/${match.crcon_id}`);
      setMatchPlayers(Array.isArray(data.players) ? data.players : []);
    } catch (_) { /* ignore */ }
  }

  async function importMatches() {
    setImportStatus("Importando...");
    try {
      const data = await apiCall("/import/match-history", "POST");
      setImportStatus(`OK — ${data.imported} novas, ${data.skipped} já existiam, ${data.stats_imported ?? 0} stats`);
      await loadMatches();
      loadLeaderboard().catch(() => null);
    } catch (e) {
      setImportStatus(`Erro: ${e.message}`);
    }
  }

  async function loadLeaderboard() {
    const data = await apiCall("/analytics/player-stats?limit=500");
    setLeaderboard(Array.isArray(data.players) ? data.players : []);
  }

  async function loadPeakHours() {
    const data = await apiCall("/analytics/peak-hours");
    if (Array.isArray(data.hours) && data.hours.length > 0) setPeakHours(data.hours);
  }

  async function loadServerStatus() {
    const data = await apiCall("/server-status");
    if (data) setServerStatus(data);
  }

  async function loadPlayers() {
    const data = await apiCall("/players");
    setPlayers(Array.isArray(data.players) ? data.players : []);
    return data;
  }

  async function loadDashboard() {
    const data = await apiCall("/dashboard/home");
    setDashboard(data);
    if (Array.isArray(data?.analytics?.players_24h) && data.analytics.players_24h.length > 0) {
      setLiveHistory((prev) =>
        prev.length === 0
          ? data.analytics.players_24h.map((item) => ({
              ts: item.stamp || "--:--",
              time: item.stamp || "--:--",
              players: Number(item.value || 0),
            }))
          : prev
      );
    }
    if (Array.isArray(data?.event_log)) setEventLog(data.event_log);
    if (Array.isArray(data?.match?.timeline)) setMatchTimeline(data.match.timeline);
    if (Array.isArray(data?.moderation)) setModerationLog(data.moderation);
    return data;
  }

  async function runLive() {
    try {
      const [overviewData, playersData] = await Promise.all([loadOverview(), loadPlayers(), loadDashboard()]);
      ingestSnapshot(overviewData, playersData);
    } catch (err) {
      writeOutput(`Erro live: ${err.message}`);
    }
  }

  useEffect(() => { runLive(); loadSession().catch(() => null); loadPeakHours().catch(() => null); loadServerStatus().catch(() => null); }, []);

  useEffect(() => {
    if (!liveEnabled) return;
    const ms = Math.max(1, Number(refreshSeconds) || 5) * 1000;
    const timer = setInterval(runLive, ms);
    return () => clearInterval(timer);
  }, [liveEnabled, refreshSeconds, apiBase, apiKey]);

  // Atualiza status do servidor a cada 30s
  useEffect(() => {
    const timer = setInterval(() => loadServerStatus().catch(() => null), 30_000);
    return () => clearInterval(timer);
  }, [apiBase, apiKey]);

  async function execCrconAction(endpoint, payload) {
    const res = await fetch(`${apiBase}/crcon-action`, {
      method: "POST",
      headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint, payload }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.detail || data.result?.error || `HTTP ${res.status}`);
    return data;
  }

  async function runPlayerAction() {
    if (!actionTarget || !actionType) return;
    setActionStatus("loading");
    setActionMsg("");
    const pid = actionTarget.player_id;
    const pname = actionTarget.name;
    try {
      const actions = {
        watch:      () => execCrconAction("watch_player",       { player_id: pid, reason: actionReason, player_name: pname }),
        unwatch:    () => execCrconAction("unwatch_player",     { player_id: pid }),
        add_vip:    () => execCrconAction("add_vip",            { player_id: pid, description: actionReason || pname, expiration: "" }),
        remove_vip: () => execCrconAction("remove_vip",         { player_id: pid }),
        temp_ban:   () => execCrconAction("temp_ban",           { player_id: pid, duration_hours: Number(actionHours), reason: actionReason, admin_name: "" }),
        perma_ban:  () => execCrconAction("perma_ban",          { player_id: pid, reason: actionReason, admin_name: "" }),
        clear_bans: () => execCrconAction("unban",              { player_id: pid }),
        add_flag:   () => execCrconAction("flag_player",        { player_id: pid, flag: actionFlag || "🚩", comment: actionReason }),
        remove_flag:() => {
          const f = (actionTarget.flags || [])[0];
          if (!f) throw new Error("Jogador sem flags registradas");
          return execCrconAction("unflag_player", { flag_id: f.id ?? f });
        },
        comment:    () => execCrconAction("post_player_comment",{ player_id: pid, comment: actionReason }),
        add_admin:  () => execCrconAction("add_admin",          { player_id: pid, role: actionRole, description: actionReason || pname }),
      };
      await actions[actionType]();
      setActionStatus("ok");
      setActionMsg("Ação executada com sucesso!");
      // atualiza flag/watchlist localmente para feedback imediato
      setCrconPlayers(prev => prev.map(p => {
        if (p.player_id !== pid) return p;
        if (actionType === "watch")      return { ...p, watchlist: true };
        if (actionType === "unwatch")    return { ...p, watchlist: false };
        if (actionType === "add_vip")    return { ...p, vip: true };
        if (actionType === "remove_vip") return { ...p, vip: false };
        if (actionType === "blacklist")  return { ...p, blacklisted: true };
        return p;
      }));
    } catch (e) {
      setActionStatus("error");
      setActionMsg(e.message);
    }
  }

  // Carregar lista de moderação quando abre a aba ou muda seção
  useEffect(() => {
    if (tab === "moderation") loadModList(modSection);
  }, [tab, apiBase, apiKey]); // eslint-disable-line

  // Carregar dados da aba Mapas
  useEffect(() => {
    if (tab === "mapsmgr") loadMapsData(mapsSection);
  }, [tab, mapsSection, apiBase, apiKey]); // eslint-disable-line

  // Carregar jogadores CRCON quando abre a aba
  useEffect(() => {
    if (tab !== "players") return;
    let cancelled = false;
    async function fetchCrcon() {
      setCrconLoading(true);
      try {
        const params = new URLSearchParams({ page: crconPage, page_size: CRCON_PAGE_SIZE });
        if (crconSearch.trim()) params.set("search", crconSearch.trim());
        const res = await fetch(`${apiBase}/crcon-players?${params}`, {
          headers: { "x-api-key": apiKey },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) {
          setCrconPlayers(data.players || []);
          setCrconTotal(data.total || 0);
        }
      } catch { /* silently ignore */ }
      finally { if (!cancelled) setCrconLoading(false); }
    }
    fetchCrcon();
    return () => { cancelled = true; };
  }, [tab, crconPage, crconSearch, apiBase, apiKey]);

  // Auto-importar quando abre a aba de partidas, e periodicamente a cada 5 min
  useEffect(() => {
    if (tab !== "matches" && tab !== "maps") return;
    let cancelled = false;
    async function autoImport() {
      if (cancelled) return;
      await loadMatches().catch(() => null);
      if (cancelled) return;
      await importMatches().catch(() => null);
      if (cancelled) return;
      loadLeaderboard().catch(() => null);
    }
    autoImport();
    const interval = setInterval(autoImport, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [tab, apiBase, apiKey]);

  async function onMessageAll() {
    try {
      const result = await apiCall("/message-all", "POST", { message: messageAll });
      appendFeed(setEventLog, `📣 Mensagem global: ${messageAll || "(vazia)"}`);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onMessagePlayer() {
    try {
      const result = await apiCall("/message-player", "POST", { player_id: msgPlayerId, message: msgText });
      appendFeed(setEventLog, `✉️ Mensagem para player ${msgPlayerId}`);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onPunish() {
    try {
      const result = await apiCall("/punish-player", "POST", { player_id: pkPlayerId, reason: pkReason });
      appendFeed(setModerationLog, `Punish em ${pkPlayerId} | ${pkReason || "n/a"}`);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onKick() {
    try {
      const result = await apiCall("/kick-player", "POST", { player_id: pkPlayerId, reason: pkReason });
      appendFeed(setModerationLog, `Kick em ${pkPlayerId} | ${pkReason || "n/a"}`);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onTempBan() {
    try {
      const result = await apiCall("/temp-ban-player", "POST", {
        player_id: banPlayerId,
        duration_hours: Number(banHours) || 2,
        reason: banReason,
      });
      appendFeed(setModerationLog, `Temp Ban em ${banPlayerId} (${Number(banHours) || 2}h)`);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onPermaBan() {
    try {
      const result = await apiCall("/perma-ban-player", "POST", { player_id: banPlayerId, reason: banReason });
      appendFeed(setModerationLog, `Perma Ban em ${banPlayerId}`);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onRemoveTempBan() {
    try {
      const result = await apiCall("/remove-temp-ban", "POST", { player_id: banPlayerId });
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onRemovePermaBan() {
    try {
      const result = await apiCall("/remove-perma-ban", "POST", { player_id: banPlayerId });
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  async function onRawCommand() {
    try {
      const payload = { name: rawName, version: Number(rawVersion) || 2, content: safeJsonParse(rawContent) };
      const result = await apiCall("/raw-command", "POST", payload);
      writeOutput(result);
    } catch (err) { writeOutput(`Erro: ${err.message}`); }
  }

  function menuBadgeCount(key) {
    if (key === "records") return eventLog.length;
    if (key === "webhooks") return moderationLog.length;
    if (key === "others") return bansToday;
    return 0;
  }

  // ── Modal de ações do jogador ──────────────────────────────
  const ACTION_DEFS = [
    { key: "watch",       label: "Add Watch",     icon: "👁",  needsReason: true,  reasonLabel: "Motivo",    group: "monitor" },
    { key: "unwatch",     label: "Remove Watch",  icon: "🚫",  needsReason: false,                            group: "monitor" },
    { key: "add_vip",     label: "Add VIP",       icon: "⭐",  needsReason: true,  reasonLabel: "Descrição", group: "vip" },
    { key: "remove_vip",  label: "Remove VIP",    icon: "✖",  needsReason: false,                            group: "vip" },
    { key: "temp_ban",    label: "Temp Ban",       icon: "⏱",  needsReason: true,  reasonLabel: "Motivo",    group: "ban", needsHours: true },
    { key: "perma_ban",   label: "Perma Ban",      icon: "☠",  needsReason: true,  reasonLabel: "Motivo",    group: "ban", danger: true },
    { key: "clear_bans",  label: "Clear Bans",     icon: "🗑",  needsReason: false,                           group: "ban" },
    { key: "add_flag",    label: "Add Flag",       icon: "🚩",  needsReason: true,  reasonLabel: "Comentário",group: "flag", needsFlag: true },
    { key: "remove_flag", label: "Remove Flag",    icon: "🏳",  needsReason: false,                           group: "flag" },
    { key: "comment",     label: "Add Comment",    icon: "💬",  needsReason: true,  reasonLabel: "Comentário",group: "outros" },
    { key: "add_admin",   label: "Add Admin",      icon: "🔑",  needsReason: true,  reasonLabel: "Descrição", group: "outros", needsRole: true },
  ];
  const selectedAction = ACTION_DEFS.find(a => a.key === actionType);

  const playerModal = actionTarget && (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1000,
      background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center",
    }} onClick={(e) => { if (e.target === e.currentTarget) { setActionTarget(null); setActionType(null); setActionStatus("idle"); setActionMsg(""); } }}>
      <div style={{
        background: "#0d1a0d", border: "1px solid #243824", borderRadius: 8,
        padding: "20px 24px", width: 420, maxWidth: "90vw",
      }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
          <div>
            <div style={{ fontWeight: 700, color: "#c8e0c0", fontSize: 14 }}>{actionTarget.name}</div>
            <div style={{ color: "var(--muted)", fontSize: 10, marginTop: 2 }}>{actionTarget.player_id}</div>
          </div>
          <button className="btn-sm" onClick={() => { setActionTarget(null); setActionType(null); setActionStatus("idle"); setActionMsg(""); }}>✕</button>
        </div>

        {/* Grade de ações */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 14 }}>
          {ACTION_DEFS.map(a => (
            <button key={a.key} onClick={() => { setActionType(a.key); setActionStatus("idle"); setActionMsg(""); setActionReason(""); setActionFlag(""); setActionHours(2); setActionRole("support"); }}
              style={{
                padding: "6px 4px", fontSize: 11, textAlign: "left", borderRadius: 4, cursor: "pointer",
                background: actionType === a.key ? (a.danger ? "#3a1a1a" : "#1a2e1a") : "#111811",
                border: `1px solid ${actionType === a.key ? (a.danger ? "#c04040" : "#6ab84e") : "#243824"}`,
                color: a.danger ? "#ff8080" : "#c8e0c0",
                display: "flex", alignItems: "center", gap: 5,
              }}>
              <span>{a.icon}</span><span>{a.label}</span>
            </button>
          ))}
        </div>

        {/* Inputs condicionais */}
        {selectedAction && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
            {selectedAction.needsFlag && (
              <input value={actionFlag} onChange={e => setActionFlag(e.target.value)}
                placeholder="Flag (ex: 🚩 ou texto)"
                style={{ fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
            )}
            {selectedAction.needsHours && (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <label style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }}>Horas:</label>
                <input type="number" min={1} value={actionHours} onChange={e => setActionHours(e.target.value)}
                  style={{ width: 70, fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
              </div>
            )}
            {selectedAction.needsRole && (
              <select value={actionRole} onChange={e => setActionRole(e.target.value)}
                style={{ fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }}>
                <option value="support">Support</option>
                <option value="junior">Junior</option>
                <option value="senior">Senior</option>
              </select>
            )}
            {selectedAction.needsReason && (
              <input value={actionReason} onChange={e => setActionReason(e.target.value)}
                placeholder={selectedAction.reasonLabel}
                style={{ fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
            )}
            <button onClick={runPlayerAction} disabled={actionStatus === "loading"}
              style={{
                padding: "6px 12px", fontSize: 12, fontWeight: 700, borderRadius: 4, cursor: "pointer",
                background: selectedAction.danger ? "#5a1a1a" : "#1a3e1a",
                border: `1px solid ${selectedAction.danger ? "#c04040" : "#6ab84e"}`,
                color: selectedAction.danger ? "#ff8080" : "#6ab84e",
                opacity: actionStatus === "loading" ? 0.6 : 1,
              }}>
              {actionStatus === "loading" ? "Executando…" : `Confirmar: ${selectedAction.label}`}
            </button>
          </div>
        )}

        {/* Ações sem input — botão direto */}
        {selectedAction && !selectedAction.needsReason && !selectedAction.needsFlag && !selectedAction.needsRole && (
          <button onClick={runPlayerAction} disabled={actionStatus === "loading"}
            style={{
              padding: "6px 12px", fontSize: 12, fontWeight: 700, borderRadius: 4, cursor: "pointer",
              background: selectedAction.danger ? "#5a1a1a" : "#1a3e1a",
              border: `1px solid ${selectedAction.danger ? "#c04040" : "#6ab84e"}`,
              color: selectedAction.danger ? "#ff8080" : "#6ab84e",
              opacity: actionStatus === "loading" ? 0.6 : 1, marginBottom: 8, width: "100%",
            }}>
            {actionStatus === "loading" ? "Executando…" : `Confirmar: ${selectedAction.label}`}
          </button>
        )}

        {/* Feedback */}
        {actionMsg && (
          <div style={{ fontSize: 11, padding: "6px 10px", borderRadius: 4, marginTop: 4,
            background: actionStatus === "ok" ? "rgba(106,184,78,0.12)" : "rgba(192,64,64,0.12)",
            border: `1px solid ${actionStatus === "ok" ? "#6ab84e" : "#c04040"}`,
            color: actionStatus === "ok" ? "#6ab84e" : "#ff8080",
          }}>{actionMsg}</div>
        )}
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      {playerModal}
      {/* ── Sidebar ── */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <img
              src="/crcon-assets/logo-2rb.png"
              alt="2RB"
              style={{ width: 44, height: 44, objectFit: "cover" }}
              onError={(e) => { e.target.src = "/crcon-assets/favicon.png"; }}
            />
          </div>
          <div>
            <div className="brand-title">HLL RCON</div>
            <div className="brand-sub">Command Center</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {MENU_ITEMS.map((item) => {
            const badge = menuBadgeCount(item.key);
            return (
              <button
                key={item.key}
                className={`nav-item ${menuKey === item.key ? "active" : ""}`}
                onClick={() => setMenuKey(item.key)}
              >
                <img className="nav-icon" src={item.icon} alt="" />
                <span className="nav-label">{item.label}</span>
                {badge > 0 && <span className="nav-badge">{badge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-status">
          <span className={`dot ${isOnline ? "ok" : "bad"}`} />
          <span>API {apiStatus}</span>
          <button
            className="btn-sm"
            style={{ marginLeft: "auto", padding: "2px 8px", fontSize: "10px" }}
            onClick={() => setLiveEnabled((v) => !v)}
          >
            {liveEnabled ? "Live ON" : "Live OFF"}
          </button>
        </div>
      </aside>

      {/* ── Main ── */}
      <main className="main">
        {/* ── Dashboard / Overview ── */}
        {tab === "overview" && (
          <>
            {/* Top command bar */}
            <div className="cmd-bar">
              <div className="cmd-left">
                <span className={`dot ${isOnline ? "ok" : "bad"}`} />
                <span className="cmd-server-name">
                  {header.server_name || overview.server_name || "SERVIDOR HLL #01"}
                </span>
                <span className="tag">{modeLabel}</span>
                <span className="tag">{currentMapName || "Mapa"}</span>
                <span className="tag">{formatClock(header.remaining_match_time || overview.remaining_match_time)}</span>
              </div>
              <div className="cmd-right">
                <div className="cmd-metric">
                  <span className="cmd-metric-label">Tick Rate</span>
                  <span className="cmd-metric-value">{tickrate || 60} Hz</span>
                </div>
                <div className="cmd-metric">
                  <span className="cmd-metric-label">Uptime</span>
                  <span className="cmd-metric-value white">{uptimeLabel}</span>
                </div>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-top">
                  <span className="kpi-label">Jogadores</span>
                  <img className="kpi-icon" src={`${HLL}/metrics/vips.png`} alt="" />
                </div>
                <div className="kpi-value green">{cards.online_players ?? totalPlayers}/{maxPlayers}</div>
                <div className="kpi-sub">{alliesCount} ALI · {axisCount} EIX</div>
              </div>

              <div className="kpi-card bad-accent">
                <div className="kpi-top">
                  <span className="kpi-label">Banimentos Hoje</span>
                  <img className="kpi-icon" src={`${HLL}/metrics/deaths.png`} alt="" />
                </div>
                <div className="kpi-value red">{bansToday}</div>
                <div className="kpi-sub">{Math.max(0, bansToday - 1)} permanente</div>
              </div>

              <div className="kpi-card bad-accent">
                <div className="kpi-top">
                  <span className="kpi-label">Kicks Hoje</span>
                  <img className="kpi-icon" src={`${HLL}/metrics/deaths.png`} alt="" />
                </div>
                <div className="kpi-value red">{cards.kicks_today ?? 0}</div>
                <div className="kpi-sub">por sessão</div>
              </div>


              <div className="kpi-card">
                <div className="kpi-top">
                  <span className="kpi-label">Tempo Restante</span>
                  <img className="kpi-icon" src={`${HLL}/metrics/combat.png`} alt="" />
                </div>
                <div className="kpi-value green">
                  {formatClock(header.remaining_match_time || overview.remaining_match_time)}
                </div>
                <div className="kpi-sub">{currentMapName || "mapa"} — {modeLabel}</div>
              </div>
            </div>


            {/* Players + Side column */}
            <div className="content-grid">
              {/* Players table */}
              <div className="panel" style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
                <div className="panel-head">
                  <h4 className="panel-title">Jogadores Online</h4>
                  <span className="panel-count">{players.length} em combate · {cards.online_players ?? totalPlayers}/{maxPlayers}</span>
                </div>
                <div className="table-wrap" style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Nome</th>
                        <th>Nível</th>
                        <th>Classe</th>
                        <th>K</th>
                        <th>D</th>
                        <th>Time</th>
                        <th>Ping</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(players.length ? players : [{ name: "Sem jogadores", iD: "-" }]).map((player, index) => {
                        const kills = pickNumber(player, ["kills", "k", "Kills"], 0);
                        const deaths = pickNumber(player, ["deaths", "d", "Deaths"], 0);
                        const ping = pickNumber(player, ["ping", "Ping"], 0);
                        const teamRaw = String(player.team || "").toLowerCase();
                        const team =
                          teamRaw.includes("all") ? "ALI" :
                          teamRaw.includes("axis") || teamRaw.includes("eix") ? "EIX" : "-";
                        return (
                          <tr key={`${player.iD || player.name}-${index}`}>
                            <td>{player.name || "-"}</td>
                            <td>{player.level || "-"}</td>
                            <td>
                              {(() => {
                                const icon = resolveRoleIcon(player.role);
                                return icon
                                  ? <img src={icon} alt={player.role} title={player.role} style={{ width: 18, height: 18, verticalAlign: "middle", opacity: 0.85 }} />
                                  : player.role || "-";
                              })()}
                            </td>
                            <td className="k-green">{kills}</td>
                            <td className="k-red">{deaths}</td>
                            <td className={team === "ALI" ? "team-ali" : team === "EIX" ? "team-axis" : ""}>{team}</td>
                            <td className={ping > 100 ? "k-red" : ping > 0 ? "k-green" : ""}>
                              {ping ? `${ping}ms` : "-"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Side column: Scoreboard + Logs + Chart + Avg */}
              <div className="side-col">
                <div className="panel">
                  <div className="panel-head">
                    <h4 className="panel-title">Placar</h4>
                    <span style={{ fontSize: 10, color: "var(--muted)" }}>{(() => { const m = String(currentMapName || "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()); return m; })()}</span>
                  </div>
                  {/* Objetivo bar */}
                  {(() => {
                    const aScore = Number(alliesScore || 0);
                    const xScore = Number(axisScore || 0);
                    const neutral = Math.max(0, 5 - aScore - xScore);
                    const chevrons = [...Array(aScore).fill("allies"), ...Array(neutral).fill("neutral"), ...Array(xScore).fill("axis")];
                    return (
                      <div style={{ display: "flex", gap: 3, margin: "6px 0 8px" }}>
                        {chevrons.map((side, i) => {
                          const bg = side === "allies" ? "#1a3a58" : side === "axis" ? "#581a1a" : "#111";
                          const border = side === "allies" ? "#4da8da" : side === "axis" ? "#c04040" : "#2a2a2a";
                          return <div key={i} style={{ flex: 1, height: 10, background: bg, border: `1px solid ${border}`, borderRadius: 2, opacity: side === "neutral" ? 0.5 : 1 }} />;
                        })}
                      </div>
                    );
                  })()}
                  <div className="scoreboard">
                    <div>
                      <div className="score-team-label team-ali">Aliados</div>
                      <div className="score-value team-ali">{alliesScore}</div>
                      <div className="score-sub">{alliesCount} jogadores</div>
                      <div className="score-sub">
                        {formatClock(header.remaining_match_time || overview.remaining_match_time)}
                      </div>
                    </div>
                    <div className="score-vs">VS</div>
                    <div>
                      <div className="score-team-label team-axis">Eixo</div>
                      <div className="score-value team-axis">{axisScore}</div>
                      <div className="score-sub">{axisCount} jogadores</div>
                    </div>
                  </div>
                </div>

                <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                  <div className="panel-head">
                    <h4 className="panel-title">Logs do Servidor</h4>
                    <span className="live-dot">● AO VIVO</span>
                  </div>
                  <div className="log-feed" style={{ flex: 1, maxHeight: "none" }}>
                    {serverLogs.map((entry, index) => {
                      const type = guessLogType(entry.text);
                      return (
                        <div className="log-entry" key={`${entry.stamp}-${index}`}>
                          <span className="log-time">{entry.stamp}</span>
                          <span className={`log-badge ${type}`}>{type}</span>
                          <span className="log-text">{entry.text}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Gráfico de players — sessão */}
                <div className="panel">
                  <div className="panel-head">
                    <h4 className="panel-title">Players — Sessão</h4>
                  </div>
                  {liveHistory.length < 2 ? (
                    <div className="chart-empty">Aguardando dados...</div>
                  ) : (
                    <ResponsiveContainer width="100%" height={100}>
                      <LineChart data={liveHistory} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e2a1e" vertical={false} />
                        <XAxis dataKey="time" tick={{ fill: "#506050", fontSize: 9 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                        <YAxis tick={{ fill: "#506050", fontSize: 9 }} axisLine={false} tickLine={false} allowDecimals={false} width={28} />
                        <Tooltip contentStyle={{ background: "#111511", border: "1px solid #243824", borderRadius: 6, fontSize: 11 }} labelStyle={{ color: "#6ab84e" }} itemStyle={{ color: "#b0c8a8" }} formatter={(v) => [v, "Players"]} />
                        <Line type="monotone" dataKey="players" stroke="#6ab84e" strokeWidth={2} dot={false} activeDot={{ r: 3, fill: "#6ab84e" }} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {/* Média de Players */}
                <div className="panel">
                  <div className="panel-head">
                    <h4 className="panel-title">Média de Players</h4>
                    <div className="period-tabs">
                      {["7d", "1m", "3m"].map((p) => (
                        <button key={p} className={`period-btn ${avgPeriod === p ? "active" : ""}`} onClick={() => setAvgPeriod(p)}>
                          {p === "7d" ? "7d" : p === "1m" ? "1m" : "3m"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <PlayerAvgStats period={avgPeriod} apiBase={apiBase} apiKey={apiKey} maxPlayers={maxPlayers} />
                </div>

                {/* Horário de Pico */}
                <div className="panel">
                  <div className="panel-head">
                    <h4 className="panel-title">Horário de Pico</h4>
                    <span className="panel-count">{peakHours.length > 0 ? `${String(peakHours.reduce((m, h) => h.avg > m.avg ? h : m, peakHours[0]).hour).padStart(2,"0")}h — pico` : "—"}</span>
                  </div>
                  {peakHours.length === 0 ? (
                    <div className="chart-empty">Dados insuficientes — aguardando snapshots...</div>
                  ) : (() => {
                    const maxAvg = Math.max(...peakHours.map(h => h.avg), 1);
                    const allHours = Array.from({ length: 24 }, (_, i) => {
                      const found = peakHours.find(h => h.hour === i);
                      return { hour: i, avg: found?.avg ?? 0, peak: found?.peak ?? 0 };
                    });
                    const peakHour = allHours.reduce((m, h) => h.avg > m.avg ? h : m, allHours[0]);
                    const top5 = [...allHours].filter(h => h.avg > 0).sort((a, b) => b.avg - a.avg).slice(0, 5);
                    return (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {/* Barras */}
                        <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 64, padding: "0 1px" }}>
                          {allHours.map(({ hour, avg, peak }) => {
                            const pct = maxAvg > 0 ? avg / maxAvg : 0;
                            const isPeak = hour === peakHour.hour;
                            const bg = isPeak ? "#6ab84e" : avg > maxAvg * 0.75 ? "#4a8834" : avg > 0 ? "#253825" : "#161616";
                            return (
                              <div key={hour} title={`${String(hour).padStart(2,"0")}h — Média: ${avg} jogadores · Pico: ${peak}`}
                                style={{ flex: 1, height: `${Math.max(pct * 100, avg > 0 ? 5 : 1)}%`, background: bg, borderRadius: "2px 2px 0 0", transition: "height 0.4s", position: "relative" }}>
                                {isPeak && avg > 0 && (
                                  <span style={{ position: "absolute", top: -14, left: "50%", transform: "translateX(-50%)", fontSize: 8, color: "#6ab84e", fontWeight: 800, whiteSpace: "nowrap" }}>{avg}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {/* Eixo X */}
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          {[0, 6, 12, 18, 23].map(h => (
                            <span key={h} style={{ fontSize: 9, color: "var(--muted)" }}>{String(h).padStart(2,"0")}h</span>
                          ))}
                        </div>
                        {/* Top 5 */}
                        <div style={{ display: "flex", gap: 5, paddingTop: 6, borderTop: "1px solid #1e1e1e" }}>
                          {top5.map(({ hour, avg, peak }) => {
                            const isPeak = hour === peakHour.hour;
                            return (
                              <div key={hour} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "6px 4px", background: isPeak ? "#0e1e0e" : "#0a120a", borderRadius: 5, border: `1px solid ${isPeak ? "#4a8834" : "#1e2a1e"}` }}>
                                <span style={{ fontSize: 11, color: isPeak ? "#6ab84e" : "#9ab890", fontWeight: 800, marginBottom: 4 }}>{String(hour).padStart(2,"0")}h</span>
                                <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.5px" }}>Média</span>
                                <span style={{ fontSize: 14, fontWeight: 800, color: isPeak ? "#6ab84e" : "#b0c8a8", lineHeight: 1.2 }}>{avg}</span>
                                <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.5px", marginTop: 3 }}>Pico</span>
                                <span style={{ fontSize: 11, fontWeight: 700, color: "#607860" }}>{peak}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Status do Servidor */}
                <div className="panel">
                  <div className="panel-head">
                    <h4 className="panel-title">Status do Servidor</h4>
                    <span style={{ fontSize: 10, fontWeight: 700, color: serverStatus?.online ? "var(--ok)" : "var(--bad)" }}>
                      ● {serverStatus?.online ? "Online" : serverStatus ? "Offline" : "—"}
                    </span>
                  </div>
                  {!serverStatus ? (
                    <div className="chart-empty">Aguardando...</div>
                  ) : !serverStatus.online ? (
                    <div className="chart-empty" style={{ color: "var(--bad)" }}>Sem conexão com CRCON</div>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, paddingTop: 2 }}>
                      {[
                        { label: "CPU", pct: serverStatus.cpu?.percent ?? 0, sub: `${serverStatus.cpu?.cores ?? "?"} cores` },
                        { label: "RAM", pct: serverStatus.ram?.percent ?? 0, sub: `${serverStatus.ram?.used ?? "?"}/${serverStatus.ram?.total ?? "?"} GB` },
                        { label: "Disco", pct: serverStatus.disk?.percent ?? 0, sub: `${serverStatus.disk?.used ?? "?"}/${serverStatus.disk?.total ?? "?"} GB` },
                      ].map(({ label, pct, sub }) => {
                        const color = pct > 85 ? "var(--bad)" : pct > 60 ? "#c8a840" : "var(--ok)";
                        return (
                          <div key={label} style={{ textAlign: "center" }}>
                            <div style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: 4 }}>{label}</div>
                            <div style={{ position: "relative", height: 4, background: "#1a1a1a", borderRadius: 2, marginBottom: 4 }}>
                              <div style={{ position: "absolute", left: 0, top: 0, height: "100%", width: `${Math.min(pct, 100)}%`, background: color, borderRadius: 2, transition: "width 0.4s" }} />
                            </div>
                            <div style={{ fontSize: 13, fontWeight: 700, color, lineHeight: 1, marginBottom: 2 }}>{pct}%</div>
                            <div style={{ fontSize: 9, color: "var(--muted)" }}>{sub}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* ── Jogadores ── */}
        {tab === "players" && (() => {
          const crconTotalPages = Math.max(1, Math.ceil(crconTotal / CRCON_PAGE_SIZE));
          function fmtPlaytime(s) {
            if (!s) return "—";
            const h = Math.floor(s / 3600);
            const m = Math.floor((s % 3600) / 60);
            return h > 0 ? `${h}h ${m}m` : `${m}m`;
          }
          function fmtLastSeen(ms) {
            if (!ms) return "—";
            const d = new Date(ms);
            return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" })
              + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
          }
          return (
            <div className="panel" style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
              <div className="panel-head">
                <h4 className="panel-title">Registros de Jogadores</h4>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    value={crconSearch}
                    onChange={(e) => { setCrconSearch(e.target.value); setCrconPage(1); }}
                    placeholder="Buscar por nome"
                    style={{ fontSize: 11, padding: "2px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0", width: 180 }}
                  />
                  <span className="panel-count">{crconLoading ? "…" : `${crconTotal} jogadores`}</span>
                  <button className="btn-sm" onClick={() => { setCrconPage(1); setCrconSearch(""); }}>↺</button>
                </div>
              </div>

              {/* Paginação */}
              {crconTotalPages > 1 && (
                <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "6px 0 4px", flexWrap: "wrap" }}>
                  <button className="btn-sm" disabled={crconPage <= 1} onClick={() => setCrconPage(p => p - 1)}>‹</button>
                  {Array.from({ length: crconTotalPages }, (_, i) => i + 1)
                    .filter(p => p === 1 || p === crconTotalPages || Math.abs(p - crconPage) <= 1)
                    .reduce((acc, p, i, arr) => { if (i > 0 && p - arr[i-1] > 1) acc.push("..."); acc.push(p); return acc; }, [])
                    .map((p, i) => p === "..." ? (
                      <span key={`e${i}`} style={{ color: "var(--muted)", padding: "0 2px" }}>…</span>
                    ) : (
                      <button key={p} className="btn-sm"
                        style={{ background: p === crconPage ? "#2a3e2a" : undefined, borderColor: p === crconPage ? "#6ab84e" : undefined }}
                        onClick={() => setCrconPage(p)}>{p}</button>
                    ))}
                  <button className="btn-sm" disabled={crconPage >= crconTotalPages} onClick={() => setCrconPage(p => p + 1)}>›</button>
                  <span style={{ color: "var(--muted)", fontSize: 10 }}>pág {crconPage}/{crconTotalPages}</span>
                </div>
              )}

              <div className="table-wrap" style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th>Steam ID</th>
                      <th style={{ textAlign: "center" }}>Sessões</th>
                      <th style={{ textAlign: "center" }}>Tempo</th>
                      <th style={{ textAlign: "center" }}>Kicks</th>
                      <th style={{ textAlign: "center" }}>Punições</th>
                      <th style={{ textAlign: "center" }}>TBan</th>
                      <th style={{ textAlign: "center" }}>PBan</th>
                      <th style={{ textAlign: "center" }}>VIP</th>
                      <th>Último acesso</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {crconLoading ? (
                      <tr><td colSpan={11} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>Carregando…</td></tr>
                    ) : crconPlayers.length === 0 ? (
                      <tr><td colSpan={11} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>Nenhum jogador encontrado</td></tr>
                    ) : crconPlayers.map((p) => {
                      const isBad = p.watchlist || p.blacklisted || p.permabans > 0;
                      return (
                        <tr key={p.player_id} style={isBad ? { background: "rgba(192,64,64,0.06)" } : undefined}>
                          <td style={{ color: "#c8e0c0", fontWeight: 500, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {p.watchlist && <span title="Watchlist" style={{ color: "#e0a020", marginRight: 4 }}>⚑</span>}
                            {p.blacklisted && <span title="Blacklisted" style={{ color: "#c04040", marginRight: 4 }}>✖</span>}
                            {p.vip && <span title="VIP" style={{ color: "#f0c040", marginRight: 4 }}>★</span>}
                            {p.name}
                          </td>
                          <td style={{ color: "var(--muted)", fontSize: 10 }}>{p.player_id || "—"}</td>
                          <td style={{ textAlign: "center", color: "var(--muted)" }}>{p.sessions}</td>
                          <td style={{ textAlign: "center", color: "#b0c8a8" }}>{fmtPlaytime(p.playtime_s)}</td>
                          <td style={{ textAlign: "center", color: p.kicks > 0 ? "#e0a020" : "var(--muted)" }}>{p.kicks || "—"}</td>
                          <td style={{ textAlign: "center", color: p.punishes > 0 ? "#e07030" : "var(--muted)" }}>{p.punishes || "—"}</td>
                          <td style={{ textAlign: "center", color: p.tempbans > 0 ? "#c04040" : "var(--muted)" }}>{p.tempbans || "—"}</td>
                          <td style={{ textAlign: "center", color: p.permabans > 0 ? "#ff4040" : "var(--muted)", fontWeight: p.permabans > 0 ? 700 : undefined }}>{p.permabans || "—"}</td>
                          <td style={{ color: "var(--muted)", fontSize: 10, whiteSpace: "nowrap" }}>{fmtLastSeen(p.last_seen)}</td>
                          <td>
                            <button className="btn-sm"
                              onClick={() => { setActionTarget(p); setActionType(null); setActionStatus("idle"); setActionMsg(""); }}
                              title="Ações">⋯</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {/* ── Moderação ── */}
        {tab === "moderation" && (() => {
          const SECTIONS = [
            { key: "monitor", label: "👁 Watchlist",   listPath: "watchlist" },
            { key: "vip",     label: "⭐ VIP",         listPath: "vips" },
            { key: "ban",     label: "⏱ Temp Bans",    listPath: "temp-bans" },
            { key: "perma",   label: "☠ Perma Bans",  listPath: "perma-bans" },
            { key: "flag",    label: "🚩 Flags",        listPath: null },
            { key: "outros",  label: "💬 Outros",       listPath: null },
          ];
          const curSection = SECTIONS.find(s => s.key === modSection) || SECTIONS[0];

          // quick-action sem modal: aplica direto de um item da lista
          async function quickAction(endpoint, payload, refreshSection) {
            try {
              const res = await fetch(`${apiBase}/crcon-action`, {
                method: "POST",
                headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
                body: JSON.stringify({ endpoint, payload }),
              });
              const data = await res.json();
              if (!res.ok || !data.ok) throw new Error(data.detail || "Erro");
              await loadModList(refreshSection);
            } catch (e) { alert(e.message); }
          }

          function fmtDate(s) {
            if (!s) return "—";
            return new Date(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
          }

          const addActions = ACTION_DEFS.filter(a => a.group === modSection);

          return (
            <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>

              {/* Coluna esquerda: lista gerenciável */}
              <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                {/* Tabs de seção */}
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 10 }}>
                  {SECTIONS.map(s => (
                    <button key={s.key} className="btn-sm"
                      style={{ background: modSection === s.key ? "#2a3e2a" : undefined, borderColor: modSection === s.key ? "#6ab84e" : undefined }}
                      onClick={() => { setModSection(s.key); setActionType(null); setActionStatus("idle"); setActionMsg(""); loadModList(s.key); }}>
                      {s.label}
                    </button>
                  ))}
                  <button className="btn-sm" style={{ marginLeft: "auto" }} onClick={() => loadModList(modSection)} title="Recarregar">↺</button>
                </div>

                {/* Lista */}
                <div style={{ flex: 1, overflowY: "auto" }}>
                  {modListLoading ? (
                    <div style={{ color: "var(--muted)", fontSize: 12, padding: 12 }}>Carregando…</div>
                  ) : !curSection.listPath ? (
                    <div style={{ color: "var(--muted)", fontSize: 12, padding: 12 }}>Use o painel à direita para aplicar ações.</div>
                  ) : modList.length === 0 ? (
                    <div style={{ color: "var(--muted)", fontSize: 12, padding: 12 }}>Nenhum registro encontrado.</div>
                  ) : (
                    <table style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Jogador</th>
                          {modSection === "vip" && <th>Expira</th>}
                          {(modSection === "ban" || modSection === "perma") && <><th>Motivo</th><th>Por</th><th>Data</th></>}
                          {modSection === "monitor" && <><th>Motivo</th><th>Por</th></>}
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {modList.map((item, i) => (
                          <tr key={item.player_id + i}>
                            <td>
                              <div style={{ fontWeight: 500, color: "#c8e0c0" }}>{item.name || "—"}</div>
                              <div style={{ fontSize: 9, color: "var(--muted)" }}>{item.player_id}</div>
                            </td>
                            {modSection === "vip" && (
                              <td style={{ color: "var(--muted)", fontSize: 11 }}>{fmtDate(item.expiration)}</td>
                            )}
                            {(modSection === "ban" || modSection === "perma") && (
                              <>
                                <td style={{ color: "#e0a020", fontSize: 11, maxWidth: 180 }}>{item.reason || "—"}</td>
                                <td style={{ color: "var(--muted)", fontSize: 11 }}>{item.by || "—"}</td>
                                <td style={{ color: "var(--muted)", fontSize: 10, whiteSpace: "nowrap" }}>{fmtDate(item.ban_time)}</td>
                              </>
                            )}
                            {modSection === "monitor" && (
                              <>
                                <td style={{ color: "#e0a020", fontSize: 11 }}>{item.reason || "—"}</td>
                                <td style={{ color: "var(--muted)", fontSize: 11 }}>{item.by || "—"}</td>
                              </>
                            )}
                            <td style={{ textAlign: "right" }}>
                              {modSection === "monitor" && (
                                <button className="btn-sm" style={{ color: "#e07030", borderColor: "#e07030" }}
                                  onClick={() => quickAction("unwatch_player", { player_id: item.player_id }, modSection)}>
                                  Remover
                                </button>
                              )}
                              {modSection === "vip" && (
                                <button className="btn-sm" style={{ color: "#e07030", borderColor: "#e07030" }}
                                  onClick={() => quickAction("remove_vip", { player_id: item.player_id }, modSection)}>
                                  Remover
                                </button>
                              )}
                              {(modSection === "ban" || modSection === "perma") && (
                                <button className="btn-sm" style={{ color: "#6ab84e", borderColor: "#6ab84e" }}
                                  onClick={() => quickAction("unban", { player_id: item.player_id }, modSection)}>
                                  Desbanir
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Coluna direita: busca + adicionar */}
              <div style={{ flex: "0 0 320px", display: "flex", flexDirection: "column", gap: 10 }}>

                {/* Busca */}
                <div className="panel">
                  <div className="panel-head"><h4 className="panel-title">Buscar Jogador</h4></div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input value={modSearch} onChange={e => setModSearch(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && searchModPlayer()}
                      placeholder="Nome…"
                      style={{ flex: 1, fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
                    <button className="btn-sm" onClick={searchModPlayer} disabled={modLoading}>{modLoading ? "…" : "Buscar"}</button>
                  </div>
                  {modResults.length > 0 && (
                    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 3 }}>
                      {modResults.map(p => (
                        <div key={p.player_id}
                          onClick={() => { setActionTarget(p); setActionType(null); setActionStatus("idle"); setActionMsg(""); }}
                          style={{ padding: "6px 10px", borderRadius: 4, cursor: "pointer",
                            background: actionTarget?.player_id === p.player_id ? "#1a3a1a" : "#0f1a0f",
                            border: `1px solid ${actionTarget?.player_id === p.player_id ? "#6ab84e" : "#1e2e1e"}` }}>
                          <div style={{ fontWeight: 600, color: "#c8e0c0", fontSize: 12 }}>
                            {p.watchlist && "⚑ "}{p.vip && "★ "}{p.name}
                          </div>
                          <div style={{ fontSize: 9, color: "var(--muted)" }}>{p.player_id}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Ações para o jogador selecionado */}
                {actionTarget && addActions.length > 0 && (
                  <div className="panel">
                    <div className="panel-head">
                      <h4 className="panel-title" style={{ fontSize: 12 }}>{actionTarget.name}</h4>
                      <button className="btn-sm" onClick={() => setActionTarget(null)}>✕</button>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {/* Botões de ação */}
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {addActions.map(a => (
                          <button key={a.key}
                            onClick={() => { setActionType(a.key); setActionStatus("idle"); setActionMsg(""); setActionReason(""); setActionFlag(""); setActionHours(2); setActionRole("support"); }}
                            style={{ padding: "5px 10px", fontSize: 11, borderRadius: 4, cursor: "pointer",
                              background: actionType === a.key ? (a.danger ? "#3a1a1a" : "#1a2e1a") : "#111811",
                              border: `1px solid ${actionType === a.key ? (a.danger ? "#c04040" : "#6ab84e") : "#243824"}`,
                              color: a.danger ? "#ff8080" : "#c8e0c0" }}>
                            {a.icon} {a.label}
                          </button>
                        ))}
                      </div>

                      {/* Inputs condicionais */}
                      {selectedAction && (
                        <>
                          {selectedAction.needsFlag && (
                            <input value={actionFlag} onChange={e => setActionFlag(e.target.value)}
                              placeholder="Flag" style={{ fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
                          )}
                          {selectedAction.needsHours && (
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <label style={{ fontSize: 11, color: "var(--muted)" }}>Horas:</label>
                              <input type="number" min={1} value={actionHours} onChange={e => setActionHours(e.target.value)}
                                style={{ width: 70, fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
                            </div>
                          )}
                          {selectedAction.needsRole && (
                            <select value={actionRole} onChange={e => setActionRole(e.target.value)}
                              style={{ fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }}>
                              <option value="support">Support</option>
                              <option value="junior">Junior</option>
                              <option value="senior">Senior</option>
                            </select>
                          )}
                          {selectedAction.needsReason && (
                            <input value={actionReason} onChange={e => setActionReason(e.target.value)}
                              placeholder={selectedAction.reasonLabel}
                              style={{ fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
                          )}
                          <button onClick={async () => { await runPlayerAction(); loadModList(modSection); }}
                            disabled={actionStatus === "loading"}
                            style={{ padding: "6px 12px", fontSize: 12, fontWeight: 700, borderRadius: 4, cursor: "pointer",
                              background: selectedAction.danger ? "#5a1a1a" : "#1a3e1a",
                              border: `1px solid ${selectedAction.danger ? "#c04040" : "#6ab84e"}`,
                              color: selectedAction.danger ? "#ff8080" : "#6ab84e",
                              opacity: actionStatus === "loading" ? 0.6 : 1 }}>
                            {actionStatus === "loading" ? "Executando…" : `✓ ${selectedAction.label}`}
                          </button>
                          {actionMsg && (
                            <div style={{ fontSize: 11, padding: "6px 10px", borderRadius: 4,
                              background: actionStatus === "ok" ? "rgba(106,184,78,0.1)" : "rgba(192,64,64,0.1)",
                              border: `1px solid ${actionStatus === "ok" ? "#6ab84e" : "#c04040"}`,
                              color: actionStatus === "ok" ? "#6ab84e" : "#ff8080" }}>{actionMsg}</div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* ── Mapas ── */}
        {tab === "mapsmgr" && (() => {
          const SECS = [
            { key: "change",     label: "Change Map" },
            { key: "rotation",   label: "Rotation" },
            { key: "objectives", label: "Objectives" },
            { key: "votemap",    label: "Votemap" },
          ];
          const crconBase = "http://158.220.100.17:7010";
          const GAME_MODES = ["offensive", "skirmish", "warfare"];
          const WEATHERS   = ["dawn", "day", "dusk", "night", "overcast", "rain"];

          function toggleSet(set, setFn, val) {
            const next = new Set(set);
            if (next.has(val)) next.delete(val); else next.add(val);
            setFn(next);
          }

          const filteredAvail = mapsAvailable.filter(m => {
            const gm  = (m.game_mode   || "").toLowerCase();
            const env = (m.environment || "").toLowerCase();
            if (mapsGameModes.size > 0 && !mapsGameModes.has(gm))  return false;
            if (mapsWeathers.size  > 0 && !mapsWeathers.has(env))  return false;
            if (mapsSearch) {
              const q = mapsSearch.toLowerCase();
              return (m.pretty_name || "").toLowerCase().includes(q);
            }
            return true;
          });

          const filterBar = (
            <div style={{ padding: "6px 0 8px", borderBottom: "1px solid #1a2a1a", display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.07em", minWidth: 68 }}>Game Mode</span>
                {GAME_MODES.map(gm => (
                  <label key={gm} style={{ display: "flex", alignItems: "center", gap: 3, cursor: "pointer" }}>
                    <input type="checkbox" checked={mapsGameModes.has(gm)}
                      onChange={() => toggleSet(mapsGameModes, setMapsGameModes, gm)}
                      style={{ accentColor: "#6ab84e", cursor: "pointer" }} />
                    <span style={{ fontSize: 10, textTransform: "uppercase", color: mapsGameModes.has(gm) ? "#c8e0c0" : "var(--muted)" }}>{gm}</span>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.07em", minWidth: 68 }}>Weather</span>
                {WEATHERS.map(w => (
                  <label key={w} style={{ display: "flex", alignItems: "center", gap: 3, cursor: "pointer" }}>
                    <input type="checkbox" checked={mapsWeathers.has(w)}
                      onChange={() => toggleSet(mapsWeathers, setMapsWeathers, w)}
                      style={{ accentColor: "#6ab84e", cursor: "pointer" }} />
                    <span style={{ fontSize: 10, textTransform: "uppercase", color: mapsWeathers.has(w) ? "#c8e0c0" : "var(--muted)" }}>{w}</span>
                  </label>
                ))}
              </div>
            </div>
          );

          const mapThumb = (imageN, sz = 52) => (
            <img src={imageN ? `/maps/${imageN}` : ""}
              alt=""
              style={{ width: sz, height: Math.round(sz * 0.6), objectFit: "cover", borderRadius: 3, flexShrink: 0, background: "#111" }}
              onError={e => {
                if (e.target.src.startsWith(window.location.origin + "/maps/")) {
                  e.target.src = `${crconBase}/static/maps/${imageN}`;
                } else {
                  e.target.style.display = "none";
                }
              }} />
          );

          const nextMap = mapsRotation.maps?.[mapsRotation.next_index] || null;

          const searchBar = (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 0 8px", borderBottom: "1px solid #1a2a1a" }}>
              <span style={{ color: "var(--muted)", fontSize: 13 }}>🔍</span>
              <input value={mapsSearch} onChange={e => setMapsSearch(e.target.value)}
                placeholder="Search maps..."
                style={{ flex: 1, fontSize: 12, padding: "4px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0" }} />
              {mapsSearch && <button className="btn-sm" style={{ fontSize: 10 }} onClick={() => setMapsSearch("")}>✕</button>}
            </div>
          );

          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minHeight: 0 }}>
              {/* Sub-tabs */}
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {SECS.map(s => (
                  <button key={s.key} className="btn-sm"
                    style={{ background: mapsSection === s.key ? "#2a3e2a" : undefined, borderColor: mapsSection === s.key ? "#6ab84e" : undefined, fontSize: 12, padding: "5px 16px" }}
                    onClick={() => { setMapsSection(s.key); setMapsSearch(""); }}>
                    {s.label}
                  </button>
                ))}
                <button className="btn-sm" style={{ marginLeft: "auto" }} onClick={() => loadMapsData(mapsSection)}>↺</button>
              </div>

              {mapsMsg && (
                <div style={{ fontSize: 12, padding: "6px 12px", borderRadius: 4,
                  background: mapsOk ? "rgba(106,184,78,0.1)" : "rgba(192,64,64,0.1)",
                  border: `1px solid ${mapsOk ? "#6ab84e" : "#c04040"}`,
                  color: mapsOk ? "#6ab84e" : "#ff8080" }}>{mapsMsg}</div>
              )}
              {mapsLoading && <div style={{ color: "var(--muted)", fontSize: 12 }}>Carregando…</div>}

              {/* ── Change Map ── */}
              {mapsSection === "change" && (
                <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>
                  {/* Left: map list */}
                  <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, gap: 0 }}>
                    {searchBar}
                    {filterBar}
                    <div style={{ flex: 1, overflowY: "auto" }}>
                      {filteredAvail.map(m => {
                        const isCurrent = mapsCurrent?.id === m.id;
                        const isSelected = mapsSelectedId === m.id;
                        return (
                          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px",
                            borderBottom: "1px solid #111a11",
                            background: isSelected ? "rgba(106,184,78,0.06)" : isCurrent ? "rgba(77,168,218,0.04)" : undefined }}>
                            {mapThumb(m.image_name)}
                            <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: isCurrent ? "#4da8da" : "#c8e0c0" }}>{m.pretty_name || m.id}</span>
                            <span style={{ fontSize: 10, color: "var(--muted)", minWidth: 60, textAlign: "center", textTransform: "uppercase" }}>{m.game_mode}</span>
                            <span style={{ fontSize: 10, color: "var(--muted)", minWidth: 52, textAlign: "center", textTransform: "uppercase" }}>{m.environment || "—"}</span>
                            <button
                              style={{ width: 30, height: 28, borderRadius: 4, border: "none", cursor: isCurrent ? "default" : "pointer",
                                background: isCurrent ? "#1e2e1e" : "#1a5c9a", color: isCurrent ? "#6ab84e" : "#fff",
                                display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, flexShrink: 0 }}
                              disabled={isCurrent}
                              onClick={() => setMapsSelectedId(m.id)}>
                              {isCurrent ? "✓" : "▶"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: sidebar */}
                  <div style={{ width: 270, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div className="panel">
                      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 8, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>Current map</div>
                      {mapsCurrent ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {mapThumb(mapsCurrent.image_name)}
                          <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c8e0c0" }}>{mapsCurrent.pretty_name}</span>
                          <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase" }}>{mapsCurrent.game_mode}</span>
                          <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", marginLeft: 4 }}>{mapsCurrent.environment}</span>
                          <div style={{ width: 28, height: 28, borderRadius: 4, background: "#1e2e1e", display: "flex", alignItems: "center", justifyContent: "center", color: "#6ab84e", fontSize: 14, flexShrink: 0 }}>🔄</div>
                        </div>
                      ) : <div style={{ color: "var(--muted)", fontSize: 12 }}>—</div>}
                    </div>

                    <div className="panel">
                      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 8, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>Next map</div>
                      {nextMap ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {mapThumb(nextMap.image_name)}
                          <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c8e0c0" }}>{nextMap.pretty_name}</span>
                          <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase" }}>{nextMap.game_mode}</span>
                          <span style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", marginLeft: 4 }}>{nextMap.environment}</span>
                          <div style={{ width: 28, height: 28, borderRadius: 4, background: "#1a3e5a", display: "flex", alignItems: "center", justifyContent: "center", color: "#4da8da", fontSize: 14, flexShrink: 0 }}>▶</div>
                        </div>
                      ) : <div style={{ color: "var(--muted)", fontSize: 12 }}>—</div>}
                    </div>

                    {mapsSelectedId && mapsSelectedId !== mapsCurrent?.id && (() => {
                      const sel = mapsAvailable.find(m => m.id === mapsSelectedId);
                      return (
                        <div className="panel">
                          <div style={{ fontSize: 12, color: "#c8e0c0", marginBottom: 10 }}>
                            Trocar para:<br /><strong style={{ color: "#6ab84e" }}>{sel?.pretty_name}</strong>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button onClick={() => { mapsAction("set_map", { map_name: mapsSelectedId }, "Mapa alterado!"); setMapsSelectedId(""); }}
                              style={{ flex: 1, padding: "6px 0", fontSize: 12, fontWeight: 700, borderRadius: 4,
                                background: "#1a3e1a", border: "1px solid #6ab84e", color: "#6ab84e", cursor: "pointer" }}>
                              ✓ Confirmar
                            </button>
                            <button onClick={() => setMapsSelectedId("")}
                              style={{ padding: "6px 10px", fontSize: 12, borderRadius: 4, width: "auto",
                                background: "transparent", border: "1px solid #333", color: "var(--muted)", cursor: "pointer" }}>
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* ── Rotation ── */}
              {mapsSection === "rotation" && (
                <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>
                  {/* Left: available maps */}
                  <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, gap: 0 }}>
                    {searchBar}
                    {filterBar}
                    <div style={{ flex: 1, overflowY: "auto" }}>
                      {filteredAvail.map(m => (
                        <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", borderBottom: "1px solid #111a11" }}>
                          {mapThumb(m.image_name)}
                          <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, color: "#c8e0c0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.pretty_name || m.id}</span>
                          <span style={{ fontSize: 10, color: "var(--muted)", width: 62, textAlign: "center", textTransform: "uppercase", flexShrink: 0 }}>{m.game_mode}</span>
                          <span style={{ fontSize: 10, color: "var(--muted)", width: 50, textAlign: "center", textTransform: "uppercase", flexShrink: 0 }}>{m.environment || "—"}</span>
                          <button
                            style={{ padding: "4px 14px", borderRadius: 4, border: "none", cursor: "pointer",
                              background: "#1a5c9a", color: "#fff", fontSize: 11, fontWeight: 700, flexShrink: 0, whiteSpace: "nowrap", width: "auto" }}
                            onClick={() => mapsAction("add_map_to_rotation", { map_name: m.id }, `${m.pretty_name} adicionado`)}>
                            + ADD
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right: rotation list */}
                  <div className="panel" style={{ width: 320, display: "flex", flexDirection: "column", minHeight: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                      <span style={{ fontWeight: 700, color: "#c8e0c0", fontSize: 13 }}>
                        Rotation ({mapsRotation.maps?.length || 0})
                      </span>
                      <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
                        <button className="btn-sm" title="Recarregar" onClick={() => loadMapsData("rotation")}>↺</button>
                        <button className="btn-sm" style={{ color: "#e07030", borderColor: "#e07030" }}
                          title="Limpar rotação"
                          onClick={() => { if (window.confirm("Limpar toda a rotação?")) mapsAction("set_map_rotation", { map_names: [] }, "Rotação limpa"); }}>
                          🗑
                        </button>
                      </div>
                    </div>
                    <div style={{ flex: 1, overflowY: "auto" }}>
                      {(mapsRotation.maps || []).map((m, i) => {
                        const isCurrent = i === mapsRotation.current_index;
                        const isNext    = i === mapsRotation.next_index;
                        return (
                          <div key={m.id + i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px",
                            borderBottom: "1px solid #111a11",
                            background: isCurrent ? "rgba(77,168,218,0.05)" : undefined }}>
                            <span style={{ color: "#333", fontSize: 14, cursor: "default", userSelect: "none" }}>⠿</span>
                            {mapThumb(m.image_name, 46)}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, color: isCurrent ? "#4da8da" : "#c8e0c0",
                                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {m.pretty_name}
                              </div>
                              <div style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase" }}>
                                {m.game_mode} · {m.environment}
                              </div>
                            </div>
                            {isCurrent && <span style={{ fontSize: 9, fontWeight: 700, color: "#4da8da", background: "#0a1e2a", border: "1px solid #1a3a5a", borderRadius: 3, padding: "1px 5px", flexShrink: 0 }}>Now</span>}
                            {isNext && !isCurrent && <span style={{ fontSize: 9, fontWeight: 700, color: "#6ab84e", background: "#0a2a14", border: "1px solid #1a4a2a", borderRadius: 3, padding: "1px 5px", flexShrink: 0 }}>Next</span>}
                            <button style={{ width: 22, height: 22, borderRadius: 3, border: "none", background: "transparent",
                              color: "#e07030", cursor: "pointer", fontSize: 13, flexShrink: 0 }}
                              onClick={() => mapsAction("remove_map_from_rotation", { map_name: m.id }, "Removido")}>
                              ✕
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ── Objectives ── */}
              {mapsSection === "objectives" && (() => {
                const mapBase   = mapsCurrent?.map?.id || "";
                const mapOrient = mapsCurrent?.map?.orientation || "vertical";
                const isHoriz   = mapOrient === "horizontal";
                const tacSrc    = mapBase ? `/tac-maps/${mapBase}.webp` : null;
                const SECTOR_LABELS = ["Aliados", "Setor 2", "Centro", "Setor 4", "Eixo"];

                // ── Vertical:   sector=row(0-4), position=col(1-3) → objRows[ri][ci-1]
                // ── Horizontal: sector=col(0-4), position=row(1-3) → objRows[ci][ri-1]
                function objName(ri, ci) {
                  return isHoriz ? (objRows[ci]?.[ri - 1] || null)
                                 : (objRows[ri]?.[ci - 1] || null);
                }

                // One selection per SECTOR (row for vert, col for horiz)
                function toggleCell(ri, ci) {
                  if (objGrid[ri]?.[ci] === null) return;
                  setObjGrid(prev => prev.map((row, r) =>
                    row.map((cell, c) => {
                      if (cell === null) return null;
                      if (isHoriz) {
                        // clear others in same col
                        if (c !== ci) return cell;
                        return r === ri ? (cell === true ? false : true) : false;
                      } else {
                        // clear others in same row
                        if (r !== ri) return cell;
                        return c === ci ? (cell === true ? false : true) : false;
                      }
                    })
                  ));
                  setObjMsg(""); setObjConfirm(false);
                }

                // sectorIdx = row (vert) or col (horiz)
                function selectByName(sectorIdx, name) {
                  setObjGrid(prev => prev.map((row, ri) =>
                    row.map((cell, ci) => {
                      if (cell === null) return null;
                      const sector = isHoriz ? ci : ri;
                      if (sector !== sectorIdx) return cell;
                      const n = objName(ri, ci);
                      return name ? n === name : false;
                    })
                  ));
                  setObjMsg(""); setObjConfirm(false);
                }

                // Returns [obj_sector0, obj_sector1, …, obj_sector4] (null = random)
                function buildPayload() {
                  return Array.from({length: 5}, (_, sectorIdx) => {
                    for (let ri = 0; ri < 5; ri++) {
                      for (let ci = 0; ci < 5; ci++) {
                        const sector = isHoriz ? ci : ri;
                        if (sector === sectorIdx && objGrid[ri]?.[ci] === true) {
                          return objName(ri, ci);
                        }
                      }
                    }
                    return null;
                  });
                }

                async function applyLayout() {
                  setObjMsg(""); setObjConfirm(false);
                  try {
                    const rc = (objAdjacent ? 1 : 0) + (objNoLine ? 2 : 0);
                    const res = await fetch(`${apiBase}/crcon-action`, {
                      method: "POST",
                      headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
                      body: JSON.stringify({
                        endpoint: "set_game_layout",
                        payload: { objectives: buildPayload(), random_constraints: rc },
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok || !data.ok) throw new Error(data.detail || "Erro");
                    setObjOk(true);
                    setObjMsg("Layout aplicado com sucesso!");
                  } catch(e) {
                    setObjOk(false);
                    setObjMsg(e.message);
                  }
                }

                // Right-panel: get selected name and available options for sector sectorIdx
                function sectorInfo(sectorIdx) {
                  let selName = "";
                  const available = [];
                  for (let ri = 0; ri < 5; ri++) {
                    for (let ci = 0; ci < 5; ci++) {
                      const sector = isHoriz ? ci : ri;
                      if (sector !== sectorIdx) continue;
                      const cell = objGrid[ri]?.[ci];
                      if (cell === null) continue;
                      const n = objName(ri, ci);
                      if (n) available.push(n);
                      if (cell === true && n) selName = n;
                    }
                  }
                  return { selName, available };
                }

                return (
                  <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>

                    {/* Left: tac-map + 5×5 grid overlay */}
                    <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                      <div className="panel-head">
                        <h4 className="panel-title">{mapsCurrent?.pretty_name || "Objetivos"}</h4>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button className="btn-sm" onClick={() => setObjZoom(z => Math.max(z - 1, -2))} title="Reduzir">−</button>
                          <button className="btn-sm" onClick={() => setObjZoom(z => z + 1)} title="Ampliar">+</button>
                          <button className="btn-sm" onClick={() => loadMapsData("objectives")}>↺</button>
                        </div>
                      </div>

                      {objMsg && (
                        <div style={{
                          fontSize: 11, padding: "5px 10px", borderRadius: 4, marginBottom: 8,
                          background: objOk ? "rgba(106,184,78,0.1)" : "rgba(192,64,64,0.1)",
                          border: `1px solid ${objOk ? "#6ab84e" : "#c04040"}`,
                          color: objOk ? "#6ab84e" : "#ff8080",
                        }}>{objMsg}</div>
                      )}

                      {objRows.length === 0 ? (
                        <div style={{ color: "var(--muted)", fontSize: 12 }}>
                          Objetivos não disponíveis para este modo de jogo.
                        </div>
                      ) : (
                        <div style={{
                          flex: 1, overflowY: "auto", display: "flex",
                          justifyContent: "center", alignItems: "center",
                          padding: isHoriz ? "32px 8px 8px 8px" : "8px 8px 8px 72px",
                        }}>
                          <div style={{ position: "relative", width: "100%", maxWidth: Math.max(200, (isHoriz ? 880 : 380) + objZoom * 120) }}>
                            {/* Tac-map image */}
                            {tacSrc ? (
                              <img src={tacSrc} alt={mapBase}
                                style={{ width: "100%", display: "block", borderRadius: 6, opacity: 0.82 }}
                                onError={e => { e.target.style.opacity = "0"; }} />
                            ) : (
                              <div style={{ width: "100%", paddingBottom: isHoriz ? "56%" : "100%", background: "#0a140a", borderRadius: 6 }} />
                            )}

                            {/* 5×5 grid overlay */}
                            <div style={{
                              position: "absolute", inset: 0,
                              display: "grid",
                              gridTemplateColumns: "repeat(5, 1fr)",
                              gridTemplateRows: "repeat(5, 1fr)",
                              borderRadius: 6,
                            }}>
                              {objGrid.map((row, ri) =>
                                row.map((cell, ci) => {
                                  const name   = objName(ri, ci);
                                  const isNull = cell === null;
                                  const isSel  = cell === true;
                                  const shortN = name ? name.split("_").pop() : "";
                                  return (
                                    <div key={`${ri}-${ci}`}
                                      title={name || ""}
                                      onClick={() => !isNull && toggleCell(ri, ci)}
                                      style={{
                                        cursor: isNull ? "default" : "pointer",
                                        background: isNull
                                          ? "repeating-linear-gradient(45deg,rgba(0,0,0,0.75) 0,rgba(0,0,0,0.75) 2px,transparent 0,transparent 7px)"
                                          : isSel
                                            ? "rgba(106,184,78,0.52)"
                                            : "transparent",
                                        border: isNull
                                          ? "1px solid rgba(0,0,0,0.3)"
                                          : isSel
                                            ? "2px solid #6ab84e"
                                            : "1px solid rgba(255,255,255,0.1)",
                                        opacity: isNull ? 1 : isSel ? 1 : 0.45,
                                        display: "flex", alignItems: "center", justifyContent: "center",
                                        transition: "all 0.12s",
                                        boxShadow: isSel ? "inset 0 0 10px rgba(106,184,78,0.35)" : "none",
                                        overflow: "hidden", borderRadius: 2,
                                      }}>
                                      {!isNull && (
                                        <span style={{
                                          fontSize: 8, fontWeight: 700,
                                          color: isSel ? "#fff" : "rgba(255,255,255,0.8)",
                                          textTransform: "uppercase", letterSpacing: "0.03em",
                                          textAlign: "center", lineHeight: 1.1, padding: "1px 2px",
                                          textShadow: "0 0 4px rgba(0,0,0,0.95)",
                                        }}>
                                          {shortN}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>

                            {/* Vertical map: sector labels LEFT of map */}
                            {!isHoriz && SECTOR_LABELS.map((lbl, ri) => (
                              <div key={ri} style={{
                                position: "absolute",
                                top: `${(ri / 5) * 100}%`, height: "20%",
                                left: -70, width: 66,
                                display: "flex", alignItems: "center", justifyContent: "flex-end",
                                fontSize: 9, color: "rgba(255,255,255,0.4)", fontWeight: 600,
                                textTransform: "uppercase", letterSpacing: "0.04em",
                                whiteSpace: "nowrap", pointerEvents: "none",
                              }}>
                                {lbl}
                              </div>
                            ))}

                            {/* Horizontal map: sector labels BELOW the map */}
                            {isHoriz && SECTOR_LABELS.map((lbl, ci) => (
                              <div key={ci} style={{
                                position: "absolute",
                                bottom: -20, left: `${(ci / 5) * 100}%`, width: "20%",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                fontSize: 9, color: "rgba(255,255,255,0.4)", fontWeight: 600,
                                textTransform: "uppercase", letterSpacing: "0.04em",
                                whiteSpace: "nowrap", pointerEvents: "none",
                              }}>
                                {lbl}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right: Select by name + random criteria + confirm */}
                    <div className="panel" style={{ width: 268, display: "flex", flexDirection: "column", gap: 8, overflowY: "auto" }}>
                      <div className="panel-head">
                        <h4 className="panel-title">Select by name</h4>
                      </div>

                      {/* 5 sector dropdowns */}
                      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                        {Array.from({length: 5}, (_, sectorIdx) => {
                          const { selName, available } = sectorInfo(sectorIdx);
                          return (
                            <div key={sectorIdx}>
                              <div style={{ fontSize: 10, color: "var(--muted)", marginBottom: 3, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                                Objective #{sectorIdx + 1} — {SECTOR_LABELS[sectorIdx]}
                              </div>
                              <select
                                value={selName}
                                onChange={e => selectByName(sectorIdx, e.target.value || null)}
                                style={{
                                  width: "100%", padding: "5px 8px", borderRadius: 4,
                                  background: selName ? "rgba(106,184,78,0.08)" : "#0e1e0e",
                                  border: `1px solid ${selName ? "#3a6a2a" : "#2a3a2a"}`,
                                  color: selName ? "#6ab84e" : "var(--muted)",
                                  fontSize: 11,
                                }}>
                                <option value="">— Random —</option>
                                {available.map(name => (
                                  <option key={name} value={name}>{name.replace(/_/g, " ")}</option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>

                      <div style={{ borderTop: "1px solid #1a2a1a", margin: "4px 0" }} />

                      {/* Random criteria */}
                      <div>
                        <div style={{ fontSize: 10, color: "var(--muted)", marginBottom: 7, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                          Random fields criteria
                        </div>
                        <label style={{ display: "flex", alignItems: "flex-start", gap: 7, fontSize: 11, color: "var(--text)", cursor: "pointer", marginBottom: 6 }}>
                          <input type="checkbox" checked={objAdjacent} onChange={e => setObjAdjacent(e.target.checked)}
                            style={{ width: "auto", marginTop: 1, accentColor: "#6ab84e", cursor: "pointer" }} />
                          Objectives must be adjacent
                        </label>
                        <label style={{ display: "flex", alignItems: "flex-start", gap: 7, fontSize: 11, color: "var(--text)", cursor: "pointer" }}>
                          <input type="checkbox" checked={objNoLine} onChange={e => setObjNoLine(e.target.checked)}
                            style={{ width: "auto", marginTop: 1, accentColor: "#6ab84e", cursor: "pointer" }} />
                          Objectives must not be aligned in a straight line
                        </label>
                      </div>

                      <div style={{ borderTop: "1px solid #1a2a1a", margin: "4px 0" }} />

                      {/* Confirm */}
                      {!objConfirm ? (
                        <button
                          style={{
                            width: "100%", padding: "9px 0", borderRadius: 4, border: "none", cursor: "pointer",
                            background: "#1a3e1a", color: "#6ab84e", fontWeight: 700, fontSize: 13,
                          }}
                          onClick={() => setObjConfirm(true)}>
                          Apply
                        </button>
                      ) : (
                        <>
                          <div style={{
                            fontSize: 11, color: "#ffb040", padding: "6px 10px", borderRadius: 4,
                            background: "rgba(255,160,40,0.1)", border: "1px solid rgba(255,160,40,0.3)",
                          }}>
                            ⚠ Isso reinicia o mapa imediatamente!
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button style={{
                              flex: 1, padding: "8px 0", borderRadius: 4, border: "none", cursor: "pointer",
                              background: "#3a1010", color: "#ff8080", fontWeight: 700, fontSize: 12,
                            }} onClick={applyLayout}>
                              ✓ Confirmar
                            </button>
                            <button style={{
                              padding: "8px 12px", borderRadius: 4, cursor: "pointer",
                              background: "transparent", border: "1px solid #333", color: "var(--muted)", fontSize: 12, width: "auto",
                            }} onClick={() => setObjConfirm(false)}>
                              ✕
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                  </div>
                );
              })()}

              {/* ── Votemap ── */}
              {mapsSection === "votemap" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minHeight: 0 }}>
                  {/* Votemap sub-tabs */}
                  <div style={{ display: "flex", gap: 0, borderBottom: "2px solid #1a2a1a" }}>
                    {[["status", "Status"], ["whitelist", "Map Whitelist"], ["config", "Settings"]].map(([k, l]) => (
                      <button key={k}
                        style={{ padding: "6px 20px", fontSize: 12, background: "transparent", border: "none",
                          borderBottom: mapsVoteTab === k ? "2px solid #6ab84e" : "2px solid transparent",
                          color: mapsVoteTab === k ? "#c8e0c0" : "var(--muted)", cursor: "pointer", marginBottom: -2 }}
                        onClick={() => setMapsVoteTab(k)}>{l}
                      </button>
                    ))}
                  </div>

                  {/* Status */}
                  {mapsVoteTab === "status" && (
                    <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>
                      {/* Vote list */}
                      <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                        <div style={{ flex: 1, overflowY: "auto" }}>
                          {mapsVoteStatus.length === 0 ? (
                            <div style={{ color: "var(--muted)", fontSize: 12, padding: "8px 0" }}>Nenhuma votação em andamento.</div>
                          ) : mapsVoteStatus.map((v, i) => {
                            const md = v.map;
                            const votes = v.voters?.length || 0;
                            const maxVotes = Math.max(1, ...mapsVoteStatus.map(x => x.voters?.length || 0));
                            return (
                              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderBottom: "1px solid #111a11" }}>
                                {mapThumb(md?.image_name)}
                                <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c8e0c0" }}>{md?.pretty_name || md?.id || "—"}</span>
                                <span style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", minWidth: 56 }}>{md?.game_mode}</span>
                                <span style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", minWidth: 48 }}>{md?.environment}</span>
                                <span style={{ fontSize: 11, color: "var(--muted)", minWidth: 58, textAlign: "right" }}>Votes: {votes}</span>
                                <div style={{ width: 70, height: 4, background: "#1a1a1a", borderRadius: 2 }}>
                                  <div style={{ height: "100%", width: `${(votes / maxVotes) * 100}%`, background: "#6ab84e", borderRadius: 2 }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Status sidebar */}
                      <div className="panel" style={{ width: 260 }}>
                        {mapsVoteConfig && (
                          <>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                              <span style={{ width: 9, height: 9, borderRadius: "50%", background: mapsVoteConfig.enabled ? "#4ab84e" : "#666", flexShrink: 0, display: "inline-block" }} />
                              <span style={{ fontWeight: 700, fontSize: 14, color: "#c8e0c0" }}>
                                {mapsVoteConfig.enabled ? "ENABLED" : "DISABLED"}
                              </span>
                            </div>
                            {mapsVoteStatus[0]?.map && (
                              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 14 }}>
                                Next map: <span style={{ color: "#c8e0c0" }}>{mapsVoteStatus[0].map.pretty_name}</span>
                              </div>
                            )}
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                              <button style={{ padding: "8px 12px", borderRadius: 4, border: "none", cursor: "pointer",
                                background: mapsVoteConfig.enabled ? "#3a1010" : "#0a2a0a",
                                color: mapsVoteConfig.enabled ? "#ff8080" : "#6ab84e",
                                fontWeight: 700, fontSize: 12, textAlign: "left" }}
                                onClick={() => mapsAction("set_votemap_config",
                                  { ...mapsVoteConfig, enabled: !mapsVoteConfig.enabled },
                                  mapsVoteConfig.enabled ? "Votemap desativado" : "Votemap ativado")}>
                                {mapsVoteConfig.enabled ? "🔴 DISABLE" : "🟢 ENABLE"} votemap
                              </button>
                              <div style={{ fontSize: 10, color: "var(--muted)" }}>
                                Reset de votação instável no CRCON v11.
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Map Whitelist */}
                  {mapsVoteTab === "whitelist" && (
                    <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>
                      {/* Available to add */}
                      <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, gap: 0 }}>
                        {searchBar}
                        {filterBar}
                        <div style={{ flex: 1, overflowY: "auto" }}>
                          {filteredAvail.map(m => {
                            const inWL = mapsVoteWL.includes(m.id);
                            return (
                              <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", borderBottom: "1px solid #111a11" }}>
                                {mapThumb(m.image_name)}
                                <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c8e0c0" }}>{m.pretty_name || m.id}</span>
                                <span style={{ fontSize: 10, color: "var(--muted)", width: 62, textAlign: "center", textTransform: "uppercase", flexShrink: 0 }}>{m.game_mode}</span>
                                <span style={{ fontSize: 10, color: "var(--muted)", width: 50, textAlign: "center", textTransform: "uppercase", flexShrink: 0 }}>{m.environment || "—"}</span>
                                {inWL ? (
                                  <span style={{ fontSize: 10, color: "#6ab84e", width: 62, textAlign: "center", flexShrink: 0 }}>✓ Added</span>
                                ) : (
                                  <button
                                    style={{ padding: "4px 14px", borderRadius: 4, border: "none", cursor: "pointer",
                                      background: "#1a5c9a", color: "#fff", fontSize: 11, fontWeight: 700, flexShrink: 0, whiteSpace: "nowrap", width: "auto" }}
                                    onClick={() => mapsAction("set_votemap_whitelist", { map_names: [...mapsVoteWL, m.id] }, "Whitelist atualizada")}>
                                    + ADD
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Whitelist + VoteGarantido column */}
                      <div style={{ width: 320, display: "flex", flexDirection: "column", gap: 10, minHeight: 0 }}>

                        {/* Whitelist panel */}
                        <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                            <span style={{ fontWeight: 700, color: "#c8e0c0", fontSize: 13 }}>Whitelist ({mapsVoteWL.length})</span>
                            <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
                              <button className="btn-sm" onClick={() => loadMapsData("votemap")}>↺</button>
                              <button className="btn-sm" style={{ color: "#e07030", borderColor: "#e07030" }}
                                onClick={() => { if (window.confirm("Limpar toda a whitelist?")) mapsAction("set_votemap_whitelist", { map_names: [] }, "Whitelist limpa"); }}>
                                🗑
                              </button>
                            </div>
                          </div>
                          <div style={{ flex: 1, overflowY: "auto" }}>
                            {mapsVoteWL.map((mapId, i) => {
                              const md = mapsAvailable.find(m => m.id === mapId);
                              const inVG = voteGarantido.includes(mapId);
                              return (
                                <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 8px", borderBottom: "1px solid #111a11" }}>
                                  {mapThumb(md?.image_name || "", 46)}
                                  <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c8e0c0" }}>{md?.pretty_name || mapId}</span>
                                  <button style={{ width: 20, height: 20, borderRadius: 2, border: "none", background: "transparent",
                                    color: inVG ? "#f0c040" : "#444", cursor: "pointer", fontSize: 13, flexShrink: 0, width: "auto", padding: 0 }}
                                    title={inVG ? "Remover do VoteGarantido" : "Adicionar ao VoteGarantido"}
                                    onClick={() => {
                                      if (inVG) setVoteGarantido(voteGarantido.filter(id => id !== mapId));
                                      else setVoteGarantido([...voteGarantido, mapId]);
                                    }}>⭐</button>
                                  <button style={{ width: 22, height: 22, borderRadius: 3, border: "none", background: "transparent",
                                    color: "#e07030", cursor: "pointer", fontSize: 14, flexShrink: 0 }}
                                    onClick={() => {
                                      const newWL = mapsVoteWL.filter((_, j) => j !== i);
                                      mapsAction("set_votemap_whitelist", { map_names: newWL }, "Whitelist atualizada");
                                    }}>✕</button>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* VoteGarantido card */}
                        {(() => {
                          const autoOn = vgStatus?.enabled === true;
                          const phase  = vgStatus?.phase || "idle";
                          const pick   = vgStatus?.current_pick;
                          const pickMap = mapsAvailable.find(m => m.id === pick);

                          const phaseLabel = {
                            idle:    { text: "Aguardando fim do vote…", color: "#888" },
                            applied: { text: "Whitelist definida — aguardando vote iniciar", color: "#f0c040" },
                            voting:  { text: "Vote ativo — whitelist restaurada", color: "#6ab84e" },
                          }[phase] || { text: phase, color: "#888" };

                          async function toggleAuto() {
                            setVgAutoLoading(true);
                            try {
                              const res = await fetch(`${apiBase}/vg/config`, {
                                method: "POST",
                                headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
                                body: JSON.stringify({ enabled: !autoOn, maps: voteGarantido }),
                              });
                              const data = await res.json();
                              setVgStatus(s => ({ ...s, enabled: data.enabled, phase: data.state }));
                              // atualiza status completo
                              const s2 = await fetch(`${apiBase}/vg/status`, { headers: { "x-api-key": apiKey } }).then(r => r.json());
                              setVgStatus(s2);
                            } finally { setVgAutoLoading(false); }
                          }

                          async function refreshVgStatus() {
                            try {
                              const s = await fetch(`${apiBase}/vg/status`, { headers: { "x-api-key": apiKey } }).then(r => r.json());
                              setVgStatus(s);
                            } catch { /* ignore */ }
                          }

                          return (
                            <div className="panel" style={{ flexShrink: 0 }}>
                              {/* Header */}
                              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                                <span style={{ fontSize: 11, fontWeight: 700, color: "#f0c040" }}>⭐ VoteGarantido</span>
                                <span className="panel-count">{voteGarantido.length}</span>
                                <button className="btn-sm" style={{ marginLeft: "auto" }} onClick={refreshVgStatus}>↺</button>
                              </div>

                              {/* Lista de mapas VG */}
                              {voteGarantido.length === 0 ? (
                                <div style={{ fontSize: 11, color: "var(--muted)", padding: "4px 0 8px" }}>
                                  Marque mapas favoritos com ⭐ na whitelist acima.
                                </div>
                              ) : (
                                <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 10, maxHeight: 110, overflowY: "auto" }}>
                                  {voteGarantido.map((mapId, i) => {
                                    const md = mapsAvailable.find(m => m.id === mapId);
                                    const isActive = pick === mapId;
                                    return (
                                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, padding: "3px 6px", borderRadius: 3,
                                        background: isActive ? "rgba(240,192,64,0.12)" : "#0f1a0f",
                                        border: `1px solid ${isActive ? "#f0c040" : "#1e2e1e"}` }}>
                                        <span style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: isActive ? 700 : 500,
                                          color: isActive ? "#f0c040" : "#c8e0c0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                          {isActive ? "🎯 " : ""}{md?.pretty_name || mapId}
                                        </span>
                                        {!autoOn && (
                                          <button style={{ border: "none", background: "transparent", color: "#555",
                                            cursor: "pointer", fontSize: 12, padding: 0, width: "auto" }}
                                            onClick={() => setVoteGarantido(voteGarantido.filter((_, j) => j !== i))}>✕</button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Status automático */}
                              {autoOn && (
                                <div style={{ marginBottom: 10 }}>
                                  <div style={{ fontSize: 11, color: phaseLabel.color, marginBottom: 4 }}>
                                    ● {phaseLabel.text}
                                  </div>
                                  {pick && (
                                    <div style={{ fontSize: 11, color: "#c8e0c0" }}>
                                      Sorteado: <strong style={{ color: "#f0c040" }}>{pickMap?.pretty_name || pick}</strong>
                                    </div>
                                  )}
                                  {/* Log */}
                                  {vgStatus?.log?.length > 0 && (
                                    <div style={{ marginTop: 6, maxHeight: 70, overflowY: "auto",
                                      background: "#070f07", borderRadius: 3, padding: "4px 6px" }}>
                                      {vgStatus.log.map((l, i) => (
                                        <div key={i} style={{ fontSize: 9, color: "var(--muted)", fontFamily: "monospace" }}>{l}</div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Toggle automático */}
                              {voteGarantido.length > 0 && (
                                <button
                                  disabled={vgAutoLoading}
                                  style={{ width: "100%", padding: "8px 0", borderRadius: 4, border: "none", cursor: "pointer",
                                    fontWeight: 700, fontSize: 12,
                                    background: autoOn ? "#3a1010" : "#1e1530",
                                    color: autoOn ? "#ff8080" : "#c080ff" }}
                                  onClick={toggleAuto}>
                                  {vgAutoLoading ? "…" : autoOn ? "⏹ Desativar Automático" : "▶ Ativar Automático"}
                                </button>
                              )}
                            </div>
                          );
                        })()}

                      </div>
                    </div>
                  )}

                  {/* Settings */}
                  {mapsVoteTab === "config" && mapsVoteConfig && (
                    <div style={{ flex: 1, overflowY: "auto" }}>
                      <div className="panel" style={{ maxWidth: 560 }}>
                        <div className="panel-head"><h4 className="panel-title">Configuração Votemap</h4></div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {[
                            ["Ativo",                    mapsVoteConfig.enabled ? "Sim" : "Não"],
                            ["Método padrão",            mapsVoteConfig.default_method],
                            ["Opções Warfare",           mapsVoteConfig.num_warfare_options],
                            ["Opções Offensive",         mapsVoteConfig.num_offensive_options],
                            ["Opções Control Skirmish",  mapsVoteConfig.num_skirmish_control_options],
                            ["Excluir últimos jogados",  mapsVoteConfig.number_last_played_to_exclude],
                            ["Freq. lembrete (min)",     mapsVoteConfig.votemap_reminder_frequency_minutes],
                            ["Permitir opt-out",         mapsVoteConfig.allow_opt_out ? "Sim" : "Não"],
                            ["Padrão pode ser offensive",mapsVoteConfig.allow_default_to_offensive ? "Sim" : "Não"],
                            ["Padrão pode ser skirmish", mapsVoteConfig.allow_default_to_skirmish ? "Sim" : "Não"],
                            ["Consecutivo offensive",    mapsVoteConfig.allow_consecutive_offensives ? "Sim" : "Não"],
                            ["Consecutivo skirmish",     mapsVoteConfig.allow_consecutive_skirmishes ? "Sim" : "Não"],
                          ].map(([label, value]) => (
                            <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
                              fontSize: 12, padding: "5px 0", borderBottom: "1px solid #1a2a1a" }}>
                              <span style={{ color: "var(--muted)" }}>{label}</span>
                              <span style={{ color: "#c8e0c0", fontWeight: 500 }}>{String(value ?? "—")}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* ── Partidas ── */}
        {tab === "matches" && (
          <>
            {/* Cards das últimas partidas */}
            <div style={{ display: "flex", gap: 8, marginBottom: 12, overflowX: "auto", paddingBottom: 4 }}>
              {matches.slice(0, 6).map((m) => {
                const isSelected = selectedMatch?.id === m.id;
                const a = m.allied_score ?? 0;
                const x = m.axis_score ?? 0;
                const alliesWon = a > x;
                return (
                  <div
                    key={m.id}
                    onClick={() => loadMatchDetail(m)}
                    style={{
                      flex: "0 0 170px", background: isSelected ? "#1a2e1a" : "#0f1a0f",
                      border: `1px solid ${isSelected ? "#6ab84e" : "#1e2e1e"}`,
                      borderRadius: 6, padding: "10px 12px", cursor: "pointer",
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#c8e0c0", marginBottom: 2 }}>
                      {m.map_name || m.map_id || "—"}
                    </div>
                    <div style={{ fontSize: 10, color: "var(--muted)", marginBottom: 6 }}>
                      {m.start ? m.start.replace("T", " ").slice(11, 16) : "--:--"}
                      {" · "}{matchDuration(m.start, m.end)}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>
                      <span style={{ color: alliesWon ? "#4da8da" : "#888" }}>{a}</span>
                      <span style={{ color: "#555", margin: "0 4px" }}>:</span>
                      <span style={{ color: !alliesWon && x > a ? "#c04040" : "#888" }}>{x}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tabela + detalhe */}
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              {/* Tabela de partidas */}
              <div className="panel" style={{ flex: 1, minWidth: 0 }}>
                <div className="panel-head">
                  <h4 className="panel-title">Histórico de Jogos</h4>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    {importStatus && <span style={{ fontSize: 10, color: "var(--muted)" }}>{importStatus}</span>}
                    <span className="panel-count">{matches.length}</span>
                    <button className="btn-sm" onClick={importMatches}>Importar</button>
                    <button className="btn-sm" onClick={loadMatches}>↺</button>
                  </div>
                </div>

                {/* Paginação */}
                {matchTotalPages > 1 && (
                  <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "6px 0 4px", flexWrap: "wrap" }}>
                    <button className="btn-sm" disabled={matchPage <= 1} onClick={() => setMatchPage(p => p - 1)}>‹</button>
                    {Array.from({ length: matchTotalPages }, (_, i) => i + 1)
                      .filter(p => p === 1 || p === matchTotalPages || Math.abs(p - matchPage) <= 1)
                      .reduce((acc, p, i, arr) => { if (i > 0 && p - arr[i-1] > 1) acc.push("..."); acc.push(p); return acc; }, [])
                      .map((p, i) => p === "..." ? (
                        <span key={`e${i}`} style={{ color: "var(--muted)", padding: "0 2px" }}>…</span>
                      ) : (
                        <button key={p} className="btn-sm"
                          style={{ background: p === matchPage ? "#2a3e2a" : undefined, borderColor: p === matchPage ? "#6ab84e" : undefined }}
                          onClick={() => setMatchPage(p)}>{p}</button>
                      ))}
                    <button className="btn-sm" disabled={matchPage >= matchTotalPages} onClick={() => setMatchPage(p => p + 1)}>›</button>
                    <span style={{ color: "var(--muted)", fontSize: 10 }}>Próximo</span>
                  </div>
                )}

                <div className="table-wrap" style={{ maxHeight: "calc(100vh - 310px)", overflowY: "auto" }}>
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Mapa</th>
                        <th>Clima</th>
                        <th>Modo</th>
                        <th>Resultado</th>
                        <th>Dia da semana</th>
                        <th>Início</th>
                        <th>Duração</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedMatches.map((m) => {
                        const isSelected = selectedMatch?.id === m.id;
                        const a = m.allied_score ?? 0;
                        const x = m.axis_score ?? 0;
                        const alliesWon = a > x;
                        return (
                          <tr
                            key={m.id}
                            onClick={() => loadMatchDetail(m)}
                            style={{
                              cursor: "pointer",
                              background: isSelected ? "#1a2e1a" : "transparent",
                              borderLeft: isSelected ? "2px solid #6ab84e" : "2px solid transparent",
                            }}
                          >
                            <td style={{ color: "#c8a040", fontWeight: 700 }}>{m.crcon_id ?? m.id}</td>
                            <td style={{ fontWeight: 600, color: "#c8e0c0" }}>{m.map_name || m.map_id || "—"}</td>
                            <td style={{ fontSize: 14 }}>{mapClima(m.map_id)}</td>
                            <td style={{ color: "var(--muted)" }}>{parseMapMode(m.map_id)}</td>
                            <td>
                              <span style={{ color: alliesWon ? "#4da8da" : "#888", fontWeight: 600 }}>{a}</span>
                              <span style={{ color: "#555", margin: "0 3px" }}>-</span>
                              <span style={{ color: !alliesWon && x > a ? "#c04040" : "#888", fontWeight: 600 }}>{x}</span>
                            </td>
                            <td style={{ color: "var(--muted)" }}>{matchDow(m.start)}</td>
                            <td style={{ color: "var(--muted)" }}>{m.start ? m.start.replace("T", " ").slice(0, 16) : "—"}</td>
                            <td style={{ color: "var(--muted)" }}>{matchDuration(m.start, m.end)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Painel de detalhe da partida selecionada */}
              {selectedMatch && (
                <div style={{ flex: "0 0 520px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
                  {/* Header da partida */}
                  <div className="panel">
                    <div className="panel-head">
                      <h4 className="panel-title">{selectedMatch.map_name || selectedMatch.map_id}</h4>
                      <div style={{ display: "flex", gap: 4 }}>
                        <button className="btn-sm"
                          style={{ background: matchDetailView === "players" ? "#2a3e2a" : undefined, borderColor: matchDetailView === "players" ? "#6ab84e" : undefined }}
                          onClick={() => setMatchDetailView("players")} title="Jogadores">⊞</button>
                        <button className="btn-sm"
                          style={{ background: matchDetailView === "stats" ? "#2a3e2a" : undefined, borderColor: matchDetailView === "stats" ? "#6ab84e" : undefined }}
                          onClick={() => setMatchDetailView("stats")} title="Abates por tipo">⌃</button>
                      </div>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0 4px" }}>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 9, color: "#4da8da", fontWeight: 700, letterSpacing: 1 }}>ALIADOS</div>
                        <div style={{ fontSize: 26, fontWeight: 900, color: "#4da8da", lineHeight: 1 }}>{selectedMatch.allied_score ?? "?"}</div>
                      </div>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 10, color: "var(--muted)" }}>{matchDuration(selectedMatch.start, selectedMatch.end)}</div>
                        <div style={{ fontSize: 9, color: "var(--muted)" }}>{selectedMatch.start?.replace("T", " ").slice(0, 16)}</div>
                      </div>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 9, color: "#c04040", fontWeight: 700, letterSpacing: 1 }}>EIXO</div>
                        <div style={{ fontSize: 26, fontWeight: 900, color: "#c04040", lineHeight: 1 }}>{selectedMatch.axis_score ?? "?"}</div>
                      </div>
                    </div>
                    {/* Gráfico top kills */}
                    {matchPlayers.length > 0 && matchDetailView === "players" && (
                      <div style={{ marginTop: 4 }}>
                        <ResponsiveContainer width="100%" height={120}>
                          <BarChart data={matchPlayers.slice(0, 15)} margin={{ top: 18, right: 8, left: -20, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e2a1e" vertical={false} />
                            <XAxis dataKey="player_name" tick={{ fill: "#506050", fontSize: 8 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: "#506050", fontSize: 10 }} axisLine={false} tickLine={false} width={28} />
                            <Tooltip
                              contentStyle={{ background: "#111511", border: "1px solid #243824", borderRadius: 6, fontSize: 11 }}
                              formatter={(v, _n, props) => {
                                const t = String(props?.payload?.team || "").toLowerCase();
                                const side = t.includes("alli") ? "Aliados" : t.includes("axis") ? "Eixo" : "—";
                                return [v, `Abates · ${side}`];
                              }}
                            />
                            <Bar dataKey="kills" name="kills" radius={[2,2,0,0]} isAnimationActive={false}
                              label={{ position: "top", fontSize: 8, fill: "#c8e0c0", fontWeight: 700 }}>
                              {matchPlayers.slice(0, 15).map((p) => {
                                const t = String(p.team || "").toLowerCase();
                                const isAlli = t.includes("alli") || t === "1";
                                return <Cell key={p.player_id} fill={isAlli ? "#4da8da" : "#c04040"} />;
                              })}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  {/* Tabela de jogadores / Abates por tipo */}
                  <div className="panel" style={{ flex: 1, minHeight: 0 }}>
                    <div className="panel-head">
                      <h4 className="panel-title">{matchDetailView === "players" ? "Jogadores" : "Abates por tipo"}</h4>
                      <span className="panel-count">{matchPlayers.length}</span>
                    </div>
                    {matchPlayers.length === 0 ? (
                      <div style={{ color: "var(--muted)", fontSize: 12, padding: "12px 0" }}>
                        Sem dados de jogadores. Reimporte.
                      </div>
                    ) : matchDetailView === "players" ? (
                      <div className="table-wrap" style={{ maxHeight: "calc(100vh - 480px)", overflowY: "auto" }}>
                        <table>
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Time</th>
                              <th>Jogador</th>
                              <th>Nível</th>
                              <th>Abates</th>
                              <th>Mortes</th>
                              <th>K/D</th>
                              <th>TK</th>
                              <th>Score</th>
                            </tr>
                          </thead>
                          <tbody>
                            {matchPlayers.map((p, i) => {
                              const isAllies = String(p.team || "").toLowerCase().includes("alli") || p.team === "1";
                              return (
                                <tr key={`${p.player_id}-${i}`}>
                                  <td style={{ color: "var(--muted)" }}>{i + 1}</td>
                                  <td>
                                    <span style={{
                                      display: "inline-block", width: 8, height: 8, borderRadius: "50%",
                                      background: isAllies ? "#4da8da" : "#c04040",
                                    }} />
                                  </td>
                                  <td style={{ color: "#c8e0c0", fontWeight: 500 }}>{p.player_name || "—"}</td>
                                  <td>{p.level || "—"}</td>
                                  <td style={{ color: "#6ab84e", fontWeight: 600 }}>{p.kills}</td>
                                  <td style={{ color: "#c06060" }}>{p.deaths}</td>
                                  <td style={{ color: p.kd >= 1 ? "#6ab84e" : "#c06060" }}>{Number(p.kd).toFixed(2)}</td>
                                  <td style={{ color: p.teamkills > 0 ? "#e0844a" : "var(--muted)" }}>{p.teamkills}</td>
                                  <td>{p.score}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (() => {
                      const wstats = buildWeaponStats(matchPlayers);
                      const maxVal = Math.max(1, ...WEAPON_CAT_KEYS.flatMap(k => [wstats.allies[k] || 0, wstats.axis[k] || 0]));
                      return (
                        <div style={{ maxHeight: "calc(100vh - 380px)", overflowY: "auto" }}>
                          {WEAPON_CAT_KEYS.map((cat) => {
                            const a = wstats.allies[cat] || 0;
                            const x = wstats.axis[cat] || 0;
                            if (a === 0 && x === 0) return null;
                            return (
                              <div key={cat} style={{ marginBottom: 10 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, marginBottom: 3 }}>
                                  <span style={{ fontWeight: 600, color: "#c8e0c0" }}>{WEAPON_CAT_LABELS[cat]}</span>
                                  <span style={{ color: "var(--muted)" }}>({a} vs {x})</span>
                                </div>
                                <div style={{ display: "flex", gap: 1, height: 8, borderRadius: 2, overflow: "hidden", background: "#0a1a0a" }}>
                                  <div style={{ width: `${(a / maxVal) * 100}%`, background: "#4da8da", minWidth: a > 0 ? 2 : 0 }} />
                                  <div style={{ width: `${(x / maxVal) * 100}%`, background: "#c04040", minWidth: x > 0 ? 2 : 0 }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Estatísticas de Jogadores ── */}
        {tab === "maps" && (
          <div className="panel">
            <div className="panel-head">
              <h4 className="panel-title">Tributo aos Jogadores</h4>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  value={leaderboardSearch}
                  onChange={(e) => setLeaderboardSearch(e.target.value)}
                  placeholder="Buscar jogador…"
                  style={{ fontSize: 11, padding: "2px 8px", background: "#0a140a", border: "1px solid #243824", borderRadius: 4, color: "#c8e0c0", width: 160 }}
                />
                <span className="panel-count">{leaderboard.length}</span>
                <button className="btn-sm" onClick={loadLeaderboard}>↺</button>
              </div>
            </div>
            {leaderboard.length === 0 ? (
              <div style={{ padding: 32, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
                Nenhum dado. Importe partidas na aba Partidas.
              </div>
            ) : (
              <div className="table-wrap" style={{ maxHeight: "calc(100vh - 180px)", overflowY: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Jogador</th>
                      <th>Partidas</th>
                      <th>Total Abates</th>
                      <th>Total Mortes</th>
                      <th>K/D Médio</th>
                      <th>Melhor Partida</th>
                      <th>TK</th>
                      <th>Score Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboard
                      .filter((p) => {
                        const term = leaderboardSearch.trim().toLowerCase();
                        return !term || String(p.player_name || "").toLowerCase().includes(term);
                      })
                      .map((p, i) => (
                        <tr key={p.player_id || i}>
                          <td style={{ color: "var(--muted)" }}>{i + 1}</td>
                          <td style={{ color: "#c8e0c0", fontWeight: 600 }}>{p.player_name || "—"}</td>
                          <td style={{ color: "var(--muted)" }}>{p.matches}</td>
                          <td style={{ color: "#6ab84e", fontWeight: 700 }}>{p.kills}</td>
                          <td style={{ color: "#c06060" }}>{p.deaths}</td>
                          <td style={{ color: p.avg_kd >= 1 ? "#6ab84e" : "#c06060" }}>{Number(p.avg_kd).toFixed(2)}</td>
                          <td style={{ color: "#c8a040", fontWeight: 600 }}>{p.best_kills}</td>
                          <td style={{ color: p.teamkills > 0 ? "#e0844a" : "var(--muted)" }}>{p.teamkills}</td>
                          <td>{p.score}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── Automod ── */}
        {tab === "actions" && (
          <>
            <div className="card">
              <h3>Mensagem para Todos</h3>
              <input value={messageAll} onChange={(e) => setMessageAll(e.target.value)} placeholder="Mensagem global" />
              <button style={{ marginTop: 8 }} onClick={onMessageAll}>Enviar para todos</button>
            </div>

            <div className="card">
              <h3>Message / Punish / Kick</h3>
              <div className="three-col">
                <input value={msgPlayerId} onChange={(e) => setMsgPlayerId(e.target.value)} placeholder="Player ID" />
                <input value={msgText} onChange={(e) => setMsgText(e.target.value)} placeholder="Mensagem" />
                <button onClick={onMessagePlayer}>Enviar</button>
              </div>
              <div className="three-col section-mt">
                <input value={pkPlayerId} onChange={(e) => setPkPlayerId(e.target.value)} placeholder="Player ID" />
                <input value={pkReason} onChange={(e) => setPkReason(e.target.value)} placeholder="Motivo" />
                <div className="inline-actions">
                  <button onClick={onPunish}>Punish</button>
                  <button onClick={onKick}>Kick</button>
                </div>
              </div>
            </div>

            <div className="card">
              <h3>Ban Management</h3>
              <div className="three-col">
                <input value={banPlayerId} onChange={(e) => setBanPlayerId(e.target.value)} placeholder="Player ID" />
                <input value={banReason} onChange={(e) => setBanReason(e.target.value)} placeholder="Motivo" />
                <input
                  type="number"
                  min={1}
                  value={banHours}
                  onChange={(e) => setBanHours(Number(e.target.value || 2))}
                  placeholder="Horas"
                />
              </div>
              <div className="inline-actions section-mt">
                <button onClick={onTempBan}>Temp Ban</button>
                <button onClick={onPermaBan}>Perma Ban</button>
                <button onClick={onRemoveTempBan}>Remove Temp</button>
                <button onClick={onRemovePermaBan}>Remove Perma</button>
              </div>
            </div>

            <div className="card">
              <h3>Saída</h3>
              <pre>{lastOutput}</pre>
            </div>
          </>
        )}

        {/* ── Raw Command ── */}
        {tab === "raw" && (
          <div className="card">
            <h3>Raw Command</h3>
            <div className="three-col">
              <input value={rawName} onChange={(e) => setRawName(e.target.value)} placeholder="Name" />
              <input
                type="number"
                min={1}
                value={rawVersion}
                onChange={(e) => setRawVersion(Number(e.target.value || 2))}
                placeholder="Version"
              />
              <span className="pill" style={{ alignSelf: "center" }}>Use com cuidado</span>
            </div>
            <textarea value={rawContent} onChange={(e) => setRawContent(e.target.value)} />
            <button onClick={onRawCommand}>Executar Raw</button>
            <pre style={{ marginTop: 10 }}>{lastOutput}</pre>
          </div>
        )}

        {/* ── Configurações ── */}
        {tab === "settings" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minHeight: 0 }}>

            {/* Sub-tabs */}
            <div style={{ display: "flex", gap: 0, borderBottom: "2px solid #1a2a1a" }}>
              {[["connection", "Conexão"], ["general", "Geral do Servidor"]].map(([k, l]) => (
                <button key={k} onClick={() => {
                  setSettingsSubTab(k);
                  if (k === "general" && !genSettings) loadGenSettings();
                }} style={{
                  padding: "7px 20px", fontSize: 12, background: "transparent", border: "none",
                  borderBottom: settingsSubTab === k ? "2px solid #6ab84e" : "2px solid transparent",
                  color: settingsSubTab === k ? "#6ab84e" : "var(--muted)",
                  fontWeight: settingsSubTab === k ? 700 : 400, cursor: "pointer",
                  marginBottom: -2, width: "auto",
                }}>{l}</button>
              ))}
            </div>

            {/* ── Sub-tab: Conexão ── */}
            {settingsSubTab === "connection" && (
              <div className="card">
                <h3>Configurações da Conexão</h3>
                <div className="settings-grid">
                  <div>
                    <label>API Base URL</label>
                    <input value={apiBase} onChange={(e) => setApiBase(e.target.value)} placeholder="http://127.0.0.1:18080" />
                  </div>
                  <div>
                    <label>X-API-Key</label>
                    <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="chave da API" type="password" />
                  </div>
                  <div>
                    <label>Refresh (s)</label>
                    <input type="number" min={1} value={refreshSeconds} onChange={(e) => setRefreshSeconds(Number(e.target.value || 5))} />
                  </div>
                  <div style={{ alignSelf: "end" }}>
                    <span className={`pill ${apiStatus === "Conectada" ? "ok" : "bad"}`}>API {apiStatus}</span>
                  </div>
                  <div style={{ alignSelf: "end" }}>
                    <button onClick={saveConfig}>Salvar</button>
                  </div>
                  <div className="status-row">
                    <span className={`pill ${liveEnabled ? "ok" : "bad"}`}>{liveEnabled ? "Live ON" : "Live OFF"}</span>
                    <button className="btn-sm" style={{ width: "auto" }} onClick={() => setLiveEnabled((v) => !v)}>
                      {liveEnabled ? "Pausar" : "Retomar"}
                    </button>
                    <span style={{ marginLeft: "auto", color: "var(--muted)", fontSize: 11 }}>
                      Versão: {versionInfo}
                    </span>
                  </div>
                </div>
                <pre style={{ marginTop: 10 }}>{lastOutput}</pre>
              </div>
            )}

            {/* ── Sub-tab: Geral do Servidor ── */}
            {settingsSubTab === "general" && (() => {
              const gs = genSettings || {};
              const vk = vkAutoConfig || {};

              const C = { bg: "#0d1a0d", border: "1px solid #1e2e1e", radius: 6, p: "12px 14px" };

              const MARKS = {
                team_switch_cooldown:  [0,5,10,15,20,25,30],
                idle_autokick_time:    [0,20,40,60,80,100,120,140,160,180,200],
                max_ping_autokick:     [0,500,1000,1500,2000],
                queue_length:          [0,1,2,3,4,5,6],
                vip_slots_num:         [0,20,40,60,80,100],
                autobalance_threshold: [0,10,20,30,40,50],
              };

              function Toggle({ value, onChange }) {
                return (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                    <div onClick={() => onChange(!value)} style={{
                      width: 44, height: 22, borderRadius: 11, cursor: "pointer", position: "relative",
                      background: value ? "#2a6e1a" : "#1a2a1a",
                      border: `1px solid ${value ? "#6ab84e" : "#3a4a3a"}`, transition: "all 0.2s",
                    }}>
                      <div style={{
                        position: "absolute", top: 2, left: value ? 22 : 2,
                        width: 16, height: 16, borderRadius: 8,
                        background: value ? "#6ab84e" : "#3a4a3a", transition: "left 0.2s",
                      }} />
                    </div>
                    <span style={{ fontSize: 12, color: value ? "#6ab84e" : "var(--muted)", fontWeight: 600 }}>
                      {value ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                );
              }

              function SaveBtn({ onClick }) {
                return (
                  <button onClick={onClick} style={{
                    padding: "5px 14px", borderRadius: 4, border: "none", cursor: "pointer",
                    background: "#1a3e1a", color: "#6ab84e", fontWeight: 700, fontSize: 11, width: "auto",
                  }}>💾 Salvar</button>
                );
              }

              function CardHead({ title, sub, onSave }) {
                return (
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 10 }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>{title}</div>
                      <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>{sub}</div>
                    </div>
                    {onSave && <SaveBtn onClick={onSave} />}
                  </div>
                );
              }

              function SliderCard({ title, sub, help, value, onChange, min, max, step = 1, endpoint, payloadKey, settingKey }) {
                const marks = MARKS[settingKey] || [];
                return (
                  <div style={{ background: C.bg, border: C.border, borderRadius: C.radius, padding: C.p }}>
                    <CardHead title={title} sub={sub}
                      onSave={() => saveGenSetting(endpoint, { [payloadKey]: value }, title)} />
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <input type="range" min={min} max={max} step={step} value={value}
                        onChange={e => onChange(Number(e.target.value))}
                        style={{ flex: 1, accentColor: "#6ab84e", cursor: "pointer", width: "auto" }} />
                      <input type="number" min={min} max={max} step={step} value={value}
                        onChange={e => onChange(Math.max(min, Math.min(max, Number(e.target.value))))}
                        style={{ width: 52, padding: "2px 4px", textAlign: "right", fontSize: 12,
                          background: "transparent", border: "none", color: "var(--text)", fontWeight: 700 }} />
                    </div>
                    {marks.length > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 2px", marginTop: 1 }}>
                        {marks.map(m => <span key={m} style={{ fontSize: 9, color: "var(--muted)" }}>{m}</span>)}
                      </div>
                    )}
                    {help && <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 5 }}>{help}</div>}
                  </div>
                );
              }

              function ToggleCard({ title, sub, help, value, onChange, endpoint, payloadKey }) {
                return (
                  <div style={{ background: C.bg, border: C.border, borderRadius: C.radius, padding: C.p }}>
                    <CardHead title={title} sub={sub}
                      onSave={() => saveGenSetting(endpoint, { [payloadKey]: value }, title)} />
                    <Toggle value={value} onChange={onChange} />
                    {help && <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 6 }}>{help}</div>}
                  </div>
                );
              }

              return (
                <div style={{ flex: 1, overflowY: "auto" }}>
                  {/* Toolbar */}
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                    <button onClick={loadGenSettings} disabled={genLoading}
                      style={{ padding: "5px 14px", borderRadius: 4, border: "none", cursor: "pointer",
                        background: "#1a3e1a", color: "#6ab84e", fontWeight: 700, fontSize: 11, width: "auto" }}>
                      {genLoading ? "Carregando…" : "↺ Recarregar"}
                    </button>
                    {genMsg && <span style={{ fontSize: 11, color: genOk ? "#6ab84e" : "#ff8080" }}>{genMsg}</span>}
                  </div>

                  {!genSettings && !genLoading && (
                    <div style={{ color: "var(--muted)", fontSize: 12 }}>
                      Clique em "Recarregar" para carregar as configurações do servidor.
                    </div>
                  )}

                  {genSettings && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>

                      {/* ── Coluna esquerda ── */}
                      <SliderCard title="Team Switch Cooldown"
                        sub="Time players must wait before switching teams" help="0 to disable"
                        settingKey="team_switch_cooldown" value={gs.team_switch_cooldown ?? 0}
                        onChange={v => setGenSettings(s => ({ ...s, team_switch_cooldown: v }))}
                        min={0} max={30} endpoint="set_team_switch_cooldown" payloadKey="minutes" />

                      <SliderCard title="Max Ping Autokick"
                        sub="Maximum ping allowed before auto-kicking players" help="0 to disable"
                        settingKey="max_ping_autokick" value={gs.max_ping_autokick ?? 0}
                        onChange={v => setGenSettings(s => ({ ...s, max_ping_autokick: v }))}
                        min={0} max={2000} step={10} endpoint="set_max_ping_autokick" payloadKey="max_ms" />

                      <SliderCard title="Queue Length"
                        sub="Maximum number of players in queue" help="Recommended value: 6"
                        settingKey="queue_length" value={gs.queue_length ?? 6}
                        onChange={v => setGenSettings(s => ({ ...s, queue_length: v }))}
                        min={0} max={6} endpoint="set_queue_length" payloadKey="value" />

                      <SliderCard title="VIP Slots"
                        sub="Number of reserved slots for VIP players" help="Recommended value: 1-2"
                        settingKey="vip_slots_num" value={gs.vip_slots_num ?? 0}
                        onChange={v => setGenSettings(s => ({ ...s, vip_slots_num: v }))}
                        min={0} max={100} endpoint="set_vip_slots_num" payloadKey="value" />

                      <ToggleCard title="Autobalance"
                        sub="Enable automatic team balancing"
                        help="Autobalance will automatically move players around to balance the teams."
                        value={!!gs.autobalance_enabled}
                        onChange={v => setGenSettings(s => ({ ...s, autobalance_enabled: v }))}
                        endpoint="set_autobalance_enabled" payloadKey="value" />

                      <SliderCard title="Autobalance Threshold"
                        sub="Maximum team size difference before balancing" help="0 means the teams must match exactly"
                        settingKey="autobalance_threshold" value={gs.autobalance_threshold ?? 0}
                        onChange={v => setGenSettings(s => ({ ...s, autobalance_threshold: v }))}
                        min={0} max={50} endpoint="set_autobalance_threshold" payloadKey="max_diff" />

                      <SliderCard title="Idle Autokick Time"
                        sub="Time before idle players are auto-kicked" help="0 to disable"
                        settingKey="idle_autokick_time" value={gs.idle_autokick_time ?? 0}
                        onChange={v => setGenSettings(s => ({ ...s, idle_autokick_time: v }))}
                        min={0} max={200} step={10} endpoint="set_idle_autokick_time" payloadKey="minutes" />

                      <ToggleCard title="Votekick"
                        sub="Enable player voting to kick other players"
                        value={!!gs.votekick_enabled}
                        onChange={v => setGenSettings(s => ({ ...s, votekick_enabled: v }))}
                        endpoint="set_votekick_enabled" payloadKey="value" />

                      {/* Votekick Thresholds */}
                      <div style={{ background: C.bg, border: C.border, borderRadius: C.radius, padding: C.p }}>
                        <CardHead title="Votekick Thresholds"
                          sub="Vote requirements based on player count"
                          onSave={() => saveGenSetting("set_votekick_thresholds", { threshold_pairs: vkThresh }, "Votekick Thresholds")} />
                        <div style={{ display: "flex", gap: 6, marginBottom: 5 }}>
                          <span style={{ flex: 4, fontSize: 10, color: "var(--muted)", fontWeight: 700, textTransform: "uppercase" }}>Min. players</span>
                          <span style={{ flex: 1, fontSize: 10, color: "var(--muted)", fontWeight: 700, textTransform: "uppercase" }}>Votes</span>
                          <span style={{ width: 22 }} />
                        </div>
                        {vkThresh.map(([players, votes], i) => {
                          const isLast = i === vkThresh.length - 1;
                          const isFirst = i === 0;
                          const disabled = isFirst || !isLast;
                          const inputStyle = (dis) => ({
                            padding: "4px 6px", fontSize: 11, background: dis ? "#060e06" : "#0a160a",
                            border: "1px solid #2a3a2a", borderRadius: 4, color: dis ? "var(--muted)" : "var(--text)",
                            textAlign: "center", opacity: dis ? 0.5 : 1,
                          });
                          return (
                            <div key={i} style={{ display: "flex", gap: 6, marginBottom: 4 }}>
                              <input type="number" min={0} value={players} disabled={disabled}
                                onChange={e => setVkThresh(t => t.map((r, j) => j === i ? [Number(e.target.value), r[1]] : r))}
                                style={{ flex: 4, ...inputStyle(disabled) }} />
                              <input type="number" min={1} value={votes} disabled={disabled}
                                onChange={e => setVkThresh(t => t.map((r, j) => j === i ? [r[0], Number(e.target.value)] : r))}
                                style={{ flex: 1, ...inputStyle(disabled) }} />
                              <button onClick={() => setVkThresh(t => t.filter((_, j) => j !== i))}
                                style={{ width: 22, padding: 0, borderRadius: 4, border: "none", cursor: "pointer",
                                  background: "#2a0808", color: "#ff8080", fontSize: 12, fontWeight: 700 }}>✕</button>
                            </div>
                          );
                        })}
                        {(!vkThresh.length || vkThresh[vkThresh.length - 1][0] < 50) && (
                          <button onClick={() => {
                            const last = vkThresh.length > 0 ? Math.max(vkThresh[vkThresh.length - 1][0], 1) + 1 : 0;
                            setVkThresh(t => [...t, [last, 1]]);
                          }} style={{ marginTop: 6, padding: "4px 10px", borderRadius: 4, border: "1px solid #2a3a2a",
                            cursor: "pointer", background: "transparent", color: "var(--muted)", fontSize: 11, width: "auto" }}>
                            + Add Threshold
                          </button>
                        )}
                        <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 8 }}>
                          Set the number of votes required to kick a player based on the number of players in the team. The first field defines the minimum number of players in the team, and the second field defines the number of votes required. Reasonable values are [0, 1], [10, 5], [25, 12], [50, 20].
                        </div>
                      </div>

                      {/* Auto Votekick Settings */}
                      <div style={{ background: C.bg, border: C.border, borderRadius: C.radius, padding: C.p }}>
                        <CardHead title="Auto Votekick Settings"
                          sub="Automatically toggle votekick based on moderator availability"
                          onSave={() => saveGenSetting("set_votekick_autotoggle_config", {
                            enabled: !!vk.enabled,
                            minimum_ingame_mods: vk.minimum_ingame_mods ?? 0,
                            minimum_online_mods: vk.minimum_online_mods ?? 0,
                            condition: vk.condition || "AND",
                          }, "Auto Votekick")} />

                        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>Auto Votekick Toggle</div>
                        <Toggle value={!!vk.enabled} onChange={v => setVkAutoConfig(c => ({ ...c, enabled: v }))} />

                        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", margin: "14px 0 6px" }}>Auto Votekick Conditions</div>

                        {/* Layout CRCON: [input] [AND/OR select] [input] em linha */}
                        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", marginBottom: 10 }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 10, color: "var(--muted)", marginBottom: 3 }}>Minimum in-game moderators *</div>
                            <input type="number" min={0} value={vk.minimum_ingame_mods ?? 0}
                              onChange={e => setVkAutoConfig(c => ({ ...c, minimum_ingame_mods: Math.max(0, Number(e.target.value)) }))}
                              style={{ width: "100%", padding: "5px 8px", fontSize: 12, background: "#0a160a",
                                border: "1px solid #2a3a2a", borderRadius: 4, color: "var(--text)" }} />
                          </div>
                          <div>
                            <div style={{ fontSize: 10, color: "var(--muted)", marginBottom: 3 }}>AND/OR</div>
                            <select value={vk.condition || "AND"}
                              onChange={e => setVkAutoConfig(c => ({ ...c, condition: e.target.value }))}
                              style={{ padding: "5px 6px", borderRadius: 4, fontSize: 11,
                                background: "#0a160a", border: "1px solid #2a3a2a", color: "var(--text)" }}>
                              <option value="AND">AND</option>
                              <option value="OR">OR</option>
                            </select>
                          </div>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 10, color: "var(--muted)", marginBottom: 3 }}>Online CRCON moderators *</div>
                            <input type="number" min={0} value={vk.minimum_online_mods ?? 0}
                              onChange={e => setVkAutoConfig(c => ({ ...c, minimum_online_mods: Math.max(0, Number(e.target.value)) }))}
                              style={{ width: "100%", padding: "5px 8px", fontSize: 12, background: "#0a160a",
                                border: "1px solid #2a3a2a", borderRadius: 4, color: "var(--text)" }} />
                          </div>
                        </div>
                        <div style={{ fontSize: 10, color: "var(--muted)" }}>
                          Ingame moderators are those who are actually playing the game on the server. Online moderators are those who are logged in CRCON's interface.
                        </div>
                      </div>

                    </div>
                  )}
                </div>
              );
            })()}

          </div>
        )}

        {/* Seções não implementadas */}
        {!IMPLEMENTED_PANELS.has(menuKey) && (
          <div className="card">
            <h3>{MENU_ITEMS.find((i) => i.key === menuKey)?.label || "Seção"}</h3>
            <p style={{ color: "var(--muted)", margin: 0 }}>Seção em desenvolvimento. Conteúdo funcional em breve.</p>
          </div>
        )}
      </main>
    </div>
  );
}

/* ── PlayerAvgStats ────────────────────────────── */
const PERIOD_LABELS = { "7d": "7 dias", "1m": "1 mês", "3m": "3 meses" };

function PlayerAvgStats({ period, apiBase, apiKey, maxPlayers }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function fetchStats() {
      setLoading(true);
      try {
        const base = (apiBase || "").trim();
        const key = (apiKey || "").trim();
        const res = await fetch(`${base}/analytics/match-avg?period=${period}`, {
          headers: { "x-api-key": key },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) setStats(data.stats ?? null);
      } catch {
        if (!cancelled) setStats(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchStats();
    const interval = setInterval(fetchStats, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [period, apiBase, apiKey]);

  if (loading) {
    return <div className="chart-empty">Carregando partidas...</div>;
  }

  if (!stats || stats.total_matches === 0) {
    return (
      <div className="chart-empty">
        Sem partidas importadas para {PERIOD_LABELS[period]}.
        <br />
        <span style={{ fontSize: 11, opacity: 0.6 }}>Importe partidas na aba Partidas.</span>
      </div>
    );
  }

  const pct = maxPlayers > 0 ? Math.round((stats.avg / maxPlayers) * 100) : 0;

  return (
    <div className="avg-grid">
      <div className="avg-stat">
        <span className="avg-label">Média</span>
        <span className="avg-value ok">{stats.avg}</span>
        <span className="avg-sub">{pct}% de ocupação</span>
      </div>
      <div className="avg-stat">
        <span className="avg-label">Pico</span>
        <span className="avg-value">{stats.peak}</span>
        <span className="avg-sub">por partida</span>
      </div>
      <div className="avg-stat">
        <span className="avg-label">Mínimo</span>
        <span className="avg-value muted">{stats.low}</span>
        <span className="avg-sub">por partida</span>
      </div>
      <div className="avg-stat">
        <span className="avg-label">Partidas</span>
        <span className="avg-value muted">{stats.total_matches}</span>
        <span className="avg-sub">{PERIOD_LABELS[period]}</span>
      </div>
    </div>
  );
}
