"""Тапсырма №3. Деректер қорының интеграциялық тестілеуі (MySQL-ге тікелей қосылу)."""
import pytest
import pymysql
from conftest import DB, uid, day

pytestmark = pytest.mark.db


@pytest.fixture
def conn():
    c = pymysql.connect(**DB, charset="utf8mb4", autocommit=False, cursorclass=pymysql.cursors.DictCursor)
    yield c
    c.rollback()
    c.close()


def test_1_connect(conn):
    with conn.cursor() as cur:
        cur.execute("SHOW TABLES")
        tables = {list(r.values())[0] for r in cur.fetchall()}
    assert {"groups", "students", "history", "journal", "users", "sessions"} <= tables


def test_2_to_5_crud(conn):
    gid = uid("DB")
    with conn.cursor() as cur:
        cur.execute("INSERT INTO `groups` (id, course, teacher, cap) VALUES (%s,'DB тест','Тест',5)", (gid,))
        conn.commit()
        cur.execute("SELECT * FROM `groups` WHERE id=%s", (gid,))
        assert cur.fetchone()["course"] == "DB тест"
        cur.execute("UPDATE `groups` SET cap=9 WHERE id=%s", (gid,))
        conn.commit()
        cur.execute("SELECT cap FROM `groups` WHERE id=%s", (gid,))
        assert cur.fetchone()["cap"] == 9
        cur.execute("DELETE FROM `groups` WHERE id=%s", (gid,))
        conn.commit()
        cur.execute("SELECT COUNT(*) AS c FROM `groups` WHERE id=%s", (gid,))
        assert cur.fetchone()["c"] == 0


def test_6_transaction_rollback_on_error(conn):
    """Әдейі қате: транзакцияда жаңа топ + дұрыс тыңдаушы + name өрісіне NULL.
    Бүкіл транзакция (топ та, бірінші тыңдаушы да) кері қайтарылуы керек."""
    gid = uid("TX")
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS c FROM students")
        before = cur.fetchone()["c"]
        try:
            cur.execute("START TRANSACTION")
            cur.execute("INSERT INTO `groups` (id, course, teacher, cap) VALUES (%s, 'TX тест', 'Тест', 5)", (gid,))
            cur.execute("INSERT INTO students (name, group_id, debt) VALUES ('Бірінші', %s, 0)", (gid,))
            cur.execute("INSERT INTO students (name, group_id, debt) VALUES (NULL, %s, 0)", (gid,))
            conn.commit()
            pytest.fail("MySQL NOT NULL өрісіндегі NULL-ды қабылдамауы керек еді")
        except pymysql.err.IntegrityError as e:
            assert e.args[0] == 1048  # Column 'name' cannot be null
            conn.rollback()
        cur.execute("SELECT COUNT(*) AS c FROM students")
        assert cur.fetchone()["c"] == before          # тыңдаушылар саны өзгермеді
        cur.execute("SELECT COUNT(*) AS c FROM students WHERE group_id=%s", (gid,))
        assert cur.fetchone()["c"] == 0                # бірінші (дұрыс) жазба да жоқ
        cur.execute("SELECT COUNT(*) AS c FROM `groups` WHERE id=%s", (gid,))
        assert cur.fetchone()["c"] == 0                # топ та қайтарылды


def test_foreign_key_protects_students(conn):
    """Жоқ топқа тыңдаушы жазу FOREIGN KEY арқылы тыйылады (1452)."""
    with conn.cursor() as cur:
        with pytest.raises(pymysql.err.IntegrityError) as e:
            cur.execute("INSERT INTO students (name, group_id, debt) VALUES ('Жетім', 'NO-SUCH-GROUP', 0)")
        conn.rollback()
    assert e.value.args[0] == 1452


def test_move_writes_history_atomically(admin, group):
    """Ауыстыру мен тарих жазбасы бір транзакцияда: екеуі де бар."""
    sid = admin.post("/students", json={"name": "Атом Тест", "group": group["id"]}).json()["id"]
    other = uid("AT")
    admin.post("/groups", json={"id": other, "course": "x", "teacher": "x", "cap": 2})
    try:
        assert admin.post("/students/move", json={"studentId": sid, "newGroup": other}).status_code == 200
        c = pymysql.connect(**DB, charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor)
        with c.cursor() as cur:
            cur.execute("SELECT group_id FROM students WHERE id=%s", (sid,))
            assert cur.fetchone()["group_id"] == other
            cur.execute("SELECT COUNT(*) AS n FROM history WHERE name='Атом Тест' AND to_group=%s", (other,))
            assert cur.fetchone()["n"] == 1
        c.close()
    finally:
        admin.delete(f"/students/{sid}")
        admin.delete(f"/groups/{other}")


def test_api_error_leaves_db_unchanged(admin, group):
    """Сыйымдылықтан асу қатесінен кейін базада артық жазба қалмайды."""
    for i in range(group["cap"]):
        assert admin.post("/students", json={"name": f"Толы {i}", "group": group["id"]}).status_code == 201
    r = admin.post("/students", json={"name": "Артық", "group": group["id"]})
    assert r.status_code == 409 and r.json()["error"] == "group_full"
    c = pymysql.connect(**DB, charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor)
    with c.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS n FROM students WHERE group_id=%s", (group["id"],))
        assert cur.fetchone()["n"] == group["cap"]
    c.close()


def test_journal_one_record_per_day(admin, teacher_group):
    """Бір күнге қайта сақтау жазбаны жаңартады, көшірме жасамайды."""
    sid = admin.post("/students", json={"name": "Журнал Тест", "group": teacher_group["id"]}).json()["id"]
    body = {"studentId": sid, "groupId": teacher_group["id"], "date": day(-1), "status": "Қатысты", "grade": 4}
    assert admin.post("/journal/save", json=body).status_code == 201
    assert admin.post("/journal/save", json=dict(body, grade=5)).status_code == 201
    c = pymysql.connect(**DB, charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor)
    with c.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS n, MAX(grade) AS g FROM journal WHERE student_id=%s", (sid,))
        row = cur.fetchone()
    c.close()
    assert row["n"] == 1 and row["g"] == 5
    admin.delete(f"/students/{sid}")


def test_passwords_are_hashed(manager_account):
    c = pymysql.connect(**DB, charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor)
    with c.cursor() as cur:
        cur.execute("SELECT password_hash FROM users WHERE email=%s", (manager_account["email"],))
        h = cur.fetchone()["password_hash"]
    c.close()
    assert manager_account["password"] not in h and ":" in h and len(h) > 100
