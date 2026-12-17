import boto3
from botocore.config import Config

from app.config import settings

client = boto3.client(
    "s3",
    endpoint_url="https://s3.us-east-005.backblazeb2.com",  # your B2 endpoint
    region_name="us-east-005",  # Your B2 Region (extracted from endpoint)
    aws_access_key_id=settings.R2_ACCESS_KEY_ID,
    aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
    config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
)

# client.put_bucket_cors(
#     Bucket=settings.R2_BUCKET_NAME,
#     CORSConfiguration={
#         "CORSRules": [
#             {
#                 "AllowedOrigins": [
#                     "http://localhost:3000",
#                     "https://wedding-registry-kohl-one.vercel.app",
#                 ],
#                 "AllowedMethods": ["PUT", "GET", "HEAD"],
#                 "AllowedHeaders": ["*"],
#                 "ExposeHeaders": ["ETag"],
#                 "MaxAgeSeconds": 3600,
#             }
#         ]
#     },
# )


# app/storage.py
import boto3
from botocore.config import Config

from app.config import settings


def get_s3_client():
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


def generate_presigned_download(key: str, expires_in: int = 3600) -> str:
    client = get_s3_client()
    return client.generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.R2_BUCKET_NAME, "Key": key},
        ExpiresIn=expires_in,
    )
