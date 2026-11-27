"""Task links, attachment permissions, reliable followups and transactional events."""
from alembic import op
import sqlalchemy as sa
import json
revision = "20261014_1200"
down_revision = "20261009_1645"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    def columns(table):
        return {c['name'] for c in sa.inspect(bind).get_columns(table)}
    if bind.dialect.name == 'postgresql':
        op.execute("ALTER TYPE followupstatus ADD VALUE IF NOT EXISTS 'failed'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'meeting_created'")
    task_columns = columns('tasks')
    with op.batch_alter_table('tasks') as batch:
        if 'is_exempt' not in task_columns:
            batch.add_column(sa.Column('is_exempt', sa.Boolean(), nullable=False, server_default=sa.false()))
        if 'source_conversation_id' not in task_columns:
            batch.add_column(sa.Column('source_conversation_id', sa.Integer(), nullable=True))
            batch.create_foreign_key('fk_task_source_conversation', 'conversations', ['source_conversation_id'], ['id'], ondelete='SET NULL')
    if 'task_id' not in columns('messages'):
        with op.batch_alter_table('messages') as batch:
            batch.add_column(sa.Column('task_id', sa.Integer(), nullable=True))
            batch.create_foreign_key('fk_message_task', 'tasks', ['task_id'], ['id'], ondelete='SET NULL')
    followup_columns = columns('ai_followups')
    with op.batch_alter_table('ai_followups') as batch:
        if 'deadline_at' not in followup_columns:
            batch.add_column(sa.Column('deadline_at', sa.DateTime(timezone=True), nullable=True))
        if 'attempt_count' not in followup_columns:
            batch.add_column(sa.Column('attempt_count', sa.Integer(), nullable=False, server_default='0'))
        if 'last_error' not in followup_columns:
            batch.add_column(sa.Column('last_error', sa.Text(), nullable=True))
    op.execute('UPDATE ai_followups SET deadline_at = (SELECT due_date FROM tasks WHERE tasks.id = ai_followups.task_id) WHERE deadline_at IS NULL')
    tables = set(sa.inspect(bind).get_table_names())
    if 'attachments' not in tables:
        op.create_table('attachments',
            sa.Column('filename', sa.String(100), primary_key=True),
            sa.Column('owner_id', sa.Integer(), sa.ForeignKey('employees.id'), nullable=False),
            sa.Column('conversation_id', sa.Integer(), sa.ForeignKey('conversations.id', ondelete='CASCADE'), nullable=False),
            sa.Column('original_name', sa.String(300), nullable=False),
            sa.Column('content_type', sa.String(100), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True)))
    if 'event_outbox' not in tables:
        op.create_table('event_outbox',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('target_type', sa.String(30), nullable=False),
            sa.Column('target_id', sa.Integer()),
            sa.Column('event', sa.String(100), nullable=False),
            sa.Column('payload', sa.Text(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True)),
            sa.Column('delivered_at', sa.DateTime(timezone=True)))
    # Keep every legacy conversation, but retain one canonical discussion per task.
    op.execute('UPDATE conversations SET task_id = NULL WHERE task_id IS NOT NULL AND id NOT IN (SELECT MIN(id) FROM conversations WHERE task_id IS NOT NULL GROUP BY task_id)')
    if not any('task_id' in c['column_names'] for c in sa.inspect(bind).get_unique_constraints('conversations')):
        with op.batch_alter_table('conversations') as batch:
            batch.create_unique_constraint('uq_task_conversation', ['task_id'])
    # Restore provenance for conversions performed before the fix without granting extra chat access.
    for row in bind.execute(sa.text("SELECT task_id, payload FROM task_events WHERE event_type = 'task_created_from_chat' ORDER BY id")):
        try:
            source = json.loads(row.payload or '{}')
        except ValueError:
            continue
        if source.get('conversation_id'):
            bind.execute(sa.text('UPDATE tasks SET source_conversation_id = :source WHERE id = :task AND source_conversation_id IS NULL'),
                {'source': source['conversation_id'], 'task': row.task_id})
        if source.get('message_id'):
            bind.execute(sa.text('UPDATE messages SET task_id = :task WHERE id = :message AND task_id IS NULL'),
                {'task': row.task_id, 'message': source['message_id']})
    # Deterministic initial active rule selection and an index that also protects concurrent edits.
    op.execute('UPDATE ai_policies SET is_active = FALSE WHERE is_active = TRUE AND id NOT IN (SELECT MAX(id) FROM ai_policies WHERE is_active = TRUE)')
    if 'uq_one_active_policy' not in {i['name'] for i in sa.inspect(bind).get_indexes('ai_policies')}:
        op.create_index('uq_one_active_policy', 'ai_policies', ['is_active'], unique=True,
                        sqlite_where=sa.text('is_active = 1'), postgresql_where=sa.text('is_active = true'))


def downgrade():
    op.drop_index('uq_one_active_policy', table_name='ai_policies')
    op.drop_table('event_outbox')
    op.drop_table('attachments')
    with op.batch_alter_table('conversations') as batch:
        batch.drop_constraint('uq_task_conversation', type_='unique')
    with op.batch_alter_table('messages') as batch:
        batch.drop_constraint('fk_message_task', type_='foreignkey')
        batch.drop_column('task_id')
    with op.batch_alter_table('tasks') as batch:
        batch.drop_constraint('fk_task_source_conversation', type_='foreignkey')
        batch.drop_column('source_conversation_id')
        batch.drop_column('is_exempt')
    with op.batch_alter_table('ai_followups') as batch:
        batch.drop_column('deadline_at')
        batch.drop_column('attempt_count')
        batch.drop_column('last_error')
