"""HTTP routes.

Example usage in the docs (must not count as an import):

    from db import repository
"""

import json
from typing import TYPE_CHECKING

from services import orders
from services.users import (
    get_user,
    list_users,
)

# Deliberate shortcut: the API talks to the database directly.
from db.session import get_session

from .schemas import OrderOut

if TYPE_CHECKING:
    from models.order import Order

router = []


def get_order(order_id: int) -> "Order":
    return orders.find(order_id)


def debug_dump() -> str:
    # import api.admin  <- commented out, must not count
    with get_session() as session:
        return json.dumps({"session": str(session), "user": get_user(1), "all": list_users()})


def to_out(order: "Order") -> OrderOut:
    return OrderOut(id=order.id)
