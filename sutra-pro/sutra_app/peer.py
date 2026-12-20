"""Who is at the other end of a connection to this server (D768, Windows).

The server listens on 127.0.0.1 and its page carries the token that its write routes ask for, so whoever can open the page can do what the owner can. On macOS and Linux
a sandboxed command cannot reach 127.0.0.1. On Windows the sandbox has one loopback setting for the whole PC, and it is open (D680, D712), so a command of a builder could
open the page. What tells the two apart there is the Windows account: the sandbox is an account of its own. This asks Windows which process holds the other
end of a connection and whose it is. Only this server's own user is let in; a process whose owner Windows will not name is not this user's."""
from __future__ import annotations

import ctypes
import functools
import ipaddress
import os
import socket
import struct
import sys
from typing import Any, Optional

__all__ = ["SameUserMiddleware", "is_own_user", "owner_of", "process_at"]

_AF_INET, _OWNER_PID_ALL, _MORE = 2, 5, 122      # AF_INET; TCP_TABLE_OWNER_PID_ALL; ERROR_INSUFFICIENT_BUFFER
_QUERY_LIMITED, _TOKEN_QUERY, _TOKEN_USER = 0x1000, 0x8, 1


@functools.lru_cache(maxsize=1)
def _api() -> Any:
    """The four Windows libraries' calls used here, typed (a handle is a pointer: an untyped call cuts it to 32 bits)."""
    from ctypes import wintypes as w
    kernel, adv, ip = (ctypes.WinDLL(n, use_last_error=True) for n in ("kernel32", "advapi32", "iphlpapi"))      # type: ignore[attr-defined]
    kernel.OpenProcess.argtypes, kernel.OpenProcess.restype = [w.DWORD, w.BOOL, w.DWORD], w.HANDLE
    kernel.GetCurrentProcess.restype = w.HANDLE
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.LocalFree.argtypes = [w.HLOCAL]
    adv.OpenProcessToken.argtypes = [w.HANDLE, w.DWORD, ctypes.POINTER(w.HANDLE)]
    adv.GetTokenInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD)]
    adv.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p, ctypes.POINTER(w.LPWSTR)]
    ip.GetExtendedTcpTable.argtypes = [ctypes.c_void_p, ctypes.POINTER(w.DWORD), w.BOOL, w.ULONG, ctypes.c_int, w.ULONG]
    return kernel, adv, ip


def process_at(client: tuple[str, int], server_port: int) -> Optional[int]:
    """The id of the process that holds the client end of a connection to `server_port` of this PC; None when Windows lists no such connection."""
    _, _, ip = _api()
    size = ctypes.c_ulong(0)
    ip.GetExtendedTcpTable(None, ctypes.byref(size), False, _AF_INET, _OWNER_PID_ALL, 0)
    for _ in range(5):      # the table can grow between the two calls
        size.value += 4096
        table = ctypes.create_string_buffer(size.value)
        code = ip.GetExtendedTcpTable(table, ctypes.byref(size), False, _AF_INET, _OWNER_PID_ALL, 0)
        if code != _MORE:
            break
    if code:
        return None
    address = socket.inet_aton(client[0])
    for i in range(struct.unpack_from("<I", table)[0]):
        _state, local, local_port, _remote, remote_port, pid = struct.unpack_from("<I4sI4sII", table, 4 + i * 24)
        if local == address and socket.ntohs(local_port & 0xFFFF) == client[1] and socket.ntohs(remote_port & 0xFFFF) == server_port and pid:
            return pid
    return None


def owner_of(pid: Optional[int] = None) -> str:
    """The security id of the account a process runs as (this one without `pid`); "" when Windows does not let this process ask."""
    kernel, adv, _ = _api()
    process = kernel.GetCurrentProcess() if pid is None else kernel.OpenProcess(_QUERY_LIMITED, False, pid)
    if not process:
        return ""
    token = ctypes.c_void_p()
    try:
        if not adv.OpenProcessToken(process, _TOKEN_QUERY, ctypes.byref(token)):
            return ""
        size = ctypes.c_ulong(0)
        adv.GetTokenInformation(token, _TOKEN_USER, None, 0, ctypes.byref(size))
        user = ctypes.create_string_buffer(size.value or 1)
        if not adv.GetTokenInformation(token, _TOKEN_USER, user, size.value, ctypes.byref(size)):
            return ""
        text = ctypes.c_wchar_p()
        if not adv.ConvertSidToStringSidW(ctypes.c_void_p.from_buffer(user).value, ctypes.byref(text)):
            return ""
        try:
            return text.value or ""
        finally:
            kernel.LocalFree(ctypes.cast(text, ctypes.c_void_p))
    finally:
        if token:
            kernel.CloseHandle(token)
        if pid is not None:
            kernel.CloseHandle(process)


_own = functools.lru_cache(maxsize=1)(lambda: owner_of())


def is_own_user(client: Any, server: Any) -> bool:
    """Whether the process at the other end runs as this server's own user. True where there is nothing to ask: not Windows, or a client that is no network address (a test's)."""
    if not sys.platform.startswith("win"):
        return True
    try:
        if ipaddress.ip_address(client[0]).version != 4:
            return False      # the server listens on 127.0.0.1 alone
    except (TypeError, ValueError, IndexError):
        return True
    pid = process_at((client[0], client[1]), server[1])
    if pid == os.getpid():
        return True
    return pid is not None and bool(_own()) and owner_of(pid) == _own()


class SameUserMiddleware:
    """Refuses a request of another Windows account with 403 `other_user`, before any route or page is reached."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] not in ("http", "websocket") or is_own_user(scope.get("client"), scope.get("server")):
            await self.app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        from starlette.responses import JSONResponse

        from sutra_app.orchestrator.errors import error_body
        await JSONResponse(error_body("other_user", "This server answers only programs of the Windows user who started it"), status_code=403)(scope, receive, send)
