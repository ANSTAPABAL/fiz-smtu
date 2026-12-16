"""First-semester fitness norms and grading from ФОС СПбГМТУ, §§ 2.1 and 3."""

import re
from collections import defaultdict
from decimal import Decimal

QUALITIES = ("Гибкость", "Сила", "Скоростные возможности", "Выносливость",
             "Скоростно-силовые возможности", "Прикладные навыки")
GRADE_NAMES = {2: "Неудовлетворительно", 3: "Удовлетворительно", 4: "Хорошо", 5: "Отлично"}
HEALTH = {"основная": "ОМГ", "подготовительная": "ПМГ", "специальная": "СМГ",
          "омг": "ОМГ", "пмг": "ПМГ", "смг": "СМГ"}

# Thresholds for 5, 4 and 3, by ОМГ/ПМГ boys, ОМГ/ПМГ girls, СМГ boys, СМГ girls.
# Timed endurance and swimming thresholds are in seconds.
EXERCISES = (
    ("bend", 0, "Наклон вперёд стоя на гимнастической скамье", "см",
     (8,6,4), (11,8,5), (4,3,1), (6,4,2)),
    ("pull_high", 1, "Подтягивание из виса на высокой перекладине", "раз",
     (12,8,6), None, (6,4,3), None),
    ("pull_low", 1, "Подтягивание из виса лёжа на низкой перекладине 90 см", "раз",
     None, (14,10,8), None, (6,4,3)),
    ("kettlebell", 1, "Рывок гири 16 кг", "раз", (26,20,14), None, (12,8,4), None),
    ("pushup", 1, "Сгибание и разгибание рук в упоре лёжа на полу", "раз",
     (32,25,21), (12,8,6), (15,10,5), (6,4,2)),
    ("run60", 2, "Бег 60 м", "с", (8.5,9,9.5), (10,11,12), (12,15,20), (15,20,25)),
    ("run100", 2, "Бег 100 м", "с", (14.2,15,15.8), (17,18,19), None, None),
    ("shuttle", 2, "Челночный бег 10×10 м", "с", (28,30,32), (32,34,36), (40,45,50), (40,45,50)),
    ("run1000", 3, "Бег 1000 м", "мин:с", (240,260,280), (260,280,300), None, None),
    ("run2000", 3, "Бег 2000 м", "мин:с", (570,600,630), (680,740,800), None, None),
    ("run3000", 3, "Бег 3000 м", "мин:с", (840,900,960), None, None, None),
    ("walk3000", 3, "Скандинавская ходьба на 3 км", "мин:с", None, None, (1410,1500,1590), (1620,1740,1860)),
    ("mixed1000", 3, "Смешанное передвижение на 1000 м", "мин:с", None, None, (480,540,600), (540,600,660)),
    ("long_jump", 4, "Прыжок в длину с места толчком двумя ногами", "см",
     (220,200,180), (180,160,140), None, None),
    ("situp60", 4, "Поднимание туловища лёжа на спине за 1 минуту", "раз",
     (40,35,30), (35,30,25), None, None),
    ("situp30", 4, "Поднимание туловища лёжа на спине за 30 секунд", "раз",
     None, None, (40,35,30), (35,30,25)),
    ("swim50", 5, "Плавание на 50 м", "мин:с", (60,75,90), (75,90,105), (90,105,120), (105,120,135)),
)
CATALOG = {code: {"id":code, "quality":quality, "name":name, "unit":unit}
           for code, quality, name, unit, *_ in EXERCISES}
NORMS = {code: thresholds for code, _, _, _, *thresholds in EXERCISES}


def normalize(value):
    return " ".join(str(value or "").lower().replace("ё","е").split())


LEGACY_NAMES = {normalize(item["name"]): code for code, item in CATALOG.items()}
LEGACY_NAMES.update({
    "отжимания": "pushup", "подтягивание на перекладине": "pull_high",
    "наклон вперед из положения стоя": "bend", "прыжок в длину с места": "long_jump",
})


def exercise_result(code, result):
    unit = CATALOG[code]["unit"]
    value = normalize(result).replace(",", ".")
    if unit == "мин:с":
        match = re.fullmatch(r"([0-9]{1,3}):([0-5][0-9](?:\.[0-9]{1,3})?)", value)
        if match:
            seconds = int(match[1]) * 60 + Decimal(match[2])
            if seconds > 0:
                return seconds
    elif unit == "раз":
        if re.fullmatch(r"[0-9]{1,4}(?:\s*раз)?", value):
            return Decimal(value.removesuffix("раз").strip())
    else:
        numeric = value.removesuffix(unit).strip()
        if re.fullmatch(r"-?[0-9]{1,4}(?:\.[0-9]{1,3})?", numeric):
            number = Decimal(numeric)
            if (unit == "см" and (code == "bend" or number >= 0)) or (unit == "с" and number > 0):
                return number
    raise ValueError(f"Введите результат в формате «{unit}».")


