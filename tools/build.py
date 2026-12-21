"""Build data.js for the driving-test site.

Reads data/q_A.json … data/q_G.json (questions written from the traffic rules text) and
data/signs.json (signs extracted from MNS 4597:2014), generates the road-sign questions,
validates everything, splits the bank into 20-question tickets and writes data.js.

Usage: python tools/build.py
"""
import json
import os
import random
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
TARGET = 800
TICKET_SIZE = 20

SECTIONS = [
    ("A", "Нэр томьёо, ангилал"),
    ("B", "Жолоочийн үүрэг"),
    ("C", "Явган зорчигч, дохио"),
    ("D", "Дохио, чиг өөрчлөх, байрлал"),
    ("E", "Хурд, гүйцэх, зогсох"),
    ("F", "Уулзвар, гарц, гарам, гэрэл"),
    ("G", "Тээвэрлэлт, дугуй, бусад"),
    ("H", "Замын тэмдэг"),
]
SIGN_GROUPS = {
    "1": "Анхааруулах тэмдэг",
    "2": "Хориглох тэмдэг",
    "3": "Дарааллын тэмдэг",
    "4": "Заах тэмдэг",
    "5": "Мэдээлэх тэмдэг",
    "6": "Үйлчилгээний тэмдэг",
    "7": "Нэмэлт тэмдэг",
}


def fail(msg):
    print("ERROR:", msg)
    sys.exit(1)


def sign_num_key(sid):
    parts = re.split(r"[.–]", sid)
    out = []
    for p in parts:
        out.append((0, int(p), "") if p.isdigit() else (1, 0, p))
    return out


def make_sign_questions(signs, count):
    """Name-from-picture questions for groups 1–5, then group-from-picture questions."""
    rng = random.Random(4597)
    reps = {}
    for s in signs:
        g = s["id"][0]
        if g not in "12345":
            continue
        if g == "5" and sign_num_key(s["id"])[1][1] >= 33:
            continue  # 5.33+ are place-name direction boards
        reps.setdefault((g, s["name"]), s)
    by_group = {}
    for (g, name), s in reps.items():
        by_group.setdefault(g, []).append(name)

    def words(t):
        return set(w for w in t.lower().split() if len(w) > 2)

    qs = []
    for (g, name), s in sorted(reps.items(), key=lambda kv: sign_num_key(kv[1]["id"])):
        others = [n for n in by_group[g] if n != name]
        others.sort(key=lambda n: (-len(words(n) & words(name)), rng.random()))
        close = [n for n in others[:4] if words(n) & words(name)][:2]
        rest = [n for n in others if n not in close]
        rng.shuffle(rest)
        opts = [name] + close + rest[: 3 - len(close)]
        rng.shuffle(opts)
        qs.append({
            "topic": SIGN_GROUPS[g],
            "q": "Зурагт үзүүлсэн тэмдгийн нэр юу вэ?",
            "options": opts,
            "answer": opts.index(name),
            "explain": f"Энэ бол {s['id']} «{name}» тэмдэг. Энэ нь {SIGN_GROUPS[g].lower().replace('тэмдэг', 'тэмдгийн')} бүлэгт хамаарна.",
            "ref": f"MNS 4597:2014, {s['id']}",
            "sign": s["file"],
        })
    # group questions: services and supplementary signs first, then the rest
    pool = []
    seen = set()
    for s in signs:
        key = (s["id"][0], s["name"])
        if key in seen:
            continue
        seen.add(key)
        pool.append(s)
    first = [s for s in pool if s["id"][0] in "67"]
    later = [s for s in pool if s["id"][0] not in "67" and not (s["id"][0] == "5" and sign_num_key(s["id"])[1][1] >= 33)]
    rng.shuffle(first)
    rng.shuffle(later)
    need = count - len(qs)
    if need < 0:
        qs = qs[:count]
        need = 0
    for s in (first + later)[:need]:
        g = s["id"][0]
        right = SIGN_GROUPS[g]
        wrong = [v for k, v in SIGN_GROUPS.items() if k != g]
        rng.shuffle(wrong)
        opts = [right] + wrong[:3]
        rng.shuffle(opts)
        qs.append({
            "topic": "Тэмдгийн бүлэг",
            "q": "Зурагт үзүүлсэн тэмдэг аль бүлэгт хамаарах вэ?",
            "options": opts,
            "answer": opts.index(right),
            "explain": f"Энэ бол {s['id']} «{s['name']}» тэмдэг. Дугаарын эхний орон ({g}) нь бүлгийг заадаг: {right.lower()}.",
            "ref": f"MNS 4597:2014, {s['id']}",
            "sign": s["file"],
        })
    if len(qs) < count:
        fail(f"only {len(qs)} sign questions possible, need {count}")
    return qs


