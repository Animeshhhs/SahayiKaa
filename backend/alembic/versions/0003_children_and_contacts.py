"""Create the children and contacts tables for the ASHA."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "children",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("area", sa.String(100), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("mother_name", sa.String(100), nullable=False),
        sa.Column("phone", sa.String(10), nullable=False),
        sa.Column("birth_date", sa.Date, nullable=False),
        sa.Column("doses", sa.JSON, nullable=False),
    )
    op.create_index("ix_children_area", "children", ["area"])
    op.create_table(
        "contacts",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "child_id",
            sa.Integer,
            sa.ForeignKey("children.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("kind", sa.String(5), nullable=False),
        sa.Column("day", sa.Date, nullable=False),
        sa.Column("text", sa.String(400), nullable=False),
        sa.UniqueConstraint("child_id", "kind", "day", name="one_contact_a_day"),
    )


def downgrade() -> None:
    op.drop_table("contacts")
    op.drop_index("ix_children_area", "children")
    op.drop_table("children")
