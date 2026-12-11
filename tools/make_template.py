"""Makes template/examkosh-question-template.xlsx: the spreadsheet a new question paper is typed into.

    python tools/make_template.py

Dropdowns (exam, chapter, right answer) come from hidden lists, so the chapter names always match taxonomy.json.
Works in Excel, Google Sheets (upload the file, then File > Download > .xlsx) and WPS on a phone.
"""
import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
BOLD = Font(bold=True)
HEAD = PatternFill("solid", fgColor="E8E8E4")
WRAP = Alignment(wrap_text=True, vertical="top")


def main():
    taxonomy = json.loads((ROOT / "taxonomy.json").read_text(encoding="utf-8"))
    chapters = [f"{s['title']} › {title}" for s in taxonomy["subjects"] for _, title in s["topics"]]
    wb = Workbook()

    # 1. The paper.
    meta = wb.active
    meta.title = "প্রশ্নপত্র"
    rows = [
        ("পরীক্ষা *", "বিসিএস", "তালিকা থেকে বাছুন"),
        ("প্রশ্নপত্রের নাম *", "৫১তম বিসিএস প্রিলিমিনারি", "অ্যাপে যে নাম দেখাবে"),
        ("সাল *", 2026, "চার অঙ্কে"),
        ("পরীক্ষার তারিখ", "", "বছর-মাস-দিন, যেমন ২০২৬-০১-৩০ (না জানলে ফাঁকা)"),
        ("সময় (মিনিট)", 120, "পুরো প্রশ্নপত্রের সময় (না জানলে ফাঁকা)"),
        ("প্রতি প্রশ্নে নম্বর", 1, "সাধারণত ১"),
        ("প্রতি ভুলে কাটা নম্বর", 0.5, "যেমন ০.৫০; কাটা না হলে ০; না জানলে ফাঁকা"),
        ("সেটের নাম", "", "প্রাথমিক: সেটের নাম, যেমন পদ্মা। ব্যাংক: সরকারি / বেসরকারি / IT ও সহায়ক (অবশ্যই)। অন্যগুলোতে ফাঁকা"),
    ]
    for r, (label, value, hint) in enumerate(rows, start=1):
        meta.cell(r, 1, label).font = BOLD
        meta.cell(r, 2, value)
        meta.cell(r, 3, hint).font = Font(color="777777")
    meta.column_dimensions["A"].width = 24
    meta.column_dimensions["B"].width = 36
    meta.column_dimensions["C"].width = 52
    exam_list = DataValidation(type="list", formula1='"বিসিএস,প্রাথমিক,NTRCA,ব্যাংক"', allow_blank=False)
    meta.add_data_validation(exam_list)
    exam_list.add("B1")

    # 2. The questions: one per row.
    q = wb.create_sheet("প্রশ্ন")
    headers = ["ক্রম", "বিষয় › অধ্যায় *", "প্রশ্ন *", "ক *", "খ *", "গ *", "ঘ *", "ঙ", "সঠিক উত্তর *", "ব্যাখ্যা *", "আরও জানুন", "বাতিল"]
    widths = [7, 40, 50, 22, 22, 22, 22, 14, 12, 50, 50, 9]
    for c, (h, w) in enumerate(zip(headers, widths), start=1):
        cell = q.cell(1, c, h)
        cell.font = BOLD
        cell.fill = HEAD
        q.column_dimensions[cell.column_letter].width = w
    q.freeze_panes = "C2"
    example = [1, chapters[1], "‘সন্ধি’ শব্দের অর্থ কী?", "মিলন", "বিচ্ছেদ", "পরিবর্তন", "লোপ", "", "ক",
               "পাশাপাশি দুটি ধ্বনির মিলনকে সন্ধি বলে।", "সন্ধি তিন প্রকার: স্বরসন্ধি, ব্যঞ্জনসন্ধি, বিসর্গসন্ধি | সন্ধির উদ্দেশ্য উচ্চারণ সহজ করা", ""]
    for c, v in enumerate(example, start=1):
        q.cell(2, c, v).alignment = WRAP

    # Hidden lists for the dropdowns.
    lists = wb.create_sheet("তালিকা")
    for i, ch in enumerate(chapters, start=1):
        lists.cell(i, 1, ch)
    for i, a in enumerate(["ক", "খ", "গ", "ঘ", "ঙ"], start=1):
        lists.cell(i, 2, a)
    lists.cell(1, 3, "হ্যাঁ")
    lists.sheet_state = "hidden"
    last = 1000
    for formula, col in ((f"=তালিকা!$A$1:$A${len(chapters)}", "B"), ("=তালিকা!$B$1:$B$5", "I"), ("=তালিকা!$C$1:$C$1", "L")):
        dv = DataValidation(type="list", formula1=formula, allow_blank=True)
        dv.error = "তালিকা থেকে বাছুন"
        dv.showErrorMessage = True
        q.add_data_validation(dv)
        dv.add(f"{col}2:{col}{last}")

    # 3. How to fill it, in the file itself.
    help_sheet = wb.create_sheet("নিয়ম")
    notes = [
        "কীভাবে পূরণ করবেন",
        "১. \"প্রশ্নপত্র\" শিটে পরীক্ষা, প্রশ্নপত্রের নাম আর সাল দিন। * চিহ্ন দেওয়া ঘর বাধ্যতামূলক।",
        "২. \"প্রশ্ন\" শিটে প্রতি সারিতে একটা প্রশ্ন। ২ নম্বর সারির উদাহরণটা মুছে নিজের প্রশ্ন বসান।",
        "৩. \"বিষয় › অধ্যায়\" আর \"সঠিক উত্তর\" ঘরে তালিকা থেকে বাছুন, নিজে টাইপ করবেন না।",
        "৪. \"আরও জানুন\"-এ ৩–৫টা ছোট তথ্য, একটার পর একটা | চিহ্ন দিয়ে আলাদা করুন।",
        "৫. সেট লাগবে না: অ্যাপ নিজে প্রতি ১০টা প্রশ্নে একটা সেট বানায়।",
        "৬. ক্রম ফাঁকা রাখলে সারির ক্রমই প্রশ্নের নম্বর হবে।",
        "৭. কোনো প্রশ্ন বাতিল হলে \"বাতিল\" ঘরে হ্যাঁ দিন; সেটা দেখাবে কিন্তু নম্বরে গুনবে না।",
        "৮. ভুল ঠিক করতে একই নাম ও সাল রেখে ফাইলটা আবার আপলোড করুন; আগেরটা বদলে যাবে।",
        "৯. শিট বা প্রথম সারির শিরোনামের নাম বদলাবেন না।",
    ]
    for r, n in enumerate(notes, start=1):
        help_sheet.cell(r, 1, n).font = BOLD if r == 1 else Font()
    help_sheet.column_dimensions["A"].width = 100

    out = ROOT / "template" / "examkosh-question-template.xlsx"
    out.parent.mkdir(exist_ok=True)
    wb.save(out)
    print(out, len(chapters), "chapters")


if __name__ == "__main__":
    main()
