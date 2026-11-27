"""Add persistent meetings and reminder tracking.

Revision ID: 20261009_1645
Revises: 034cf134d92b
Create Date: 2026-10-09 16:45:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261009_1645"
down_revision: Union[str, None] = "034cf134d92b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if bind.dialect.name == "postgresql":
        op.execute(
            "DO $$ BEGIN "
            "ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'meeting_reminder'; "
            "EXCEPTION WHEN undefined_object THEN NULL; END $$;"
        )

    if not inspector.has_table("meetings"):
        op.create_table(
            "meetings",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("title", sa.String(length=200), nullable=False),
            sa.Column("organizer_id", sa.Integer(), sa.ForeignKey("employees.id"), nullable=False),
            sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("duration_minutes", sa.Integer(), nullable=False, server_default="45"),
            sa.Column("reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_meetings_starts_at", "meetings", ["starts_at"])

    if not inspector.has_table("meeting_attendees"):
        op.create_table(
            "meeting_attendees",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("meeting_id", sa.Integer(), sa.ForeignKey("meetings.id", ondelete="CASCADE"), nullable=False),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
            sa.UniqueConstraint("meeting_id", "employee_id", name="uq_meeting_attendee"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("meeting_attendees"):
        op.drop_table("meeting_attendees")
    if inspector.has_table("meetings"):
        op.drop_index("ix_meetings_starts_at", table_name="meetings")
        op.drop_table("meetings")
