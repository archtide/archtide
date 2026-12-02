'''User service.

The string below mentions "from api import routes", which is not an import.
'''

from db.repository import find_user
from models.user import User

HELP = "import api.routes is forbidden here"


def get_user(user_id: int) -> User:
    return find_user(user_id)


def list_users() -> list[User]:
    return []
