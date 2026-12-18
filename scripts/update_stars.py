#!/usr/bin/env python3
"""GitHub Actions daily updater.

1. Fetch all starred repos metadata + README via GitHub REST API.
2. Compare with existing data/stars.json by numeric id.
3. For new or changed repos, call DeepSeek API to generate Chinese intro.
4. Write back data/stars.json.

Environment:
  GITHUB_TOKEN   - provided by Actions
  DEEPSEEK_API_KEY - repository secret
"""
import json
import os
import re
import time
import urllib.request
import urllib.error

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_FILE = os.path.join(BASE, "data", "stars.json")
USER = "atomfive"
PER_PAGE = 100
MODEL = "deepseek-flash"
DEEPSEEK_URL = "https://api.deepseek.com/chat/completions"
MAX_README = 8000


def api_get(path, token):
    req = urllib.request.Request(
        f"https://api.github.com/{path}",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "github-stars-workbench"
        }
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_readme(full_name, default_branch, token):
    for ref in [default_branch, "main", "master"]:
        try:
            req = urllib.request.Request(
                f"https://api.github.com/repos/{full_name}/readme?ref={ref}",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github.raw+json",
                    "User-Agent": "github-stars-workbench"
                }
            )
            with urllib.request.urlopen(req, timeout=45) as resp:
                text = resp.read().decode("utf-8", errors="ignore")
            text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
            text = re.sub(r"\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)", "", text)
            text = re.sub(r"<img[^>]*>", "", text, flags=re.IGNORECASE)
            text = re.sub(r"<[^>]+>", "", text)
            text = re.sub(r"\n{3,}", "\n\n", text)
            return text[:MAX_README]
        except Exception:
            continue
    return ""


def fetch_stars(token):
    stars = []
    page = 1
    while True:
        data = api_get(f"users/{USER}/starred?per_page={PER_PAGE}&page={page}", token)
        if not data:
            break
        stars.extend(data)
        if len(data) < PER_PAGE:
            break
        page += 1
        time.sleep(0.2)
    return stars


def clean_star(star, readme):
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
        "readme_excerpt": readme
    }


def generate_intro(project, api_key):
    """Call DeepSeek to generate a concise Chinese introduction."""
    desc = project.get("description") or "（无描述）"
    topics = ", ".join(project.get("topics") or [])
    readme = project.get("readme_excerpt") or ""

    prompt = f"""请为以下 GitHub 项目写一段简短的中文介绍，说明它是做什么的、有什么特色。

项目名称：{project['full_name']}
仓库描述：{desc}
标签（topics）：{topics}
README 摘录：
{readme}

要求：
- 2-3 句话，不超过 120 字
- 第一句说明项目是做什么的
- 后面说明主要特色或亮点
- 只输出介绍正文，不要加标题、引号或解释
- 如果信息不足，根据已有信息如实概括，不要编造"""

    body = json.dumps({
        "model": MODEL,
        "messages": [
            {"role": "system", "content": "你是技术项目介绍助手，擅长用简洁中文概括开源项目。"},
            {"role": "user", "content": prompt}
        ],
        "temperature": 0.3,
        # deepseek-flash 的推理 token 也计入 completion_tokens，额度太小会导致正文为空
        "max_tokens": 1000
    }).encode("utf-8")

    req = urllib.request.Request(
        DEEPSEEK_URL,
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        }
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        result = json.loads(resp.read().decode("utf-8"))
    content = (result["choices"][0]["message"].get("content") or "").strip()
    if not content:
        raise RuntimeError("DeepSeek returned empty content (reasoning tokens exhausted max_tokens)")
    return content


def main():
    token = os.environ.get("GITHUB_TOKEN")
    api_key = os.environ.get("DEEPSEEK_API_KEY")
    if not token:
        raise SystemExit("GITHUB_TOKEN missing")
    if not api_key:
        print("DEEPSEEK_API_KEY missing - will keep existing intros only", flush=True)

    # Load existing data
    existing = {}
    if os.path.exists(DATA_FILE):
        with open(DATA_FILE, encoding="utf-8") as f:
            old = json.load(f)
        existing = {str(p["id"]): p for p in old}

    print("Fetching starred repos...", flush=True)
    stars = fetch_stars(token)
    print(f"Got {len(stars)} stars", flush=True)

    projects = []
    generated = 0
    for i, star in enumerate(stars, 1):
        pid = str(star["id"])
        old = existing.get(pid)
        readme = fetch_readme(star["full_name"], star.get("default_branch") or "main", token)
        p = clean_star(star, readme)

        # Decide whether to regenerate intro
        need_gen = False
        if not old:
            need_gen = True
        else:
            old_fingerprint = (old.get("description", ""), tuple(old.get("topics", [])))
            new_fingerprint = (p["description"], tuple(p["topics"]))
            if old_fingerprint != new_fingerprint:
                need_gen = True
            else:
                p["description_zh"] = old.get("description_zh", "")

        if need_gen and api_key:
            try:
                p["description_zh"] = generate_intro(p, api_key)
                generated += 1
                print(f"  [{i}] generated intro for {p['full_name']}", flush=True)
            except Exception as e:
                p["description_zh"] = old.get("description_zh", "") if old else ""
                print(f"  [{i}] intro failed for {p['full_name']}: {e}", flush=True)
        elif need_gen:
            p["description_zh"] = old.get("description_zh", "") if old else ""

        projects.append(p)

    projects.sort(key=lambda p: p.get("stargazers_count", 0), reverse=True)
    with open(DATA_FILE, "w", encoding="utf-8") as f:
        json.dump(projects, f, ensure_ascii=False, indent=2)

    print(f"Done. {len(projects)} projects, {generated} intros generated.", flush=True)


if __name__ == "__main__":
    main()
