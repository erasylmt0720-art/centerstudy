"""Тапсырма №2. REST API интеграциялық тестілеу (клиент -> сервер -> MySQL)."""
import pytest
from conftest import uid

pytestmark = pytest.mark.integration


def test_get_groups_returns_200_and_list(admin):
    r = admin.get("/groups")
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list) and data
    assert {"id", "course", "teacher", "cap", "count"} <= set(data[0])


def test_post_group_returns_201(admin):
    gid = uid("P")
    r = admin.post("/groups", json={"id": gid, "course": "API курс", "teacher": "Тест", "cap": 8})
    assert r.status_code == 201
    assert any(g["id"] == gid for g in admin.get("/groups").json())
    admin.delete(f"/groups/{gid}")


def test_put_group_returns_200_and_updates(admin, group):
    r = admin.put(f"/groups/{group['id']}", json={"course": "Жаңа атау", "teacher": "Тест", "cap": 7})
    assert r.status_code == 200
    g = next(x for x in admin.get("/groups").json() if x["id"] == group["id"])
    assert g["course"] == "Жаңа атау" and g["cap"] == 7


def test_delete_group_returns_200(admin):
    gid = uid("D")
    admin.post("/groups", json={"id": gid, "course": "Жойылатын", "teacher": "Тест", "cap": 5})
    assert admin.delete(f"/groups/{gid}").status_code == 200
    assert all(g["id"] != gid for g in admin.get("/groups").json())


def test_bad_request_returns_400(admin):
    r = admin.post("/groups", json={"id": "", "course": "", "teacher": "", "cap": -1})
    assert r.status_code == 400 and r.json()["error"] == "group_fields"


def test_empty_body_is_rejected(admin):
    assert admin.post("/students", json={}).status_code == 400


def test_malformed_json_returns_400(admin):
    r = admin.post("/students", data='{"name": "Арман", "group": ')
    assert r.status_code == 400 and r.json()["error"] == "bad_json"


def test_nonexistent_user_id_returns_404(admin):
    assert admin.put("/users/999999999/role", json={"role": "manager"}).status_code == 404
    assert admin.delete("/users/999999999").status_code == 404


def test_nonexistent_student_returns_404(admin):
    assert admin.delete("/students/999999999").status_code == 404
    assert admin.put("/students/999999999/pay").status_code == 404


def test_unknown_route_returns_404(admin):
    assert admin.get("/no-such-endpoint").status_code == 404


def test_protected_resource_without_token_returns_401(anon):
    r = anon.get("/students")
    assert r.status_code == 401 and r.json()["error"] == "auth_required"


def test_student_full_flow(admin, group):
    # қосу -> берешек -> ауыстыру тыйым -> төлеу -> ауыстыру -> тарих
    r = admin.post("/students", json={"name": "Ағым Тестұлы", "group": group["id"]})
    assert r.status_code == 201
    sid = r.json()["id"]
    other = uid("O")
    admin.post("/groups", json={"id": other, "course": "Басқа", "teacher": "Тест", "cap": 3})
    try:
        assert admin.put(f"/students/{sid}/debt").status_code == 200
        r = admin.post("/students/move", json={"studentId": sid, "newGroup": other, "why": "тест"})
        assert r.status_code == 409 and r.json()["error"] == "has_debt"
        assert admin.put(f"/students/{sid}/pay").status_code == 200
        r = admin.post("/students/move", json={"studentId": sid, "newGroup": other, "why": "тест"})
        assert r.status_code == 200 and r.json()["to"] == other
        h = admin.get("/history").json()[0]
        assert h["name"] == "Ағым Тестұлы" and h["from"] == group["id"] and h["to"] == other
    finally:
        admin.delete(f"/students/{sid}")
        admin.delete(f"/groups/{other}")


def test_stats_endpoint(admin):
    r = admin.get("/stats", params={"days": 30})
    assert r.status_code == 200
    assert {"totals", "byGroup", "attendance", "moves"} <= set(r.json())
