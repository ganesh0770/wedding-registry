import asyncio
import json
import logging
import shutil
import tempfile
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from botocore.exceptions import BotoCoreError
from fastapi import APIRouter, Depends, Query
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.models import (
    CallConsent,
    CallRecording,
    CallSummary,
    CallTranscript,
    ConversationParticipant,
    Message,
    User,
)
from app.routers.chat import _openai_content_stream, _storage_client, _storage_is_configured
from app.schemas import StrictBase

router = APIRouter(prefix="/calls", tags=["calls"])
logger = logging.getLogger(__name__)
_background_tasks: set[asyncio.Task] = set()
PART_SIZE_BYTES = 5 * 1024 * 1024
MAX_RECORDING_BYTES = 5 * 1024 * 1024 * 1024
TRANSCRIPTION_SEGMENT_SECONDS = 600
RETENTION_GRACE_DAYS = 7


def _schedule_background_task(coroutine) -> None:
    task = asyncio.create_task(coroutine)
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


def _mark_interrupted_jobs_failed(
    recordings: list[CallRecording],
    transcripts: list[CallTranscript],
    summaries: list[CallSummary],
) -> None:
    for recording in recordings:
        recording.status = "upload_failed" if recording.status == "recording" else "transcription_failed"
        recording.active_call_message_id = None
    for transcript in transcripts:
        transcript.status = "failed"
        transcript.error_code = "PROCESS_INTERRUPTED"
    for summary in summaries:
        summary.status = "failed"
        summary.error_code = "PROCESS_INTERRUPTED"


async def recover_interrupted_call_jobs() -> None:
    async with AsyncSessionLocal() as db:
        recordings = (
            await db.execute(
                select(CallRecording).where(CallRecording.status.in_(("recording", "processing")))
            )
        ).scalars().all()
        transcripts = (
            await db.execute(
                select(CallTranscript).where(CallTranscript.status.in_(("pending", "processing")))
            )
        ).scalars().all()
        summaries = (
            await db.execute(
                select(CallSummary).where(CallSummary.status == "processing")
            )
        ).scalars().all()
        if not recordings and not transcripts and not summaries:
            return
        incomplete_uploads = [recording for recording in recordings if recording.status == "recording"]
        _mark_interrupted_jobs_failed(recordings, transcripts, summaries)
        await db.commit()
        for recording in incomplete_uploads:
            await _abort_multipart_upload(recording)


class RecordingConsentRequest(StrictBase):
    granted: bool


class RecordingStartRequest(StrictBase):
    content_type: str = Field(min_length=8, max_length=128)


class RecordingPartRequest(StrictBase):
    recording_id: uuid.UUID
    part_number: int = Field(ge=1, le=10_000)


class RecordingAbortRequest(StrictBase):
    recording_id: uuid.UUID


class RecordingPart(StrictBase):
    part_number: int = Field(ge=1, le=10_000)
    etag: str = Field(min_length=1, max_length=256)


class RecordingStopRequest(StrictBase):
    recording_id: uuid.UUID
    duration_seconds: int = Field(ge=1, le=24 * 60 * 60)
    parts: list[RecordingPart] = Field(min_length=1, max_length=10_000)


class RecordingFavoriteRequest(StrictBase):
    is_favorite: bool


async def _load_call(
    db: AsyncSession,
    call_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    active_only: bool = False,
    lock: bool = False,
) -> tuple[Message, list[uuid.UUID], dict]:
    statement = select(Message).where(Message.id == call_id)
    if lock:
        statement = statement.with_for_update()
    message = (await db.execute(statement)).scalar_one_or_none()
    if message is None or message.message_type not in {"call", "missed_call", "rejected_call"}:
        raise AppError(404, "CALL_NOT_FOUND", "Call history was not found.")

    participant_ids = list(
        (
            await db.execute(
                select(ConversationParticipant.user_id).where(
                    ConversationParticipant.conversation_id == message.conversation_id
                )
            )
        ).scalars()
    )
    if user_id not in participant_ids:
        raise AppError(403, "NOT_A_CALL_PARTICIPANT", "Only call participants can access this recording.")
    if len(participant_ids) != 2:
        raise AppError(409, "CALL_RECORDING_UNSUPPORTED", "Recording is available only for one-to-one calls.")

    try:
        details = json.loads(message.content or "{}")
    except json.JSONDecodeError:
        details = {}
    if active_only and (message.message_type != "call" or details.get("status") != "active"):
        raise AppError(409, "CALL_NOT_ACTIVE", "Recording consent is available only during an active call.")
    return message, participant_ids, details


