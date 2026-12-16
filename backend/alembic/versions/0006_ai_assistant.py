"""Add AI user flag.

Revision ID: 0006_ai_assistant
Revises: 0005_chat_group_members
"""

import sqlalchemy as sa

from alembic import op

revision = "0006_ai_assistant"
down_revision = "0005_chat_group_members"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_ai", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("users", "is_ai")
