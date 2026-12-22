"""
Просмотры статей английской Википедии (Wikimedia Pageviews API, без ключа) → public/data/attention.json.
Темы — src/alt/attention.config.json. Лимит источника ~20 запросов в минуту, поэтому данные собираются здесь,
а не в браузере посетителя. При ошибке по статье остаётся её прошлая история.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data", "attention.json")
CONFIG = json.load(open(os.path.join(ROOT, "src", "alt", "attention.config.json"), encoding="utf-8"))
UA = {"User-Agent": "attention-stats/1.0 (daily pageviews, sequential)"}
DAYS = 400


def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 3:
                raise
            time.sleep(min(90, int(e.headers.get("retry-after") or 30) + 1))


def main():
    old = {}
    if os.path.exists(OUT):
        old = {x["article"]: x for x in json.load(open(OUT, encoding="utf-8"))["items"]}
    names = [c["article"] for c in CONFIG]
    # просмотры считаются отдельно для переименованных статей — берём текущее название
    ren = {}
    try:
        q = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({"action": "query", "redirects": 1, "format": "json", "titles": "|".join(names)}))["query"]
        ren = {r["from"]: r["to"] for r in q.get("redirects", [])}
        print("переименования:", ren, "нет статей:", [p["title"] for p in q["pages"].values() if "missing" in p])
    except Exception as e:
        print("названия не проверены:", e)
    today = datetime.now(timezone.utc).date()
    a, b = (today - timedelta(days=DAYS)).strftime("%Y%m%d"), today.strftime("%Y%m%d")
    items, bad = [], []
    for c in CONFIG:
        title = ren.get(c["article"], c["article"])
        try:
            u = f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/{urllib.parse.quote(title.replace(' ', '_'), safe='')}/daily/{a}/{b}"
            d = {x["timestamp"][:8]: x["views"] for x in get(u)["items"]}
            k = sorted(d)
            d0 = date(int(k[0][:4]), int(k[0][4:6]), int(k[0][6:]))
            n = (date(int(k[-1][:4]), int(k[-1][4:6]), int(k[-1][6:])) - d0).days + 1
            items.append({"article": c["article"], "title": title, "from": d0.isoformat(), "v": [d.get((d0 + timedelta(days=i)).strftime("%Y%m%d")) for i in range(n)]})
        except Exception as e:
            bad.append(f"{title}: {e}")
            if c["article"] in old:
                items.append(old[c["article"]])
        time.sleep(0.2)
    if len(bad) == len(CONFIG):
        raise SystemExit("Википедия недоступна: " + bad[0])
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items}, f, ensure_ascii=False, separators=(",", ":"))
    print("статей:", len(items), "ошибки:", bad)


if __name__ == "__main__":
    main()
