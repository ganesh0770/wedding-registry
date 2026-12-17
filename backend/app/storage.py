import boto3
from botocore.config import Config
from config import settings


def get_s3_client():
    return boto3.client(
        "s3",
        endpoint_url="https://s3.us-east-005.backblazeb2.com",  # Your B2 Endpoint
        region_name="us-east-005",  # Your B2 Region (extracted from endpoint)
        aws_access_key_id=settings.R2_ACCESS_KEY_ID,
        aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},  # Required for B2
        ),
    )
