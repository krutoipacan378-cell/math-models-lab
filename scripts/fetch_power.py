"""Электроэнергия США по регионам и видам топлива (Alt Data -> Power), без ключа.

Источник: EIA-930, полугодовые CSV со страницы Hourly Electric Grid Monitor (~45 МБ, обновляются раз в день).
Файл слишком велик для браузера посетителя, поэтому здесь он сворачивается в public/data/power.json:
  daily  - средняя мощность за местные сутки, МВт (спрос и выработка по топливу), с DAYS дней истории;
  hourly - спрос и прогноз спроса за последние 7 суток, UTC.
Берутся столбцы Adjusted: пропуски и выбросы в них исправляет сама EIA. День, за который отчитались не все
энергосистемы региона, остаётся пустым (null): неполная сумма выглядела бы падением спроса.
Скачанное ранее хранится в самом JSON: в обычный день нужен только текущий файл.
"""
import csv, datetime as dt, json, os, statistics as st, subprocess, sys, tempfile
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "data", "power.json")
URL = "https://www.eia.gov/electricity/gridmonitor/sixMonthFiles/EIA930_BALANCE_%s.csv"
DAYS, HOURS = 760, 168
G = "Net Generation (MW) from "
FUELS = {"gas": ["Natural Gas"], "coal": ["Coal"], "nuclear": ["Nuclear"], "wind": ["Wind"], "solar": ["Solar"], "hydro": ["Hydropower"],
         "storage": ["Pumped Storage", "Battery Storage", "Other Energy Storage", "Unknown Energy Storage"], "other": ["All Petroleum", "Geothermal", "Other Fuel", "Unknown Fuel"]}
KEYS = ["demand", *FUELS]


def half(d):
    return f"{d.year}_{'Jan_Jun' if d.month <= 6 else 'Jul_Dec'}"


def num(s):
    s = s.replace(",", "").strip()
    try:
        return float(s) if s else None
    except ValueError:
        return None


def load(name, tmp):
    """CSV -> {(регион, система, день): {ключ: [сумма, часов]}}, {(регион, час UTC): {система: (спрос, прогноз)}}"""
    path = os.path.join(tmp, name + ".csv")
    # curl (есть в Windows 10+): сайт EIA отвечает 403 на незнакомые User-Agent, а сам curl пускает
    r = subprocess.run(["curl", "-sS", "--fail", "--retry", "2", "--retry-delay", "10", "--max-time", "240", "-o", path, "-w", "%{http_code}", URL % name], capture_output=True, text=True)
    if r.stdout.strip() == "404":
        return None
    if r.returncode:
        raise OSError(f"{name}: HTTP {r.stdout.strip()} {r.stderr.strip()[:200]}")
    day, hour = {}, defaultdict(dict)
    with open(path, encoding="utf-8-sig", newline="") as f:
        r = csv.reader(f)
        h = [" ".join(x.split()) for x in next(r)]
        ix = {x: i for i, x in enumerate(h)}
        cols = {"demand": [ix["Demand (MW) (Adjusted)"]]}
        for k, pre in FUELS.items():
            cols[k] = [i for x, i in ix.items() if x.endswith("(Adjusted)") and any(x.startswith(G + p) for p in pre)]
            if not cols[k] and k != "storage":  # накопители появились в отчёте позже остальных
                raise ValueError(f"{name}: нет столбцов {k}")
        cB, cD, cU, cF, cR = (ix[x] for x in ("Balancing Authority", "Data Date", "UTC Time at End of Hour", "Demand Forecast (MW)", "Region"))
        recent = (dt.date.today() - dt.timedelta(days=12)).isoformat()
        for row in r:
            m, d, y = row[cD].split("/")
            date = f"{y}-{int(m):02}-{int(d):02}"
            acc = day.setdefault((row[cR], row[cB], date), {})
            for k, c in cols.items():
                v = [q for q in (num(row[i]) for i in c) if q is not None]
                if v:
                    a = acc.setdefault(k, [0.0, 0])
                    a[0] += sum(v); a[1] += 1
            if date >= recent and (v := num(row[cols["demand"][0]])) is not None:
                t = dt.datetime.strptime(row[cU], "%m/%d/%Y %I:%M:%S %p")
                hour[(row[cR], t)][row[cB]] = (v, num(row[cF]))
    os.remove(path)
    return day, hour


