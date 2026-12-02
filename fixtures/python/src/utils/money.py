from decimal import Decimal

# Left behind by a refactor: the module no longer exists (reported as unresolved).
from .currency import DEFAULT_CURRENCY


def format_price(cents: int) -> str:
    return f"{Decimal(cents) / 100:.2f} {DEFAULT_CURRENCY}"
