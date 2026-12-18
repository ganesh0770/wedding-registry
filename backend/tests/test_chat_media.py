import pytest

from app.config import settings
from app.exceptions import AppError
from app.routers.chat import _safe_filename, presign_media_upload


@pytest.mark.asyncio
async def test_media_presign_reports_missing_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "R2_ACCOUNT_ID", "")
    monkeypatch.setattr(settings, "R2_ACCESS_KEY_ID", "")
    monkeypatch.setattr(settings, "R2_SECRET_ACCESS_KEY", "")
    monkeypatch.setattr(settings, "R2_BUCKET_NAME", "")

    with pytest.raises(AppError) as error:
        await presign_media_upload("photo.png", "image/png", None)

    assert error.value.status_code == 503
    assert error.value.code == "STORAGE_NOT_CONFIGURED"


def test_safe_filename_removes_paths_and_unsafe_characters() -> None:
    assert _safe_filename(r"../../holiday photo!.png") == "holiday_photo_.png"
