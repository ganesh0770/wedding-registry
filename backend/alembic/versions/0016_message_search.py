"""Add full-text search for messages, channel posts and call transcripts.

Revision ID: 0016_message_search
Revises: 0015_voice_messages
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0016_message_search"
down_revision = "0015_voice_messages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("search_vector", postgresql.TSVECTOR(), nullable=True))
    op.add_column("channel_posts", sa.Column("search_vector", postgresql.TSVECTOR(), nullable=True))

    op.execute(
        """
        UPDATE messages
        SET search_vector = to_tsvector(
            'simple',
            concat_ws(
                ' ',
                content,
                regexp_replace(coalesce(media_filename, ''), '[^[:alnum:]]+', ' ', 'g'),
                transcript_text
            )
        )
        """
    )
    op.execute(
        """
        UPDATE channel_posts
        SET search_vector = to_tsvector('simple', coalesce(content, ''))
        """
    )
    op.execute(
        """
        UPDATE call_transcripts
        SET search_vector = to_tsvector('simple', coalesce(full_text, ''))
        """
    )

    op.create_index(
        "ix_messages_search_vector",
        "messages",
        ["search_vector"],
        postgresql_using="gin",
    )
    op.create_index(
        "ix_channel_posts_search_vector",
        "channel_posts",
        ["search_vector"],
        postgresql_using="gin",
    )

    op.execute(
        """
        CREATE FUNCTION update_messages_search_vector() RETURNS trigger AS $$
        BEGIN
            NEW.search_vector := to_tsvector(
                'simple',
                concat_ws(
                    ' ',
                    NEW.content,
                    regexp_replace(coalesce(NEW.media_filename, ''), '[^[:alnum:]]+', ' ', 'g'),
                    NEW.transcript_text
                )
            );
            RETURN NEW;
        END
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER messages_search_vector_update
        BEFORE INSERT OR UPDATE OF content, media_filename, transcript_text
        ON messages
        FOR EACH ROW EXECUTE FUNCTION update_messages_search_vector()
        """
    )
    op.execute(
        """
        CREATE FUNCTION update_channel_posts_search_vector() RETURNS trigger AS $$
        BEGIN
            NEW.search_vector := to_tsvector('simple', coalesce(NEW.content, ''));
            RETURN NEW;
        END
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER channel_posts_search_vector_update
        BEFORE INSERT OR UPDATE OF content
        ON channel_posts
        FOR EACH ROW EXECUTE FUNCTION update_channel_posts_search_vector()
        """
    )
    op.execute(
        """
        CREATE FUNCTION update_call_transcripts_search_vector() RETURNS trigger AS $$
        BEGIN
            NEW.search_vector := to_tsvector('simple', coalesce(NEW.full_text, ''));
            RETURN NEW;
        END
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER call_transcripts_search_vector_update
        BEFORE INSERT OR UPDATE OF full_text
        ON call_transcripts
        FOR EACH ROW EXECUTE FUNCTION update_call_transcripts_search_vector()
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS call_transcripts_search_vector_update ON call_transcripts")
    op.execute("DROP FUNCTION IF EXISTS update_call_transcripts_search_vector()")
    op.execute("DROP TRIGGER IF EXISTS channel_posts_search_vector_update ON channel_posts")
    op.execute("DROP FUNCTION IF EXISTS update_channel_posts_search_vector()")
    op.execute("DROP TRIGGER IF EXISTS messages_search_vector_update ON messages")
    op.execute("DROP FUNCTION IF EXISTS update_messages_search_vector()")
    op.drop_index("ix_channel_posts_search_vector", table_name="channel_posts")
    op.drop_index("ix_messages_search_vector", table_name="messages")
    op.drop_column("channel_posts", "search_vector")
    op.drop_column("messages", "search_vector")
