#!/usr/bin/env python3
"""Fetch all starred repositories metadata via gh CLI, and README raw content.
Writes tmp/meta.json (list) and tmp/readmes.json (id -> cleaned text).
"""
import json
import os
import subprocess
import sys
import time

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(BASE, "tmp")
GH = r"C:\Program Files\GitHub CLI\gh.exe"
USER = "atomfive"
PER_PAGE = 100


def gh_api(path):
    """Call gh api, return parsed JSON."""
    result = subprocess.run(
        [GH, "api", path],
        capture_output=True, text=True, encoding="utf-8", timeout=60
    )
    if result.returncode != 0:
        raise RuntimeError(f"gh api {path} failed: {result.stderr[:300]}")
    return json.loads(result.stdout)


def fetch_all_stars():
    stars = []
    page = 1
    while True:
        data = gh_api(f"users/{USER}/starred?per_page={PER_PAGE}&page={page}")
        if not data:
            break
        stars.extend(data)
        print(f"page {page}: got {len(data)}, total {len(stars)}", flush=True)
        if len(data) < PER_PAGE:
            break
        page += 1
        time.sleep(0.3)
    return stars


def clean(star):
    """Keep the fields we need."""
    return {
        "id": star["id"],
        "full_name": star["full_name"],
        "name": star["name"],
        "html_url": star["html_url"],
        "description": star.get("description") or "",
        "topics": star.get("topics") or [],
        "stargazers_count": star.get("stargazers_count", 0),
        "language": star.get("language") or "",
        "starred_at": star.get("starred_at") or "",
        "updated_at": star.get("updated_at") or "",
        "default_branch": star.get("default_branch") or "main",
    }


def fetch_readme(full_name, default_branch):
    """Fetch README.md raw content via gh api, return cleaned text (up to 8000 chars)."""
    try:
        # No ref param: GitHub returns README from the default branch
        result = subprocess.run(
            [GH, "api", f"repos/{full_name}/readme",
             "-H", "Accept: application/vnd.github.raw+json"],
            capture_output=True, text=True, encoding="utf-8", timeout=45
        )
    except subprocess.TimeoutExpired:
        return ""
    if result.returncode == 0 and result.stdout.strip():
        text = result.stdout
        # Light cleanup: remove image markdown, html tags, badges
        import re
        text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
        text = re.sub(r"<img[^>]*>", "", text, flags=re.IGNORECASE)
        text = re.sub(r"<[^>]+>", "", text)
        text = re.sub(r"\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)", "", text)
        text = re.sub(r"\n{3,}", "\n\n", text)
        return text[:8000]
    return ""


def main():
    print("Fetching starred metadata...", flush=True)
    stars = fetch_all_stars()
    print(f"Total stars: {len(stars)}", flush=True)
    meta = [clean(s) for s in stars]
    with open(os.path.join(TMP, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    print("Fetching READMEs...", flush=True)
    readmes = {}
    for i, m in enumerate(meta, 1):
        text = fetch_readme(m["full_name"], m["default_branch"])
        readmes[str(m["id"])] = text
        print(f"  [{i}/{len(meta)}] {m['full_name']} readme {len(text)} chars", flush=True)
        time.sleep(0.15)
    with open(os.path.join(TMP, "readmes.json"), "w", encoding="utf-8") as f:
        json.dump(readmes, f, ensure_ascii=False, indent=2)
    print("Done. Files: tmp/meta.json, tmp/readmes.json", flush=True)


if __name__ == "__main__":
    main()
