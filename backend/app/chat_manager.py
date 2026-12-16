import uuid
from collections import defaultdict
from collections.abc import Awaitable, Callable

from fastapi import WebSocket
from starlette.websockets import WebSocketDisconnect


class ConnectionManager:
    def __init__(self) -> None:
        self.active: dict[uuid.UUID, list[WebSocket]] = defaultdict(list)
        self.restricted_users: set[uuid.UUID] = set()
        self.last_disconnect_handler: Callable[[uuid.UUID], Awaitable[None]] | None = None

    async def connect(self, user_id: uuid.UUID, websocket: WebSocket, *, restricted: bool = False) -> bool:
        await websocket.accept()
        was_offline = not self.active.get(user_id)
        self.active[user_id].append(websocket)
        if restricted:
            self.restricted_users.add(user_id)
        return was_offline

    def disconnect(self, user_id: uuid.UUID, websocket: WebSocket) -> bool:
        sockets = self.active.get(user_id)
        if not sockets:
            return False
        if websocket in sockets:
            sockets.remove(websocket)
        if not sockets:
            self.active.pop(user_id, None)
            self.restricted_users.discard(user_id)
            return True
        return False

    async def remove_socket(self, user_id: uuid.UUID, websocket: WebSocket) -> None:
        became_offline = self.disconnect(user_id, websocket)
        if became_offline and self.last_disconnect_handler:
            await self.last_disconnect_handler(user_id)

    async def send_to_user(
        self,
        user_id: uuid.UUID,
        payload: dict[str, object],
        exclude_socket: WebSocket | None = None,
    ) -> bool:
        delivered = False
        for websocket in self.active.get(user_id, []).copy():
            if websocket is exclude_socket:
                continue
            try:
                await websocket.send_json(payload)
                delivered = True
            except (WebSocketDisconnect, RuntimeError, OSError):
                await self.remove_socket(user_id, websocket)
        return delivered

    def online_user_ids(self) -> list[uuid.UUID]:
        return list(self.active)

    def is_online(self, user_id: uuid.UUID) -> bool:
        return bool(self.active.get(user_id))

    async def broadcast(self, payload: dict[str, object], exclude_user_id: uuid.UUID | None = None) -> None:
        for user_id in self.online_user_ids():
            if user_id != exclude_user_id and user_id not in self.restricted_users:
                await self.send_to_user(user_id, payload)


connection_manager = ConnectionManager()
