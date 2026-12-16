import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.config import settings
from app.database import get_db
from app.dependencies import get_current_user, require_admin, require_super_admin
from app.exceptions import AppError
from app.models import (
    AuditLog,
    FeatureFlag,
    ImpersonationLog,
    ImpersonationRequest,
    Message,
    MessageDeletionBackup,
    MessageReaction,
    User,
    UserReport,
    UserSession,
    UserWarning,
)
from app.routers import chat
from app.schemas import (
    AdminSuspendRequest,
    FeatureFlagUpdateRequest,
    ImpersonationConsentRequest,
    ReportCreateRequest,
    ReportDTO,
    ReportResolveRequest,
    UserPublicDTO,
    UserWarningRequest,
)
from app.security import IMPERSONATION_COOKIE_NAME, create_impersonation_token

router = APIRouter(prefix="/admin", tags=["admin"])
support_router = APIRouter(prefix="/impersonation", tags=["impersonation"])
reports_router = APIRouter(prefix="/reports", tags=["reports"])


def _audit(
    actor_id: uuid.UUID,
    action: str,
    target_type: str,
    target_id: uuid.UUID | str,
    metadata: dict | None = None,
) -> AuditLog:
    return AuditLog(
        actor_id=actor_id,
        action=action,
        target_type=target_type,
        target_id=str(target_id),
        metadata_json=metadata or {},
    )


def _guard_target_role(actor: User, target: User) -> None:
    if target.role in {"admin", "super_admin"} and actor.role != "super_admin":
        raise AppError(403, "SUPER_ADMIN_REQUIRED", "Only a super administrator can manage administrator accounts.")


