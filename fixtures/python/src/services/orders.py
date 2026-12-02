from db import repository
from models.order import Order
from utils.money import format_price

from .users import get_user


def find(order_id: int) -> Order:
    order = repository.find_order(order_id)
    order.owner = get_user(order.user_id)
    order.label = format_price(order.total)
    return order
