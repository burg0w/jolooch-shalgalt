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
# Learning path: the 24 categories of the general theory test (the order the exam
# programme uses), plus one unit for rule chapters the general test does not list.
UNITS = [
    ("Нэр томьёо ба тодорхойлолт", "Нэр томьёо", "Дүрмийн 1-р бүлэг: зам, оролцогч, үйлдлийн тодорхойлолт"),
    ("Механикжсан тээврийн хэрэгслийн ангилал", "Ангилал", "A, B, C, D, E, M ангилал"),
    ("Жолоочийн үүрэг", "Жолоочийн үүрэг", "Бичиг баримт, хамгаалах бүс, согтуурал, ослын дараах үүрэг"),
    ("Тусгай дуут болон гэрлэн дохио ажиллуулсан тээврийн хэрэгсэл", "Тусгай дохиотой машин", "Тусгай дохиотой машин, цувааг нэвтрүүлэх"),
    ("Замын тэмдэг", "Замын тэмдэг", "Тэмдгийн утга, үйлчлэх хүрээ, нэмэлт хавтан"),
    ("Замын тэмдэглэл", "Тэмдэглэл", "Шугам, сум, тэмдэглэлийг давах эсэх"),
    ("Замын хөдөлгөөн зохицуулах дохио", "Гэрлэн дохио", "Гэрлэн дохио, сум, зохицуулагчийн дохио"),
    ("Анхааруулах дохио ба таних тэмдэг", "Анхааруулах дохио", "Эргэх дохио, дуут дохио, аваарын гэрэл, таних тэмдэг"),
    ("Хөдөлгөөн эхлэх болон чиг өөрчлөх", "Чиг өөрчлөх", "Хөдлөх, эгнээ солих, эргэх, буцах, ухрах"),
    ("Тээврийн хэрэгсэл байрлан явах", "Байрлан явах", "Эгнээ, зай завсар, олон эгнээтэй зам"),
    ("Тээврийн хэрэгслийн хурд", "Хурд", "Хурдны хязгаар, хурд сонгох"),
    ("Гүйцэж түрүүлэх ба гүйцэх", "Гүйцэж түрүүлэх", "Гүйцэж түрүүлэх, гүйцэх, нарийн замд зөрөх"),
    ("Түр ба удаан зогсох", "Зогсох", "Хаана зогсож болох, болохгүй"),
    ("Уулзвар нэвтрэх", "Уулзвар", "Тэнцүү, тэнцүү бус уулзвар, тойрог"),
    ("Явган хүний гарц нэвтрэх", "Явган хүний гарц", "Гарц, нийтийн тээврийн зогсоол"),
    ("Төмөр замын гарам нэвтрэх", "Төмөр замын гарам", "Гарам нэвтрэх журам"),
    ("Гадна талын гэрэлтүүлэх хэрэгслийг хэрэглэх", "Гэрэл", "Ойрын, холын гэрэл, манангийн гэрэл"),
    ("Хорооллын доторх хөдөлгөөн", "Хороолол", "Орон сууцны хорооллын доторх журам"),
    ("Тууш замын хөдөлгөөн", "Тууш зам", "Тууш замд хориглох зүйлс"),
    ("Механикжсан тээврийн хэрэгслийг чирэх", "Чирэх", "Хатуу, уян холбоос, чирэхийг хориглох үе"),
    ("Хүн ба ачаа тээвэрлэх", "Хүн, ачаа тээвэрлэх", "Зорчигч, хүүхэд, ачаа тээвэрлэх"),
    ("Тээврийн хэрэгслийн эвдрэл, гэмтэл, техникийн зөрчил", "Эвдрэл, гэмтэл", "Ямар эвдрэлтэй үед жолоодохыг хориглох вэ"),
    ("Тээврийн хэрэгслийг аюулгүй жолоодох онол", "Аюулгүй жолоодлого", "Тоормослох зам, гулгалт, ядаргаа"),
    ("Эмнэлгийн анхны тусламж", "Анхны тусламж", "Осолд өртсөн хүнд үзүүлэх тусламж"),
    ("Бусад: явган зорчигч, зорчигч, дугуй, хөсөг", "Бусад", "Ерөнхий тестийн жагсаалтад ороогүй дүрмийн бүлгүүд"),
]
TOPIC_UNIT = {
    "Нийтлэг үндэслэл": 0, "Тээврийн хэрэгслийн ангилал": 1, "Жолоочийн үүрэг": 2,
    "Тусгай дохиотой тээврийн хэрэгсэл": 3, "Анхааруулах тэмдэг": 4, "Хориглох тэмдэг": 4,
    "Дарааллын тэмдэг": 4, "Заах тэмдэг": 4, "Мэдээлэх тэмдэг": 4, "Тэмдгийн бүлэг": 4,
    "Замын тэмдэг ба тэмдэглэл": 4, "Зохицуулах дохио": 6, "Анхааруулах дохио ба таних тэмдэг": 7,
    "Хөдөлгөөн эхлэх, чиг өөрчлөх": 8, "Байрлан явах": 9, "Хурд": 10, "Гүйцэж түрүүлэх": 11,
    "Түр ба удаан зогсох": 12, "Уулзвар нэвтрэх": 13, "Явган хүний гарц": 14, "Төмөр замын гарам": 15,
    "Гэрэлтүүлэх хэрэгсэл": 16, "Хорооллын доторх хөдөлгөөн": 17, "Тууш зам": 18, "Чирэх": 19,
    "Хүн тээвэрлэх": 20, "Ачаа тээвэрлэх": 20, "Явган зорчигчийн үүрэг": 24, "Зорчигчийн үүрэг": 24,
    "Жолоодлогын дадлага": 24, "Дугуй, мопед, скүүтер": 24, "Ердийн хөсөг, мал": 24,
    "Бусад иргэн, байгууллага": 24,
}
# questions about road markings inside the general "signs and markings" topic
QUESTION_UNIT = {"C-035": 5, "C-041": 5, "C-042": 5, "C-043": 5}
# answer keys the source page gets wrong or leaves out; set from the rules text
KEY_FIX = {
    "K04-03": 3,  # key says 4, only 3 options; warning signs stand 150-300 m ahead outside settlements
    "K40-20": 2,  # key says 3, only 2 options; iodine goes on the wound edges only
    "K34-04": 2,  # key missing; 4.4 cycle path is for bicycles and mopeds (rules 1.2.38)
}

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


