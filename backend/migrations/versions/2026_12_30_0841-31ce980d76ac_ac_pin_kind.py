"""ac pin kind

Revision ID: 31ce980d76ac
Revises: 15874f581c0f
Create Date: 2026-12-30 08:41:27.698524

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "31ce980d76ac"
down_revision: str | Sequence[str] | None = "15874f581c0f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# The pin kind's CHECK constraint lists the allowed values, so a new kind rebuilds it.
# Existing pins keep their kind.
OLD = (
    "kind IN ('power_out', 'power_in', 'ground', 'gpio', 'analog', 'i2c_sda', 'i2c_scl', "
    "'spi_mosi', 'spi_miso', 'spi_sck', 'spi_cs', 'uart_tx', 'uart_rx', 'enable', 'reset', "
    "'nc', 'other')"
)
NEW = OLD.replace("'power_in', ", "'power_in', 'ac', ")


def _set_kinds(allowed: str) -> None:
    with op.batch_alter_table("pins", schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f("ck_pins_kind"), type_="check")
        batch_op.create_check_constraint(batch_op.f("ck_pins_kind"), allowed)


def upgrade() -> None:
    """Upgrade schema."""
    _set_kinds(NEW)


def downgrade() -> None:
    """Downgrade schema. Fails while any AC pin is left: change those first."""
    _set_kinds(OLD)
