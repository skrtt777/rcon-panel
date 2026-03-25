import base64
import json
import socket
import struct
from dataclasses import dataclass
from itertools import count
import threading
import time
from typing import Any


HEADER_FORMAT = "<II"


class RconProtocolError(Exception):
    pass


class RconCommandFailedError(Exception):
    def __init__(self, response: "RconResponse") -> None:
        self.response = response
        super().__init__(
            f"Comando falhou: {response.name} ({response.status_code}) {response.status_message}"
        )


@dataclass
class RconResponse:
    request_id: int
    name: str
    version: int
    status_code: int
    status_message: str
    content_body: str

    @property
    def ok(self) -> bool:
        return self.status_code == 200

    @property
    def content_json(self) -> dict[str, Any]:
        data = json.loads(self.content_body)
        if not isinstance(data, dict):
            raise RconProtocolError("contentBody não é um objeto JSON")
        return data


class HllRconClient:
    def __init__(
        self,
        host: str,
        port: int,
        password: str,
        timeout: float = 20.0,
        max_retries: int = 2,
        retry_delay_seconds: float = 0.8,
    ) -> None:
        self.host = host
        self.port = int(port)
        self.password = password
        self.timeout = timeout
        self.max_retries = max_retries
        self.retry_delay_seconds = retry_delay_seconds
        self.sock: socket.socket | None = None
        self.xor_key: bytes | None = None
        self.auth_token: str | None = None
        self._request_id = count(1)
        self._lock = threading.RLock()

    def connect(self) -> None:
        with self._lock:
            if self.sock is not None:
                return

            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.settimeout(self.timeout)
            sock.connect((self.host, self.port))
            self.sock = sock

            hello = self._request_once("ServerConnect", 2, "", auth_token="")
            if not hello.ok:
                self.close()
                raise RconProtocolError(
                    f"ServerConnect falhou: {hello.status_code} {hello.status_message}"
                )

            try:
                self.xor_key = base64.b64decode(hello.content_body)
            except Exception as exc:
                self.close()
                raise RconProtocolError("Não foi possível decodificar XOR key") from exc

            login = self._request_once("Login", 2, self.password)
            if not login.ok:
                self.close()
                raise RconProtocolError(
                    f"Login falhou: {login.status_code} {login.status_message}"
                )

            self.auth_token = login.content_body

    def close(self) -> None:
        with self._lock:
            if self.sock is None:
                return
            try:
                self.sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            self.sock.close()
            self.sock = None
            self.auth_token = None
            self.xor_key = None

    def reconnect(self) -> None:
        with self._lock:
            self.close()
            self.connect()

    def __enter__(self) -> "HllRconClient":
        self.connect()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()

    def request(
        self,
        name: str,
        version: int,
        content_body: dict[str, Any] | str,
        auth_token: str | None = None,
    ) -> RconResponse:
        last_error: Exception | None = None
        attempts = self.max_retries + 1

        for attempt in range(1, attempts + 1):
            try:
                with self._lock:
                    if self.sock is None:
                        self.connect()
                    return self._request_once(name, version, content_body, auth_token)
            except (OSError, socket.timeout, ConnectionError, RconProtocolError) as exc:
                last_error = exc
                self.close()
                if attempt >= attempts:
                    break
                time.sleep(self.retry_delay_seconds)

        raise RconProtocolError(
            f"Falha ao executar request após {attempts} tentativas: {name}"
        ) from last_error

    def request_checked(
        self,
        name: str,
        version: int,
        content_body: dict[str, Any] | str,
        auth_token: str | None = None,
    ) -> RconResponse:
        response = self.request(name, version, content_body, auth_token)
        if not response.ok:
            raise RconCommandFailedError(response)
        return response

    def _request_once(
        self,
        name: str,
        version: int,
        content_body: dict[str, Any] | str,
        auth_token: str | None = None,
    ) -> RconResponse:
        if self.sock is None:
            raise RconProtocolError("Socket não conectado")

        rid = next(self._request_id)
        payload = {
            "authToken": self.auth_token if auth_token is None else auth_token,
            "version": version,
            "name": name,
            "contentBody": content_body if isinstance(content_body, str) else json.dumps(content_body, separators=(",", ":")),
        }
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        body_wire = self._xor(body)
        header = struct.pack(HEADER_FORMAT, rid, len(body_wire))
        self.sock.sendall(header + body_wire)

        response_header = self._recv_exact(struct.calcsize(HEADER_FORMAT))
        response_request_id, response_len = struct.unpack(HEADER_FORMAT, response_header)
        response_body_enc = self._recv_exact(response_len)
        response_body = self._xor(response_body_enc)

        try:
            decoded = json.loads(response_body)
        except json.JSONDecodeError as exc:
            raise RconProtocolError("Resposta inválida (JSON)") from exc

        if not isinstance(decoded, dict):
            raise RconProtocolError("Resposta inválida (objeto esperado)")

        return RconResponse(
            request_id=response_request_id,
            name=str(decoded.get("name", "")),
            version=int(decoded.get("version", 0)),
            status_code=int(decoded.get("statusCode", 0)),
            status_message=str(decoded.get("statusMessage", "")),
            content_body=str(decoded.get("contentBody", "")),
        )

    def _recv_exact(self, nbytes: int) -> bytes:
        if self.sock is None:
            raise RconProtocolError("Socket não conectado")
        data = bytearray()
        while len(data) < nbytes:
            chunk = self.sock.recv(nbytes - len(data))
            if not chunk:
                raise RconProtocolError("Conexão encerrada durante recv")
            data.extend(chunk)
        return bytes(data)

    def _xor(self, data: bytes) -> bytes:
        if not self.xor_key:
            return data
        key = self.xor_key
        return bytes(value ^ key[index % len(key)] for index, value in enumerate(data))