def applicable_tests(health, norm_profile):
    if not health or norm_profile not in ("boys", "girls"):
        return []
    index = (2 if health == "СМГ" else 0) + (norm_profile == "girls")
    return [code for code, thresholds in NORMS.items() if thresholds[index] is not None]


def exercise_grade(code, result, health, norm_profile):
    index = (2 if health == "СМГ" else 0) + (norm_profile == "girls")
    thresholds = NORMS[code][index]
    timed = CATALOG[code]["unit"] in ("с", "мин:с")
    for grade, threshold in zip((5, 4, 3), thresholds):
        bound = Decimal(str(threshold))
        if (result <= bound if timed else result >= bound):
            return grade
    return 2


def grade_average(value, satisfactory):
    return 5 if value >= 4.5 else 4 if value >= 3.5 else 3 if value >= satisfactory else 2


def assess(student, settings, period, marks, tests):
    health = HEALTH.get(normalize(student["health"]))
    applicable = applicable_tests(health, settings.get("norm_profile"))
    allowed = settings.get("allowed_tests", [])
    attempts = defaultdict(list)
    for record in tests:
        code = LEGACY_NAMES.get(normalize(record["exercise"]))
        if code is None:
            continue
        grade = None
        if code in applicable and (health == "ОМГ" or code in allowed):
            try:
                result = exercise_result(code, record["result"])
            except ValueError:
                pass
            else:
                grade = exercise_grade(code, result, health, settings["norm_profile"])
        attempts[code].append({"result":record["result"], "grade":grade, "date":record["record_date"]})
    best_tests = {code: max(
        entries, key=lambda entry: (entry["grade"] or 0, entry["date"]))
        for code, entries in attempts.items()}
    best_qualities = {}
    for code, entry in best_tests.items():
        if entry["grade"] is not None:
            quality = CATALOG[code]["quality"]
            best_qualities[quality] = max(best_qualities.get(quality, 0), entry["grade"])

    physical = None
    if settings.get("gto_exempt"):
        physical_status = "Освобождён по ГТО"
    elif not period:
        physical_status = "Укажите период аттестации"
    elif not applicable:
        physical_status = "Укажите группу здоровья и профиль нормативов"
    elif health == "ОМГ" and len(best_qualities) < 5:
        physical_status = f"Оценено качеств: {len(best_qualities)} из 5 необходимых"
    elif health != "ОМГ" and (not allowed or any(
        code not in applicable or not best_tests.get(code, {}).get("grade") for code in allowed
    )):
        physical_status = "Нужны результаты всех разрешённых испытаний"
    else:
        physical = grade_average(sum(best_qualities.values()) / len(best_qualities), 2.5)
        physical_status = GRADE_NAMES[physical]

    planned = period.get("lesson_total", 0)
    present, held = marks
    ratio_valid = planned and held <= planned
    percent = round(present * 100 / planned, 1) if ratio_valid else None
    theory = settings.get("theory_grade")
    credit = None
    if not period:
        credit_status = "Укажите период и число занятий"
    elif not settings.get("medical_clearance"):
        credit_status = "Требуется меддопуск"
    elif not settings.get("safety_briefed"):
        credit_status = "Требуется инструктаж"
    elif not ratio_valid:
        credit_status = "Проверьте число занятий в плане"
    elif present * 5 < planned * 4:
        credit_status = "Посещаемость ниже 80%"
    elif settings.get("gto_exempt"):
        if theory is None:
            credit_status = "ГТО: ожидается оценка ТиМФКиС"
        else:
            credit = settings.get("gto_credit_grade")
            credit_status = GRADE_NAMES.get(credit, "ГТО: требуется решение преподавателя")
    elif theory is None or physical is None:
        credit_status = "Ожидаются оценки"
    else:
        credit = grade_average((theory + physical) / 2, 3)
        credit_status = GRADE_NAMES[credit]
    return {**settings, "health":health, "best_tests":best_tests, "best_qualities":best_qualities,
            "profile_options":{profile:applicable_tests(health,profile) for profile in ("boys","girls")},
            "physical_grade":physical, "physical_status":physical_status, "credit_grade":credit,
            "credit_status":credit_status, "present":present, "planned":planned, "percent":percent}
