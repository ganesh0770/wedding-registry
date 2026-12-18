from pathlib import Path
from urllib.parse import quote

import boto3
from botocore.config import Config

from app.config import settings

LOCAL_MEDIA_DIR = Path(__file__).resolve().parent.parent / "uploads"


def r2_private_storage_configured() -> bool:
    values = (settings.R2_ACCESS_KEY_ID, settings.R2_SECRET_ACCESS_KEY, settings.R2_BUCKET_NAME, settings.R2_REGION)
    return all(value and not value.startswith("your-") for value in values)


def r2_storage_configured() -> bool:
    return r2_private_storage_configured() and bool(settings.R2_PUBLIC_URL) and not settings.R2_PUBLIC_URL.startswith("your-")


def uses_local_media() -> bool:
    return settings.ENVIRONMENT.lower() in {"development", "local"} and not r2_storage_configured()


def get_s3_client():
    """Create the S3-compatible client used for private and public uploads."""
    return boto3.client(
        "s3",
        endpoint_url=f"https://s3.{settings.R2_REGION}.backblazeb2.com",
        region_name=settings.R2_REGION,
        aws_access_key_id=settings.R2_ACCESS_KEY_ID,
        aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def generate_presigned_upload(key: str, content_type: str, expires_in: int = 600) -> str:
    client = get_s3_client()
    return client.generate_presigned_url(
        "put_object",
        Params={"Bucket": settings.R2_BUCKET_NAME, "Key": key, "ContentType": content_type},
        ExpiresIn=expires_in,
    )


def upload_public_object(key: str, content_type: str, body: bytes) -> None:
    """Upload a public image from the API server, avoiding browser bucket CORS."""
    if uses_local_media():
        local_path = LOCAL_MEDIA_DIR / key
        local_path.parent.mkdir(parents=True, exist_ok=True)
        local_path.write_bytes(body)
        return
    if not r2_private_storage_configured():
        raise RuntimeError("R2 storage credentials and bucket settings are required outside development.")
    get_s3_client().put_object(
        Bucket=settings.R2_BUCKET_NAME,
        Key=key,
        Body=body,
        ContentType=content_type,
        CacheControl="public, max-age=31536000, immutable",
    )


def upload_private_object(key: str, content_type: str, body: bytes) -> None:
    """Upload a private chat or status attachment without public cache metadata."""
    if uses_local_media():
        local_path = LOCAL_MEDIA_DIR / key
        local_path.parent.mkdir(parents=True, exist_ok=True)
        local_path.write_bytes(body)
        return
    if not r2_private_storage_configured():
        raise RuntimeError("R2 storage credentials and bucket settings are required outside development.")
    get_s3_client().put_object(
        Bucket=settings.R2_BUCKET_NAME,
        Key=key,
        Body=body,
        ContentType=content_type,
    )


def delete_storage_object(key: str) -> None:
    """Delete a media object from local development storage or R2."""
    if uses_local_media():
        local_path = (LOCAL_MEDIA_DIR / key).resolve()
        if LOCAL_MEDIA_DIR.resolve() not in local_path.parents:
            raise ValueError("Invalid media key.")
        local_path.unlink(missing_ok=True)
        return
    if not r2_private_storage_configured():
        raise RuntimeError("R2 storage credentials and bucket settings are required outside development.")
    get_s3_client().delete_object(Bucket=settings.R2_BUCKET_NAME, Key=key)


def generate_presigned_download(key: str, expires_in: int = 3600) -> str:
    client = get_s3_client()
    return client.generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.R2_BUCKET_NAME, "Key": key},
        ExpiresIn=expires_in,
    )


def public_media_url(key: str) -> str:
    """Build a stable URL for an object in a publicly readable media bucket."""
    if uses_local_media():
        return f"{settings.LOCAL_MEDIA_BASE_URL.rstrip('/')}/{quote(key, safe='/')}"
    if not r2_storage_configured():
        raise RuntimeError("R2 public media settings are required outside development.")
    if not settings.R2_PUBLIC_URL or not settings.R2_BUCKET_NAME:
        raise RuntimeError("Public media URL is not configured.")
    base_url = settings.R2_PUBLIC_URL.rstrip("/")
    # Backblaze's S3-compatible public URL includes the bucket in the path.
    if "backblazeb2.com" in base_url and not base_url.endswith(f"/{settings.R2_BUCKET_NAME}"):
        base_url = f"{base_url}/{settings.R2_BUCKET_NAME}"
    return f"{base_url}/{quote(key, safe='/')}"
