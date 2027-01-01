from datetime import datetime, timedelta, timezone

import pytest

from app.models import LoginSession, User
from app.security import COOKIE_NAME


def test_login_returns_the_user_without_the_password_hash(client, login):
    response = login("anm")
    assert response.status_code == 200
    assert response.json() == {"id": 1, "full_name": "Test anm", "role": "anm", "area": "Test Village"}
    assert client.get("/api/me").json()["role"] == "anm"


def test_login_cookie_is_protected(login):
    cookie = login("anm").headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=strict" in cookie


@pytest.mark.parametrize("username, password", [("anm", "wrong"), ("nobody", "wrong")])
def test_wrong_details_are_refused_with_the_same_message(client, login, username, password):
    response = login(username, password)
    assert response.status_code == 401
    assert response.json()["detail"] == "Wrong username or password."
    assert client.get("/api/me").status_code == 401


def test_passwords_and_tokens_are_not_stored_as_plain_text(client, login, db):
    login("anm")
    assert db.query(User).first().password_hash.startswith("$argon2")
    assert db.query(LoginSession).one().token_hash != client.cookies[COOKIE_NAME]


def test_logout_ends_the_session_on_the_server(client, login):
    login("anm")
    old_token = client.cookies[COOKIE_NAME]
    assert client.post("/api/logout").status_code == 204
    # Even someone who copied the old cookie cannot use it any more.
    client.cookies.set(COOKIE_NAME, old_token)
    assert client.get("/api/me").status_code == 401


def test_expired_session_is_refused(client, login, db):
    login("anm")
    db.query(LoginSession).one().expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    assert client.get("/api/me").status_code == 401


@pytest.mark.parametrize(
    "username, path, expected",
    [
        ("anm", "/api/anm/home", 200),
        ("anm", "/api/asha/home", 403),
        ("asha", "/api/asha/home", 200),
        ("asha", "/api/anm/home", 403),
    ],
)
def test_each_role_opens_only_its_own_page(client, login, username, path, expected):
    login(username)
    assert client.get(path).status_code == expected


@pytest.mark.parametrize("path", ["/api/me", "/api/anm/home", "/api/asha/home"])
def test_pages_need_login(client, path):
    assert client.get(path).status_code == 401
