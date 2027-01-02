"""Данные для обучения и проверок. Публичные архивы Binance (data.binance.vision) и Yahoo Finance, без ключей.

python research/download.py            всё
python research/download.py crypto     только 5-минутные свечи монет
python research/download.py daily      только дневные свечи остальных активов
Файлы: research/data/<id>.5m.bin и <id>.1d.bin, float64, строки t(сек) o h l c v
"""
import calendar, io, json, sys, time, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
import numpy as np

HERE = Path(__file__).parent; OUT = HERE / 'data'; OUT.mkdir(exist_ok=True)
SPOT, FUT = 'spot', 'futures/um'
# у Toncoin спот на Binance закрыт, поэтому берём бессрочный контракт; с июля 2026 он называется GRAMUSDT
CRYPTO = {'btc': [(SPOT, 'BTCUSDT', '2017-08', None)], 'eth': [(SPOT, 'ETHUSDT', '2017-08', None)], 'sol': [(SPOT, 'SOLUSDT', '2020-08', None)],
          'xrp': [(SPOT, 'XRPUSDT', '2018-05', None)], 'ton': [(FUT, 'TONUSDT', '2024-03', '2026-06'), (FUT, 'GRAMUSDT', '2026-07', None)]}

def months(a, b):
    y, m = map(int, a.split('-')); last = b or f'{date.today():%Y-%m}'
    while f'{y}-{m:02}' <= last:
        yield f'{y}-{m:02}'
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)

def one(a):
    mkt, sym, mo = a; u = f'https://data.binance.vision/data/{mkt}/monthly/klines/{sym}/5m/{sym}-5m-{mo}.zip'
    for k in range(4):
        try:
            raw = urllib.request.urlopen(u, timeout=60).read()
            rows = [r.split(',')[:6] for r in zipfile.ZipFile(io.BytesIO(raw)).read(zipfile.ZipFile(io.BytesIO(raw)).namelist()[0]).decode().splitlines()]
            x = np.array([r for r in rows if r[0].isdigit()], float)
            x[:, 0] = np.where(x[:, 0] > 1e14, x[:, 0] / 1e6, x[:, 0] / 1e3)  # с 2025 года время в микросекундах
            return x
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
        time.sleep(1 + k)
    raise SystemExit('не скачалось: ' + u)

def drop_halts(x, n=24):
    """Остановка торгов (2 часа и дольше без единой сделки) — это разрыв в данных, а не спокойный рынок."""
    z = np.r_[0, (x[:, 5] == 0).astype(int), 0]; a, b = np.where(np.diff(z) == 1)[0], np.where(np.diff(z) == -1)[0]; keep = np.ones(len(x), bool)
    for i, j in zip(a, b):
        if j - i >= n: keep[i:j] = False
    return x[keep]

def crypto():
    for id_, parts in CRYPTO.items():
        jobs = [(m, s, mo) for m, s, a, b in parts for mo in months(a, b)]
        with ThreadPoolExecutor(12) as ex: xs = [x for x in ex.map(one, jobs) if x is not None]
        x = np.concatenate(xs); x = x[np.argsort(x[:, 0])]; x = x[np.r_[True, np.diff(x[:, 0]) > 0]]; x = drop_halts(x)
        x.astype('<f8').tofile(OUT / f'{id_}.5m.bin')
        gaps = int((np.diff(x[:, 0]) != 300).sum())
        print(id_, len(x), 'свечей', time.strftime('%Y-%m-%d', time.gmtime(x[0, 0])), time.strftime('%Y-%m-%d', time.gmtime(x[-1, 0])), 'разрывов', gaps, flush=True)

def daily():
    import yfinance as yf
    for a in json.load(open(HERE.parent / 'src/lib/assets.config.json', encoding='utf8'))['assets']:
        if a['group'] == 'crypto' or not a.get('yf'): continue
        d = yf.Ticker(a['yf']).history(period='max', interval='1d', auto_adjust=True).dropna(subset=['Close'])
        d = d[(d[['Open', 'High', 'Low', 'Close']] > 0).all(axis=1)]
        t = np.array([calendar.timegm(time.strptime(str(i)[:10], '%Y-%m-%d')) for i in d.index])
        np.column_stack([t, d.Open, d.High, d.Low, d.Close, d.Volume]).astype('<f8').tofile(OUT / f"{a['id']}.1d.bin")
        print(a['id'], a['yf'], len(d), str(d.index[0])[:10], str(d.index[-1])[:10], flush=True)

if __name__ == '__main__':
    w = sys.argv[1:] or ['crypto', 'daily']
    if 'crypto' in w: crypto()
    if 'daily' in w: daily()
