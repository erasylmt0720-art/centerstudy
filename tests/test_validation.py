"""Тапсырма №6. Автоматты тесттер: қалыпты жағдай, шекаралық мәндер, қате енгізу."""
import pytest
from conftest import uid, day


def journal(client, sid, gid, **kw):
    body = {"studentId": sid, "groupId": gid, "date": day(-1), "status": "Қатысты", "grade": 5}
    body.update(kw)
    return client.post("/journal/save", json=body)


# ---------- Қалыпты жағдайлар ----------

def test_add_student(admin, group):
    assert admin.post("/students", json={"name": "Қалыпты Тест", "group": group["id"]}).status_code == 201


def test_teacher_writes_own_journal(admin, teacher, teacher_group):
    sid = admin.post("/students", json={"name": "Оқушы", "group": teacher_group["id"]}).json()["id"]
    assert journal(teacher, sid, teacher_group["id"]).status_code == 201
    saved = teacher.get("/journal", params={"group": teacher_group["id"], "date": day(-1)}).json()
    assert any(x["student_id"] == sid and x["grade"] == 5 for x in saved)
    admin.delete(f"/students/{sid}")


def test_edit_student_name(admin, student):
    assert admin.put(f"/students/{student['id']}", json={"name": "Жаңа Есім"}).status_code == 200
    assert any(s["name"] == "Жаңа Есім" for s in admin.get("/students").json())


# ---------- Шекаралық мәндер ----------

def test_group_capacity_exact_ok_and_plus_one_rejected(admin, group):
    for i in range(group["cap"]):
        assert admin.post("/students", json={"name": f"Орын {i}", "group": group["id"]}).status_code == 201
    r = admin.post("/students", json={"name": "Артық", "group": group["id"]})
    assert r.status_code == 409 and r.json()["error"] == "group_full"


def test_grade_boundaries(admin, student):
    assert journal(admin, student["id"], student["group"], grade=1).status_code == 201
    assert journal(admin, student["id"], student["group"], grade=5).status_code == 201
    assert journal(admin, student["id"], student["group"], grade=0).json()["error"] == "grade_bad"
    assert journal(admin, student["id"], student["group"], grade=6).json()["error"] == "grade_bad"


def test_group_cap_boundaries(admin):
    gid = uid("C")
    assert admin.post("/groups", json={"id": gid, "course": "x", "teacher": "x", "cap": 1}).status_code == 201
    admin.delete(f"/groups/{gid}")
    assert admin.post("/groups", json={"id": uid("C"), "course": "x", "teacher": "x", "cap": 0}).status_code == 400
    assert admin.post("/groups", json={"id": uid("C"), "course": "x", "teacher": "x", "cap": 201}).status_code == 400


def test_cap_cannot_go_below_students(admin, group, student):
    r = admin.put(f"/groups/{group['id']}", json={"course": "x", "teacher": "x", "cap": 0})
    assert r.status_code == 400
    admin.post("/students", json={"name": "Екінші", "group": group["id"]})
    r = admin.put(f"/groups/{group['id']}", json={"course": "x", "teacher": "x", "cap": 1})
    assert r.status_code == 400 and r.json()["error"] == "cap_below_count"


def test_today_allowed_future_rejected(admin, student):
    assert journal(admin, student["id"], student["group"], date=day(0)).status_code == 201
    assert journal(admin, student["id"], student["group"], date=day(1)).json()["error"] == "future_date"


# ---------- Қате енгізу ----------

def test_move_to_same_group_rejected(admin, student):
    r = admin.post("/students/move", json={"studentId": student["id"], "newGroup": student["group"]})
    assert r.status_code == 400 and r.json()["error"] == "same_group"


def test_move_with_debt_rejected(admin, student):
    other = uid("M")
    admin.post("/groups", json={"id": other, "course": "x", "teacher": "x", "cap": 3})
    admin.put(f"/students/{student['id']}/debt")
    r = admin.post("/students/move", json={"studentId": student["id"], "newGroup": other})
    assert r.status_code == 409 and r.json()["error"] == "has_debt"
    admin.delete(f"/groups/{other}")


def test_move_to_full_group_rejected(admin, student):
    full = uid("F")
    admin.post("/groups", json={"id": full, "course": "x", "teacher": "x", "cap": 1})
    sid = admin.post("/students", json={"name": "Толтырушы", "group": full}).json()["id"]
    r = admin.post("/students/move", json={"studentId": student["id"], "newGroup": full})
    assert r.status_code == 409 and r.json()["error"] == "group_full"
    admin.delete(f"/students/{sid}")
    admin.delete(f"/groups/{full}")


def test_move_to_missing_group_404(admin, student):
    assert admin.post("/students/move", json={"studentId": student["id"], "newGroup": "NO-SUCH"}).status_code == 404


def test_absent_with_grade_rejected(admin, student):
    assert journal(admin, student["id"], student["group"], status="Қатыспады", grade=4).json()["error"] == "grade_absent"


def test_invalid_status_rejected(admin, student):
    assert journal(admin, student["id"], student["group"], status="Келді").json()["error"] == "status_bad"


def test_empty_name_rejected(admin, group):
    assert admin.post("/students", json={"name": "  ", "group": group["id"]}).status_code == 400


def test_delete_non_empty_group_rejected(admin, group, student):
    r = admin.delete(f"/groups/{group['id']}")
    assert r.status_code == 409 and r.json()["error"] == "group_not_empty"


def test_duplicate_group_conflict(admin, group):
    r = admin.post("/groups", json={"id": group["id"], "course": "x", "teacher": "x", "cap": 3})
    assert r.status_code == 409 and r.json()["error"] == "group_dup"


@pytest.mark.parametrize("email", ["plain", "a@b", "@mail.kz", "user@.kz", ""])
def test_invalid_email_rejected(anon, email):
    r = anon.post("/auth/register", json={"full_name": "Тест", "email": email, "password": "Valid1234"})
    assert r.status_code == 400 and r.json()["error"] == "email_bad"


def test_duplicate_email_conflict(anon, manager_account):
    r = anon.post("/auth/register", json={"full_name": "Дубль", "email": manager_account["email"].upper(), "password": "Valid1234"})
    assert r.status_code == 409 and r.json()["error"] == "email_taken"
