"""Add broadcast lists and one-way announcement messages.

Revision ID: 0013_broadcast_lists
Revises: 0012_call_recordings
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0013_broadcast_lists"
down_revision = "0012_call_recordings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "broadcast_lists",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "owner_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_broadcast_lists_owner_id", "broadcast_lists", ["owner_id"])

    op.create_table(
        "broadcast_recipients",
        sa.Column(
            "list_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("broadcast_lists.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("added_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("muted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_broadcast_recipients_user_id", "broadcast_recipients", ["user_id"])

    op.create_table(
        "broadcast_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "list_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("broadcast_lists.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "sender_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("media_key", sa.String(length=1024), nullable=True),
        sa.Column("media_filename", sa.String(length=255), nullable=True),
        sa.Column("media_content_type", sa.String(length=128), nullable=True),
        sa.Column("media_size", sa.BigInteger(), nullable=True),
        sa.Column("message_type", sa.String(length=20), server_default="text", nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("template_key", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "message_type IN ('text', 'image', 'file')",
            name="ck_broadcast_messages_message_type",
        ),
    )
    op.create_index(
        "ix_broadcast_messages_schedule",
        "broadcast_messages",
        ["sent_at", "scheduled_at"],
    )

    op.add_column(
        "messages",
        sa.Column("broadcast_message_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_messages_broadcast_message_id_broadcast_messages",
        "messages",
        "broadcast_messages",
        ["broadcast_message_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_unique_constraint(
        "uq_broadcast_message_conversation",
        "messages",
        ["broadcast_message_id", "conversation_id"],
    )
    op.drop_constraint("ck_messages_message_type", "messages", type_="check")
    op.create_check_constraint(
        "ck_messages_message_type",
        "messages",
        "message_type IN ('text', 'image', 'file', 'payment_request', 'call', 'missed_call', 'rejected_call', 'broadcast')",
    )


def downgrade() -> None:
    op.execute("UPDATE messages SET message_type = 'text', broadcast_message_id = NULL WHERE message_type = 'broadcast'")
    op.drop_constraint("ck_messages_message_type", "messages", type_="check")
    op.create_check_constraint(
        "ck_messages_message_type",
        "messages",
        "message_type IN ('text', 'image', 'file', 'payment_request', 'call', 'missed_call', 'rejected_call')",
    )
    op.drop_constraint("uq_broadcast_message_conversation", "messages", type_="unique")
    op.drop_constraint(
        "fk_messages_broadcast_message_id_broadcast_messages",
        "messages",
        type_="foreignkey",
    )
    op.drop_column("messages", "broadcast_message_id")
    op.drop_index("ix_broadcast_messages_schedule", table_name="broadcast_messages")
    op.drop_table("broadcast_messages")
    op.drop_index("ix_broadcast_recipients_user_id", table_name="broadcast_recipients")
    op.drop_table("broadcast_recipients")
    op.drop_index("ix_broadcast_lists_owner_id", table_name="broadcast_lists")
    op.drop_table("broadcast_lists")
