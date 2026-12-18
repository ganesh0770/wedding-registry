"""Add event types to registries and contact phone numbers to users.

Revision ID: 0021_registry_events_and_phone
Revises: 0020_admin_moderation
"""

import sqlalchemy as sa

from alembic import op

revision = "0021_registry_events_and_phone"
down_revision = "0020_admin_moderation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("wedding_events", sa.Column("event_type", sa.String(length=32), server_default="wedding", nullable=False))
    op.add_column("wedding_events", sa.Column("custom_event_name", sa.String(length=80), nullable=True))
    op.add_column("users", sa.Column("phone_number", sa.String(length=24), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "phone_number")
    op.drop_column("wedding_events", "custom_event_name")
    op.drop_column("wedding_events", "event_type")
