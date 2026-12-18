"""Add per-user message hiding and deletion restore backups.

Revision ID: 0018_message_lifecycle
Revises: 0017_message_reactions_replies
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0018_message_lifecycle"
down_revision = "0017_message_reactions_replies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "message_hidden",
        sa.Column("message_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("hidden_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["message_id"], ["messages.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("message_id", "user_id"),
    )
    op.create_table(
        "message_deletion_backups",
        sa.Column("message_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["message_id"], ["messages.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("message_id"),
    )
    op.create_index(
        "ix_message_deletion_backups_expires_at",
        "message_deletion_backups",
        ["expires_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_message_deletion_backups_expires_at", table_name="message_deletion_backups")
    op.drop_table("message_deletion_backups")
    op.drop_table("message_hidden")
