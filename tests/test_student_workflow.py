import base64
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import server


class StudentWorkflowTest(unittest.TestCase):
    def test_review_and_semester_history(self):
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
            server, DB=Path(tmp) / "test.db", DATABASE_URL="", AUTH_ENABLED=True,
            ROLE_ACCOUNTS={server.ROLES[3]: ("test-reviewer", "test-reviewer-password"),
                           server.ROLES[0]: ("test-teacher", "test-teacher-password"),
                           server.ROLES[1]: ("test-armada", "test-armada-password")},
        ), patch.object(server, "notify_student", return_value=True) as notify:
            server.init_db()
            con = server.connect()
            con.execute("INSERT INTO academic_groups(group_code,display_code,faculty,course) VALUES(?,?,?,?)",
                        ("demo", "Демо-01", "Тестовый факультет", 1))
            con.execute("INSERT INTO students(name,group_code,health,elective,attendance,theory,practice) VALUES(?,?,?,?,0,?,?)",
                        ("Студент из ИСУ", "demo", "основная", "Фитнес", "не указано", "не указано"))
            con.commit()
            con.close()
            httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.App)
            thread = threading.Thread(target=httpd.serve_forever)
            thread.start()
            self.addCleanup(thread.join)
            self.addCleanup(httpd.server_close)
            self.addCleanup(httpd.shutdown)

            def request(path, status=200, data=None, cookie=""):
                connection = http.client.HTTPConnection(*httpd.server_address, timeout=5)
                try:
                    body = json.dumps(data).encode() if data is not None else None
                    connection.request("POST" if body else "GET", path, body, {"Cookie": cookie})
                    response = connection.getresponse()
                    content = response.read()
                    self.assertEqual(response.status, status, content.decode(errors="replace"))
                    if response.getheader("Content-Type") == "application/pdf":
                        return content, ""
                    return json.loads(content), (response.getheader("Set-Cookie") or "").split(";")[0]
                finally:
                    connection.close()

            pdf = b"%PDF-1.4\n"
            encoded = base64.b64encode(pdf).decode()
            profile = {"name": "Демонстрационный Студент", "email": "student@example.test",
                       "password": "test-student-password", "group_code": "demo",
                       "birth_date": "2000-01-01", "faculty": "Тестовый факультет", "course": 1,
                       "sport_before": "Плавание", "prior_rank": "Первый разряд",
                       "prior_gto": "Золотой знак", "personal_data_consent": True,
                       "gto_document_name": "gto.pdf", "gto_document_base64": encoded,
                       "achievement_text": "Первое место на Чемпионате Пермской области по лыжным гонкам на 5 км, 15.01.2024 г.",
                       "document_name": "achievement.pdf", "document_base64": encoded,
                       "prior_document_name": "rank.pdf", "prior_document_base64": encoded}
            _, student = request("/api/register", 201, profile)
            request("/api/register", 400, profile)
            _, reviewer = request("/api/login", data={"username": "test-reviewer",
                                  "password": "test-reviewer-password", "role": server.ROLES[3]})

            def pending():
                items, _ = request("/api/pending-submissions", cookie=reviewer)
                self.assertEqual(len(items["submissions"]), 1)
                return items["submissions"][0]

            def review(item, status, note=""):
                return request(f"/api/review-submission/{item['id']}",
                               data={"status": status, "note": note}, cookie=reviewer)

            item = pending()
            registrations, _ = request("/api/pending-submissions?kind=profile", cookie=reviewer)
            health_queue, _ = request("/api/pending-submissions?kind=health_elective", cookie=reviewer)
            self.assertEqual([row["id"] for row in registrations["submissions"]], [item["id"]])
            self.assertEqual(health_queue["submissions"], [])
            self.assertEqual(item["group_name"], "Демо-01")
            self.assertTrue(item["has_prior_document"])
            self.assertTrue(item["has_gto_document"])
            self.assertNotIn("gto_document_base64", item["payload"])
            self.assertEqual(item["payload"]["achievement_text"], profile["achievement_text"])
            gto_proof = f"/api/submission-document/{item['id']}?kind=gto"
            request(gto_proof, 403, cookie=student)
            self.assertEqual(request(gto_proof, cookie=reviewer)[0], pdf)
            self.assertNotIn("health", item["payload"])
            self.assertNotIn("elective", item["payload"])
            proof = f"/api/submission-document/{item['id']}?kind=prior"
            request(proof, 403, cookie=student)
            self.assertEqual(request(proof, cookie=reviewer)[0], pdf)
            choice = {"health": "основная", "elective": "Плавание", "elective_semester": "2"}
            request("/api/student-submissions", 400, choice, student)
            review(item, "Отклонено", "Поправьте регистрацию")
            self.assertEqual(notify.call_args.args[0], profile["email"])
            current, _ = request("/api/student-data", cookie=student)
            self.assertEqual(current["submission"]["review_note"], "Поправьте регистрацию")
            correction = {key: value for key, value in profile.items() if key not in ("password", "prior_document_base64", "gto_document_base64", "document_base64")}
            correction["correct_registration"] = True
            request("/api/register", 201, correction, student)
            request("/api/register", 400, correction, student)
            item = pending()
            self.assertTrue(item["has_prior_document"])
            self.assertTrue(item["has_gto_document"])
            self.assertTrue(item["has_document"])
            review(item, "Подтверждено")

            request("/api/student-submissions", 400, choice, student)
            request("/api/student-submissions", 400, dict(choice, elective_semester="1", health_document_base64=encoded), student)
            request("/api/student-submissions", 201, dict(choice, health_document_name="health.pdf", health_document_base64=encoded), student)
            request("/api/student-submissions", 400, dict(choice, health_document_base64=encoded), student)
            item = pending()
            self.assertEqual(item["payload"]["kind"], "health_elective")
            self.assertEqual(request("/api/pending-submissions?kind=profile", cookie=reviewer)[0]["submissions"], [])
            self.assertEqual(request("/api/pending-submissions?kind=health_elective", cookie=reviewer)[0]["submissions"][0]["id"], item["id"])
            before, _ = request("/api/group-health-summary", cookie=reviewer)
            self.assertEqual(before["rows"][0]["health_approved"], 0)
            self.assertEqual(before["rows"][0]["elective_approved"], 0)
            self.assertEqual(item["student_name"], profile["name"])
            self.assertEqual(item["group_name"], "Демо-01")
            self.assertNotIn("name", item["payload"])
            self.assertNotIn("health_document_base64", item["payload"])
            proof = f"/api/submission-document/{item['id']}?kind=health"
            request(proof, 403, cookie=student)
            self.assertEqual(request(proof, cookie=reviewer)[0], pdf)
            review(item, "Отклонено", "Поправьте электив")
            request("/api/student-submissions", 201, dict(choice, elective="Фитнес"), student)
            item = pending()
            self.assertTrue(item["has_health_document"])
            review(item, "Подтверждено")
            request("/api/student-submissions", 400, dict(choice, health_document_base64=encoded), student)
            current, _ = request("/api/student-data", cookie=student)
            self.assertEqual(current["electives"], {"2": "Фитнес"})
            self.assertEqual(current["student"]["prior_rank"], "Первый разряд")
            self.assertEqual(current["student"]["prior_gto"], "Золотой знак")
            self.assertEqual(current["student"]["achievement_text"], profile["achievement_text"])
            self.assertEqual(current["student"]["approved_health"], "основная")
            self.assertEqual(current["student"]["email"], profile["email"])
            self.assertEqual(current["achievements"], [])
            student_id = current["student"]["id"]
            _, armada = request("/api/login", data={"username": "test-armada",
                                 "password": "test-armada-password", "role": server.ROLES[1]})
            _, teacher = request("/api/login", data={"username": "test-teacher",
                                  "password": "test-teacher-password", "role": server.ROLES[0]})
            def award(expected_status=201, **fields):
                request("/api/achievements", expected_status, dict(fields, student_id=student_id), armada)
            award(category="ВФСК «ГТО»", distinction="Бронзовый знак", age_group="VIII ступень")
            award(category="Спортивное звание (разряд)", distinction="Второй разряд", sport_type="Плавание")
            award(400, category="Сборная команда", team_name="Сборная", semester=2, semester_hours=-1)
            award(category="Сборная команда", team_name="Сборная", semester=2, semester_hours=32.5)
            award(category="Сборная команда", team_name="Сборная", semester=3, semester_hours=40)
            award(category="Спортивная секция", sport_type="Плавание", semester=2, semester_hours=16)
            award(category="Спортивное мероприятие", participant_role="Участник", details="Первенство", event_status="Городское")
            award(category="Спортивное мероприятие", participant_role="Волонтер", details="Первенство", event_status="Городское")
            for discipline,present in zip(server.FITNESS_DISCIPLINES,(True,False)):
                request("/api/attendance", data={"discipline":discipline,"lesson_type":"Зачет",
                        "lesson_date":"2026-11-25","items":[{"id":student_id,"present":present}]}, cookie=teacher)
            for discipline,present in zip(server.SPORT_DISCIPLINES,(True,False)):
                training = {"discipline":discipline,"lesson_type":"Тренировка","lesson_date":"2026-11-25",
                            "items":[{"id":student_id,"present":present}]}
                request("/api/attendance", 400, dict(training,lesson_type="Зачет"), teacher)
                request("/api/attendance", data=training, cookie=teacher)
            for discipline,present in zip(server.SPORT_DISCIPLINES,(True,False)):
                journal, _ = request("/api/bootstrap?" + urlencode({"group":"demo","date":"2026-11-25",
                    "discipline":discipline,"lesson_type":"Тренировка"}), cookie=teacher)
                self.assertEqual(len(journal["attendance_records"]), 1)
                self.assertEqual(bool(journal["attendance_records"][0]["present"]), present)
                self.assertEqual(journal["summary"]["attendance"]["lessons"], 2)
            request("/api/physical-tests", 200, {"student_id":student_id,"record_date":"2026-11-25",
                    "test_category":"Сила","exercise":"Подтягивания","result":"10"}, teacher)
            request(f"/api/student-card/{student_id}", 403, cookie=student)
            request("/api/armada-results", 403, cookie=teacher)
            shared, _ = request(f"/api/student-card/{student_id}", cookie=armada)
            current, _ = request("/api/student-data", cookie=student)
            self.assertEqual(shared["student"], current["student"])
            self.assertEqual(shared["student"]["theory"], "Зачет")
            self.assertEqual(shared["student"]["practice"], "Не зачет")
            self.assertEqual(shared["attendance"], {"total":2,"present":1})
            self.assertEqual(shared["physical_tests"][0]["exercise"], "Подтягивания")
            self.assertEqual({award["distinction"] for award in shared["achievements"] if award["distinction"]}, {"Второй разряд", "Бронзовый знак"})
            armada_summary, _ = request("/api/armada-results", cookie=armada)
            self.assertEqual(armada_summary["rows"], [{"group_code":"demo","group_name":"Демо-01","total":2,
                "gto":1,"ranks":1,"athletes":1,"volunteers":1,"teams":1,"sections":1}])
            armada_details, _ = request("/api/armada-results?group=demo", cookie=armada)
            self.assertEqual(len(armada_details["students"]), 2)
            self.assertEqual({item["semester_hours"] for item in armada_details["achievements"] if item["semester"]}, {32.5,40,16})
            award(category="ВФСК «ГТО»", distinction="Бронзовый знак", age_group="VIII ступень")
            award(category="ВФСК «ГТО»", distinction="Серебряный знак", age_group="VIII ступень", status="На проверке")
            award(category="Спортивное звание (разряд)", distinction="Второй разряд", sport_type="Лыжи")
            request("/api/teacher-results", 403, cookie=armada)
            faculties, _ = request("/api/teacher-results", cookie=teacher)
            self.assertEqual(faculties["faculties"], ["Тестовый факультет"])
            report, _ = request("/api/teacher-results?" + urlencode({"faculty":"Тестовый факультет"}), cookie=teacher)
            metrics = {"total":2,"omg":2,"gto":1,"bronze":1,"gold":0,"silver":0,"rank":1,"rank2":1,
                       "team":1,"section":1,"athlete":1,"volunteer":1,"credit":1,"no_credit":0}
            for key, expected in metrics.items():
                self.assertEqual(report["totals"][key], expected, key)
                self.assertEqual(report["groups"][0][key], expected, key)
            self.assertEqual(report["groups"][0]["group_code"], "demo")
            self.assertNotIn(profile["name"], str(report))
            con = server.connect()
            con.execute("INSERT INTO academic_groups(group_code,display_code,faculty,course) VALUES(?,?,?,?)",
                        ("second", "Демо-02", "Тестовый факультет", 2))
            con.execute("INSERT INTO students(name,group_code,elective,health,attendance,theory,practice) VALUES(?,?,?, ?,0,?,?)",
                        ("Студент второго курса","second","ОФП","основная","не указано","не указано"))
            con.commit()
            con.close()
            base_url = "/api/teacher-results?" + urlencode({"faculty":"Тестовый факультет"})
            second, _ = request(base_url + "&course=2", cookie=teacher)
            self.assertEqual(second["totals"]["total"], 1)
            self.assertEqual(second["totals"]["ofk"], 1)
            self.assertEqual([group["group_code"] for group in second["groups"]], ["second"])
            fourth, _ = request(base_url + "&course=4", cookie=teacher)
            self.assertEqual(fourth["totals"]["total"], 0)
            self.assertEqual(fourth["groups"], [])
            request(base_url + "&course=5", 400, cookie=teacher)
            summary, _ = request("/api/group-health-summary", cookie=reviewer)
            self.assertEqual(summary["rows"][0], {"group_code": "demo", "group_name": "Демо-01",
                                                "total": 2, "health_approved": 1, "elective_approved": 1})
            request("/api/group-health-summary?group=demo", 403, cookie=student)
            details, _ = request("/api/group-health-summary?group=demo", cookie=reviewer)
            members = {row["name"]: row for row in details["rows"]}
            self.assertEqual(members[profile["name"]]["elective"], "Фитнес")
            self.assertEqual(members[profile["name"]]["health_approved"], 1)
            self.assertEqual(members["Студент из ИСУ"]["health_approved"], 0)
            self.assertEqual(members["Студент из ИСУ"]["elective_approved"], 0)

            choices, _ = request("/api/attendance-options", cookie=teacher)
            self.assertIn("Семинар", choices["lesson_types"])
            self.assertFalse(any("Зачет" in name for name in choices["lesson_types"] + choices["elective_activities"]))
            request("/api/attendance", data={"discipline":server.FITNESS_DISCIPLINES[0],
                "lesson_type":"Семинар","lesson_date":"2026-11-25","items":[{"id":student_id,"present":True}]}, cookie=teacher)

            second_id = server.rows("SELECT id FROM students WHERE group_code='second'")[0]["id"]
            nonmember_id = server.rows("SELECT id FROM students WHERE name='Студент из ИСУ'")[0]["id"]
            request("/api/achievements", 201, {"category":"Сборная команда","team_name":"Сборная",
                "student_id":second_id,"status":"Включен","semester":2,"semester_hours":12}, armada)
            award(category="Сборная команда",team_name="Волейбол",status="На проверке",semester=2,semester_hours=12)
            award(category="Спортивная секция",sport_type="Баскетбол",status="Исключен",semester=2,semester_hours=12)
            for discipline,sport in zip(server.SPORT_DISCIPLINES,("Сборная","Плавание")):
                journal_url = "/api/sports-attendance?" + urlencode({"discipline":discipline,"date":"2026-11-25"})
                request(journal_url, 403, cookie=student)
                options, _ = request(journal_url, cookie=teacher)
                self.assertEqual(options, {"sports":[sport],"students":[]})
                roster_url = journal_url + "&" + urlencode({"sport":sport})
                roster, _ = request(roster_url, cookie=teacher)
                expected_groups = {"Демо-01","Демо-02"} if sport == "Сборная" else {"Демо-01"}
                self.assertEqual({row["group_name"] for row in roster["students"]}, expected_groups)
                self.assertEqual(len(roster["students"]), len(expected_groups))
                self.assertFalse(any(row["present"] for row in roster["students"]))
                marks = {"discipline":discipline,"lesson_type":sport,"lesson_date":"2026-11-25",
                         "items":[{"id":student_id,"present":True}]}
                request("/api/attendance", 400, dict(marks,items=[*marks["items"],{"id":nonmember_id,"present":True}]), teacher)
                unchanged, _ = request(roster_url, cookie=teacher)
                self.assertEqual(unchanged, roster)
                request("/api/attendance", data=marks, cookie=teacher)
                saved, _ = request(roster_url, cookie=teacher)
                self.assertEqual([row["id"] for row in saved["students"] if row["present"]], [student_id])

            card, _ = request(f"/api/student-card/{student_id}", cookie=teacher)
            self.assertEqual({row["lesson_type"]:row["present"] for row in card["sport_attendance"]},
                             {"Тренировка":0,"Сборная":1,"Плавание":1})
            armada_sports, _ = request("/api/armada-results", cookie=armada)
            self.assertEqual({row["discipline"]:(row["present"],row["total"]) for row in armada_sports["sport_attendance"]},
                             {"Сборная команда":(2,2),"Спортивная секция":(1,2)})

            period = {"group":"demo","starts_on":"2026-09-01","ends_on":"2026-12-31","lesson_total":5}
            request("/api/fitness-period", data=period, cookie=teacher)
            settings = {"group":"demo","student_id":student_id,"theory_grade":4,"norm_profile":"girls",
                        "safety_briefed":True,"medical_clearance":True}
            request("/api/fitness-assessment", 403, settings, student)
            request("/api/fitness-assessment", data=settings, cookie=teacher)
            fitness_url = "/api/fitness-assessment?group=demo"
            for exercise,result in (("bend","11"),("pushup","12"),("run60","10,0"),("run1000","4:20"),
                                    ("situp60","35"),("pull_low","8")):
                request("/api/physical-tests", data={"student_id":student_id,"exercise_id":exercise,
                    "record_date":"2026-11-25","result":result}, cookie=teacher)
            request("/api/physical-tests", 400, {"student_id":student_id,"exercise_id":"run2000",
                    "record_date":"2026-11-25","result":"12:75"}, teacher)
            for day in ("2026-12-01","2026-12-02","2026-12-03"):
                request("/api/attendance", data={"discipline":server.FITNESS_DISCIPLINES[0],"lesson_type":"Семинар",
                    "lesson_date":day,"items":[{"id":student_id,"present":True}]}, cookie=teacher)
            data, _ = request(fitness_url, cookie=teacher)
            assessed = next(row for row in data["students"] if row["id"]==student_id)
            self.assertEqual(len(data["exercises"]),17)
            self.assertEqual(assessed["best_tests"]["pull_low"]["grade"],3)
            self.assertEqual(assessed["best_qualities"]["1"],5)
            self.assertEqual((assessed["physical_grade"],assessed["theory_grade"],assessed["credit_grade"]), (5,4,5))
            self.assertEqual((assessed["present"],assessed["planned"],assessed["percent"]), (4,5,80))
            card, _ = request(f"/api/student-card/{student_id}", cookie=teacher)
            self.assertEqual(card["fitness_assessment"]["credit_grade"],5)
            self.assertTrue(card["fitness_assessment"]["safety_briefed"])
            report, _ = request(base_url, cookie=teacher)
            self.assertEqual((report["totals"]["team_present"],report["totals"]["section_present"],report["totals"]["credit"]), (2,1,1))
            request("/api/fitness-period", data=dict(period,lesson_total=6), cookie=teacher)
            below, _ = request(fitness_url, cookie=teacher)
            assessed = next(row for row in below["students"] if row["id"]==student_id)
            self.assertIsNone(assessed["credit_grade"])
            self.assertEqual(assessed["credit_status"],"Посещаемость ниже 80%")
            request("/api/fitness-period", data=period, cookie=teacher)
            request("/api/fitness-assessment", data=dict(settings,gto_exempt=True), cookie=teacher)
            card, _ = request(f"/api/student-card/{student_id}", cookie=teacher)
            self.assertIsNone(card["fitness_assessment"]["credit_grade"])
            self.assertEqual(card["fitness_assessment"]["physical_status"],"Освобождён по ГТО")
            request("/api/fitness-assessment", 400, dict(settings,gto_credit_grade=5), teacher)
            request("/api/fitness-assessment", data=dict(settings,gto_exempt=True,gto_credit_grade=4), cookie=teacher)
            card, _ = request(f"/api/student-card/{student_id}", cookie=teacher)
            self.assertEqual(card["fitness_assessment"]["credit_grade"],4)
            self.assertIsNone(card["fitness_assessment"]["physical_grade"])
            report, _ = request(base_url, cookie=teacher)
            self.assertEqual(report["totals"]["credit"],1)
            request("/api/fitness-assessment", data=dict(settings,gto_exempt=True,gto_credit_grade=4,
                    medical_clearance=False), cookie=teacher)
            card, _ = request(f"/api/student-card/{student_id}", cookie=teacher)
            self.assertIsNone(card["fitness_assessment"]["credit_grade"])