# ---------- glossary ----------
# data/terms.json lists hard words with a plain explanation; terms/<id>.svg is each one's picture.
# A term matches at the start of a word and takes any ending ("шил арчуур" also finds "шил арчуурын").
LETTERS = "а-яөүёa-z"
DEFINES = re.compile(r"(?<![а-яөүё])(гэж\s+(юу|ямар|аль|хэн|нэрл|хэлэ|ойлго|тооц)|гэдэг\s+(нь|нэр|ойлгол|үг)|гэх\s+вэ|гэнэ\s+вэ|гэдэг\s+вэ)", re.I)


def utf16(s, i):
    """Index i of s counted the way JavaScript counts string positions."""
    return len(s[:i].encode("utf-16-le")) // 2


def load_terms(questions, real):
    with open(os.path.join(ROOT, "data", "terms.json"), encoding="utf-8") as f:
        doc = json.load(f)
    groups, terms, rxs, ids = doc["groups"], [], [], set()
    real_ids = {r["id"] for r in real}
    for t in doc["terms"]:
        tid = t["id"]
        if not re.fullmatch(r"[a-z0-9-]+", tid) or tid in ids:
            fail(f"term {tid!r}: the id must be unique and use a-z, 0-9 and -")
        ids.add(tid)
        if t["g"] not in groups:
            fail(f"term {tid}: unknown group {t['g']!r}")
        if not t.get("n") or not t.get("d"):
            fail(f"term {tid}: needs a name and an explanation")
        if not os.path.exists(os.path.join(ROOT, "terms", tid + ".svg")):
            fail(f"term {tid}: picture terms/{tid}.svg is missing")
        bad = sorted(set(t.get("cards", [])) - real_ids)
        if bad:
            fail(f"term {tid}: unknown card questions {bad}")
        try:
            rx = re.compile(f"(?<![{LETTERS}0-9])(?:{'|'.join(t['m'])})[{LETTERS}]*", re.I) if t["m"] else None
        except re.error as e:
            fail(f"term {tid}: bad match pattern ({e})")
        rxs.append(rx)
        terms.append({"id": tid, "n": t["n"], "g": t["g"], "d": t["d"]})

    def spans(text):
        """Non-overlapping term matches in text, longer ones first."""
        found = [(m.start(), m.end(), k) for k, rx in enumerate(rxs) if rx for m in rx.finditer(text)]
        found.sort(key=lambda x: (x[0] - x[1], x[0]))
        taken = []
        for a, b, k in found:
            if all(b <= x or a >= y for x, y, _ in taken):
                taken.append((a, b, k))
        return sorted(taken)

    def found(text):
        return sorted((m.start(), k) for k, rx in enumerate(rxs) if rx for m in rx.finditer(text))

    for q in questions:
        # Every term in the question gets a chip, even one inside a longer term ("ажлын тоормос" in
        # "ажлын тоормосны систем"); only the non-overlapping ones are underlined in the text.
        used = []
        stem = spans(q["q"])
        for a, k in found(q["q"]) + [x for o in q["o"] for x in found(o)]:
            if k not in used:
                used.append(k)
        if used:
            q["tm"] = used
            first = {}
            for a, b, k in stem:
                first.setdefault(k, (a, b))
            if first:
                q["tw"] = sorted([utf16(q["q"], a), utf16(q["q"], b), k] for k, (a, b) in first.items())
        if q["u"] == 0 or DEFINES.search(q["q"]):
            q["df"] = 1
    by_card = {}
    for k, t in enumerate(doc["terms"]):
        for c in t.get("cards", []):
            by_card.setdefault(c, []).append(k)
    for r in real:
        if r["id"] in by_card:
            r["tm"] = by_card[r["id"]]
        if r["u"] == 0:
            r["df"] = 1
    return groups, terms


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
            if t not in TOPIC_UNIT:
                fail(f"topic without a unit: {t}")
            item["u"] = QUESTION_UNIT.get(item["id"], TOPIC_UNIT[t])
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
        labels = json.load(open(os.path.join(DATA, "real_labels.json"), encoding="utf-8"))
        notes_path = os.path.join(DATA, "real_notes.json")
        # explanations written for single card questions: {id: {"e": text, "r": rules clauses}}
        notes = json.load(open(notes_path, encoding="utf-8")) if os.path.exists(notes_path) else {}
        cards = json.load(open(cards_path, encoding="utf-8"))["cards"]
        for c in cards:
            for i, key in enumerate(c["key"]):
                qid = f"K{c['n']:02d}-{i + 1:02d}"
                fixed = qid in KEY_FIX
                key = KEY_FIX.get(qid, key)
                if not key:
                    continue  # answer missing on the source page
                if qid not in labels:
                    fail(f"{qid}: no category label")
                unit, k = labels[qid]
                if not 1 <= unit <= len(UNITS):
                    fail(f"{qid}: category {unit} is not 1..{len(UNITS)}")
                if not 2 <= k <= 5:
                    fail(f"{qid}: {k} options, expected 2..5")
                if key > k:
                    fail(f"{qid}: answer {key} but only {k} options")
                pg = c["pages"][i // 10]
                x0, y0, x1, y1 = pg["cells"][i % 10]
                pad = 8
                box = [max(0, x0 - pad), max(0, y0 - pad), min(pg["w"], x1 + pad), min(pg["h"], y1 + pad)]
                item = {"id": qid, "c": c["n"], "n": i + 1, "img": pg["u"], "w": pg["w"], "h": pg["h"],
                        "b": box, "a": key, "k": k, "u": unit - 1}
                if fixed:
                    item["fx"] = 1
                if qid in notes:
                    note = notes[qid]
                    if not note.get("e") or not note.get("r"):
                        fail(f"{qid}: a note needs both e and r")
                    item["e"], item["r"] = note["e"], note["r"]
                real.append(item)
        unknown = set(notes) - {r["id"] for r in real}
        if unknown:
            fail(f"notes for unknown card questions: {sorted(unknown)}")
    term_groups, terms = load_terms(questions, real)
    out = {
        "built": "2026-12-24",
        "sources": [
            "Монгол Улсын Замын хөдөлгөөний дүрэм (ЗГ-ын 2018 оны 239-р тогтоол, 2026 оны 405-р тогтоол хүртэлх өөрчлөлттэй)",
            "MNS 4597:2014 Авто замын тэмдэг",
        ],
        "units": [{"n": n, "s": sh, "d": d} for n, sh, d in UNITS],
        "sections": sections,
        "topics": [n for k, n in topics],
        "groups": SIGN_GROUPS,
        "questions": questions,
        "tickets": tickets,
        "signs": sign_list,
        "real": real,
        "terms": terms,
        "termGroups": term_groups,
        "realSource": "https://bilguuntulga.com/durmiin-test/",
    }
    js = "window.QDATA = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(os.path.join(ROOT, "data.js"), "w", encoding="utf-8") as f:
        f.write(js)
    sys.stdout.reconfigure(encoding="utf-8")
    linked = sum(1 for q in questions + real if q.get("tm"))
    print(f"{len(terms)} glossary terms, used by {linked} questions")
    print(f"{len(questions)} questions, {n_tickets} tickets, {len(topics)} topics, {len(real)} real card questions, data.js {len(js.encode())//1024} KB")
    for s in sections:
        cnt = sum(1 for q in questions if q["id"][0] == s["k"])
        print(f"  {s['k']} {s['n']}: {cnt}")
    per = [[0, 0] for _ in UNITS]
    for q in questions:
        per[q["u"]][0] += 1
    for r in real:
        per[r["u"]][1] += 1
    for i, (n, sh, d) in enumerate(UNITS):
        print(f"  unit {i + 1:2d} {sh}: {per[i][0]} + {per[i][1]} = {sum(per[i])}")
    dist = [0, 0, 0, 0]
    for q in questions:
        dist[q["a"]] += 1
    print("  answer positions:", dist)


if __name__ == "__main__":
    main()
