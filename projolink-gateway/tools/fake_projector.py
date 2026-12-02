"""
A fake PJLink projector, to test the gateway without the real projector.

    python tools/fake_projector.py                       # 127.0.0.1:4352, no password
    python tools/fake_projector.py --password JBMIAProjectorLink
    python tools/fake_projector.py --standby             # projector in standby

Then run the gateway with PROJECTOR_HOST=127.0.0.1. Stop this script to simulate a dead
projector: the projector LED turns red after FAULT_CONFIRM_COUNT checks.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import secrets


class FakeProjector:
    def __init__(self, password: str = "", power: str = "1", input_code: str = "31", lamp_h: int = 1284):
        self.password, self.power, self.input, self.lamp_h = password, power, input_code, lamp_h

    def reply(self, line: str) -> str:
        body = line[2:] if line.startswith("%1") else line
        cmd, _, param = body.partition(" ")
        if cmd == "POWR":
            if param == "?":
                return f"%1POWR={self.power}"
            self.power = "1" if param == "1" else "0"
            return "%1POWR=OK"
        if cmd == "INPT":
            return f"%1INPT={self.input}" if self.power == "1" else "%1INPT=ERR3"
        if cmd == "LAMP":
            return f"%1LAMP={self.lamp_h} {1 if self.power == '1' else 0}"
        if cmd == "ERST":
            return "%1ERST=000000"
        return f"%1{cmd}=ERR1"

    async def handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        seed = secrets.token_hex(4)
        writer.write(f"PJLINK 1 {seed}\r".encode() if self.password else b"PJLINK 0\r")
        await writer.drain()
        expected = hashlib.md5((seed + self.password).encode()).hexdigest() if self.password else ""
        first = True
        try:
            while True:
                line = (await reader.readuntil(b"\r")).decode().strip()
                if first and expected:
                    if not line.startswith(expected):
                        writer.write(b"PJLINK ERRA\r")
                        await writer.drain()
                        break
                    line = line[len(expected):]
                first = False
                writer.write((self.reply(line) + "\r").encode())
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionResetError):
            pass
        finally:
            writer.close()


async def serve(host: str, port: int, projector: FakeProjector) -> asyncio.base_events.Server:
    return await asyncio.start_server(projector.handle, host, port)


async def _main(args) -> None:
    server = await serve(args.host, args.port, FakeProjector(args.password, "0" if args.standby else "1"))
    print(f"Fake PJLink projector on {args.host}:{args.port} ({'password' if args.password else 'no password'}). Ctrl+C to stop.")
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=4352)
    p.add_argument("--password", default="")
    p.add_argument("--standby", action="store_true")
    try:
        asyncio.run(_main(p.parse_args()))
    except KeyboardInterrupt:
        pass
