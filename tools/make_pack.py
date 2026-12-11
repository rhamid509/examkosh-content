"""Builds the signed pack from every paper in papers/ (all that were ever added here, not only the newest).

    python tools/make_pack.py <version> <key.pem>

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
MIN_APP_VERSION = 1


def main(version, key):
    taxonomy = json.loads((ROOT / "taxonomy.json").read_text(encoding="utf-8"))
    topics = [
        {"id": tid, "subjectId": s["id"], "title": title, "sortOrder": i, "theme": "", "examTrend": "", "keyFacts": "", "rev": 1}
        for s in taxonomy["subjects"] for i, (tid, title) in enumerate(s["topics"])
    ]
    papers, questions = [], []
    for f in sorted((ROOT / "papers").rglob("*.json")):
        data = json.loads(f.read_text(encoding="utf-8"))
        p = data["paper"]
        rows = [q for q in data["questions"] if q.get("status") == "published"]
        if not rows:
            continue
        papers.append({
            "id": p["id"], "exam": p["exam"], "title": p["title"], "year": p["year"], "date": p.get("date"),
            "setName": p.get("set"), "questionCount": len(rows), "minutes": p.get("minutes") or 0,
            "marksPerQuestion": p.get("marks_per_question") or 1,
            "negativePerWrong": -1 if p.get("negative_per_wrong") is None else p["negative_per_wrong"],
        })
        for q in rows:
            o = q["options"]
            questions.append({
                "id": q["id"], "paperId": p["id"], "ord": q["order"], "subjectId": q["subject"], "topicId": q["topic"],
                "stem": q["stem"], "optionA": o[0], "optionB": o[1], "optionC": o[2], "optionD": o[3], "optionE": o[4] if len(o) > 4 else "",
                "answer": q["answer"], "explanation": q.get("explanation", ""), "related": "\n".join(q.get("related", [])),
                "sources": "", "tags": ",".join(q.get("tags", [])), "rev": q.get("rev", 1),
            })
    body = json.dumps({"version": version, "topics": topics, "papers": papers, "questions": questions}, ensure_ascii=False)
    DIST.mkdir(exist_ok=True)
    pack = DIST / f"pack-{version}.json.gz"
    pack.write_bytes(gzip.compress(body.encode("utf-8"), mtime=0))
    sig = subprocess.run(["openssl", "dgst", "-sha256", "-sign", key, str(pack)], check=True, capture_output=True).stdout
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
