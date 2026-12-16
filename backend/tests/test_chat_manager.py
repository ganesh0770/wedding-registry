import uuid

import pytest

from app.chat_manager import ConnectionManager


class FakeWebSocket:
    def __init__(self, fail_on_send: bool = False) -> None:
        self.fail_on_send = fail_on_send
        self.accepted = False
        self.payloads: list[dict[str, object]] = []

    async def accept(self) -> None:
        self.accepted = True

    async def send_json(self, payload: dict[str, object]) -> None:
        if self.fail_on_send:
            raise RuntimeError("socket is closed")
        self.payloads.append(payload)


@pytest.mark.asyncio
async def test_connection_manager_delivers_to_each_tab() -> None:
    manager = ConnectionManager()
    user_id = uuid.uuid4()
    first_tab = FakeWebSocket()
    second_tab = FakeWebSocket()
    payload = {"type": "message", "content": "Hello"}

    await manager.connect(user_id, first_tab)
    await manager.connect(user_id, second_tab)
    await manager.send_to_user(user_id, payload)

    assert first_tab.accepted
    assert second_tab.accepted
    assert first_tab.payloads == [payload]
    assert second_tab.payloads == [payload]
    assert len(manager.active[user_id]) == 2


@pytest.mark.asyncio
async def test_user_stays_online_until_the_last_tab_disconnects() -> None:
    manager = ConnectionManager()
    user_id = uuid.uuid4()
    first_tab = FakeWebSocket()
    second_tab = FakeWebSocket()

    await manager.connect(user_id, first_tab)
    await manager.connect(user_id, second_tab)

    assert manager.disconnect(user_id, first_tab) is False
    assert manager.is_online(user_id)
    assert manager.disconnect(user_id, second_tab) is True
    assert not manager.is_online(user_id)


@pytest.mark.asyncio
async def test_connection_manager_removes_broken_socket_and_keeps_other_tabs() -> None:
    manager = ConnectionManager()
    user_id = uuid.uuid4()
    broken_tab = FakeWebSocket(fail_on_send=True)
    working_tab = FakeWebSocket()
    payload = {"type": "message"}

    await manager.connect(user_id, broken_tab)
    await manager.connect(user_id, working_tab)
    await manager.send_to_user(user_id, payload)

    assert manager.active[user_id] == [working_tab]
    assert working_tab.payloads == [payload]


@pytest.mark.asyncio
async def test_connection_manager_can_exclude_the_accepting_device() -> None:
    manager = ConnectionManager()
    user_id = uuid.uuid4()
    first_tab = FakeWebSocket()
    accepting_tab = FakeWebSocket()
    payload = {"type": "call_answered_elsewhere"}

    await manager.connect(user_id, first_tab)
    await manager.connect(user_id, accepting_tab)
    delivered = await manager.send_to_user(user_id, payload, exclude_socket=accepting_tab)

    assert delivered
    assert first_tab.payloads == [payload]
    assert accepting_tab.payloads == []
