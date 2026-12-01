"""Тапсырма №5. Қауіпсіздік тестілеуі."""
import os
import pathlib
import requests
import pytest
from conftest import BASE_URL, uid, day

pytestmark = pytest.mark.security
LOG_FILE = pathlib.Path(os.getenv("ACCESS_LOG", pathlib.Path(__file__).resolve().parents[1] / "logs" / "access.log"))


# ---------- 5 міндетті сценарий ----------

def test_1_empty_password_rejected(anon):
    r = anon.post("/auth/login", json={"email": "admin@centerstudy.kz", "password": ""})
    assert r.status_code == 400 and "token" not in r.json()
    r = anon.post("/auth/register", json={"full_name": "Бос", "email": f"{uid().lower()}@t.kz", "password": ""})
    assert r.status_code == 400


def test_2_wrong_login_not_authorized(anon):
    r = anon.post("/auth/login", json={"email": "admin@centerstudy.kz", "password": "wrong-pass-1"})
    assert r.status_code == 401 and r.json()["error"] == "login_bad"
    r = anon.post("/auth/login", json={"email": f"{uid().lower()}@nobody.kz", "password": "whatever1"})
    assert r.status_code == 401 and r.json()["error"] == "login_bad"


def test_3_unauthorized_api_request(anon):
    for path in ["/groups", "/students", "/history", "/stats", "/users", "/auth/me"]:
        assert anon.get(path).status_code == 401, path
    fake = requests.get(BASE_URL + "/students", headers={"Authorization": "Bearer " + "f" * 64}, timeout=10)
    assert fake.status_code == 401


def test_4_wrong_data_format_returns_400(admin, student):
    r = admin.post("/journal/save", json={"studentId": student["id"], "groupId": student["group"], "date": "01-12-2026", "status": "Қатысты"})
    assert r.status_code == 400
    assert admin.post("/students", data="not json at all").status_code == 400


def test_5_regular_user_cannot_do_admin_actions(manager, teacher, admin, group, student):
    # менеджер — әкімші әрекеттері жоқ
    assert manager.post("/groups", json={"id": uid("H"), "course": "x", "teacher": "x", "cap": 5}).status_code == 403
    assert manager.delete(f"/groups/{group['id']}").status_code == 403
    assert manager.get("/users").status_code == 403
    assert manager.put("/users/1/role", json={"role": "manager"}).status_code == 403
    # оқытушы — тыңдаушыларды басқара алмайды
    assert teacher.post("/students", json={"name": "Хакер", "group": group["id"]}).status_code == 403
    assert teacher.put(f"/students/{student['id']}/pay").status_code == 403
    assert teacher.delete(f"/students/{student['id']}").status_code == 403
    assert teacher.get("/history").status_code == 403
    # топ өзгермеді
    assert any(g["id"] == group["id"] for g in admin.get("/groups").json())


# ---------- Қосымша ----------

def test_teacher_sees_only_own_groups(teacher, teacher_group):
    ids = {g["id"] for g in teacher.get("/groups").json()}
    assert ids == {teacher_group["id"]}


def test_teacher_cannot_write_foreign_journal(teacher, student):
    r = teacher.post("/journal/save", json={"studentId": student["id"], "groupId": student["group"], "date": day(-1), "status": "Қатысты", "grade": 5})
    assert r.status_code == 403


def test_register_cannot_grant_admin(anon):
    email = f"{uid().lower()}@t.kz"
    r = anon.post("/auth/register", json={"full_name": "Хитрый", "email": email, "password": "Admin1234", "role": "admin"})
    assert r.status_code == 201 and r.json()["user"]["role"] == "manager"


@pytest.mark.parametrize("weak", ["123", "12345678", "password", "abc12"])
def test_weak_passwords_rejected(anon, weak):
    r = anon.post("/auth/register", json={"full_name": "Әлсіз", "email": f"{uid().lower()}@t.kz", "password": weak})
    assert r.status_code == 400 and r.json()["error"] == "password_weak"


def test_error_messages_do_not_leak_internals(admin):
    for r in [admin.post("/students", data='{"broken"'), admin.get("/students/../../etc/passwd"),
              admin.post("/groups", json={"id": "' OR 1=1 --", "course": "x", "teacher": "x", "cap": "abc"})]:
        text = r.text.lower()
        for secret in ["sql", "stack", "at ", "node_modules", "password", "er_", "mysql"]:
            assert secret not in text, (r.status_code, r.text)


def test_sql_injection_in_login_does_not_work(anon):
    r = anon.post("/auth/login", json={"email": "admin@centerstudy.kz' OR '1'='1", "password": "' OR '1'='1"})
    assert r.status_code == 401


def test_xss_payload_is_stored_as_text(admin, group):
    payload = '<img src=x onerror=alert(1)>'
    r = admin.post("/students", json={"name": payload, "group": group["id"]})
    assert r.status_code == 201
    assert any(s["name"] == payload for s in admin.get("/students").json())


def test_brute_force_is_limited(anon):
    email = f"{uid('bf').lower()}@t.kz"
    codes = [anon.post("/auth/login", json={"email": email, "password": f"guess{i}x"}).status_code for i in range(7)]
    assert codes[:5] == [401] * 5 and 429 in codes[5:]


def test_logout_invalidates_token(anon):
    r = anon.post("/auth/register", json={"full_name": "Шығу", "email": f"{uid().lower()}@t.kz", "password": "Logout123"})
    h = {"Authorization": "Bearer " + r.json()["token"]}
    assert requests.get(BASE_URL + "/auth/me", headers=h, timeout=10).status_code == 200
    assert requests.post(BASE_URL + "/auth/logout", headers=h, timeout=10).status_code == 200
    assert requests.get(BASE_URL + "/auth/me", headers=h, timeout=10).status_code == 401


def test_security_headers_present(anon):
    r = anon.get("/health")
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert r.headers.get("X-Frame-Options") == "DENY"
    assert "X-Powered-By" not in r.headers


def test_server_source_not_served():
    base = BASE_URL.rsplit("/api", 1)[0]
    assert requests.get(base + "/server.js", timeout=10).status_code == 404


@pytest.mark.skipif(not LOG_FILE.exists(), reason="лог-файл қолжетімсіз")
def test_passwords_not_written_to_logs(anon):
    secret = "SuperSecret" + uid("p")[-6:] + "9"
    anon.post("/auth/login", json={"email": f"{uid().lower()}@t.kz", "password": secret})
    log = LOG_FILE.read_text(encoding="utf-8", errors="ignore")
    assert "/api/auth/login" in log and secret not in log
