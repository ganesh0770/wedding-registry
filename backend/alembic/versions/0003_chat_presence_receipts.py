"""Add user presence and message receipts.

Revision ID: 0003_chat_presence_receipts
Revises: 0002_chat
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0003_chat_presence_receipts"
down_revision = "0002_chat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "message_receipts",
        sa.Column(
            "message_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("messages.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_message_receipts_user_read", "message_receipts", ["user_id", "read_at"])


def downgrade() -> None:
    op.drop_index("ix_message_receipts_user_read", table_name="message_receipts")
    op.drop_table("message_receipts")
    op.drop_column("users", "last_seen_at")
