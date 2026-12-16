"""Index hidden messages by user for conversation listing queries.

Revision ID: 0019_message_hidden_user_index
Revises: 0018_message_lifecycle
"""

from alembic import op

revision = "0019_message_hidden_user_index"
down_revision = "0018_message_lifecycle"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_message_hidden_user_id", "message_hidden", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_message_hidden_user_id", table_name="message_hidden")
