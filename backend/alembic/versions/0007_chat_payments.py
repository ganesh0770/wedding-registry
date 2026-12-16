"""Add Stripe payment request fields to chat messages.

Revision ID: 0007_chat_payments
Revises: 0006_ai_assistant
"""

import sqlalchemy as sa

from alembic import op

revision = "0007_chat_payments"
down_revision = "0006_ai_assistant"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("payment_amount_cents", sa.Integer(), nullable=True))
    op.add_column("messages", sa.Column("payment_currency", sa.String(length=3), nullable=True))
    op.add_column("messages", sa.Column("payment_status", sa.String(length=20), nullable=True))
    op.add_column("messages", sa.Column("payment_session_id", sa.String(length=255), nullable=True))
    op.add_column("messages", sa.Column("payment_checkout_url", sa.String(length=1024), nullable=True))
    op.add_column("messages", sa.Column("payment_paid_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index(
        "ix_messages_payment_session_id",
        "messages",
        ["payment_session_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("ix_messages_payment_session_id", table_name="messages")
    op.drop_column("messages", "payment_paid_at")
    op.drop_column("messages", "payment_checkout_url")
    op.drop_column("messages", "payment_session_id")
    op.drop_column("messages", "payment_status")
    op.drop_column("messages", "payment_currency")
    op.drop_column("messages", "payment_amount_cents")
