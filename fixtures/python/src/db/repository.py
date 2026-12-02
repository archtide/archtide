from models.order import Order
from models.user import User

from .session import get_session


def find_order(order_id: int) -> Order:
    with get_session():
        return Order(id=order_id, user_id=1, total=0)


def find_user(user_id: int) -> User:
    with get_session():
        return User(id=user_id, name="Ada")
