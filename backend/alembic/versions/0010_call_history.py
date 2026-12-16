"""Allow persisted WebRTC call history messages.

Revision ID: 0010_call_history
Revises: 0009_push_subscriptions
"""

from alembic import op

revision = "0010_call_history"
down_revision = "0009_push_subscriptions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_check_constraint(
        "ck_messages_message_type",
        "messages",
        "message_type IN ('text', 'image', 'file', 'payment_request', 'call', 'missed_call', 'rejected_call')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_messages_message_type", "messages", type_="check")
