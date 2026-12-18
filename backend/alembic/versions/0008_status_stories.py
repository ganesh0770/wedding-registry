"""Add ephemeral status stories.

Revision ID: 0008_status_stories
Revises: 0007_chat_payments
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0008_status_stories"
down_revision = "0007_chat_payments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "statuses",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content_type", sa.String(length=10), nullable=False),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("media_key", sa.String(length=1024), nullable=True),
        sa.Column("media_filename", sa.String(length=255), nullable=True),
        sa.Column("media_content_type", sa.String(length=128), nullable=True),
        sa.Column("media_size", sa.BigInteger(), nullable=True),
        sa.Column("background_color", sa.String(length=20), server_default="rose", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_statuses_user_expires", "statuses", ["user_id", "expires_at"])
    op.create_index("ix_statuses_expires_at", "statuses", ["expires_at"])
    op.create_table(
        "status_views",
        sa.Column(
            "status_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("statuses.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "viewer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("viewed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_status_views_viewer_id", "status_views", ["viewer_id"])


def downgrade() -> None:
    op.drop_index("ix_status_views_viewer_id", table_name="status_views")
    op.drop_table("status_views")
    op.drop_index("ix_statuses_expires_at", table_name="statuses")
    op.drop_index("ix_statuses_user_expires", table_name="statuses")
    op.drop_table("statuses")
