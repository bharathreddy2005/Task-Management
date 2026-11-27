"""Keep historical notifications/audit rows after tasks and messages are deleted."""
from alembic import op
import sqlalchemy as sa
revision = '20261014_1300'
down_revision = '20261014_1200'
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    relationships = [('notifications','task_id','tasks'), ('notifications','conversation_id','conversations'),
        ('notifications','message_id','messages'), ('ai_activity_logs','task_id','tasks'),
        ('ai_activity_logs','followup_id','ai_followups'), ('conversations','task_id','tasks')]
    naming = {'fk': 'fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s'}
    for table, column, target in relationships:
        # Repair legacy dangling pointers while preserving each historical row's body/details.
        op.execute(f'UPDATE {table} SET {column} = NULL WHERE {column} IS NOT NULL AND {column} NOT IN (SELECT id FROM {target})')
        constraint = next((fk for fk in sa.inspect(bind).get_foreign_keys(table) if fk['constrained_columns'] == [column]), None)
        if constraint and constraint.get('options', {}).get('ondelete') == 'SET NULL':
            continue
        name = (constraint or {}).get('name') or f'fk_{table}_{column}_{target}'
        with op.batch_alter_table(table, naming_convention=naming) as batch:
            if constraint:
                batch.drop_constraint(name, type_='foreignkey')
            batch.create_foreign_key(name, target, [column], ['id'], ondelete='SET NULL')


def downgrade():
    # Preserve repaired historical data; restore restrictive references only.
    bind = op.get_bind()
    for table, column, target in [('notifications','task_id','tasks'), ('notifications','conversation_id','conversations'),
        ('notifications','message_id','messages'), ('ai_activity_logs','task_id','tasks'),
        ('ai_activity_logs','followup_id','ai_followups'), ('conversations','task_id','tasks')]:
        constraint = next(fk for fk in sa.inspect(bind).get_foreign_keys(table) if fk['constrained_columns'] == [column])
        with op.batch_alter_table(table) as batch:
            batch.drop_constraint(constraint['name'], type_='foreignkey')
            batch.create_foreign_key(constraint['name'], target, [column], ['id'])
