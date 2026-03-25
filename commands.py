from typing import Any

from client import HllRconClient, RconResponse


def escape_string(value: str) -> str:
    escaped = ""
    for char in value:
        if char == "\\":
            escaped += "\\\\"
        elif char == '"':
            escaped += '\\"'
        else:
            escaped += char
    return escaped


class HllRconCommands:
    def __init__(self, client: HllRconClient) -> None:
        self.client = client

    def _get_server_information(self, name: str, value: str = "") -> dict[str, Any]:
        response = self.client.request_checked(
            "GetServerInformation",
            2,
            {"Name": name, "Value": value},
        )
        return response.content_json

    def get_session(self) -> dict[str, Any]:
        return self._get_server_information("session")

    def get_gamestate(self) -> dict[str, Any]:
        session = self.get_session()
        return {
            "server_name": session.get("serverName"),
            "map_id": session.get("mapId"),
            "game_mode": session.get("gameMode"),
            "allied_score": session.get("alliedScore"),
            "axis_score": session.get("axisScore"),
            "allied_players": session.get("alliedPlayerCount"),
            "axis_players": session.get("axisPlayerCount"),
            "remaining_match_time": session.get("remainingMatchTime"),
            "queue_count": session.get("queueCount"),
            "vip_queue_count": session.get("vipQueueCount"),
        }

    def get_players(self) -> list[dict[str, Any]]:
        data = self._get_server_information("players")
        players = data.get("players", [])
        if not isinstance(players, list):
            return []
        return players

    def get_player_ids(self) -> dict[str, str]:
        players = self.get_players()
        output: dict[str, str] = {}
        for player in players:
            name = player.get("name")
            player_id = player.get("iD")
            if isinstance(name, str) and isinstance(player_id, str):
                output[name] = player_id
        return output

    def message_all_players(self, message: str) -> bool:
        response = self.client.request_checked(
            "MessageAllPlayers",
            2,
            {"Message": escape_string(message)},
        )
        return response.ok

    def message_player(self, player_id: str, message: str) -> bool:
        response = self.client.request_checked(
            "MessagePlayer",
            2,
            {"Message": escape_string(message), "PlayerId": player_id},
        )
        return response.ok

    def punish_player(self, player_id: str, reason: str) -> bool:
        response = self.client.request_checked(
            "PunishPlayer",
            2,
            {"PlayerId": player_id, "Reason": escape_string(reason)},
        )
        return response.ok

    def kick_player(self, player_id: str, reason: str) -> bool:
        response = self.client.request_checked(
            "KickPlayer",
            2,
            {"PlayerId": player_id, "Reason": escape_string(reason)},
        )
        return response.ok

    def temp_ban_player(self, player_id: str, duration_hours: int, reason: str = "", admin_name: str = "") -> bool:
        response = self.client.request_checked(
            "TemporaryBanPlayer",
            2,
            {
                "PlayerId": player_id,
                "Duration": int(duration_hours),
                "Reason": escape_string(reason),
                "AdminName": escape_string(admin_name),
            },
        )
        return response.ok

    def perma_ban_player(self, player_id: str, reason: str = "", admin_name: str = "") -> bool:
        response = self.client.request_checked(
            "PermanentBanPlayer",
            2,
            {
                "PlayerId": player_id,
                "Reason": escape_string(reason),
                "AdminName": escape_string(admin_name),
            },
        )
        return response.ok

    def remove_temp_ban(self, player_id: str) -> bool:
        response = self.client.request_checked(
            "RemoveTemporaryBan",
            2,
            {"PlayerId": player_id},
        )
        return response.ok

    def remove_perma_ban(self, player_id: str) -> bool:
        response = self.client.request_checked(
            "RemovePermanentBan",
            2,
            {"PlayerId": player_id},
        )
        return response.ok

    def get_admin_logs(self, since_minutes: int = 30, filter_: str = "") -> list[dict[str, Any]]:
        """Retorna entradas do log admin dos últimos `since_minutes` minutos."""
        response = self.client.request_checked(
            "GetAdminLog",
            2,
            {"LogBackTrackTime": since_minutes * 60, "Filters": filter_},
        )
        entries = response.content_json.get("entries", [])
        return entries if isinstance(entries, list) else []

    def raw(self, name: str, content: dict[str, Any] | str, version: int = 2) -> RconResponse:
        return self.client.request(name=name, version=version, content_body=content)