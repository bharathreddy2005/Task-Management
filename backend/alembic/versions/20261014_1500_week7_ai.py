"""Auditable reply analysis and timed escalation rules."""
from alembic import op
import sqlalchemy as sa
revision='20261014_1500'
down_revision='20261014_1400'
branch_labels=None
depends_on=None


def upgrade():
    bind=op.get_bind()
    columns={c['name'] for c in sa.inspect(bind).get_columns('ai_policies')}
    with op.batch_alter_table('ai_policies') as batch:
        for name in ('response_grace_minutes','admin_escalation_delay_minutes'):
            if name not in columns: batch.add_column(sa.Column(name,sa.Integer(),nullable=False,server_default='60'))
    if 'ai_reply_analyses' not in sa.inspect(bind).get_table_names():
        op.create_table('ai_reply_analyses',sa.Column('id',sa.Integer(),primary_key=True),
            sa.Column('task_id',sa.Integer(),sa.ForeignKey('tasks.id',ondelete='CASCADE'),nullable=False),
            sa.Column('message_id',sa.Integer(),sa.ForeignKey('messages.id',ondelete='CASCADE'),nullable=False),
            sa.Column('followup_id',sa.Integer(),sa.ForeignKey('ai_followups.id',ondelete='SET NULL')),
            sa.Column('payload',sa.Text(),nullable=False),sa.Column('backend',sa.String(100),nullable=False),
            sa.Column('needs_review',sa.Boolean(),nullable=False),
            sa.Column('reviewed_by',sa.Integer(),sa.ForeignKey('employees.id',ondelete='SET NULL')),
            sa.Column('reviewed_at',sa.DateTime(timezone=True)),sa.Column('created_at',sa.DateTime(timezone=True)),
            sa.UniqueConstraint('task_id','message_id',name='uq_task_reply_analysis'))


def downgrade():
    op.drop_table('ai_reply_analyses')
    with op.batch_alter_table('ai_policies') as batch:
        batch.drop_column('response_grace_minutes');batch.drop_column('admin_escalation_delay_minutes')
