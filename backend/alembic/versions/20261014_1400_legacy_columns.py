"""Bring older SQLite task/notification columns up to the application schema."""
from alembic import op
import sqlalchemy as sa
revision = '20261014_1400'
down_revision = '20261014_1300'
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    columns = {c['name'] for c in sa.inspect(bind).get_columns('tasks')}
    with op.batch_alter_table('tasks') as batch:
        if 'is_escalated' not in columns:
            batch.add_column(sa.Column('is_escalated', sa.Boolean(), nullable=True, server_default=sa.false()))
        if 'escalation_tier' not in columns:
            batch.add_column(sa.Column('escalation_tier', sa.String(50), nullable=True))
    if bind.dialect.name == 'sqlite':
        with op.batch_alter_table('notifications') as batch:
            batch.alter_column('type', type_=sa.String(16), existing_nullable=False)


def downgrade():
    # These columns existed in the supplied model before this repair; preserve them and their data.
    pass
