"""Add group participant roles.

Revision ID: 0005_chat_group_members
Revises: 0004_chat_media
"""

import sqlalchemy as sa

from alembic import op

revision = "0005_chat_group_members"
down_revision = "0004_chat_media"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "conversation_participants",
        sa.Column("role", sa.String(length=20), server_default="member", nullable=False),
    )
    op.execute(
        sa.text(
            """
            WITH ranked_participants AS (
                SELECT participant.conversation_id,
                       participant.user_id,
                       ROW_NUMBER() OVER (
                           PARTITION BY participant.conversation_id
                           ORDER BY participant.joined_at, participant.user_id
                       ) AS position
                FROM conversation_participants AS participant
                JOIN conversations AS conversation
                  ON conversation.id = participant.conversation_id
                WHERE conversation.is_group IS TRUE
            )
            UPDATE conversation_participants AS participant
               SET role = 'admin'
              FROM ranked_participants AS ranked
             WHERE participant.conversation_id = ranked.conversation_id
               AND participant.user_id = ranked.user_id
               AND ranked.position = 1
            """
        )
    )


def downgrade() -> None:
    op.drop_column("conversation_participants", "role")