async def _send_call_event(call_message_id: uuid.UUID, event: dict) -> None:
    async with AsyncSessionLocal() as db:
        message = await db.get(Message, call_message_id)
        if message is None:
            return
        recipients = (
            await db.execute(
                select(ConversationParticipant.user_id).where(
                    ConversationParticipant.conversation_id == message.conversation_id
                )
            )
        ).scalars().all()
    await asyncio.gather(*(connection_manager.send_to_user(user_id, event) for user_id in recipients))


async def _get_recording(db: AsyncSession, call_message_id: uuid.UUID) -> CallRecording:
    recording = (
        await db.execute(
            select(CallRecording)
            .where(
                CallRecording.call_message_id == call_message_id,
                CallRecording.deleted_at.is_(None),
            )
            .order_by(CallRecording.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if recording is None:
        raise AppError(404, "RECORDING_NOT_FOUND", "No recording is available for this call.")
    return recording


async def _create_multipart_upload(media_key: str, content_type: str) -> str:
    try:
        response = await asyncio.to_thread(
            _storage_client().create_multipart_upload,
            Bucket=settings.R2_BUCKET_NAME,
            Key=media_key,
            ContentType=content_type,
        )
    except BotoCoreError as error:
        raise AppError(503, "STORAGE_UNAVAILABLE", "Could not start the recording upload.") from error
    upload_id = response.get("UploadId")
    if not upload_id:
        raise AppError(503, "STORAGE_UNAVAILABLE", "Storage did not create an upload session.")
    return upload_id


async def _abort_multipart_upload(recording: CallRecording) -> None:
    if not _storage_is_configured():
        return
    try:
        await asyncio.to_thread(
            _storage_client().abort_multipart_upload,
            Bucket=settings.R2_BUCKET_NAME,
            Key=recording.media_key,
            UploadId=recording.upload_id,
        )
    except BotoCoreError:
        logger.warning("Could not abort an incomplete call recording upload.")


@router.post("/{call_id}/record/consent")
async def set_recording_consent(
    call_id: uuid.UUID,
    payload: RecordingConsentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message, participant_ids, details = await _load_call(
        db, call_id, user.id, active_only=True, lock=True
    )
    consent = await db.get(CallConsent, (call_id, user.id))
    now = datetime.now(UTC)
    if consent is None:
        consent = CallConsent(
            call_message_id=call_id,
            user_id=user.id,
            granted_at=now if payload.granted else None,
            revoked_at=None if payload.granted else now,
        )
        db.add(consent)
    else:
        consent.granted_at = now if payload.granted else None
        consent.revoked_at = None if payload.granted else now

    if payload.granted and not details.get("recording_requested_by"):
        details["recording_requested_by"] = str(user.id)
        message.content = json.dumps(details)

    consents = (
        await db.execute(select(CallConsent).where(CallConsent.call_message_id == call_id))
    ).scalars().all()
    consented_ids = _consented_user_ids(consents)
    all_consented = set(participant_ids) == consented_ids
    requester_id = details.get("recording_requested_by")
    await db.commit()

    event = {
        "type": "recording_consent_needed",
        "call_id": str(call_id),
        "conversation_id": str(message.conversation_id),
        "requested_by_user_id": requester_id,
        "consented_user_ids": [str(item) for item in sorted(consented_ids, key=str)],
        "all_consented": all_consented,
        "declined": not payload.granted,
    }
    if not payload.granted:
        active_recording = (
            await db.execute(
                select(CallRecording).where(
                    CallRecording.active_call_message_id == call_id,
                    CallRecording.status == "recording",
                )
            )
        ).scalar_one_or_none()
        if active_recording is not None:
            active_recording.status = "cancelled"
            active_recording.active_call_message_id = None
            await db.commit()
            await _abort_multipart_upload(active_recording)
            await _send_call_event(
                call_id,
                {
                    "type": "recording_stopped",
                    "call_id": str(call_id),
                    "recording_id": str(active_recording.id),
                    "status": "cancelled",
                },
            )
    await _send_call_event(call_id, event)
    return {
        "call_id": call_id,
        "granted": payload.granted,
        "consented_user_ids": list(consented_ids),
        "all_consented": all_consented,
        "requested_by_user_id": requester_id,
    }


@router.post("/{call_id}/record/start")
async def start_recording(
    call_id: uuid.UUID,
    payload: RecordingStartRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not _storage_is_configured():
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Call recording storage is not configured.")
    if not (
        payload.content_type.startswith("audio/webm")
        or payload.content_type.startswith("video/webm")
        or payload.content_type.startswith("audio/mp4")
        or payload.content_type.startswith("video/mp4")
    ):
        raise AppError(422, "UNSUPPORTED_RECORDING_FORMAT", "Use a supported WebM or MP4 recording format.")

    message, participant_ids, details = await _load_call(
        db, call_id, user.id, active_only=True, lock=True
    )
    consents = (
        await db.execute(
            select(CallConsent).where(
                CallConsent.call_message_id == call_id,
                CallConsent.granted_at.is_not(None),
                CallConsent.revoked_at.is_(None),
            )
        )
    ).scalars().all()
    consented_ids = _consented_user_ids(consents)
    if consented_ids != set(participant_ids):
        raise AppError(403, "RECORDING_CONSENT_REQUIRED", "Both call participants must consent before recording.")
    if details.get("recording_requested_by") != str(user.id):
        raise AppError(403, "RECORDING_REQUESTER_REQUIRED", "Only the participant who requested recording can start it.")
    active = (
        await db.execute(
            select(CallRecording).where(CallRecording.active_call_message_id == call_id)
        )
    ).scalar_one_or_none()
    if active is not None:
        raise AppError(409, "RECORDING_ALREADY_ACTIVE", "A recording is already in progress.")

    recording_id = uuid.uuid4()
    extension = "mp4" if "mp4" in payload.content_type else "webm"
    media_key = f"call-recordings/{call_id}/{recording_id}.{extension}"
    upload_id = await _create_multipart_upload(media_key, payload.content_type)
    consent_log = [
        {"user_id": str(row.user_id), "granted_at": row.granted_at.isoformat()}
        for row in sorted(consents, key=lambda item: str(item.user_id))
    ]
    recording = CallRecording(
        id=recording_id,
        call_message_id=call_id,
        active_call_message_id=call_id,
        recording_user_id=user.id,
        media_key=media_key,
        upload_id=upload_id,
        content_type=payload.content_type,
        consent_log=consent_log,
        status="recording",
    )
    db.add(recording)
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        try:
            await asyncio.to_thread(
                _storage_client().abort_multipart_upload,
                Bucket=settings.R2_BUCKET_NAME,
                Key=media_key,
                UploadId=upload_id,
            )
        except BotoCoreError:
            logger.warning("Could not abort a duplicate call recording upload.")
        if getattr(error.orig, "constraint_name", None) == "uq_call_recordings_active_call":
            raise AppError(409, "RECORDING_ALREADY_ACTIVE", "A recording is already in progress.") from error
        raise
    except Exception:
        await db.rollback()
        try:
            await asyncio.to_thread(
                _storage_client().abort_multipart_upload,
                Bucket=settings.R2_BUCKET_NAME,
                Key=media_key,
                UploadId=upload_id,
            )
        except BotoCoreError:
            logger.warning("Could not abort an untracked call recording upload.")
        raise

    await _send_call_event(
        call_id,
        {
            "type": "recording_started",
            "call_id": str(call_id),
            "recording_id": str(recording_id),
            "content_type": payload.content_type,
            "requested_by_user_id": str(user.id),
        },
    )
    return {"recording_id": recording_id, "status": recording.status}


@router.post("/{call_id}/record/part-url")
async def get_recording_part_url(
    call_id: uuid.UUID,
    payload: RecordingPartRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _load_call(db, call_id, user.id)
    recording = await db.get(CallRecording, payload.recording_id)
    if (
        recording is None
        or recording.call_message_id != call_id
        or recording.recording_user_id != user.id
        or recording.status != "recording"
    ):
        raise AppError(404, "RECORDING_NOT_FOUND", "The active recording upload was not found.")
    try:
        upload_url = await asyncio.to_thread(
            _storage_client().generate_presigned_url,
            "upload_part",
            Params={
                "Bucket": settings.R2_BUCKET_NAME,
                "Key": recording.media_key,
                "UploadId": recording.upload_id,
                "PartNumber": payload.part_number,
            },
            ExpiresIn=600,
        )
    except BotoCoreError as error:
        raise AppError(503, "STORAGE_UNAVAILABLE", "Could not prepare the recording upload.") from error
    return {"upload_url": upload_url, "expires_in": 600}


@router.post("/{call_id}/record/stop")
async def stop_recording(
    call_id: uuid.UUID,
    payload: RecordingStopRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _load_call(db, call_id, user.id)
    recording = (
        await db.execute(
            select(CallRecording)
            .where(CallRecording.id == payload.recording_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if recording is None or recording.call_message_id != call_id or recording.recording_user_id != user.id:
        raise AppError(404, "RECORDING_NOT_FOUND", "The active recording upload was not found.")
    if recording.status in {"processing", "ready", "transcription_failed"}:
        return {"recording_id": recording.id, "status": recording.status}
    if recording.status != "recording":
        raise AppError(409, "RECORDING_NOT_ACTIVE", "This recording is no longer active.")

    multipart = {"Parts": _ordered_upload_parts(payload.parts)}
    try:
        await asyncio.to_thread(
            _storage_client().complete_multipart_upload,
            Bucket=settings.R2_BUCKET_NAME,
            Key=recording.media_key,
            UploadId=recording.upload_id,
            MultipartUpload=multipart,
        )
    except BotoCoreError as error:
        try:
            await asyncio.to_thread(
                _storage_client().head_object,
                Bucket=settings.R2_BUCKET_NAME,
                Key=recording.media_key,
            )
        except BotoCoreError:
            raise AppError(502, "RECORDING_UPLOAD_INCOMPLETE", "The recording upload could not be finalized.") from error

    try:
        metadata = await asyncio.to_thread(
            _storage_client().head_object,
            Bucket=settings.R2_BUCKET_NAME,
            Key=recording.media_key,
        )
    except BotoCoreError as error:
        raise AppError(502, "RECORDING_UPLOAD_INCOMPLETE", "The uploaded recording could not be verified.") from error
    size_bytes = int(metadata.get("ContentLength") or 0)
    if size_bytes <= 0:
        raise AppError(422, "EMPTY_RECORDING", "The uploaded recording is empty.")
    if size_bytes > MAX_RECORDING_BYTES:
        await asyncio.to_thread(
            _storage_client().delete_object,
            Bucket=settings.R2_BUCKET_NAME,
            Key=recording.media_key,
        )
        recording.status = "upload_failed"
        recording.active_call_message_id = None
        await db.commit()
        raise AppError(413, "RECORDING_TOO_LARGE", "Recordings must be smaller than 5 GB.")

    recording.duration_seconds = payload.duration_seconds
    recording.size_bytes = size_bytes
    recording.status = "processing"
    recording.active_call_message_id = None
    await db.commit()
    await _send_call_event(
        call_id,
        {
            "type": "recording_stopped",
            "call_id": str(call_id),
            "recording_id": str(recording.id),
            "status": "processing",
        },
    )
    _schedule_background_task(transcribe_recording(recording.id))
    return {"recording_id": recording.id, "status": recording.status}


@router.post("/{call_id}/record/abort")
async def abort_recording(
    call_id: uuid.UUID,
    payload: RecordingAbortRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _load_call(db, call_id, user.id)
    recording = await db.get(CallRecording, payload.recording_id)
    if (
        recording is None
        or recording.call_message_id != call_id
        or recording.recording_user_id != user.id
        or recording.status != "recording"
    ):
        raise AppError(404, "RECORDING_NOT_FOUND", "The active recording upload was not found.")
    recording.status = "upload_failed"
    recording.active_call_message_id = None
    await db.commit()
    await _abort_multipart_upload(recording)
    await _send_call_event(
        call_id,
        {
            "type": "recording_stopped",
            "call_id": str(call_id),
            "recording_id": str(recording.id),
            "status": "upload_failed",
        },
    )
    return {"recording_id": recording.id, "status": recording.status}


@router.get("/{call_id}/recording")
async def get_recording(
    call_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _load_call(db, call_id, user.id)
    recording = await _get_recording(db, call_id)
    media_url = None
    if recording.status in {"processing", "ready", "transcription_failed"} and _storage_is_configured():
        try:
            media_url = await asyncio.to_thread(
                _storage_client().generate_presigned_url,
                "get_object",
                Params={"Bucket": settings.R2_BUCKET_NAME, "Key": recording.media_key},
                ExpiresIn=3600,
            )
        except BotoCoreError as error:
            raise AppError(503, "STORAGE_UNAVAILABLE", "Could not create a secure recording URL.") from error
    return {
        "id": recording.id,
        "call_message_id": recording.call_message_id,
        "status": recording.status,
        "media_url": media_url,
        "content_type": recording.content_type,
        "duration_seconds": recording.duration_seconds,
        "size_bytes": recording.size_bytes,
        "is_favorite": recording.is_favorite,
        "created_at": recording.created_at,
    }


@router.patch("/{call_id}/recording/favorite")
async def set_recording_favorite(
    call_id: uuid.UUID,
    payload: RecordingFavoriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _load_call(db, call_id, user.id)
    recording = await _get_recording(db, call_id)
    recording.is_favorite = payload.is_favorite
    await db.commit()
    return {"recording_id": recording.id, "is_favorite": recording.is_favorite}


async def _recording_transcript_and_summary(
    db: AsyncSession, recording: CallRecording
) -> tuple[CallTranscript | None, CallSummary | None]:
    transcript = (
        await db.execute(
            select(CallTranscript).where(CallTranscript.call_recording_id == recording.id)
        )
    ).scalar_one_or_none()
    summary = (
        await db.execute(
            select(CallSummary).where(CallSummary.call_recording_id == recording.id)
        )
    ).scalar_one_or_none()
    return transcript, summary


@router.get("/{call_id}/transcript")
async def get_transcript(
    call_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _load_call(db, call_id, user.id)
    recording = await _get_recording(db, call_id)
    transcript, summary = await _recording_transcript_and_summary(db, recording)
    return {
        "recording_id": recording.id,
        "status": transcript.status if transcript else "not_started",
        "error_code": transcript.error_code if transcript else None,
        "full_text": transcript.full_text if transcript else None,
        "segments": transcript.segments if transcript else [],
        "language": transcript.language if transcript else None,
        "generated_at": transcript.generated_at if transcript else None,
        "summary": {
            "status": summary.status,
            "summary_text": summary.summary_text,
            "action_items": summary.action_items,
            "error_code": summary.error_code,
        }
        if summary
        else None,
    }


@router.post("/{call_id}/transcribe")
async def request_transcription(
    call_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if settings.E2EE_ENABLED:
        raise AppError(503, "TRANSCRIPTION_DISABLED_E2EE", "Server transcription is disabled while E2EE is enabled.")
    if not settings.OPENAI_API_KEY:
        raise AppError(503, "OPENAI_NOT_CONFIGURED", "Transcription is unavailable until an OpenAI API key is configured.")
    await _load_call(db, call_id, user.id)
    recording = await _get_recording(db, call_id)
    if recording.status not in {"processing", "ready", "transcription_failed"}:
        raise AppError(409, "RECORDING_NOT_READY", "The recording must finish uploading before transcription.")
    transcript, _ = await _recording_transcript_and_summary(db, recording)
    if transcript and transcript.status in {"pending", "processing", "ready"}:
        return {"recording_id": recording.id, "status": transcript.status}
    if transcript is None:
        transcript = CallTranscript(
            call_recording_id=recording.id,
            segments=[],
            model=settings.WHISPER_MODEL,
            status="pending",
        )
        db.add(transcript)
    else:
        transcript.status = "pending"
        transcript.error_code = None
    recording.status = "processing"
    await db.commit()
    _schedule_background_task(transcribe_recording(recording.id))
    return {"recording_id": recording.id, "status": "pending"}


@router.post("/{call_id}/summarize")
async def request_summary(
    call_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if settings.E2EE_ENABLED:
        raise AppError(503, "SUMMARY_DISABLED_E2EE", "Server summaries are disabled while E2EE is enabled.")
    if not settings.OPENAI_API_KEY:
        raise AppError(503, "OPENAI_NOT_CONFIGURED", "AI summaries are unavailable until an OpenAI API key is configured.")
    await _load_call(db, call_id, user.id)
    recording = await _get_recording(db, call_id)
    transcript, summary = await _recording_transcript_and_summary(db, recording)
    if transcript is None or transcript.status != "ready" or not transcript.full_text:
        raise AppError(409, "TRANSCRIPT_NOT_READY", "A completed transcript is required before summarizing.")
    if summary and summary.status == "processing":
        return {"recording_id": recording.id, "status": "processing"}
    if summary is None:
        summary = CallSummary(
            call_recording_id=recording.id,
            action_items=[],
            model=settings.OPENAI_MODEL,
            status="processing",
        )
        db.add(summary)
    else:
        summary.status = "processing"
        summary.error_code = None
        summary.model = settings.OPENAI_MODEL
    await db.commit()
    _schedule_background_task(generate_call_summary(recording.id))
    return {"recording_id": recording.id, "status": "processing"}


@router.get("/search")
async def search_call_transcripts(
    q: str = Query(min_length=1, max_length=200),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ts_query = func.plainto_tsquery("simple", q)
    statement = (
        select(
            CallRecording.id.label("recording_id"),
            CallRecording.call_message_id,
            Message.conversation_id,
            CallTranscript.full_text,
            func.ts_headline("simple", CallTranscript.full_text, ts_query).label("highlight"),
            func.ts_rank(CallTranscript.search_vector, ts_query).label("rank"),
        )
        .join(CallTranscript, CallTranscript.call_recording_id == CallRecording.id)
        .join(Message, Message.id == CallRecording.call_message_id)
        .join(
            ConversationParticipant,
            ConversationParticipant.conversation_id == Message.conversation_id,
        )
        .where(
            ConversationParticipant.user_id == user.id,
            CallRecording.deleted_at.is_(None),
            CallTranscript.status == "ready",
            CallTranscript.search_vector.op("@@")(ts_query),
        )
        .order_by(func.ts_rank(CallTranscript.search_vector, ts_query).desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(statement)).all()
    return [
        {
            "recording_id": row.recording_id,
            "call_message_id": row.call_message_id,
            "conversation_id": row.conversation_id,
            "highlight": row.highlight,
        }
        for row in rows
    ]


async def _transcribe_segment(client: httpx.AsyncClient, path: Path) -> dict:
    if not settings.OPENAI_API_KEY:
        raise RuntimeError("TRANSCRIPTION_NOT_CONFIGURED")
    for attempt in range(3):
        with path.open("rb") as audio_file:
            response = await client.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                data={
                    "model": settings.WHISPER_MODEL,
                    "response_format": "verbose_json",
                    "timestamp_granularities[]": "segment",
                },
                files={"file": (path.name, audio_file, "audio/mpeg")},
            )
        if response.status_code == 429 or response.status_code >= 500:
            if attempt < 2:
                await asyncio.sleep(2**attempt)
                continue
        response.raise_for_status()
        result = response.json()
        if not isinstance(result, dict) or not isinstance(result.get("text"), str):
            raise RuntimeError("TRANSCRIPTION_INVALID_RESPONSE")
        return result
    raise RuntimeError("TRANSCRIPTION_RETRY_EXHAUSTED")


async def _extract_transcription(media_key: str) -> tuple[list[dict], str, str | None]:
    if not shutil.which("ffmpeg"):
        raise RuntimeError("FFMPEG_NOT_CONFIGURED")
    with tempfile.TemporaryDirectory(prefix="evergift-call-") as directory:
        root = Path(directory)
        source = root / "recording"
        await asyncio.to_thread(
            _storage_client().download_file,
            settings.R2_BUCKET_NAME,
            media_key,
            str(source),
        )
        output_pattern = str(root / "audio_%03d.mp3")
        process = await asyncio.create_subprocess_exec(
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(source),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-b:a",
            "32k",
            "-f",
            "segment",
            "-segment_time",
            str(TRANSCRIPTION_SEGMENT_SECONDS),
            "-reset_timestamps",
            "1",
            output_pattern,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(process.communicate(), timeout=3600)
        if process.returncode != 0:
            logger.warning("ffmpeg could not prepare a call recording for transcription.")
            raise RuntimeError("MEDIA_PROCESSING_FAILED") from RuntimeError(stderr.decode(errors="replace")[:200])
        segment_files = sorted(root.glob("audio_*.mp3"))
        if not segment_files:
            raise RuntimeError("MEDIA_PROCESSING_FAILED")

        transcription_segments: list[dict] = []
        language: str | None = None
        async with httpx.AsyncClient(timeout=httpx.Timeout(600.0, connect=15.0)) as client:
            for index, segment_file in enumerate(segment_files):
                result = await _transcribe_segment(client, segment_file)
                language = language or result.get("language")
                offset = index * TRANSCRIPTION_SEGMENT_SECONDS
                items = result.get("segments")
                if isinstance(items, list) and items:
                    for item in items:
                        if not isinstance(item, dict) or not isinstance(item.get("text"), str):
                            continue
                        transcription_segments.append(
                            {
                                "start": max(0.0, float(item.get("start", 0)) + offset),
                                "end": max(0.0, float(item.get("end", 0)) + offset),
                                "text": item["text"].strip(),
                            }
                        )
                else:
                    transcription_segments.append(
                        {
                            "start": offset,
                            "end": offset + TRANSCRIPTION_SEGMENT_SECONDS,
                            "text": result["text"].strip(),
                        }
                    )
        full_text = " ".join(
            item["text"] for item in transcription_segments if item["text"]
        ).strip()
        if not full_text:
            raise RuntimeError("TRANSCRIPTION_EMPTY")
        return transcription_segments, full_text, language


async def transcribe_recording(recording_id: uuid.UUID) -> None:
    call_message_id: uuid.UUID | None = None
    media_key: str | None = None
    try:
        async with AsyncSessionLocal() as db:
            recording = await db.get(CallRecording, recording_id)
            if recording is None or recording.deleted_at is not None:
                return
            if not settings.OPENAI_API_KEY:
                error_code = "OPENAI_NOT_CONFIGURED"
            elif settings.E2EE_ENABLED:
                error_code = "TRANSCRIPTION_DISABLED_E2EE"
            else:
                error_code = None
            call_message_id = recording.call_message_id
            media_key = recording.media_key
            transcript = (
                await db.execute(
                    select(CallTranscript).where(CallTranscript.call_recording_id == recording_id)
                )
            ).scalar_one_or_none()
            if transcript is None:
                transcript = CallTranscript(
                    call_recording_id=recording_id,
                    segments=[],
                    model=settings.WHISPER_MODEL,
                    status="processing",
                )
                db.add(transcript)
            else:
                if transcript.status == "processing":
                    return
                transcript.status = "processing"
                transcript.error_code = None
                transcript.model = settings.WHISPER_MODEL
            if error_code:
                transcript.status = "failed"
                transcript.error_code = error_code
                recording.status = "transcription_failed"
                await db.commit()
            else:
                recording.status = "processing"
                await db.commit()

        if error_code:
            await _send_call_event(
                call_message_id,
                {
                    "type": "call_transcript_ready",
                    "call_id": str(call_message_id),
                    "recording_id": str(recording_id),
                    "status": "failed",
                    "error_code": error_code,
                },
            )
            return

        segments, full_text, language = await _extract_transcription(media_key)
        async with AsyncSessionLocal() as db:
            transcript = (
                await db.execute(
                    select(CallTranscript).where(CallTranscript.call_recording_id == recording_id)
                )
            ).scalar_one()
            recording = await db.get(CallRecording, recording_id)
            if recording is None or recording.deleted_at is not None:
                return
            now = datetime.now(UTC)
            transcript.segments = segments
            transcript.full_text = full_text
            transcript.language = language
            transcript.status = "ready"
            transcript.error_code = None
            transcript.generated_at = now
            transcript.search_vector = func.to_tsvector("simple", full_text)
            recording.status = "ready"
            await db.commit()
        await _send_call_event(
            call_message_id,
            {
                "type": "call_transcript_ready",
                "call_id": str(call_message_id),
                "recording_id": str(recording_id),
                "status": "ready",
            },
        )
    except Exception as error:
        logger.exception("Call recording transcription failed.")
        error_code = str(error) if str(error).isupper() else "TRANSCRIPTION_FAILED"
        async with AsyncSessionLocal() as db:
            recording = await db.get(CallRecording, recording_id)
            if recording is not None:
                recording.status = "transcription_failed"
            transcript = (
                await db.execute(
                    select(CallTranscript).where(CallTranscript.call_recording_id == recording_id)
                )
            ).scalar_one_or_none()
            if transcript is not None:
                transcript.status = "failed"
                transcript.error_code = error_code[:64]
            await db.commit()
        if call_message_id is not None:
            await _send_call_event(
                call_message_id,
                {
                    "type": "call_transcript_ready",
                    "call_id": str(call_message_id),
                    "recording_id": str(recording_id),
                    "status": "failed",
                    "error_code": error_code[:64],
                },
            )


def _parse_summary_response(value: str) -> tuple[str, list[str]]:
    try:
        result = json.loads(value)
    except json.JSONDecodeError as error:
        raise RuntimeError("SUMMARY_INVALID_RESPONSE") from error
    summary = result.get("summary") if isinstance(result, dict) else None
    action_items = result.get("action_items") if isinstance(result, dict) else None
    if not isinstance(summary, str) or not summary.strip() or not isinstance(action_items, list):
        raise RuntimeError("SUMMARY_INVALID_RESPONSE")
    if any(not isinstance(item, str) or not item.strip() for item in action_items):
        raise RuntimeError("SUMMARY_INVALID_RESPONSE")
    return summary.strip(), [item.strip() for item in action_items]


def _consented_user_ids(consents: list[CallConsent]) -> set[uuid.UUID]:
    return {
        row.user_id
        for row in consents
        if row.granted_at is not None and row.revoked_at is None
    }


def _ordered_upload_parts(parts: list[RecordingPart]) -> list[dict[str, object]]:
    ordered = sorted(parts, key=lambda part: part.part_number)
    if [part.part_number for part in ordered] != list(range(1, len(ordered) + 1)):
        raise AppError(422, "INVALID_RECORDING_PARTS", "Recording upload parts must be contiguous and start at 1.")
    return [{"PartNumber": part.part_number, "ETag": part.etag} for part in ordered]


async def generate_call_summary(recording_id: uuid.UUID) -> None:
    call_message_id: uuid.UUID | None = None
    try:
        async with AsyncSessionLocal() as db:
            recording = await db.get(CallRecording, recording_id)
            if recording is None or recording.deleted_at is not None:
                return
            call_message_id = recording.call_message_id
            transcript = (
                await db.execute(
                    select(CallTranscript).where(
                        CallTranscript.call_recording_id == recording_id,
                        CallTranscript.status == "ready",
                    )
                )
            ).scalar_one_or_none()
            summary = (
                await db.execute(
                    select(CallSummary).where(CallSummary.call_recording_id == recording_id)
                )
            ).scalar_one_or_none()
            if transcript is None or not transcript.full_text or summary is None:
                return
            text = transcript.full_text[:80_000]
            summary.status = "processing"
            summary.error_code = None
            summary.model = settings.OPENAI_MODEL
            await db.commit()

        raw_response = ""
        async with AsyncSessionLocal() as db:
            message = await db.get(Message, call_message_id)
            conversation_id = message.conversation_id if message else None
            recipients = (
                await db.execute(
                    select(ConversationParticipant.user_id).where(
                        ConversationParticipant.conversation_id == conversation_id
                    )
                )
            ).scalars().all() if conversation_id else []
        prompt = (
            "Create concise meeting notes from the call transcript. Return only valid JSON with "
            'exactly these keys: {"summary": string, "action_items": string[]}. '
            "Do not invent decisions or owners absent from the transcript."
        )
        async for chunk in _openai_content_stream(
            [
                {"role": "system", "content": prompt},
                {"role": "user", "content": text},
            ]
        ):
            raw_response += chunk
            event = {
                "type": "call_summary_chunk",
                "call_id": str(call_message_id),
                "conversation_id": str(conversation_id) if conversation_id else None,
                "content": chunk,
            }
            await asyncio.gather(*(connection_manager.send_to_user(user_id, event) for user_id in recipients))
        summary_text, action_items = _parse_summary_response(raw_response)
        async with AsyncSessionLocal() as db:
            summary = (
                await db.execute(
                    select(CallSummary).where(CallSummary.call_recording_id == recording_id)
                )
            ).scalar_one()
            summary.summary_text = summary_text
            summary.action_items = action_items
            summary.status = "ready"
            summary.error_code = None
            summary.generated_at = datetime.now(UTC)
            await db.commit()
        await _send_call_event(
            call_message_id,
            {
                "type": "call_summary_done",
                "call_id": str(call_message_id),
                "status": "ready",
                "summary_text": summary_text,
                "action_items": action_items,
            },
        )
    except Exception as error:
        logger.exception("Call summary generation failed.")
        error_code = str(error) if str(error).isupper() else "SUMMARY_FAILED"
        async with AsyncSessionLocal() as db:
            summary = (
                await db.execute(
                    select(CallSummary).where(CallSummary.call_recording_id == recording_id)
                )
            ).scalar_one_or_none()
            if summary is not None:
                summary.status = "failed"
                summary.error_code = error_code[:64]
                await db.commit()
        if call_message_id is not None:
            await _send_call_event(
                call_message_id,
                {
                    "type": "call_summary_done",
                    "call_id": str(call_message_id),
                    "status": "failed",
                    "error_code": error_code[:64],
                },
            )


async def run_recording_retention_once() -> None:
    now = datetime.now(UTC)
    async with AsyncSessionLocal() as db:
        stale_uploads = (
            await db.execute(
                select(CallRecording)
                .where(
                    CallRecording.status == "recording",
                    CallRecording.created_at < now - timedelta(hours=24),
                )
                .limit(100)
                .with_for_update(skip_locked=True)
            )
        ).scalars().all()
        for recording in stale_uploads:
            recording.status = "upload_failed"
            recording.active_call_message_id = None
        await db.commit()
    for recording in stale_uploads:
        await _abort_multipart_upload(recording)

    async with AsyncSessionLocal() as db:
        expired = (
            await db.execute(
                select(CallRecording)
                .where(
                    CallRecording.deleted_at.is_(None),
                    CallRecording.is_favorite.is_(False),
                    CallRecording.created_at
                    < now - timedelta(days=settings.RECORDING_RETENTION_DAYS),
                )
                .limit(100)
                .with_for_update(skip_locked=True)
            )
        ).scalars().all()
        for recording in expired:
            recording.deleted_at = now
            recording.purge_after = now + timedelta(days=RETENTION_GRACE_DAYS)
        await db.commit()

    if not _storage_is_configured():
        return
    async with AsyncSessionLocal() as db:
        ready_to_purge = (
            await db.execute(
                select(CallRecording)
                .where(
                    CallRecording.deleted_at.is_not(None),
                    CallRecording.purge_after <= now,
                )
                .limit(100)
                .with_for_update(skip_locked=True)
            )
        ).scalars().all()
        for recording in ready_to_purge:
            try:
                await asyncio.to_thread(
                    _storage_client().delete_object,
                    Bucket=settings.R2_BUCKET_NAME,
                    Key=recording.media_key,
                )
            except BotoCoreError:
                logger.warning("Could not purge an expired call recording object.")
                continue
            await db.delete(recording)
        await db.commit()


async def recording_retention_loop() -> None:
    while True:
        try:
            await run_recording_retention_once()
        except Exception:
            logger.exception("Call recording retention pass failed.")
        await asyncio.sleep(24 * 60 * 60)
