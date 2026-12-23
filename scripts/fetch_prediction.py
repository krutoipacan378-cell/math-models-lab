"""Рынки предсказаний (Alt Data -> Prediction): Manifold, публичный API без ключа -> public/data/prediction.json.

ВНИМАНИЕ: на Manifold ставят игровые деньги (mana), экран это показывает.
Отсюда берутся описание вопроса, число участников и история вероятности по дням (последняя сделка дня за DAYS дней).
Текущую вероятность экран запрашивает сам. Список вопросов и переводы - src/alt/prediction.config.json.
"""
import datetime as dt, json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "data", "prediction.json")
CONFIG = json.load(open(os.path.join(ROOT, "src", "alt", "prediction.config.json"), encoding="utf-8"))
API = "https://api.manifold.markets/v0/"
DAYS = 365


def get(path, **q):
    for k in range(3):
        try:
            req = urllib.request.Request(API + path + ("?" + urllib.parse.urlencode(q) if q else ""), headers={"User-Agent": "market-stats/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except OSError:
            if k == 2:
                raise
            time.sleep(3 * (k + 1))


def history(m, today):
    start = today - dt.timedelta(days=DAYS - 1)
    t0 = int(dt.datetime(start.year, start.month, start.day, tzinfo=dt.timezone.utc).timestamp() * 1000)
    bets, before = [], None
    for _ in range(30):
        q = {"contractId": m["id"], "limit": 1000, "afterTime": t0}
        if before:
            q["beforeTime"] = before
        page = get("bets", **q)
        bets += page
        if len(page) < 1000:
            break
        before = page[-1]["createdTime"]
    else:
        raise ValueError("слишком много сделок")
    # заявки без исполнения вероятность не меняют
    bets = sorted((b for b in bets if b.get("amount")), key=lambda b: b["createdTime"])
    day = {}
    for b in bets:
        day[dt.datetime.fromtimestamp(b["createdTime"] / 1000, dt.timezone.utc).date()] = b["probAfter"]
    created = dt.datetime.fromtimestamp(m["createdTime"] / 1000, dt.timezone.utc).date()
    cur, out, d = (bets[0]["probBefore"] if bets else m["probability"]), [], max(start, created)
    first = d
    while d <= today:
        cur = day.get(d, cur)
        out.append(round(cur, 3)); d += dt.timedelta(days=1)
    return first.isoformat(), out


def one(c):
    m = get("market/" + c["id"])
    x = {"id": m["id"], "q": m["question"], "url": m["url"], "close": m["closeTime"], "n": m.get("uniqueBettorCount", 0), "last": m.get("lastBetTime"),
         "resolved": m["isResolved"], "resolution": m.get("resolution")}
    if "answers" in m:
        x["answers"] = [{"id": a["id"], "text": a["text"], "p": round(a["probability"], 4)} for a in sorted(m["answers"], key=lambda a: -a["probability"])[:12]]
    else:
        x["p"] = round(m["probability"], 4)
        x["from"], x["h"] = history(m, dt.datetime.now(dt.timezone.utc).date())
    return x


def main():
    old = {x["id"]: x for x in json.load(open(OUT, encoding="utf-8"))["items"]} if os.path.exists(OUT) else {}
    items, bad = [], []

    def safe(c):
        try:
            return c["id"], one(c), None
        except Exception as e:
            return c["id"], old.get(c["id"]), f"{c['id']}: {e}"
    with ThreadPoolExecutor(3) as ex:
        for _, x, e in ex.map(safe, CONFIG["markets"] + CONFIG["multi"]):
            if e:
                bad.append(e)
            if x:
                items.append(x)
    if not items or len(bad) > len(items) / 2:
        raise SystemExit("Manifold не отвечает: " + "; ".join(bad[:3]))
    json.dump({"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items}, open(OUT + ".tmp", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    os.replace(OUT + ".tmp", OUT)
    print("вопросов:", len(items), "решено:", sum(x["resolved"] for x in items), "ошибки:", bad)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