def validate(q, where):
    for k in ("q", "options", "answer", "explain", "ref", "topic"):
        if k not in q or q[k] in ("", None, []):
            fail(f"{where}: missing {k}")
    o = q["options"]
    if not (3 <= len(o) <= 4):
        fail(f"{where}: {len(o)} options")
    if len(set(x.strip() for x in o)) != len(o):
        fail(f"{where}: duplicate options")
    if not isinstance(q["answer"], int) or not (0 <= q["answer"] < len(o)):
        fail(f"{where}: bad answer index")
    bad = re.compile(r"(дээрх\s+бүгд|аль\s+нь\s+ч\s+биш|бүгд\s+зөв)", re.I)
    for x in o:
        if bad.search(x):
            fail(f"{where}: forbidden option {x!r}")


def main():
    signs = json.load(open(os.path.join(DATA, "signs.json"), encoding="utf-8"))
    sections = []
    total_text = 0
    loaded = {}
    for key, title in SECTIONS[:-1]:
        path = os.path.join(DATA, f"q_{key}.json")
        if not os.path.exists(path):
            if "--partial" in sys.argv:
                loaded[key] = []
                continue
            fail(f"missing {path}")
        qs = json.load(open(path, encoding="utf-8"))
        for i, q in enumerate(qs):
            validate(q, f"{key}#{i + 1}")
        loaded[key] = qs
        total_text += len(qs)
    loaded["H"] = make_sign_questions(signs, 130 if "--partial" in sys.argv else TARGET - total_text)
    for i, q in enumerate(loaded["H"]):
        validate(q, f"H#{i + 1}")

    topics = []
    questions = []
    for key, title in SECTIONS:
        sec_topics = []
        for i, q in enumerate(loaded[key]):
            t = q["topic"].strip()
            if (key, t) not in [(k, n) for k, n in topics]:
                topics.append((key, t))
            ti = topics.index((key, t))
            if ti not in sec_topics:
                sec_topics.append(ti)
            item = {
                "id": f"{key}-{i + 1:03d}",
                "t": ti,
                "q": q["q"].strip(),
                "o": [x.strip() for x in q["options"]],
                "a": q["answer"],
                "e": q["explain"].strip(),
                "r": str(q["ref"]).strip(),
            }
            if q.get("sign"):
                item["s"] = q["sign"]
            questions.append(item)
        sections.append({"k": key, "n": title, "t": sec_topics})

    # duplicate question text check (same text and same options = duplicate)
    seen = {}
    for q in questions:
        k = (q["q"], tuple(sorted(q["o"])), q.get("s"))
        if k in seen:
            fail(f"duplicate question {q['id']} = {seen[k]}")
        seen[k] = q["id"]

    # tickets: deal questions round-robin by topic so each ticket mixes topics
    n_tickets = -(-len(questions) // TICKET_SIZE)
    order = sorted(range(len(questions)), key=lambda i: (questions[i]["t"], i))
    tickets = [[] for _ in range(n_tickets)]
    for j, i in enumerate(order):
        tickets[j % n_tickets].append(questions[i]["id"])
    rng = random.Random(20)
    for t in tickets:
        rng.shuffle(t)

    sign_list = [{"id": s["id"], "n": s["name"], "f": s["file"]} for s in signs]

    # real exam cards: pictures stay on the source site, only page layout + answer keys are kept
    real = []
    cards_path = os.path.join(DATA, "cards.json")
    if os.path.exists(cards_path):
        cards = json.load(open(cards_path, encoding="utf-8"))["cards"]
        for c in cards:
            for i, key in enumerate(c["key"]):
                if not key:
                    continue  # answer missing on the source page
                pg = c["pages"][i // 10]
                x0, y0, x1, y1 = pg["cells"][i % 10]
                pad = 8
                box = [max(0, x0 - pad), max(0, y0 - pad), min(pg["w"], x1 + pad), min(pg["h"], y1 + pad)]
                real.append({"id": f"K{c['n']:02d}-{i + 1:02d}", "c": c["n"], "n": i + 1, "u": pg["u"],
                             "w": pg["w"], "h": pg["h"], "b": box, "a": key})
    out = {
        "built": "2026-12-21",
        "sources": [
            "Монгол Улсын Замын хөдөлгөөний дүрэм (ЗГ-ын 2018 оны 239-р тогтоол, 2026 оны 405-р тогтоол хүртэлх өөрчлөлттэй)",
            "MNS 4597:2014 Авто замын тэмдэг",
        ],
        "sections": sections,
        "topics": [n for k, n in topics],
        "groups": SIGN_GROUPS,
        "questions": questions,
        "tickets": tickets,
        "signs": sign_list,
        "real": real,
        "realSource": "https://bilguuntulga.com/durmiin-test/",
    }
    js = "window.QDATA = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(os.path.join(ROOT, "data.js"), "w", encoding="utf-8") as f:
        f.write(js)
    sys.stdout.reconfigure(encoding="utf-8")
    print(f"{len(questions)} questions, {n_tickets} tickets, {len(topics)} topics, {len(real)} real card questions, data.js {len(js.encode())//1024} KB")
    for s in sections:
        cnt = sum(1 for q in questions if q["id"][0] == s["k"])
        print(f"  {s['k']} {s['n']}: {cnt}")
    dist = [0, 0, 0, 0]
    for q in questions:
        dist[q["a"]] += 1
    print("  answer positions:", dist)


if __name__ == "__main__":
    main()
