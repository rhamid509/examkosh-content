"""Builds the signed pack from every paper in papers/ (all that were ever added here, not only the newest).

    python tools/make_pack.py <version> <key.pem>

config.json (notice, ads, syllabus, report address, papers taken down) and notes.json (chapter notes) come from the
admin panel. Either one present puts a "config" block into the pack; the chapter notes then are exactly what notes.json says.

The app downloads only the latest pack, so each pack carries every added paper: a phone that missed an earlier pack still
gets everything. Rows replace rows with the same id on the phone; the app's own bank stays as it is.
Writes dist/pack-<version>.json.gz and dist/manifest.json, the same format as the app's tools/build_pack.py.
"""
import base64
import gzip
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
REPO = os.environ.get("GITHUB_REPOSITORY", "rhamid509/examkosh-content")  # set by GitHub Actions
MIN_APP_VERSION = 2  # the Play release that first reads bank papers and the fifth option is versionCode 2


def read_json(name):
    f = ROOT / name
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None


def one_line(text):
    return " ".join(str(text).split())


def main(version, key):
    config, notes = read_json("config.json"), read_json("notes.json")
    removed = set((config or {}).get("removedPapers", []))
    notes = notes or {}
    taxonomy = json.loads((ROOT / "taxonomy.json").read_text(encoding="utf-8"))
    topics = []
    for s in taxonomy["subjects"]:
        for i, (tid, title) in enumerate(s["topics"]):
            note = notes.get(tid, {})
            facts = [(one_line(f.get("label", "")), one_line(f.get("value", ""))) for f in note.get("keyFacts", [])]
            topics.append({
                "id": tid, "subjectId": s["id"], "title": title, "sortOrder": i, "theme": note.get("theme", "").strip(),
                "examTrend": note.get("examTrend", "").strip(), "keyFacts": "\n".join(f"{k}\t{v}" for k, v in facts if k and v), "rev": 1,
            })
    papers, questions, emptied = [], [], set()
    for f in sorted((ROOT / "papers").rglob("*.json")):
        data = json.loads(f.read_text(encoding="utf-8"))
        p = data["paper"]
        rows = [q for q in data["questions"] if q.get("status") == "published"]
        if not rows:
            emptied.add(p["id"])
        if not rows or p["id"] in removed:
            continue
        papers.append({
            "id": p["id"], "exam": p["exam"], "title": p["title"], "year": p["year"], "date": p.get("date"),
            "setName": p.get("set"), "questionCount": len(rows), "minutes": round((p.get("minutes") or 0) * len(rows) / (p.get("question_count") or len(rows))),
            "marksPerQuestion": p.get("marks_per_question") or 1,
            "negativePerWrong": -1 if p.get("negative_per_wrong") is None else p["negative_per_wrong"],
        })
        for q in rows:
            o = q["options"]
            questions.append({
                "id": q["id"], "paperId": p["id"], "ord": q["order"], "subjectId": q["subject"], "topicId": q["topic"],
                "stem": q["stem"], "optionA": o[0], "optionB": o[1], "optionC": o[2], "optionD": o[3], "optionE": o[4] if len(o) > 4 else "",
                "answer": q["answer"], "explanation": q.get("explanation", ""), "related": "\n".join(q.get("related", [])),
                "sources": "\n".join(s["title"] for s in q.get("sources", [])), "tags": ",".join(q.get("tags", [])), "rev": q.get("rev", 1),
            })
    content = {"version": version, "topics": topics, "papers": papers, "questions": questions}
    if config is not None or emptied or (ROOT / "notes.json").exists():
        content["config"] = {**(config or {}), "removedPapers": sorted(removed | emptied)}
    body = json.dumps(content, ensure_ascii=False)
    DIST.mkdir(exist_ok=True)
    pack = DIST / f"pack-{version}.json.gz"
    pack.write_bytes(gzip.compress(body.encode("utf-8"), mtime=0))
    sig = subprocess.run(["openssl", "dgst", "-sha256", "-sign", key, str(pack)], check=True, capture_output=True).stdout
    # Phones refuse a pack the app's key does not verify; catch a wrong signing key here, before anything is published.
    sig_file = DIST / f"pack-{version}.sig"
    sig_file.write_bytes(sig)
    check = subprocess.run(["openssl", "dgst", "-sha256", "-verify", str(ROOT / "tools" / "app_public_key.pem"),
                            "-signature", str(sig_file), str(pack)], capture_output=True, text=True)
    sig_file.unlink()
    if check.returncode != 0:
        sys.exit("the signing key does not match the app's public key (tools/app_public_key.pem); nothing published")
    manifest = {
        "version": version, "min_app_version": MIN_APP_VERSION,
        "url": f"https://github.com/{REPO}/releases/download/pack-{version}/pack-{version}.json.gz",
        "sha256": hashlib.sha256(pack.read_bytes()).hexdigest(),
        "signature": base64.b64encode(sig).decode(),
    }
    (DIST / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    print(f"pack-{version}: {len(papers)} papers, {len(questions)} questions")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(int(sys.argv[1]), sys.argv[2])
