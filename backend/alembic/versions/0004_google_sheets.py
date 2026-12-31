"""Create the tables for Google Sheets."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "google_connections",
        sa.Column(
            "user_id",
            sa.Integer,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("token", sa.String(1000)),
        sa.Column("spreadsheet_id", sa.String(100), nullable=False),
    )
    op.create_table(
        "sheet_rows",
        sa.Column("id", sa.String(16), primary_key=True),
        sa.Column(
            "user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("birth_date", sa.Date),
        sa.Column("vaccines", sa.String(300), nullable=False),
        sa.Column("given", sa.Date, nullable=False),
        sa.Column("next_due", sa.Date),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_sheet_rows_user_id", "sheet_rows", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_sheet_rows_user_id", "sheet_rows")
    op.drop_table("sheet_rows")
    op.drop_table("google_connections")
