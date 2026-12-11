"""Turns an uploaded question-paper spreadsheet into a paper file, in the same format as the app's own bank.

    python tools/sheet_import.py inbox/x.xlsx        # check one file, print the result
    python tools/sheet_import.py --run               # what the GitHub workflow does: every new file in inbox/

The spreadsheet has two sheets made from template/examkosh-question-template.xlsx:
  "প্রশ্নপত্র": exam, title, year and the paper's rules, one per row (label in A, value in B);
  "প্রশ্ন": one question per row.
Messages are in Bangla, for whoever uploaded the file. Sets are not stored: the app makes a set of every 10 questions.
"""
import datetime
import hashlib
import json
import os
import re
import shutil
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
PAPERS = ROOT / "papers"
INBOX = ROOT / "inbox"

EXAMS = {"বিসিএস": "bcs", "bcs": "bcs", "প্রাথমিক": "primary", "primary": "primary",
         "ntrca": "ntrca", "শিক্ষক নিবন্ধন": "ntrca", "ব্যাংক": "bank", "bank": "bank"}
EXAM_NAMES = {"bcs": "বিসিএস", "primary": "প্রাথমিক", "ntrca": "NTRCA", "bank": "ব্যাংক"}
LETTERS = {"ক": 0, "খ": 1, "গ": 2, "ঘ": 3, "ঙ": 4, "a": 0, "b": 1, "c": 2, "d": 3, "e": 4,
           "1": 0, "2": 1, "3": 2, "4": 3, "5": 4}
BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
OPTION_COLUMNS = ["ক", "খ", "গ", "ঘ", "ঙ"]


def taxonomy():
    data = json.loads((ROOT / "taxonomy.json").read_text(encoding="utf-8"))
    by_label, by_id = {}, {}
    for s in data["subjects"]:
        for tid, title in s["topics"]:
            by_label[f"{s['title']} › {title}"] = (s["id"], tid)
            by_id[tid] = (s["id"], tid)
    return by_label, by_id


