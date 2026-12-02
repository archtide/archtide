from dataclasses import dataclass

from models import Order  # attribute of models/__init__.py


@dataclass
class OrderOut:
    id: int

    @classmethod
    def from_model(cls, order: Order) -> "OrderOut":
        return cls(id=order.id)
