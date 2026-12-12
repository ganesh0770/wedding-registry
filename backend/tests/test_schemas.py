import pytest
from pydantic import ValidationError

from app.schemas import SignupRequest, WeddingCreateRequest


def test_signup_requires_valid_payload():
    payload = SignupRequest(
        email="TEST@example.com",
        password="secure-password",
        full_name="Test User",
    )

    assert payload.email == "TEST@example.com"
    assert payload.full_name == "Test User"


def test_signup_rejects_short_password():
    with pytest.raises(ValidationError):
        SignupRequest(
            email="test@example.com",
            password="short",
            full_name="Test User",
        )


@pytest.mark.parametrize(
    "slug",
    ["Wedding Registry", "Wedding_Registry"],
)
def test_wedding_slug_rejects_invalid_formats(slug):
    with pytest.raises(ValidationError):
        WeddingCreateRequest(
            slug=slug,
            couple_names="Test Couple",
        )