def text(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def number(v):
    """A number from a cell, Bangla digits allowed; None when empty or not a number."""
    t = text(v).translate(BN_DIGITS).replace(",", "")
    if not t:
        return None
    try:
        f = float(t)
    except ValueError:
        return None
    return int(f) if f.is_integer() else f


def bn(n):
    return str(n).translate(str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯"))


def read(path):
    """Returns (paper dict or None, errors, notes). Every message names the row it is about."""
    errors, notes = [], []
    try:
        wb = openpyxl.load_workbook(path, data_only=True)
    except Exception:  # noqa: BLE001
        return None, ["ফাইলটা খোলা যায়নি। টেমপ্লেট থেকে বানানো .xlsx ফাইল আপলোড করুন।"], []
    if "প্রশ্নপত্র" not in wb.sheetnames or "প্রশ্ন" not in wb.sheetnames:
        return None, ["ফাইলে \"প্রশ্নপত্র\" আর \"প্রশ্ন\" নামের দুটো শিট থাকতে হবে। টেমপ্লেট থেকেই শুরু করুন, শিটের নাম বদলাবেন না।"], []

    # The paper: label in column A, value in column B.
    meta = {}
    for row in wb["প্রশ্নপত্র"].iter_rows(min_row=1, max_col=2, values_only=True):
        label = text(row[0]).rstrip(" *")
        if label:
            meta[label] = row[1]

    def field(*names):
        for n in names:
            for k, v in meta.items():
                if k.startswith(n):
                    return v
        return None

    exam = EXAMS.get(text(field("পরীক্ষা")).lower()) or EXAMS.get(text(field("পরীক্ষা")))
    title = text(field("প্রশ্নপত্রের নাম"))
    year = number(field("সাল"))
    if not exam:
        errors.append("প্রশ্নপত্র শিট: \"পরীক্ষা\" ঘরে তালিকা থেকে বিসিএস, প্রাথমিক, NTRCA বা ব্যাংক বাছুন।")
    if not title:
        errors.append("প্রশ্নপত্র শিট: \"প্রশ্নপত্রের নাম\" ফাঁকা। যেমন: ৫১তম বিসিএস প্রিলিমিনারি")
    if not isinstance(year, int) or not 1972 <= year <= datetime.date.today().year + 1:
        errors.append("প্রশ্নপত্র শিট: \"সাল\" ঠিক নেই। চার অঙ্কে লিখুন, যেমন ২০২৬।")
    date_value = field("পরীক্ষার তারিখ")
    date = None
    if isinstance(date_value, (datetime.date, datetime.datetime)):
        date = date_value.strftime("%Y-%m-%d")
    elif text(date_value):
        t = text(date_value).translate(BN_DIGITS)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", t):
            date = t
        else:
            errors.append("প্রশ্নপত্র শিট: \"পরীক্ষার তারিখ\" বছর-মাস-দিন আকারে লিখুন, যেমন ২০২৬-০১-৩০, অথবা ফাঁকা রাখুন।")
    minutes = number(field("সময়"))
    marks = number(field("প্রতি প্রশ্নে নম্বর"))
    negative_raw = field("প্রতি ভুলে কাটা")
    negative = number(negative_raw)
    if text(negative_raw) and negative is None:
        errors.append("প্রশ্নপত্র শিট: \"প্রতি ভুলে কাটা নম্বর\" শুধু সংখ্যা (যেমন ০.৫০), কাটা না হলে ০, না জানলে ফাঁকা।")
    set_name = text(field("সেটের নাম")) or None
    if exam == "bank":
        # The app files bank papers under these three groups; any other value would hide the paper.
        groups = {"সরকারি": "gov", "gov": "gov", "বেসরকারি": "private", "private": "private",
                  "IT ও সহায়ক": "support", "আইটি ও সহায়ক": "support", "support": "support", "IT": "support"}
        set_name = groups.get((set_name or "").strip())
        if set_name is None:
            errors.append("প্রশ্নপত্র শিট: ব্যাংকের প্রশ্নপত্রে \"সেটের নাম\" ঘরে সরকারি, বেসরকারি অথবা IT ও সহায়ক লিখুন।")

    # The questions.
    by_label, by_id = taxonomy()
    sheet = wb["প্রশ্ন"]
    header = [text(c) for c in next(sheet.iter_rows(min_row=1, max_row=1, values_only=True))]

    def col(name):
        for i, h in enumerate(header):
            if h.rstrip(" *").startswith(name):
                return i
        return None

    cols = {
        "order": col("ক্রম"), "topic": col("বিষয়"), "stem": col("প্রশ্ন"),
        "answer": col("সঠিক উত্তর"), "explanation": col("ব্যাখ্যা"), "related": col("আরও জানুন"), "cancelled": col("বাতিল"),
    }
    option_cols = [next((i for i, h in enumerate(header) if h.rstrip(" *") == o), None) for o in OPTION_COLUMNS]
    missing = [n for n, i in (("বিষয় › অধ্যায়", cols["topic"]), ("প্রশ্ন", cols["stem"]), ("সঠিক উত্তর", cols["answer"]), ("ব্যাখ্যা", cols["explanation"])) if i is None]
    if missing or any(i is None for i in option_cols[:4]):
        errors.append("প্রশ্ন শিটের প্রথম সারির শিরোনাম বদলে গেছে। টেমপ্লেটের শিরোনামগুলোই রাখুন।")
        return None, errors, notes

    questions, orders, stems = [], set(), {}
    for r, row in enumerate(sheet.iter_rows(min_row=2, values_only=True), start=2):
        def get(i):
            return text(row[i]) if i is not None and i < len(row) else ""
        stem = get(cols["stem"])
        options = [get(i) for i in option_cols if i is not None]
        if not stem and not any(options):
            continue  # an empty row
        if stem == "‘সন্ধি’ শব্দের অর্থ কী?" and options[:4] == ["মিলন", "বিচ্ছেদ", "পরিবর্তন", "লোপ"]:
            notes.append("২ নম্বর সারির উদাহরণ প্রশ্নটা মোছা হয়নি, তাই সেটা বাদ দেওয়া হয়েছে।")
            continue  # the template's example row, left in by mistake
        where = f"সারি {bn(r)}"
        order = number(get(cols["order"])) if cols["order"] is not None and get(cols["order"]) else len(questions) + 1
        if not isinstance(order, int) or order < 1:
            errors.append(f"{where}: \"ক্রম\" ধনাত্মক পূর্ণ সংখ্যা হতে হবে।")
            continue
        if order in orders:
            errors.append(f"{where}: ক্রম {bn(order)} আগেও একবার আছে।")
        orders.add(order)
        label = get(cols["topic"])
        found = by_label.get(label) or by_id.get(label)
        if not found:
            errors.append(f"{where}: \"বিষয় › অধ্যায়\" তালিকা থেকে বাছুন (এখন আছে: \"{label or 'ফাঁকা'}\")।")
        if not stem:
            errors.append(f"{where}: প্রশ্ন ফাঁকা।")
        while options and not options[-1]:
            options.pop()
        if len(options) < 4 or not all(options):
            errors.append(f"{where}: ক, খ, গ, ঘ চারটা অপশনই লিখতে হবে।")
        elif len(set(options)) != len(options):
            notes.append(f"{where}: দুটো অপশনের লেখা একই।")
        answer = LETTERS.get(get(cols["answer"]).lower().translate(BN_DIGITS))
        if answer is None:
            errors.append(f"{where}: \"সঠিক উত্তর\" তালিকা থেকে বাছুন (ক/খ/গ/ঘ)।")
        elif answer >= len(options):
            errors.append(f"{where}: সঠিক উত্তর {get(cols['answer'])}, কিন্তু সেই অপশনটা ফাঁকা।")
        explanation = get(cols["explanation"])
        if not explanation:
            errors.append(f"{where}: ব্যাখ্যা ফাঁকা। ছোট করে হলেও লিখুন কেন এটাই সঠিক।")
        related = [x.strip() for x in re.split(r"[\n|]", get(cols["related"])) if x.strip()]
        cancelled = get(cols["cancelled"]) in ("হ্যাঁ", "হা", "yes", "Yes", "YES")
        if stem in stems:
            notes.append(f"{where}: একই প্রশ্ন সারি {bn(stems[stem])}-এও আছে।")
        stems.setdefault(stem, r)
        questions.append({
            "order": order, "subject": found[0] if found else None, "topic": found[1] if found else None,
            "stem": stem, "options": options, "answer": answer, "explanation": explanation, "related": related,
            "tags": ["cancelled"] if cancelled else [],
        })
    if not questions:
        errors.append("প্রশ্ন শিটে কোনো প্রশ্ন পাওয়া যায়নি।")
    if errors:
        return None, errors, notes

    # Same title and year give the same id, so a corrected file replaces the paper instead of adding a second one.
    key = f"{exam}|{year}|{title}|{set_name or ''}"
    pid = f"{exam}-{year}-s{hashlib.sha1(key.encode('utf-8')).hexdigest()[:6]}"
    questions.sort(key=lambda q: q["order"])
    paper = {
        "paper": {
            "id": pid, "exam": exam, "title": title, "year": year, "date": date, "set": set_name,
            "question_count": len(questions), "minutes": minutes or 0, "marks_per_question": marks or 1,
            "negative_per_wrong": negative, "origin": "sheet",
        },
        "questions": [
            dict(q, id=f"{pid}-q{q['order']:03d}", status="published", sources=[], answer_sources=[], rev=1)
            for q in questions
        ],
    }
    return paper, [], notes


def run():
    """Imports every spreadsheet in inbox/; writes report.md and the step outputs for the workflow."""
    lines, published, failed = [], [], False
    for f in sorted(INBOX.glob("*.xlsx")):
        paper, errors, notes = read(f)
        if errors:
            failed = True
            lines.append(f"## ❌ {f.name}: প্রকাশ হয়নি\n")
            lines += [f"- {e}" for e in errors[:80]]
            if len(errors) > 80:
                lines.append(f"- আরও {bn(len(errors) - 80)}টা ভুল")
            lines.append("\nভুলগুলো ঠিক করে ফাইলটা আবার `inbox` ফোল্ডারে আপলোড করুন।\n")
            dest = INBOX / "failed"
        else:
            p = paper["paper"]
            out = PAPERS / p["exam"] / f"{p['id']}.json"
            out.parent.mkdir(parents=True, exist_ok=True)
            replaced = out.exists()
            out.write_text(json.dumps(paper, ensure_ascii=False, indent=1), encoding="utf-8")
            published.append(p["title"])
            cancelled = sum("cancelled" in q["tags"] for q in paper["questions"])
            lines.append(f"## ✅ {f.name}\n")
            lines.append(f"- {EXAM_NAMES[p['exam']]} · {p['title']} ({bn(p['year'])}): {bn(len(paper['questions']))}টি প্রশ্ন"
                         + (f", এর মধ্যে {bn(cancelled)}টি বাতিল" if cancelled else "")
                         + (" — আগের প্রশ্নপত্রটা এই ফাইল দিয়ে বদলানো হলো" if replaced else ""))
            lines += [f"- খেয়াল করুন: {n}" for n in notes[:30]]
            lines.append("")
            dest = INBOX / "done"
        dest.mkdir(exist_ok=True)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        shutil.move(str(f), str(dest / f"{stamp}-{f.name}"))
    Path(ROOT / "report.md").write_text("\n".join(lines) or "নতুন কোনো ফাইল পাওয়া যায়নি।", encoding="utf-8")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as h:
            h.write(f"published={'true' if published else 'false'}\nfailed={'true' if failed else 'false'}\n")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--run"]:
        sys.exit(run())
    for a in sys.argv[1:]:
        paper, errors, notes = read(Path(a))
        print(a, "OK" if paper else "FAIL")
        for e in errors:
            print("  ভুল:", e)
        for n in notes:
            print("  খেয়াল:", n)
        if paper:
            print(json.dumps(paper["paper"], ensure_ascii=False), len(paper["questions"]), "questions")
