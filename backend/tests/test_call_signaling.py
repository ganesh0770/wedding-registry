import uuid

import pytest

from app.chat_manager import connection_manager
from app.routers import chat


class FakeSocket:
    def __init__(self) -> None:
        self.payloads: list[dict[str, object]] = []

    async def send_json(self, payload: dict[str, object]) -> None:
        self.payloads.append(payload)


@pytest.mark.asyncio
async def test_first_call_answer_wins_across_devices() -> None:
    caller_id, callee_id, call_id = uuid.uuid4(), uuid.uuid4(), str(uuid.uuid4())
    conversation_id = uuid.uuid4()
    accepted_device = FakeSocket()
    second_device = FakeSocket()
    caller_device = FakeSocket()
    active_call = chat.ActiveCall(
        call_id=call_id,
        conversation_id=conversation_id,
        caller_id=caller_id,
        callee_id=callee_id,
        caller_name="Caller",
        media="video",
    )
    chat.active_calls[call_id] = active_call
    connection_manager.active[caller_id] = [caller_device]  # type: ignore[list-item]
    connection_manager.active[callee_id] = [accepted_device, second_device]  # type: ignore[list-item]

    try:
        answer = {"type": "answer", "sdp": "test-sdp"}
        await chat._handle_call_signal(accepted_device, callee_id, {"type": "call_answer", "call_id": call_id, "answer": answer})  # type: ignore[arg-type]
        await chat._handle_call_signal(second_device, callee_id, {"type": "call_answer", "call_id": call_id, "answer": answer})  # type: ignore[arg-type]

        assert active_call.accepted_at is not None
        assert caller_device.payloads == [
            {
                "type": "call_answer",
                "call_id": call_id,
                "conversation_id": str(conversation_id),
                "answer": answer,
            }
        ]
        assert second_device.payloads
        assert all(item == {"type": "call_answered_elsewhere", "call_id": call_id} for item in second_device.payloads)
    finally:
        chat.active_calls.pop(call_id, None)
        connection_manager.active.pop(caller_id, None)
        connection_manager.active.pop(callee_id, None)
