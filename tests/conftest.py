"""CenterStudy тесттерінің ортақ баптаулары.

Алдымен: 1) XAMPP-та MySQL іске қосу;  2) node server.js;  3) pytest
"""
import os
import uuid
import datetime

import pytest
import requests

BASE_URL = os.getenv("BASE_URL", "http://localhost:3000/api")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@centerstudy.kz")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "admin123")

DB = dict(
    host=os.getenv("DB_HOST", "localhost"),
    port=int(os.getenv("DB_PORT", "3306")),
    user=os.getenv("DB_USER", "root"),
    password=os.getenv("DB_PASSWORD", ""),
    database=os.getenv("DB_NAME", "centerstudy_db"),
)


def uid(prefix="T"):
    return f"{prefix}-{uuid.uuid4().hex[:8]}".upper()


def day(offset=0):
    return (datetime.date.today() + datetime.timedelta(days=offset)).isoformat()


class Client:
    def __init__(self, token=None):
        self.token = token

    def _h(self):
        h = {"Content-Type": "application/json"}
        if self.token:
            h["Authorization"] = f"Bearer {self.token}"
        return h

    def get(self, path, **kw):
        return requests.get(BASE_URL + path, headers=self._h(), timeout=10, **kw)

    def post(self, path, json=None, data=None):
        return requests.post(BASE_URL + path, headers=self._h(), json=json, data=data, timeout=10)

    def put(self, path, json=None):
        return requests.put(BASE_URL + path, headers=self._h(), json=json, timeout=10)

    def delete(self, path):
        return requests.delete(BASE_URL + path, headers=self._h(), timeout=10)


@pytest.fixture(scope="session", autouse=True)
def server_is_up():
    try:
        r = requests.get(BASE_URL + "/health", timeout=5)
    except requests.ConnectionError:
        pytest.exit("Сервер іске қосылмаған: node server.js орындаңыз (MySQL қосулы болуы керек)", returncode=2)
    assert r.status_code == 200


@pytest.fixture(scope="session")
def anon():
    return Client()


@pytest.fixture(scope="session")
def admin():
    r = requests.post(BASE_URL + "/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=10)
    assert r.status_code == 200, r.text
    return Client(r.json()["token"])


def _register(role, teacher_name=None):
    email = f"{uid(role).lower()}@test.kz"
    r = requests.post(BASE_URL + "/auth/register", timeout=10, json={
        "full_name": f"Тест {role}", "email": email, "password": "Test12345", "role": role, "teacher_name": teacher_name})
    assert r.status_code == 201, r.text
    return {"email": email, "password": "Test12345", "client": Client(r.json()["token"]), "id": r.json()["user"]["id"]}


@pytest.fixture(scope="session")
def manager_account():
    return _register("manager")


@pytest.fixture(scope="session")
def manager(manager_account):
    return manager_account["client"]


@pytest.fixture(scope="session")
def teacher_group(admin):
    """Тесттік оқытушы мен оның тобы (сессия соңында жойылады)."""
    gid, tname = uid("TG"), "PyTeacher " + uuid.uuid4().hex[:6]
    assert admin.post("/groups", json={"id": gid, "course": "Тест курс", "teacher": tname, "cap": 5}).status_code == 201
    yield {"id": gid, "teacher": tname}
    for s in admin.get("/students").json():
        if s["group"] == gid:
            admin.delete(f"/students/{s['id']}")
    admin.delete(f"/groups/{gid}")


@pytest.fixture(scope="session")
def teacher(teacher_group):
    return _register("teacher", teacher_group["teacher"])["client"]


@pytest.fixture
def group(admin):
    """Уақытша топ: 3 орын. Тесттен кейін тыңдаушыларымен бірге жойылады."""
    gid = uid("G")
    r = admin.post("/groups", json={"id": gid, "course": "pytest курсы", "teacher": "pytest", "cap": 3})
    assert r.status_code == 201, r.text
    yield {"id": gid, "cap": 3}
    for s in admin.get("/students").json():
        if s["group"] == gid:
            admin.delete(f"/students/{s['id']}")
    admin.delete(f"/groups/{gid}")


@pytest.fixture
def student(admin, group):
    r = admin.post("/students", json={"name": "Тест Тыңдаушы", "group": group["id"]})
    assert r.status_code == 201, r.text
    return {"id": r.json()["id"], "group": group["id"]}
