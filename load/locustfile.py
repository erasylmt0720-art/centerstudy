"""Тапсырма №4. Жүктемелік тестілеу (Locust).

Веб-интерфейспен:  locust -f load/locustfile.py --host http://localhost:3000   → http://localhost:8089
Интерфейссіз (мысалы 50 пайдаланушы, 3 минут):
    locust -f load/locustfile.py --host http://localhost:3000 --headless -u 50 -r 10 -t 3m --csv reports/load_50 --html reports/load_50.html
Сценарийлер: 5 (1m), 20 (2m), 50 (3m), 100 (3m)
"""
import os
import random
import datetime
from locust import HttpUser, task, between

ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@centerstudy.kz")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "admin123")


class CenterStudyUser(HttpUser):
    wait_time = between(1, 3)

    def on_start(self):
        # Барлық виртуалды пайдаланушылар әкімші ретінде кіреді (кіру сәтті болғандықтан бұғатталмайды)
        r = self.client.post("/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, name="/api/auth/login")
        self.h = {"Authorization": "Bearer " + r.json().get("token", "")} if r.ok else {}
        self.groups, self.students = [], []

    @task(5)
    def students_list(self):
        r = self.client.get("/api/students", headers=self.h, name="/api/students")
        if r.ok:
            self.students = r.json()

    @task(4)
    def groups_list(self):
        r = self.client.get("/api/groups", headers=self.h, name="/api/groups")
        if r.ok:
            self.groups = [g["id"] for g in r.json()]

    @task(2)
    def stats(self):
        self.client.get("/api/stats", headers=self.h, name="/api/stats")

    @task(2)
    def history(self):
        self.client.get("/api/history", headers=self.h, name="/api/history")

    @task(2)
    def journal_save(self):
        if not self.students:
            return
        s = random.choice(self.students)
        d = (datetime.date.today() - datetime.timedelta(days=random.randint(1, 60))).isoformat()
        self.client.post("/api/journal/save", headers=self.h, name="/api/journal/save",
                         json={"studentId": s["id"], "groupId": s["group"], "date": d, "status": "Қатысты", "grade": random.randint(3, 5)})

    @task(1)
    def journal_view(self):
        if self.groups:
            self.client.get("/api/journal", headers=self.h, name="/api/journal",
                            params={"group": random.choice(self.groups), "date": datetime.date.today().isoformat()})
