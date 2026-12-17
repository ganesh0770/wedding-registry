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

client.put_bucket_cors(
    Bucket=settings.R2_BUCKET_NAME,
    CORSConfiguration={
        "CORSRules": [
            {
                "AllowedOrigins": [
                    "http://localhost:3000",
                    "https://wedding-registry-kohl-one.vercel.app",
                ],
                "AllowedMethods": ["PUT", "GET", "HEAD"],
                "AllowedHeaders": ["*"],
                "ExposeHeaders": ["ETag"],
                "MaxAgeSeconds": 3600,
            }
        ]
    },
)
