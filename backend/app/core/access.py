"""Who may reach what, by where the request comes from.

- Through HA Ingress: everything. Ingress requests come from the Supervisor's address
  (172.30.32.2), and HA has already logged the user in.
- Anywhere else (the optional direct port): only /mcp, and only with the MCP token.
  The app's pages and API are refused, so enabling the port never exposes them.

Trust is by the connection's own address, never by headers such as X-Forwarded-For,
which a client could fake (the add-on also runs uvicorn with --no-proxy-headers).

Standalone (docs/standalone.md) trusts everything on the PC, which includes the browser
and so any website open in it. LocalhostGuard keeps those out.
"""

import ipaddress
import json
from collections.abc import Callable

from starlette.types import ASGIApp, Receive, Scope, Send

MCP_PATH = "/mcp"


def bearer_token(scope: Scope) -> str | None:
    for name, value in scope.get("headers", []):
        if name == b"authorization":
            scheme, _, token = value.decode("latin-1").partition(" ")
            if scheme.lower() == "bearer" and token.strip():
                return token.strip()
    return None


class AccessMiddleware:
    def __init__(
        self, app: ASGIApp, trusted_clients: list[str], token_is_valid: Callable[[str], bool]
    ) -> None:
        self.app = app
        self.trusted = [ipaddress.ip_network(entry) for entry in trusted_clients]
        self.token_is_valid = token_is_valid

    def is_trusted(self, host: str) -> bool:
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            return False  # not an IP address at all
        return any(address in network for network in self.trusted)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)  # e.g. lifespan
        client = scope.get("client")
        if client and self.is_trusted(client[0]):
            return await self.app(scope, receive, send)

        if scope["path"] != MCP_PATH:
            return await _refuse(send, 403, "Only /mcp is available here. Use Ohm Sweet Ohm in HA.")
        token = bearer_token(scope)
        if token is None or not self.token_is_valid(token):
            return await _refuse(send, 401, "A valid MCP token is required.", bearer=True)
        await self.app(scope, receive, send)


class LocalhostGuard:
    """Standalone only: refuses requests that a website made, /mcp included.

    - Host must be this PC's own name. A website can point its domain at 127.0.0.1 (DNS
      rebinding), and the browser then treats the app as part of that site, but the Host
      header still carries the site's name.
    - Origin, when sent, must be the app's own. Browsers add it to anything one site posts
      to another, and pages can't change it. Programs such as Claude Code send none.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        # The port really listened on, not one the client claims.
        port = scope["server"][1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origins = {f"http://{host}" for host in hosts}
        sent_hosts = _header(scope, b"host")
        if len(sent_hosts) != 1 or sent_hosts[0] not in hosts:
            return await _refuse(send, 403, f"Open Ohm Sweet Ohm at http://127.0.0.1:{port}.")
        if any(origin not in origins for origin in _header(scope, b"origin")):
            return await _refuse(send, 403, "Other websites can't use Ohm Sweet Ohm.")
        await self.app(scope, receive, send)


def _header(scope: Scope, wanted: bytes) -> list[str]:
    headers = scope.get("headers", [])
    return [value.decode("latin-1").lower() for name, value in headers if name == wanted]


async def _refuse(send: Send, status: int, detail: str, bearer: bool = False) -> None:
    body = json.dumps({"detail": detail}).encode()
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
    if bearer:
        headers.append((b"www-authenticate", b"Bearer"))
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})