def main():
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else None
    today = dt.date.today()
    start = today - dt.timedelta(days=DAYS)
    since = start
    if old:  # EIA уточняет задним числом: последние 20 дней считаем заново
        since = max(start, dt.date.fromisoformat(old["from"]) + dt.timedelta(days=len(old["regions"]["US"]["demand"]) - 20))
    names, d = [], since
    while d <= today:
        if half(d) not in names:
            names.append(half(d))
        d += dt.timedelta(days=28)
    if half(today) not in names:
        names.append(half(today))
    day, hour = {}, defaultdict(dict)
    with tempfile.TemporaryDirectory() as tmp:
        for n in names:
            got = load(n, tmp)
            if got is None:
                if n == half(today) and len(names) > 1:
                    continue  # в первые дни полугодия нового файла ещё нет
                raise OSError(f"{n}: файла нет")
            day.update(got[0])
            for k, v in got[1].items():
                hour[k].update(v)

    # обычный спрос каждой системы за время её работы: по нему видно, хватает ли отчитавшихся (US - сумма всех систем)
    hist = defaultdict(list)
    for (reg, ba, date), a in day.items():
        if a.get("demand", [0, 0])[1] >= 20:
            hist[(reg, ba)].append((date, a["demand"][0] / a["demand"][1]))
    info = {}
    for k, q in hist.items():
        q.sort()
        info[k] = (q[0][0], (dt.date.fromisoformat(q[-1][0]) + dt.timedelta(days=5)).isoformat(), st.median(v for _, v in q))
    regs = ["US", *sorted({k[0] for k in info if k[0]})]
    inreg = lambda r, k: k[0] and (r == "US" or k[0] == r)
    dates = [(start + dt.timedelta(days=i)).isoformat() for i in range((today - start).days + 1)]

    def cover(r, date, got):
        """Доля обычного спроса региона, за которую отчитались системы got"""
        need = sum(v for k, (a, b, v) in info.items() if inreg(r, k) and a <= date <= b)
        return sum(info[k][2] for k in got if k in info and inreg(r, k)) / need if need else 0
    FULL = lambda r: 0.99 if r == "US" else 0.97

    byday = defaultdict(dict)
    for (reg, ba, date), a in day.items():
        byday[date][(reg, ba)] = a
    out = {r: {k: [None] * len(dates) for k in KEYS} for r in regs}
    for i, date in enumerate(dates):
        q = byday.get(date, {})
        got = [k for k, a in q.items() if a.get("demand", [0, 0])[1] >= 20]
        for r in regs:
            if cover(r, date, got) >= FULL(r):
                for k in KEYS:
                    out[r][k][i] = round(sum(a[k][0] / a[k][1] for c, a in q.items() if inreg(r, c) and k in a))
    if old:
        o0 = dt.date.fromisoformat(old["from"])
        for i, date in enumerate(dates):
            j = (dt.date.fromisoformat(date) - o0).days
            for r in regs:
                src = old["regions"].get(r)
                if src and 0 <= j < len(src["demand"]) and out[r]["demand"][i] is None and src["demand"][j] is not None:
                    for k in KEYS:
                        out[r][k][i] = src[k][j]
    us = out["US"]
    n = max(i for i, v in enumerate(us["demand"]) if v is not None) + 1

    # часы: последние 7 суток, за которые отчиталась почти вся страна
    byhour = defaultdict(dict)
    for (reg, t), x in hour.items():
        for ba, v in x.items():
            byhour[t][(reg, ba)] = v
    end = max(t for t, x in byhour.items() if cover("US", dates[n - 1], x) >= FULL("US"))
    ts = [end - dt.timedelta(hours=HOURS - 1 - i) for i in range(HOURS)]
    hr = {r: {"d": [], "f": []} for r in regs}
    for t in ts:
        x, date = byhour.get(t, {}), min(t.date().isoformat(), dates[n - 1])
        fc = {k: v for k, v in x.items() if v[1]}
        for r in regs:
            hr[r]["d"].append(round(sum(v[0] for k, v in x.items() if inreg(r, k))) if cover(r, date, x) >= FULL(r) else None)
            # система без прогноза (доли процента спроса) входит в прогноз своим фактом, иначе линии несравнимы
            hr[r]["f"].append(round(sum(v[1] or v[0] for k, v in x.items() if inreg(r, k))) if cover(r, date, fc) >= 0.95 else None)

    res = {"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "from": dates[0], "hourTo": end.strftime("%Y-%m-%dT%H:%M:%SZ"),
           "regions": {r: {k: v[:n] for k, v in s.items()} for r, s in out.items()}, "hourly": hr}
    json.dump(res, open(OUT + ".tmp", "w", encoding="utf-8"), separators=(",", ":"))
    os.replace(OUT + ".tmp", OUT)
    print("файлов:", len(names), "регионов:", len(regs) - 1, "по", dates[n - 1], "пустых дней:", sum(v is None for v in us["demand"][:n]))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
