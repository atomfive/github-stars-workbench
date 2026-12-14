#!/usr/bin/env python3
"""Helper for batch intro generation.

Usage:
  python scripts/batch_helper.py list              # list all 175 projects with index
  python scripts/batch_helper.py show <index>       # show ONE project's info for intro writing
  python scripts/batch_helper.py save <index> <file>  # save intro text from file into intros.json
  python scripts/batch_helper.py build              # build data/stars.json from meta + intros
  python scripts/batch_helper.py progress           # show how many intros done
"""
import json
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(BASE, "tmp")
META_FILE = os.path.join(TMP, "meta.json")
README_FILE = os.path.join(TMP, "readmes.json")
INTRO_FILE = os.path.join(TMP, "intros.json")
OUT_FILE = os.path.join(BASE, "data", "stars.json")


def load_json(path, default):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return

    cmd = sys.argv[1]
    meta = load_json(META_FILE, [])
    readmes = load_json(README_FILE, {})
    intros = load_json(INTRO_FILE, {})

    if cmd == "list":
        for i, p in enumerate(meta):
            done = "✓" if str(p["id"]) in intros else "·"
            print(f"{i:3d} [{done}] {p['full_name']}")

    elif cmd == "progress":
        done = sum(1 for p in meta if str(p["id"]) in intros)
        print(f"{done}/{len(meta)} intros done")

    elif cmd == "show":
        if len(sys.argv) < 3:
            print("Usage: show <index>")
            return
        idx = int(sys.argv[2])
        p = meta[idx]
        pid = str(p["id"])
        readme = readmes.get(pid, "")
        print("=" * 60)
        print(f"INDEX: {idx}")
        print(f"NAME: {p['full_name']}")
        print(f"DESCRIPTION: {p['description']}")
        print(f"TOPICS: {', '.join(p['topics'])}")
        print(f"LANGUAGE: {p['language']}  STARS: {p['stargazers_count']}")
        print(f"README ({len(readme)} chars):")
        print("-" * 60)
        print(readme if readme else "(no README)")
        print("=" * 60)

    elif cmd == "save":
        if len(sys.argv) < 4:
            print("Usage: save <index> <intro-file>")
            return
        idx = int(sys.argv[2])
        p = meta[idx]
        pid = str(p["id"])
        with open(sys.argv[3], encoding="utf-8") as f:
            intro = f.read().strip()
        intros[pid] = intro
        with open(INTRO_FILE, "w", encoding="utf-8") as f:
            json.dump(intros, f, ensure_ascii=False, indent=2)
        print(f"Saved intro for [{idx}] {p['full_name']}: {intro[:60]}...")

    elif cmd == "export":
        # Export compact info for a range: export <start> <count> [readme_chars]
        if len(sys.argv) < 4:
            print("Usage: export <start> <count> [readme_chars]")
            return
        start = int(sys.argv[2])
        count = int(sys.argv[3])
        rlen = int(sys.argv[4]) if len(sys.argv) > 4 else 2500
        for idx in range(start, min(start + count, len(meta))):
            p = meta[idx]
            pid = str(p["id"])
            readme = readmes.get(pid, "")
            print(f"### [{idx}] {p['full_name']}")
            print(f"DESC: {p['description']}")
            print(f"TOPICS: {', '.join(p['topics'])}")
            print(f"STARS: {p['stargazers_count']}  LANG: {p['language']}")
            print(f"README: {readme[:rlen] if readme else '(none)'}")
            print("### END")
            print()

    elif cmd == "import":
        # Import multiple intros from a JSON file keyed by index string
        if len(sys.argv) < 3:
            print("Usage: import <json-file>  (content: {\"index\": \"intro\", ...})")
            return
        with open(sys.argv[2], encoding="utf-8") as f:
            batch = json.load(f)
        n = 0
        for idx_str, intro in batch.items():
            idx = int(idx_str)
            if idx < 0 or idx >= len(meta):
                print(f"  skip invalid index {idx_str}")
                continue
            pid = str(meta[idx]["id"])
            intros[pid] = intro.strip()
            n += 1
        with open(INTRO_FILE, "w", encoding="utf-8") as f:
            json.dump(intros, f, ensure_ascii=False, indent=2)
        print(f"Imported {n} intros. Total: {sum(1 for p in meta if str(p['id']) in intros)}/{len(meta)}")

    elif cmd == "build":
        projects = []
        for p in meta:
            pid = str(p["id"])
            item = {
                "id": p["id"],
                "full_name": p["full_name"],
                "name": p["name"],
                "html_url": p["html_url"],
                "description": p["description"],
                "description_zh": intros.get(pid, ""),
                "topics": p["topics"],
                "stargazers_count": p["stargazers_count"],
                "language": p["language"],
                "starred_at": p["starred_at"],
                "readme_excerpt": readmes.get(pid, "")[:2000]
            }
            projects.append(item)
        projects.sort(key=lambda x: x["stargazers_count"], reverse=True)
        with open(OUT_FILE, "w", encoding="utf-8") as f:
            json.dump(projects, f, ensure_ascii=False, indent=2)
        print(f"Built {OUT_FILE} with {len(projects)} projects, "
              f"{sum(1 for p in projects if p['description_zh'])} intros")

    else:
        print("Unknown command:", cmd)
        print(__doc__)


if __name__ == "__main__":
    main()
