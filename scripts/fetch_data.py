"""
Загрузка реальных рыночных данных для ERGODIC (без ключей API).

Источник: Yahoo Finance через библиотеку yfinance (+ alternative.me Fear & Greed, CoinGecko для крипты).
Список активов — src/lib/assets.config.json (одна строка = один актив).
Результат — статические JSON в public/data/, сайт читает их напрямую:
  public/data/prices/<id>.json   — 10 лет дневных OHLCV (цены скорректированы на сплиты и дивиденды)
  public/data/fundamentals.json  — мультипликаторы, аналитики, дата отчёта (только акции)
  public/data/crypto.json        — индекс страха и жадности, капитализация и объём (крипта)
  public/data/quotes.json        — последнее и предыдущее закрытие по всем активам
  public/data/meta.json          — когда и что обновлено, ошибки

Запуск локально:  python scripts/fetch_data.py        (нужен: pip install yfinance)
В GitHub Actions — .github/workflows/data.yml (каждый будний день после закрытия биржи США).
"""
import json
import math
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone, date

import yfinance as yf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data")
PRICES = os.path.join(OUT, "prices")
CONFIG = json.load(open(os.path.join(ROOT, "src", "lib", "assets.config.json"), encoding="utf-8"))["assets"]
NOW = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clean(v):
    """Числа → float с округлением, NaN/inf → None, даты → строки."""
    if v is None:
        return None
    if isinstance(v, (datetime, date)):
        return v.isoformat()[:10]
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        f = float(v)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 6) if abs(f) < 1e6 else round(f)
    if hasattr(v, "item"):
        return clean(v.item())
    return v


def r4(x):
    x = float(x)
    if math.isnan(x):
        return None
    return round(x, 4 if abs(x) < 10 else 2 if abs(x) < 1e5 else 0)


