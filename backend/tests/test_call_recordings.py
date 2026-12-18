import uuid
from datetime import UTC, datetime

import pytest

from app.exceptions import AppError
from app.models import CallConsent
from app.routers.calls import (
    RecordingPart,
    _consented_user_ids,
    _mark_interrupted_jobs_failed,
    _ordered_upload_parts,
    _parse_summary_response,
)


def test_recording_consent_excludes_revoked_and_pending_grants() -> None:
    granted_user, revoked_user, pending_user = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    now = datetime.now(UTC)
    consents = [
        CallConsent(user_id=granted_user, granted_at=now),
        CallConsent(user_id=revoked_user, granted_at=now, revoked_at=now),
        CallConsent(user_id=pending_user, granted_at=None),
    ]

    assert _consented_user_ids(consents) == {granted_user}


def test_multipart_parts_must_be_contiguous_and_ordered() -> None:
    parts = [
        RecordingPart(part_number=2, etag='"part-two"'),
        RecordingPart(part_number=1, etag='"part-one"'),
    ]

    assert _ordered_upload_parts(parts) == [
        {"PartNumber": 1, "ETag": '"part-one"'},
        {"PartNumber": 2, "ETag": '"part-two"'},
    ]

    with pytest.raises(AppError, match="contiguous"):
        _ordered_upload_parts([parts[0], RecordingPart(part_number=3, etag='"part-three"')])


def test_summary_response_requires_summary_and_string_action_items() -> None:
    assert _parse_summary_response('{"summary":"Discussed venue options.","action_items":["Compare quotes"]}') == (
        "Discussed venue options.",
        ["Compare quotes"],
    )

    with pytest.raises(RuntimeError, match="SUMMARY_INVALID_RESPONSE"):
        _parse_summary_response('{"summary":"Notes","action_items":[{"owner":"Alex"}]}')


def test_interrupted_recording_and_processing_jobs_become_retryable() -> None:
    class Job:
        def __init__(self, status: str) -> None:
            self.status = status
            self.active_call_message_id = uuid.uuid4()
            self.error_code = None

    recording, processing_recording = Job("recording"), Job("processing")
    transcript, summary = Job("processing"), Job("processing")

    _mark_interrupted_jobs_failed(
        [recording, processing_recording],
        [transcript],
        [summary],
    )

    assert (recording.status, processing_recording.status) == ("upload_failed", "transcription_failed")
    assert recording.active_call_message_id is None
    assert transcript.status == summary.status == "failed"
    assert transcript.error_code == summary.error_code == "PROCESS_INTERRUPTED"
