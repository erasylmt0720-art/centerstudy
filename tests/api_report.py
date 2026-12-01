"""Тапсырма №2 без Postman: выполняет запросы через Python requests и печатает
для каждого метод, адрес, HTTP-код, ответ сервера и вывод (OK / FAIL).

Запуск (сервер должен работать):   python tests/api_report.py
"""
import json
import os
import sys
import uuid

import requests

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # кириллица в консоли Windows

BASE = os.getenv("BASE_URL", "http://localhost:3000/api")
EMAIL = os.getenv("ADMIN_EMAIL", "admin@centerstudy.kz")
PASSWORD = os.getenv("ADMIN_PASSWORD", "admin123")

results = []


def call(no, title, method, path, expected, token=None, body=None, raw=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    r = requests.request(method, BASE + path, headers=headers,
                         json=body if raw is None else None, data=raw, timeout=10)
    text = r.text
    try:
        data = r.json()
        short = json.dumps(data, ensure_ascii=False)
    except ValueError:
        data, short = None, text
    if len(short) > 70:
        short = short[:67] + "..."
    ok = r.status_code in expected
    results.append(ok)
    print(f"\n[{no}] {title}")
    shown = dict(body, password="******") if isinstance(body, dict) and "password" in body else body
    print(f"    Сұраныс: {method} {path}" + (f"   body: {raw if raw is not None else json.dumps(shown, ensure_ascii=False)}" if (body is not None or raw is not None) else ""))
    print(f"    Код    : {r.status_code}   (күтілген: {' немесе '.join(map(str, expected))})")
    print(f"    Жауап  : {short}")
    print(f"    Нәтиже : {'OK — сервер дұрыс жауап берді' if ok else 'FAIL — күтпеген жауап'}")
    return data


def main():
    try:
        requests.get(BASE + "/health", timeout=5)
    except requests.ConnectionError:
        print("Сервер іске қосылмаған. XAMPP-та MySQL-ді қосып, node server.js орындаңыз")
        sys.exit(1)

    print("=" * 78)
    print("  REST API интеграциялық тестілеу — CenterStudy  (" + BASE + ")")
    print("=" * 78)

    data = call(1, "Әкімшінің кіруі (токен алу)", "POST", "/auth/login", [200],
                body={"email": EMAIL, "password": PASSWORD})
    token = (data or {}).get("token")
    if not token:
        print("\nКіру мүмкін болмады. Қате әрекеттер көп болса — 5 минут күтіңіз.")
        sys.exit(1)

    call(2, "GET — топтар тізімін алу", "GET", "/groups", [200], token)

    gid = "API-" + uuid.uuid4().hex[:5].upper()
    group = {"id": gid, "course": "API тест курсы", "teacher": "Тест", "cap": 10}
    call(3, "POST — жаңа топ қосу", "POST", "/groups", [201, 200], token, body=group)
    call(4, "PUT — топты өзгерту", "PUT", f"/groups/{gid}", [200], token, body=dict(group, cap=15))
    call(5, "DELETE — топты жою", "DELETE", f"/groups/{gid}", [200, 204], token)
    call(6, "Қате сұраныс — қате деректер", "POST", "/groups", [400], token, body={"id": "", "course": "", "cap": -5})

    print("\n" + "-" * 78 + "\n  Қосымша күрделі тексерулер\n" + "-" * 78)
    call(7, "Бос деректер", "POST", "/students", [400], token, body={})
    call(8, "Қате форматтағы JSON", "POST", "/students", [400], token, raw='{"name":')
    call(9, "Жоқ пайдаланушы идентификаторы", "DELETE", "/users/999999", [404], token)
    call(10, "Авторизациясыз қорғалған ресурс", "GET", "/students", [401, 403])

    passed = sum(results)
    print("\n" + "=" * 78)
    print(f"  БАРЛЫҒЫ: {len(results)} тексерудің {passed}-і сәтті өтті")
    print("=" * 78)
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()
