"""Add voice messages to conversations.

Revision ID: 0015_voice_messages
Revises: 0014_collaborative_workspace
"""

import sqlalchemy as sa

from alembic import op

revision = "0015_voice_messages"
down_revision = "0014_collaborative_workspace"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("duration_seconds", sa.Integer(), nullable=True))
    op.add_column("messages", sa.Column("transcript_text", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_messages_duration_seconds",
        "messages",
        "duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 300",
    )
    op.drop_constraint("ck_messages_message_type", "messages", type_="check")
    op.create_check_constraint(
        "ck_messages_message_type",
        "messages",
        "message_type IN ('text', 'image', 'file', 'voice', 'payment_request', 'call', 'missed_call', 'rejected_call', 'broadcast')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_messages_message_type", "messages", type_="check")
    op.create_check_constraint(
        "ck_messages_message_type",
        "messages",
        "message_type IN ('text', 'image', 'file', 'payment_request', 'call', 'missed_call', 'rejected_call', 'broadcast')",
    )
    op.drop_constraint("ck_messages_duration_seconds", "messages", type_="check")
    op.drop_column("messages", "transcript_text")
    op.drop_column("messages", "duration_seconds")
