import hashlib
import hmac
import time

from app.routers.stripe_webhook import _verify_stripe_signature


def test_stripe_webhook_signature_accepts_valid_and_rejects_invalid_signatures() -> None:
    payload = b'{"type":"checkout.session.completed"}'
    secret = "whsec-test-secret"
    timestamp = int(time.time())
    signed_payload = str(timestamp).encode() + b"." + payload
    signature = hmac.new(secret.encode(), signed_payload, hashlib.sha256).hexdigest()

    assert _verify_stripe_signature(payload, f"t={timestamp},v1={signature}", secret)
    assert not _verify_stripe_signature(payload, f"t={timestamp},v1=invalid", secret)


def test_stripe_webhook_signature_rejects_stale_timestamps() -> None:
    payload = b'{"type":"checkout.session.completed"}'
    secret = "whsec-test-secret"
    timestamp = int(time.time()) - 600
    signed_payload = str(timestamp).encode() + b"." + payload
    signature = hmac.new(secret.encode(), signed_payload, hashlib.sha256).hexdigest()

    assert not _verify_stripe_signature(payload, f"t={timestamp},v1={signature}", secret)