@router.get("/users", response_model=list[UserPublicDTO])
async def list_users(
    query: str = Query(default="", max_length=100),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    statement = select(User).order_by(User.created_at.desc(), User.id).limit(limit).offset(offset)
    if query.strip():
        term = f"%{query.strip().lower()}%"
        statement = statement.where(
            func.lower(User.email).like(term) | func.lower(User.full_name).like(term)
        )
    return (await db.execute(statement)).scalars().all()


@router.post("/users/{user_id}/suspend", response_model=UserPublicDTO)
async def suspend_user(
    user_id: uuid.UUID,
    payload: AdminSuspendRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if user_id == admin.id:
        raise AppError(400, "CANNOT_SUSPEND_SELF", "You cannot suspend your own account.")
    target = (await db.execute(select(User).where(User.id == user_id).with_for_update())).scalar_one_or_none()
    if target is None:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    _guard_target_role(admin, target)
    target.suspended_at = datetime.now(UTC)
    target.suspension_reason = payload.reason
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == target.id, UserSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    db.add(_audit(admin.id, "user_suspended", "user", target.id, {"reason": payload.reason}))
    await db.commit()
    await connection_manager.send_to_user(
        target.id,
        {"type": "account_suspended", "reason": payload.reason},
    )
    return target


@router.post("/users/{user_id}/unsuspend", response_model=UserPublicDTO)
async def unsuspend_user(
    user_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    target = (await db.execute(select(User).where(User.id == user_id).with_for_update())).scalar_one_or_none()
    if target is None:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    _guard_target_role(admin, target)
    target.suspended_at = None
    target.suspension_reason = None
    db.add(_audit(admin.id, "user_unsuspended", "user", target.id))
    await db.commit()
    return target


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: uuid.UUID,
    admin: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    if user_id == admin.id:
        raise AppError(400, "CANNOT_DELETE_SELF", "You cannot delete your own account.")
    target = await db.get(User, user_id)
    if target is None:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    db.add(_audit(admin.id, "user_deleted", "user", target.id, {"email": target.email}))
    await db.delete(target)
    await db.commit()
    await connection_manager.send_to_user(target.id, {"type": "account_suspended", "reason": "Account deleted."})
    return {"user_id": user_id, "deleted": True}


@router.post("/users/{user_id}/warn")
async def warn_user(
    user_id: uuid.UUID,
    payload: UserWarningRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    target = await db.get(User, user_id)
    if target is None:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    _guard_target_role(admin, target)
    warning = UserWarning(user_id=target.id, issued_by=admin.id, reason=payload.reason)
    db.add(warning)
    db.add(_audit(admin.id, "user_warned", "user", target.id, {"reason": payload.reason}))
    await db.commit()
    await connection_manager.send_to_user(
        target.id,
        {"type": "account_warning", "reason": payload.reason},
    )
    return {"warning_id": warning.id, "user_id": target.id, "created_at": warning.created_at}


@reports_router.post("")
async def create_report(
    payload: ReportCreateRequest,
    reporter: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.target_type == "user":
        target_user = await db.get(User, payload.target_id)
        if target_user is None or target_user.id == reporter.id:
            raise AppError(404, "REPORT_TARGET_NOT_FOUND", "This user cannot be reported.")
    else:
        message = await db.get(Message, payload.target_id)
        if message is None or message.deleted_at is not None:
            raise AppError(404, "REPORT_TARGET_NOT_FOUND", "This message cannot be reported.")
        membership = await db.execute(
            select(Message.id)
            .join(
                chat.ConversationParticipant,
                chat.ConversationParticipant.conversation_id == Message.conversation_id,
            )
            .where(Message.id == message.id, chat.ConversationParticipant.user_id == reporter.id)
        )
        if membership.scalar_one_or_none() is None:
            raise AppError(404, "REPORT_TARGET_NOT_FOUND", "This message cannot be reported.")
    report = UserReport(
        reporter_id=reporter.id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        reason=payload.reason,
    )
    db.add(report)
    await db.commit()
    return {"report_id": report.id, "status": report.status}


@router.get("/reports", response_model=list[ReportDTO])
async def list_reports(
    status_filter: str = Query(default="open", alias="status", pattern="^(open|appealed|resolved|dismissed|all)$"),
    limit: int = Query(default=50, ge=1, le=100),
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    statement = select(UserReport).order_by(UserReport.created_at.desc()).limit(limit)
    if status_filter != "all":
        statement = statement.where(UserReport.status == status_filter)
    return (await db.execute(statement)).scalars().all()


@reports_router.post("/{report_id}/appeal")
async def appeal_report(
    report_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    report = await db.get(UserReport, report_id, with_for_update=True)
    if report is None or report.reporter_id != user.id:
        raise AppError(404, "REPORT_NOT_FOUND", "Report not found.")
    if report.status not in {"resolved", "dismissed"}:
        raise AppError(409, "REPORT_NOT_APPEALABLE", "Only a resolved report can be appealed.")
    report.status = "appealed"
    report.resolved_by = None
    report.resolved_at = None
    db.add(_audit(user.id, "report_appealed", "report", report.id))
    await db.commit()
    return {"report_id": report.id, "status": report.status}


@router.post("/reports/{report_id}/resolve", response_model=ReportDTO)
async def resolve_report(
    report_id: uuid.UUID,
    payload: ReportResolveRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    report = await db.get(UserReport, report_id, with_for_update=True)
    if report is None:
        raise AppError(404, "REPORT_NOT_FOUND", "Report not found.")
    if report.status not in {"open", "appealed"}:
        raise AppError(409, "REPORT_ALREADY_RESOLVED", "This report has already been resolved.")
    report.status = payload.status
    report.resolved_by = admin.id
    report.resolved_at = datetime.now(UTC)
    db.add(_audit(admin.id, f"report_{payload.status}", "report", report.id))
    await db.commit()
    return report


@router.delete("/messages/{message_id}")
async def moderate_message(
    message_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    message = (
        await db.execute(select(Message).where(Message.id == message_id).with_for_update())
    ).scalar_one_or_none()
    if message is None or message.deleted_at is not None:
        raise AppError(404, "MESSAGE_NOT_FOUND", "Message not found.")
    now = datetime.now(UTC)
    db.add(
        MessageDeletionBackup(
            message_id=message.id,
            payload={
                "content": message.content,
                "media_key": message.media_key,
                "media_filename": message.media_filename,
                "media_content_type": message.media_content_type,
                "media_size": message.media_size,
                "duration_seconds": message.duration_seconds,
                "transcript_text": message.transcript_text,
                "payment_amount_cents": message.payment_amount_cents,
                "payment_currency": message.payment_currency,
                "payment_status": message.payment_status,
                "payment_checkout_url": message.payment_checkout_url,
            },
            expires_at=now + timedelta(minutes=5),
        )
    )
    message.content = None
    message.media_key = None
    message.media_filename = None
    message.media_content_type = None
    message.media_size = None
    message.duration_seconds = None
    message.transcript_text = None
    message.payment_amount_cents = None
    message.payment_currency = None
    message.payment_status = None
    message.payment_checkout_url = None
    message.search_vector = None
    message.deleted_at = now
    await db.execute(delete(MessageReaction).where(MessageReaction.message_id == message.id))
    db.add(_audit(admin.id, "message_deleted_for_everyone", "message", message.id))
    await db.commit()
    await db.refresh(message)
    sender = await db.get(User, message.sender_id)
    if sender is not None:
        dto = (await chat._message_dtos(db, [(message, sender)], admin.id))[0]
        await chat._broadcast_message_event(
            db,
            message.conversation_id,
            {
                "type": "message_deleted",
                "conversation_id": str(message.conversation_id),
                "message_id": str(message.id),
                "message": dto.model_dump(mode="json"),
            },
        )
    return {"message_id": message.id, "deleted_at": message.deleted_at}


@router.get("/analytics")
async def analytics(
    days: int = Query(default=30, ge=1, le=90),
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    dau = await db.scalar(select(func.count(User.id)).where(User.last_seen_at >= now - timedelta(days=1)))
    mau = await db.scalar(select(func.count(User.id)).where(User.last_seen_at >= now - timedelta(days=30)))
    since = now - timedelta(days=days)
    daily_messages = (
        await db.execute(
            select(func.date_trunc("day", Message.created_at), func.count(Message.id))
            .where(Message.created_at >= since)
            .group_by(func.date_trunc("day", Message.created_at))
            .order_by(func.date_trunc("day", Message.created_at))
        )
    ).all()
    media_volume = await db.scalar(
        select(func.coalesce(func.sum(Message.media_size), 0)).where(
            Message.created_at >= since,
            Message.media_size.is_not(None),
            Message.deleted_at.is_(None),
        )
    )
    return {
        "dau": dau or 0,
        "mau": mau or 0,
        "messages_per_day": [
            {"date": day.isoformat(), "count": count} for day, count in daily_messages
        ],
        "media_bytes": media_volume or 0,
    }


@router.get("/audit-logs")
async def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=100),
    before: datetime | None = None,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    statement = select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)
    if before:
        statement = statement.where(AuditLog.created_at < before)
    rows = (await db.execute(statement)).scalars().all()
    return [
        {
            "id": item.id,
            "actor_id": item.actor_id,
            "action": item.action,
            "target_type": item.target_type,
            "target_id": item.target_id,
            "metadata": item.metadata_json,
            "created_at": item.created_at,
        }
        for item in rows
    ]


@router.get("/feature-flags")
async def list_feature_flags(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.execute(select(FeatureFlag).order_by(FeatureFlag.key, FeatureFlag.scope))).scalars().all()
    return [
        {"key": item.key, "scope": item.scope, "enabled": item.enabled, "rollout_percent": item.rollout_percent}
        for item in rows
    ]


@router.put("/feature-flags")
async def update_feature_flag(
    payload: FeatureFlagUpdateRequest,
    admin: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    flag = await db.get(FeatureFlag, (payload.key, payload.scope))
    if flag is None:
        flag = FeatureFlag(
            key=payload.key,
            scope=payload.scope,
            enabled=payload.enabled,
            rollout_percent=payload.rollout_percent,
        )
        db.add(flag)
    else:
        flag.enabled = payload.enabled
        flag.rollout_percent = payload.rollout_percent
    db.add(
        _audit(
            admin.id,
            "feature_flag_updated",
            "feature_flag",
            f"{payload.key}:{payload.scope}",
            {"enabled": payload.enabled, "rollout_percent": payload.rollout_percent},
        )
    )
    await db.commit()
    return {"key": flag.key, "scope": flag.scope, "enabled": flag.enabled, "rollout_percent": flag.rollout_percent}


@router.post("/impersonation-requests/{user_id}")
async def request_impersonation(
    user_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    target = await db.get(User, user_id)
    if target is None or target.id == admin.id or target.role != "user" or target.is_workspace_guest:
        raise AppError(404, "IMPERSONATION_TARGET_NOT_FOUND", "This account cannot be impersonated.")
    if target.suspended_at is not None:
        raise AppError(409, "IMPERSONATION_TARGET_SUSPENDED", "Suspended accounts cannot be impersonated.")
    now = datetime.now(UTC)
    request = ImpersonationRequest(
        admin_id=admin.id,
        user_id=target.id,
        expires_at=now + timedelta(minutes=10),
    )
    db.add(request)
    db.add(_audit(admin.id, "impersonation_consent_requested", "user", target.id))
    await db.commit()
    await connection_manager.send_to_user(
        target.id,
        {
            "type": "impersonation_consent_requested",
            "request_id": str(request.id),
            "admin_name": admin.full_name,
            "expires_at": request.expires_at.isoformat(),
        },
    )
    return {"request_id": request.id, "status": request.status, "expires_at": request.expires_at}


@router.get("/impersonation-requests/{request_id}")
async def get_impersonation_request_status(
    request_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    request = await db.get(ImpersonationRequest, request_id)
    if request is None or request.admin_id != admin.id:
        raise AppError(404, "IMPERSONATION_REQUEST_NOT_FOUND", "Support request not found.")
    if request.status == "pending" and request.expires_at <= datetime.now(UTC):
        request.status = "expired"
        await db.commit()
    return {"request_id": request.id, "status": request.status, "expires_at": request.expires_at}


@support_router.get("/requests")
async def list_my_impersonation_requests(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    rows = (
        await db.execute(
            select(ImpersonationRequest, User.full_name)
            .join(User, User.id == ImpersonationRequest.admin_id)
            .where(
                ImpersonationRequest.user_id == user.id,
                ImpersonationRequest.status == "pending",
                ImpersonationRequest.expires_at > now,
            )
            .order_by(ImpersonationRequest.created_at.desc())
        )
    ).all()
    return [
        {
            "id": request.id,
            "admin_name": admin_name,
            "created_at": request.created_at,
            "expires_at": request.expires_at,
        }
        for request, admin_name in rows
    ]


@support_router.post("/requests/{request_id}/consent")
async def respond_to_impersonation_request(
    request_id: uuid.UUID,
    payload: ImpersonationConsentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    request = (
        await db.execute(
            select(ImpersonationRequest)
            .where(ImpersonationRequest.id == request_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if request is None or request.user_id != user.id:
        raise AppError(404, "IMPERSONATION_REQUEST_NOT_FOUND", "Support request not found.")
    if request.status != "pending" or request.expires_at <= datetime.now(UTC):
        raise AppError(410, "IMPERSONATION_REQUEST_EXPIRED", "This support request is no longer active.")
    request.status = payload.decision
    request.consented_at = datetime.now(UTC) if payload.decision == "consented" else None
    db.add(_audit(user.id, f"impersonation_{payload.decision}", "user", user.id, {"request_id": str(request.id)}))
    await db.commit()
    return {"request_id": request.id, "status": request.status}


@router.post("/impersonation-requests/{request_id}/exchange")
async def exchange_impersonation_consent(
    request_id: uuid.UUID,
    response: Response,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    request = (
        await db.execute(
            select(ImpersonationRequest)
            .where(ImpersonationRequest.id == request_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if request is None or request.admin_id != admin.id:
        raise AppError(404, "IMPERSONATION_REQUEST_NOT_FOUND", "Support request not found.")
    if request.status != "consented" or request.expires_at <= now:
        raise AppError(403, "IMPERSONATION_CONSENT_REQUIRED", "The user must consent before support access.")
    target = await db.get(User, request.user_id)
    if target is None or target.suspended_at is not None:
        raise AppError(409, "IMPERSONATION_TARGET_UNAVAILABLE", "This account is unavailable for support.")

    log = ImpersonationLog(admin_id=admin.id, user_id=target.id, started_at=now)
    db.add(log)
    request.status = "exchanged"
    db.add(
        _audit(
            admin.id,
            "impersonation_started",
            "user",
            target.id,
            {"impersonation_log_id": str(log.id), "consent_request_id": str(request.id)},
        )
    )
    await db.commit()
    token = create_impersonation_token(admin.id, target.id, log.id)
    response.set_cookie(
        IMPERSONATION_COOKIE_NAME,
        token,
        max_age=15 * 60,
        path="/",
        httponly=True,
        secure=True,
        samesite="none",
        domain=settings.COOKIE_DOMAIN or None,
    )
    return {"started": True, "expires_in": 900, "user": UserPublicDTO.model_validate(target)}
