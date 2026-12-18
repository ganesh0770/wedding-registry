"""Add media fields to chat messages.

Revision ID: 0004_chat_media
Revises: 0003_chat_presence_receipts
"""

import sqlalchemy as sa

from alembic import op

revision = "0004_chat_media"
down_revision = "0003_chat_presence_receipts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("messages", "content", existing_type=sa.Text(), nullable=True)
    op.add_column("messages", sa.Column("message_type", sa.String(length=20), nullable=False, server_default="text"))
    op.add_column("messages", sa.Column("media_key", sa.String(length=1024), nullable=True))
    op.add_column("messages", sa.Column("media_filename", sa.String(length=255), nullable=True))
    op.add_column("messages", sa.Column("media_content_type", sa.String(length=128), nullable=True))
    op.add_column("messages", sa.Column("media_size", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.drop_column("messages", "media_size")
    op.drop_column("messages", "media_content_type")
    op.drop_column("messages", "media_filename")
    op.drop_column("messages", "media_key")
    op.drop_column("messages", "message_type")
    op.alter_column("messages", "content", existing_type=sa.Text(), nullable=False)
