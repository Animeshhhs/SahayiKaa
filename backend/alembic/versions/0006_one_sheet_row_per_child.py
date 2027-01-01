"""Each child has one row in the Sheet, so a row now holds several doses with their dates."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

ROWS = sa.table(
    "sheet_rows",
    sa.column("id", sa.String),
    sa.column("vaccines", sa.String),
    sa.column("given", sa.Date),
    sa.column("doses", sa.JSON),
)


def upgrade() -> None:
    op.add_column("sheet_rows", sa.Column("doses", sa.JSON, nullable=False, server_default="{}"))
    db = op.get_bind()
    for row in db.execute(sa.select(ROWS.c.id, ROWS.c.vaccines, ROWS.c.given)).all():
        doses = {dose: row.given.isoformat() for dose in row.vaccines.split(", ")}
        db.execute(ROWS.update().where(ROWS.c.id == row.id).values(doses=doses))
    op.drop_column("sheet_rows", "vaccines")
    op.drop_column("sheet_rows", "given")


def downgrade() -> None:
    op.add_column(
        "sheet_rows", sa.Column("vaccines", sa.String(300), nullable=False, server_default="")
    )
    op.add_column(
        "sheet_rows", sa.Column("given", sa.Date, nullable=False, server_default="2026-01-01")
    )
    op.drop_column("sheet_rows", "doses")
