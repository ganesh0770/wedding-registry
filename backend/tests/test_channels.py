import uuid

import pytest
from pydantic import ValidationError

from app.models import Channel, ChannelMember, User
from app.routers.channels import can_post, is_admin
from app.schemas import ChannelPostCreateRequest


def test_channel_permissions_are_centralized_and_ban_aware() -> None:
    owner_id = uuid.uuid4()
    channel = Channel(id=uuid.uuid4(), owner_id=owner_id, name="Registry", slug="registry")
    owner = User(id=owner_id, email="owner@example.test", password_hash="x", full_name="Owner")
    member_user = User(id=uuid.uuid4(), email="member@example.test", password_hash="x", full_name="Member")
    admin = ChannelMember(channel_id=channel.id, user_id=member_user.id, role="admin", is_banned=False)
    banned_admin = ChannelMember(channel_id=channel.id, user_id=member_user.id, role="admin", is_banned=True)
    regular_member = ChannelMember(channel_id=channel.id, user_id=member_user.id, role="member", is_banned=False)

    assert is_admin(owner, channel, None)
    assert can_post(owner, channel, None)
    assert is_admin(member_user, channel, admin)
    assert can_post(member_user, channel, admin)
    assert not is_admin(member_user, channel, regular_member)
    assert not can_post(member_user, channel, banned_admin)


def test_channel_post_rejects_empty_content() -> None:
    with pytest.raises(ValidationError):
        ChannelPostCreateRequest(content="   ")

    payload = ChannelPostCreateRequest(content="  Welcome  ")
    assert payload.content == "Welcome"
