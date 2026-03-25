import os

from client import HllRconClient
from commands import HllRconCommands


def main() -> None:
    host = os.getenv("HLL_HOST", "")
    port = int(os.getenv("HLL_PORT", "0"))
    password = os.getenv("HLL_PASSWORD", "")

    if not host or not port or not password:
        raise ValueError("Defina HLL_HOST, HLL_PORT e HLL_PASSWORD")

    with HllRconClient(host=host, port=port, password=password) as rcon:
        commands = HllRconCommands(rcon)
        session = commands.get_session()
        print("session:", session)


if __name__ == "__main__":
    main()