def save(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def fetch_coingecko(a):
    """Запасной источник для крипты без истории в Yahoo: CoinGecko, последние 365 дней (только закрытия и объём)."""
    d = http_json(f"https://api.coingecko.com/api/v3/coins/{a['cg']}/market_chart?vs_currency=usd&days=365&interval=daily")
    pr, vol = d["prices"], {int(x[0]) // 86400000: x[1] for x in d["total_volumes"]}
    days = {}
    for ms, px in pr:
        # точка на полночь UTC это закрытие прошедших суток, а не начавшихся. Без сдвига ряд отстаёт от остальных на день
        back = 3600 if ms % 86400000 < 3600000 else 0
        days[datetime.fromtimestamp(ms / 1000 - back, timezone.utc).strftime("%Y-%m-%d")] = (px, vol.get(int(ms) // 86400000, 0))
    t = sorted(days)
    c = [r4(days[k][0]) for k in t]
    return {"id": a["id"], "symbol": a["cg"], "source": "CoinGecko (только цены закрытия, 365 дней)", "adjusted": False, "updated": NOW,
            "last": t[-1], "t": t, "o": c, "h": c, "l": c, "c": c, "v": [int(days[k][1]) for k in t], "closeOnly": True}


def fetch_prices(a):
    if a.get("cg") and not a.get("yf"):
        return fetch_coingecko(a)
    t = yf.Ticker(a["yf"])
    h = t.history(period="10y", interval="1d", auto_adjust=True)
    h = h.dropna(subset=["Close"])
    if len(h) < 30 and a.get("cg"):
        return fetch_coingecko(a)
    if len(h) < 30:
        raise RuntimeError(f"мало данных: {len(h)} строк")
    return {
        "id": a["id"], "symbol": a["yf"], "source": "Yahoo Finance (yfinance)" + (" · ближайший фьючерс COMEX" if a["yf"].endswith("=F") else ""), "adjusted": not a["yf"].endswith("=F") and a["group"] != "crypto", "updated": NOW,
        "last": h.index[-1].strftime("%Y-%m-%d"),
        "t": [d.strftime("%Y-%m-%d") for d in h.index],
        "o": [r4(x) for x in h["Open"]], "h": [r4(x) for x in h["High"]], "l": [r4(x) for x in h["Low"]],
        "c": [r4(x) for x in h["Close"]], "v": [int(x) if not math.isnan(x) else 0 for x in h["Volume"]],
        # дивиденды на акцию (в долларах, с поправкой на сплиты): [дата экс-дивиденда, сумма]
        "div": [[d.strftime("%Y-%m-%d"), r4(x)] for d, x in zip(h.index, h["Dividends"]) if x and x > 0] if "Dividends" in h.columns else [],
    }


def fetch_news(a):
    """Свежие новости Yahoo Finance по тикеру (до 30): заголовок, источник, время, краткое описание."""
    t = yf.Ticker(a["yf"])
    out = []
    for n in t.get_news(count=30, tab="news") or []:
        c = n.get("content") or n
        title = c.get("title")
        if not title:
            continue
        url = ((c.get("clickThroughUrl") or {}).get("url") or (c.get("canonicalUrl") or {}).get("url") or c.get("link") or "")
        out.append({"title": title, "url": url, "source": (c.get("provider") or {}).get("displayName") or "Yahoo Finance",
                    "time": c.get("pubDate") or c.get("displayTime"), "summary": (c.get("summary") or c.get("description") or "")[:300]})
    return out


INFO_KEYS = [
    "shortName", "longName", "sector", "industry", "currency", "marketCap", "enterpriseValue", "currentPrice",
    "trailingPE", "forwardPE", "trailingPegRatio", "pegRatio", "priceToSalesTrailing12Months", "priceToBook",
    "enterpriseToEbitda", "enterpriseToRevenue", "revenueGrowth", "earningsGrowth", "grossMargins", "operatingMargins",
    "profitMargins", "freeCashflow", "operatingCashflow", "totalRevenue", "ebitda", "debtToEquity", "totalDebt",
    "totalCash", "returnOnEquity", "dividendYield", "trailingAnnualDividendYield", "payoutRatio", "beta",
    "fiftyTwoWeekHigh", "fiftyTwoWeekLow", "recommendationKey", "recommendationMean", "numberOfAnalystOpinions",
    "targetLowPrice", "targetMeanPrice", "targetMedianPrice", "targetHighPrice", "sharesOutstanding",
    "shortPercentOfFloat", "shortRatio", "sharesShort", "sharesShortPriorMonth", "heldPercentInsiders", "heldPercentInstitutions",
    "trailingEps", "forwardEps", "currentRatio", "quickRatio", "returnOnAssets",
]


def fetch_fundamentals(a):
    t = yf.Ticker(a["yf"])
    info = t.info or {}
    out = {k: clean(info.get(k)) for k in INFO_KEYS}
    out["dividendYieldPct"] = out.pop("dividendYield")
    out["pegRatio"] = out.get("trailingPegRatio") or out.get("pegRatio")  # yfinance ≥ 0.2.5x отдаёт уже в процентах
    try:
        cal = t.calendar or {}
        ed = cal.get("Earnings Date") or []
        out["earningsDate"] = clean(ed[0]) if ed else None
        out["exDividendDate"] = clean(cal.get("Ex-Dividend Date"))
    except Exception:
        out["earningsDate"] = None
    try:
        rec = t.recommendations
        if rec is not None and len(rec):
            row = rec.iloc[0]
            out["recCounts"] = {k: int(row[k]) for k in ["strongBuy", "buy", "hold", "sell", "strongSell"] if k in row}
    except Exception:
        pass
    try:
        ud = t.upgrades_downgrades
        if ud is not None and len(ud):
            ud = ud.sort_index(ascending=False).head(15)
            out["actions"] = [{
                "date": idx.strftime("%Y-%m-%d"), "firm": r.get("Firm"), "to": r.get("ToGrade"), "from": r.get("FromGrade"),
                "action": r.get("Action"), "pt": clean(r.get("currentPriceTarget")) or None, "ptPrev": clean(r.get("priorPriceTarget")) or None,
            } for idx, r in ud.iterrows()]
    except Exception:
        pass
    extra_fundamentals(t, out)
    out["source"] = "Yahoo Finance (yfinance)"
    out["updated"] = NOW
    return out



def extra_fundamentals(t, out):
    """Квартальная отчётность, история сюрпризов EPS (с датами отчётов), прогнозы аналитиков, сделки инсайдеров."""
    try:
        q = t.quarterly_income_stmt
        if q is not None and len(q.columns):
            cols = sorted(q.columns)[-8:]
            def row(name):
                return [clean(q.at[name, c]) if name in q.index else None for c in cols]
            # Yahoo переименовал строку выручки: берём первую, которая есть, иначе валовая прибыль плюс себестоимость
            rev = next((row(k) for k in ("Total Revenue", "Operating Revenue") if k in q.index), None)
            if rev is None:
                rev = [g + c if g is not None and c is not None else None for g, c in zip(row("Gross Profit"), row("Cost Of Revenue"))]
            out["quarters"] = {"date": [c.strftime("%Y-%m-%d") for c in cols], "revenue": rev, "netIncome": row("Net Income"),
                               "grossProfit": row("Gross Profit"), "operatingIncome": row("Operating Income"), "eps": row("Diluted EPS")}
    except Exception:
        pass
    try:
        ed = t.get_earnings_dates(limit=16)
        if ed is not None and len(ed):
            rows = []
            for idx, r in ed.iterrows():
                hour = idx.hour
                rows.append({"date": idx.strftime("%Y-%m-%d"), "amc": bool(hour >= 12), "est": clean(r.get("EPS Estimate")), "act": clean(r.get("Reported EPS")), "surprise": clean(r.get("Surprise(%)"))})
            out["earningsHist"] = sorted(rows, key=lambda x: x["date"])
    except Exception:
        pass
    for attr, key in (("earnings_estimate", "epsEst"), ("revenue_estimate", "revEst")):
        try:
            df = getattr(t, attr)
            if df is not None and len(df):
                out[key] = {str(i): {c: clean(df.at[i, c]) for c in ("avg", "low", "high", "numberOfAnalysts", "growth", "yearAgoEps", "yearAgoRevenue") if c in df.columns} for i in df.index}
        except Exception:
            pass
    try:
        it = t.insider_transactions
        if t.ticker == "GOOGL":  # почти все сделки Alphabet Yahoo относит ко второму классу акций — GOOG
            import pandas as pd
            it = pd.concat([it, yf.Ticker("GOOG").insider_transactions], ignore_index=True)
            it = it.drop_duplicates(subset=["Start Date", "Insider", "Shares", "Text"]).sort_values("Start Date", ascending=False, kind="stable")
        if it is not None and len(it):
            rows = []
            for _, r in it.head(150).iterrows():
                txt = str(r.get("Text") or "")
                kind = "sale" if "Sale" in txt else "buy" if "Purchase" in txt else "other"
                d = r.get("Start Date")
                rows.append({"date": clean(d) if d is not None else None, "insider": str(r.get("Insider") or ""), "pos": str(r.get("Position") or ""), "kind": kind,
                             "shares": clean(r.get("Shares")), "value": clean(r.get("Value")), "text": txt[:120]})
            out["insiders"] = rows
    except Exception:
        pass

def http_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (data fetcher)", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_crypto():
    res = {"updated": NOW}
    try:
        fng = http_json("https://api.alternative.me/fng/?limit=400")
        res["fng"] = {"source": "alternative.me", "data": [{"t": datetime.fromtimestamp(int(x["timestamp"]), timezone.utc).strftime("%Y-%m-%d"), "v": int(x["value"]), "label": x["value_classification"]} for x in fng["data"]]}
    except Exception as e:
        res["fngError"] = str(e)[:200]
    try:
        ids = "bitcoin,ethereum,solana,the-open-network,ripple"
        cg = http_json(f"https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids={ids}")
        res["markets"] = {"source": "CoinGecko", "data": {x["id"]: {"price": x["current_price"], "mcap": x["market_cap"], "vol24": x["total_volume"], "rank": x["market_cap_rank"], "ath": x.get("ath"), "athDate": (x.get("ath_date") or "")[:10]} for x in cg}}
    except Exception as e:
        res["marketsError"] = str(e)[:200]
    return res


def save_quotes():
    """Короткая сводка для ленты и списка активов: последнее закрытие и предыдущее. Чтобы ради двух чисел не качать всю историю."""
    q = {}
    for a in CONFIG:
        path = os.path.join(PRICES, a["id"] + ".json")
        if not os.path.exists(path):
            continue
        p = json.load(open(path, encoding="utf-8"))
        if len(p["c"]) > 1:
            q[a["id"]] = [p["c"][-1], p["c"][-2], p["t"][-1]]
    save(os.path.join(OUT, "quotes.json"), {"updated": NOW, "q": q})


def main():
    if "--quotes" in sys.argv:  # только пересобрать сводку из уже скачанных цен
        return save_quotes()
    only = set(sys.argv[1:])
    os.makedirs(PRICES, exist_ok=True)
    meta_path = os.path.join(OUT, "meta.json")
    meta = json.load(open(meta_path, encoding="utf-8")) if os.path.exists(meta_path) else {}
    meta.setdefault("assets", {})
    fund_path = os.path.join(OUT, "fundamentals.json")
    fund = json.load(open(fund_path, encoding="utf-8")) if os.path.exists(fund_path) else {}
    news_path = os.path.join(OUT, "news.json")
    news = (json.load(open(news_path, encoding="utf-8")).get("items", {}) if os.path.exists(news_path) else {})
    for a in CONFIG:
        if only and a["id"] not in only:
            continue
        if not a.get("yf") and not a.get("cg"):
            meta["assets"][a["id"]] = {"status": "нет данных", "reason": a.get("note") or "нет тикера"}
            continue
        try:
            p = fetch_prices(a)
            save(os.path.join(PRICES, a["id"] + ".json"), p)
            m = {"status": "ok", "symbol": p["symbol"], "source": p["source"], "last": p["last"], "close": p["c"][-1], "rows": len(p["t"]), "updated": NOW}
            print(f"{a['id']:7s} {p['symbol']:14s} {p['last']}  close={p['c'][-1]}  rows={len(p['t'])}")
        except Exception as e:  # оставляем старый файл, отмечаем ошибку
            m = {**meta["assets"].get(a["id"], {}), "status": "error", "error": str(e)[:200], "tried": NOW}
            print(f"{a['id']:7s} ОШИБКА цены: {e}", file=sys.stderr)
        if a["group"] == "stock":
            try:
                fund[a["id"]] = fetch_fundamentals(a)
            except Exception as e:
                m["fundError"] = str(e)[:200]
                print(f"{a['id']:7s} ОШИБКА фундаментала: {e}", file=sys.stderr)
        if a.get("yf"):
            try:
                news[a["id"]] = fetch_news(a)
            except Exception as e:
                print(f"{a['id']:7s} ОШИБКА новостей: {e}", file=sys.stderr)
        meta["assets"][a["id"]] = m
        time.sleep(0.4)
    save_quotes()
    save(fund_path, fund)
    save(news_path, {"updated": NOW, "source": "Yahoo Finance (yfinance)", "items": news})
    save(os.path.join(OUT, "crypto.json"), fetch_crypto())
    meta["updated"] = NOW
    meta["source"] = "Yahoo Finance (yfinance), alternative.me, CoinGecko"
    save(meta_path, meta)
    bad = [k for k, v in meta["assets"].items() if v.get("status") == "error"]
    print("готово, ошибок:", len(bad), bad)


if __name__ == "__main__":
    main()
