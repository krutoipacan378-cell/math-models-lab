"""Авиация (Alt Data -> Jets), без ключа -> public/data/flights.json.

США: пассажиры, прошедшие досмотр в аэропортах, по дням (TSA, страница обновляется по будням).
Европа: рейсы (вылеты + прилёты) по аэропортам и дням (EUROCONTROL, CSV по годам, обновляется раз в месяц).
Файлы EUROCONTROL скачиваются, только когда сменилась дата Last-Modified. Сбой одного источника не стирает другой.
Итог по стране или группе остаётся пустым (null), если отчитались аэропорты менее чем с 98% обычных рейсов.
"""
import csv, datetime as dt, json, os, re, statistics as st, subprocess, sys, tempfile
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "data", "flights.json")
TSA = "https://www.tsa.gov/travel/passenger-volumes"
EU = "https://www.eurocontrol.int/performance/data/download/csv/airport_traffic_%d.csv"
DAYS, TOP_AIRPORTS, TOP_COUNTRIES = 760, 30, 25
BIZ = ["LFPB", "EGLF", "EGKB", "LFMD", "LFLY"]  # аэропорты, где почти нет рейсовых самолётов


def curl(*a):
    r = subprocess.run(["curl", "-sSL", "--fail", "--retry", "2", "--retry-delay", "5", "--max-time", "120", *a], capture_output=True)
    if r.returncode:
        raise OSError(r.stderr.decode("utf-8", "replace").strip()[:200])
    return r.stdout.decode("utf-8", "replace")


def tsa(old):
    d = {}
    if old:
        d0 = dt.date.fromisoformat(old["from"])
        d = {(d0 + dt.timedelta(days=i)).isoformat(): v for i, v in enumerate(old["v"]) if v is not None}
    y = dt.date.today().year
    for u in [TSA] + [f"{TSA}/{k}" for k in ((y - 1,) if d else (y - 1, y - 2))]:
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", curl(u), re.S)
        got = 0
        for r in rows:
            c = [re.sub(r"<[^>]+>|\s", "", x) for x in re.findall(r"<td[^>]*>(.*?)</td>", r, re.S)]
            if len(c) == 2 and re.fullmatch(r"\d+/\d+/\d{4}", c[0]) and re.fullmatch(r"[\d,]+", c[1]):
                m, q, yy = map(int, c[0].split("/"))
                d[dt.date(yy, m, q).isoformat()] = int(c[1].replace(",", "")); got += 1
        if not got:
            raise ValueError(f"TSA: в таблице нет строк ({u})")
    last = dt.date.fromisoformat(max(d)); start = max(dt.date.fromisoformat(min(d)), last - dt.timedelta(days=DAYS - 1))
    return {"from": start.isoformat(), "v": [d.get((start + dt.timedelta(days=i)).isoformat()) for i in range((last - start).days + 1)]}


def europe(old):
    y, stamp = dt.date.today().year, {}
    for k in (y, y - 1, y - 2, y - 3):
        try:
            h = curl("-I", EU % k)
        except OSError as e:
            if k == y and "404" in str(e):
                continue  # файл нового года появляется в феврале
            raise
        stamp[str(k)] = (re.findall(r"(?im)^last-modified:\s*(.+?)\s*$", h) or [""])[-1]
        if len(stamp) == 3:
            break
    if old and old.get("stamp") == stamp and all(stamp.values()):
        return old
    D, N = defaultdict(dict), {}
    with tempfile.TemporaryDirectory() as tmp:
        for k in sorted(stamp):
            p = os.path.join(tmp, k + ".csv")
            curl("-o", p, EU % int(k))
            with open(p, encoding="utf-8-sig", newline="") as f:
                for x in csv.DictReader(f):
                    if x["FLT_TOT_1"]:
                        D[x["APT_ICAO"]][x["FLT_DATE"][:10]] = int(float(x["FLT_TOT_1"]))
                        N[x["APT_ICAO"]] = (x["APT_NAME"], x["STATE_NAME"])
    last = dt.date.fromisoformat(max(max(v) for v in D.values())); start = last - dt.timedelta(days=DAYS - 1)
    dates = [(start + dt.timedelta(days=i)).isoformat() for i in range(DAYS)]
    year = {k: sum(v.get(d, 0) for d in dates[-365:]) / 365 for k, v in D.items()}
    typ = {k: st.median(v.values()) for k, v in D.items()}
    life = {k: (min(v), max(v)) for k, v in D.items()}

    # в итоги - только аэропорты с данными за весь период: появление нового в отчёте выглядело бы ростом
    steady = {k for k, v in D.items() if sum(d in v for d in dates) >= 0.95 * DAYS}

    def total(ks):
        out, ks = [], [k for k in ks if k in steady]
        for d in dates:
            need = sum(typ[k] for k in ks if life[k][0] <= d and (dt.date.fromisoformat(d) - dt.date.fromisoformat(life[k][1])).days <= 45)
            got = sum(typ[k] for k in ks if d in D[k])
            out.append(sum(D[k].get(d, 0) for k in ks) if need and got >= 0.98 * need else None)
        return out
    top = sorted(year, key=lambda k: -year[k])[:TOP_AIRPORTS]
    by = defaultdict(list)
    for k, (_, c) in N.items():
        by[c].append(k)
    cs = sorted(by, key=lambda c: -sum(year[k] for k in by[c]))[:TOP_COUNTRIES]
    miss = [k for k in BIZ if k not in D]
    if miss:
        raise ValueError(f"EUROCONTROL: нет аэропортов {miss}")
    return {"stamp": stamp, "from": dates[0], "airports": len(steady), "all": total(list(D)), "bizAll": total(BIZ),
            "biz": {k: {"name": N[k][0], "v": [D[k].get(d) for d in dates]} for k in BIZ},
            "top": {k: {"name": N[k][0], "country": N[k][1], "v": [D[k].get(d) for d in dates]} for k in top},
            "countries": {c: total(by[c]) for c in cs}}


def main():
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    res, bad = {"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}, []
    for k, f in (("us", tsa), ("eu", europe)):
        try:
            res[k] = f(old.get(k))
        except Exception as e:
            bad.append(f"{k}: {e}")
            if k not in old:
                raise
            res[k] = old[k]
    json.dump(res, open(OUT + ".tmp", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    os.replace(OUT + ".tmp", OUT)
    end = lambda s, v: (dt.date.fromisoformat(s) + dt.timedelta(days=len(v) - 1)).isoformat()
    print("аэропортов:", res["eu"]["airports"], "США по", end(res["us"]["from"], res["us"]["v"]), "Европа по", end(res["eu"]["from"], res["eu"]["all"]), "ошибки:", bad)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
