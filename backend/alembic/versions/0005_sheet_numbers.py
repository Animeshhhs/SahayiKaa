"""Add the phone and Aadhaar numbers to the rows for the Google Sheet."""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sheet_rows", sa.Column("phone", sa.String(10), nullable=False, server_default="")
    )
    op.add_column("sheet_rows", sa.Column("aadhaar", sa.String(200)))


def downgrade() -> None:
    op.drop_column("sheet_rows", "aadhaar")
    op.drop_column("sheet_rows", "phone")
