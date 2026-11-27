"""Create the frozen baseline schema on a clean database."""
from alembic import op
import importlib.util
from pathlib import Path
import sys
revision = "034cf134d92b"
down_revision = None
branch_labels = None
depends_on = None

def metadata():
    name = "_iryax_baseline_schema"
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, Path(__file__).parent.parent / "baseline_schema.py")
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name].Base.metadata

def upgrade():
    metadata().create_all(op.get_bind(), checkfirst=True)

def downgrade():
    metadata().drop_all(op.get_bind(), checkfirst=True)
