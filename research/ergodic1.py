"""Ergodic-1: маленький трансформер, который предсказывает распределение следующей 5-минутной доходности.

Запуск из папки проекта одной командой:   research\\train.cmd
Отдельные шаги:  python research/ergodic1.py train | test | export

Деление строго по времени, между частями неделя зазора. Квантили токенов посчитаны только на train.
test запускается один раз, после выбора модели по validation.
"""
import json, math, sys, time
from datetime import datetime, timezone
from pathlib import Path
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F

HERE = Path(__file__).parent; DATA = HERE / 'data'; OUT = HERE / 'out'; OUT.mkdir(exist_ok=True)
SITE = HERE.parent / 'public' / 'data' / 'quant'
COINS = ['btc', 'eth', 'sol', 'xrp', 'ton']
CTX, H, VOL, VOCAB, SUB = 96, 24, 12, 256, 16
L, D, HEADS = 5, 128, 4
ts = lambda s: datetime.fromisoformat(s).replace(tzinfo=timezone.utc).timestamp()
SPLIT = {'train': (0, ts('2025-07-01')), 'val': (ts('2025-07-08'), ts('2025-12-25')), 'test': (ts('2026-01-01'), ts('2026-12-01'))}
dev = 'cuda' if torch.cuda.is_available() else 'cpu'

def coin(c):
    x = np.fromfile(DATA / f'{c}.5m.bin', '<f8').reshape(-1, 6); t, p = x[:, 0], x[:, 4]
    r = np.diff(np.log(p)); tt = t[1:]; ok = np.diff(t) == 300        # r[i] заканчивается свечой tt[i]
    cs = np.r_[0, np.cumsum(r * r)]; s = np.full(len(r), np.nan); s[VOL:] = np.sqrt(np.maximum((cs[VOL:-1] - cs[:-VOL - 1]) / VOL, 0))
    s = np.maximum(s, 1e-5)                                          # σ̂ только из прошлых 12 шагов
    bad = np.r_[0, np.cumsum(~ok)]
    return dict(t=tt, r=r, s=s, z=r / s, bad=bad, p=p[1:])

class Block(nn.Module):
    def __init__(s, drop):
        super().__init__(); s.n1, s.n2 = nn.LayerNorm(D), nn.LayerNorm(D); s.qkv, s.o = nn.Linear(D, 3 * D), nn.Linear(D, D)
        s.f = nn.Sequential(nn.Linear(D, 4 * D), nn.GELU(), nn.Linear(4 * D, D)); s.d = nn.Dropout(drop); s.p = drop
    def forward(s, x, mask, pk, pv):
        B, T, _ = x.shape
        q, k, v = (a.reshape(B, T, HEADS, D // HEADS).transpose(1, 2) for a in s.qkv(s.n1(x)).chunk(3, -1))
        if pk is not None: k, v = torch.cat([pk, k], 2), torch.cat([pv, v], 2)
        if s.training: y = F.scaled_dot_product_attention(q, k, v, is_causal=True, dropout_p=s.p)
        else: y = (q @ k.transpose(-2, -1) / math.sqrt(D // HEADS) + mask).softmax(-1) @ v
        x = x + s.d(s.o(y.transpose(1, 2).reshape(B, T, D)))
        return x + s.d(s.f(s.n2(x))), k, v

class Ergodic(nn.Module):
    """Вход: токены, час суток, номер монеты, кэш прошлых шагов. Выход: логиты следующего токена и новый кэш."""
    def __init__(s, drop=0.1):
        super().__init__(); s.tok, s.pos = nn.Embedding(VOCAB, D), nn.Embedding(CTX + H, D); s.hour, s.coin = nn.Embedding(24, D), nn.Embedding(len(COINS), D)
        s.b = nn.ModuleList(Block(drop) for _ in range(L)); s.n = nn.LayerNorm(D); s.out = nn.Linear(D, VOCAB); s.d = nn.Dropout(drop)
        for n, p in s.named_parameters():
            if p.dim() > 1: nn.init.normal_(p, 0, 0.02 / (math.sqrt(2 * L) if n.endswith(('o.weight', 'f.2.weight')) else 1))
    def forward(s, tok, hour, coin, past=None):
        B, T = tok.shape; P = 0 if past is None else past.shape[3]
        i = torch.arange(P, P + T, device=tok.device)
        x = s.d(s.tok(tok) + s.pos(i) + s.hour(hour) + s.coin(coin)[:, None])
        mask = None if s.training else (torch.arange(P + T, device=tok.device)[None] > i[:, None]).to(x.dtype) * -1e4
        new = []
        for j, b in enumerate(s.b):
            x, k, v = b(x, mask, None if past is None else past[2 * j], None if past is None else past[2 * j + 1]); new += [k, v]
        return s.out(s.n(x)), (None if s.training else torch.stack(new))

def prepare():
    d = {c: coin(c) for c in COINS}; a, b = SPLIT['train']
    z = np.concatenate([x['z'][(x['t'] < b) & np.isfinite(x['z'])] for x in d.values()])
    edges = np.quantile(z, np.arange(1, VOCAB) / VOCAB); k = np.searchsorted(edges, z, 'right')
    vals = np.zeros((VOCAB, SUB))
    for j in range(VOCAB):
        w = np.sort(z[k == j]); vals[j] = np.quantile(w, (np.arange(SUB) + .5) / SUB) if len(w) else edges[min(j, VOCAB - 2)]
    for x in d.values(): x['tok'] = np.searchsorted(edges, np.nan_to_num(x['z']), 'right')
    return d, edges, vals

def starts(x, part, n):
    a, b = SPLIT[part]; i = np.arange(VOL + 1, len(x['r']) - n)
    return i[(x['t'][i] >= a) & (x['t'][i + n - 1] < b) & (x['bad'][i + n] - x['bad'][i - VOL] == 0)]  # окно без разрывов в данных

def train(steps=14000, B=384, lr=8e-4, drop=0.1):
    torch.manual_seed(1); rng = np.random.default_rng(1); d, edges, vals = prepare(); n = CTX + H + 1
    off = {}; T, Hh = [], []; o = 0
    for c in COINS: off[c] = o; T.append(d[c]['tok']); Hh.append((d[c]['t'] // 3600 % 24).astype(int)); o += len(d[c]['tok'])
    T = torch.tensor(np.concatenate(T), device=dev); Hh = torch.tensor(np.concatenate(Hh), device=dev)
    S = {p: [starts(d[c], p, n) + off[c] for c in COINS] for p in ('train', 'val')}; print({p: [len(x) for x in v] for p, v in S.items()}, flush=True)
    idx = torch.tensor(np.concatenate(S['train']), device=dev); who = torch.tensor(np.concatenate([np.full(len(x), i) for i, x in enumerate(S['train'])]), device=dev)
    vs = [x[::n] for x in S['val']]; vi = torch.tensor(np.concatenate(vs), device=dev); vw = torch.tensor(np.concatenate([np.full(len(x), i) for i, x in enumerate(vs)]), device=dev)
    m = Ergodic(drop).to(dev); np_ = sum(p.numel() for p in m.parameters()); print('параметров', np_, flush=True)
    opt = torch.optim.AdamW(m.parameters(), lr, weight_decay=0.05, betas=(0.9, 0.95)); ar = torch.arange(n, device=dev); best = (9, 0); t0 = time.time(); log = []
    uni = torch.bincount(T[(idx[torch.randint(len(idx), (200000,), device=dev)])], minlength=VOCAB).float(); uni = (uni / uni.sum()).clamp_min(1e-6).log()
    def evaluate():
        m.eval(); s = k = u = 0; per = {}
        with torch.no_grad(), torch.autocast(dev, torch.bfloat16):
            for j in range(0, len(vi), 512):
                w = vi[j:j + 512, None] + ar; x = T[w]; y = m(x[:, :-1], Hh[w[:, 1:]], vw[j:j + 512])[0].float(); l = F.cross_entropy(y.flatten(0, 1), x[:, 1:].flatten(), reduction='none'); s += l.sum().item(); k += l.numel(); u -= uni[x[:, 1:]].sum().item()
        m.train(); return s / k, u / k
    for it in range(1, steps + 1):
        for g in opt.param_groups: g['lr'] = lr * min(1, it / 400) * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * it / steps)))
        j = torch.randint(len(idx), (B,), device=dev); w = idx[j, None] + ar; x = T[w]
        with torch.autocast(dev, torch.bfloat16): y = m(x[:, :-1], Hh[w[:, 1:]], who[j])[0]; loss = F.cross_entropy(y.float().flatten(0, 1), x[:, 1:].flatten())
        opt.zero_grad(set_to_none=True); loss.backward(); nn.utils.clip_grad_norm_(m.parameters(), 1); opt.step()
        if it % 500 == 0:
            v, u = evaluate(); log.append((it, loss.item(), v)); print(f'{it} train {loss.item():.4f} val {v:.4f} частоты токенов {u:.4f} {time.time() - t0:.0f} c', flush=True)
            if v < best[0]: best = (v, it); torch.save({'m': m.state_dict(), 'edges': edges, 'vals': vals, 'val': v, 'uni': u, 'step': it, 'params': np_, 'log': log, 'date': f'{datetime.now(timezone.utc):%Y-%m-%d}'}, OUT / 'ergodic1.pt')
            elif it - best[1] >= 4000: break
    print('лучший шаг', best, flush=True)

def load_model():
    k = torch.load(OUT / 'ergodic1.pt', weights_only=False, map_location=dev); m = Ergodic().to(dev); m.load_state_dict(k['m']); return m.eval(), k

def fast_step(m, tok, hour, c, pre, suf, h):
    """Один шаг для B×N путей. Начало (96 токенов) у всех путей одно, поэтому его кэш не размножается: быстрее и влезает в память."""
    B, N = tok.shape; dh = D // HEADS
    x = m.tok(tok) + m.pos.weight[CTX + h] + m.hour(hour)[:, None] + m.coin(c)[:, None]; new = []
    for j, b in enumerate(m.b):
        q, k, v = (a.view(B, N, HEADS, dh) for a in b.qkv(b.n1(x)).chunk(3, -1)); pk, pv = pre[2 * j], pre[2 * j + 1]
        sk = k[:, :, :, None] if suf is None else torch.cat([suf[j][0], k[:, :, :, None]], 3); sv = v[:, :, :, None] if suf is None else torch.cat([suf[j][1], v[:, :, :, None]], 3); new.append((sk, sv))
        a1 = torch.matmul(q.permute(0, 2, 1, 3), pk.transpose(-2, -1)).permute(0, 2, 1, 3); a2 = torch.matmul(sk, q[..., None])[..., 0]
        w = (torch.cat([a1, a2], -1).float() / math.sqrt(dh)).softmax(-1).to(v.dtype); w1, w2 = w[..., :CTX], w[..., CTX:]
        y = torch.matmul(w1.permute(0, 2, 1, 3), pv).permute(0, 2, 1, 3) + torch.matmul(w2[..., None, :], sv)[..., 0, :]
        x = x + b.o(y.reshape(B, N, D)); x = x + b.f(b.n2(x))
    return m.out(m.n(x)), new

@torch.no_grad()
def rollout(m, edges, vals, tok, hour, c, hist, hours, N):
    """tok B×96, hist B×12 последних доходностей, hours B×24 часы будущих шагов. Возвращает B×N×24 накопленных доходностей."""
    B = len(tok); lg, pre = m(tok, hour, c); p = lg[:, -1:].float().softmax(-1).expand(B, N, VOCAB); hi = hist[:, None].expand(B, N, VOL); cum = torch.zeros(B, N, device=dev); out = []; suf = None
    for h in range(H):
        t = torch.multinomial(p.reshape(B * N, VOCAB), 1).view(B, N); z = vals[t, torch.randint(SUB, (B, N), device=dev)]
        r = z * hi.pow(2).mean(-1).sqrt().clamp_min(1e-5); cum = cum + r; out.append(cum); hi = torch.cat([hi[..., 1:], r[..., None]], -1)
        if h < H - 1: lg, suf = fast_step(m, t, hours[:, h + 1], c, pre, suf, h); p = lg.float().softmax(-1)
    return torch.stack(out, -1)

def check_fast():
    """Быстрый шаг обязан давать те же вероятности, что и сама сеть."""
    m, _ = load_model(); t = torch.randint(0, 256, (3, CTX + 3), device=dev); hr = t % 24; c = torch.tensor([0, 1, 2], device=dev)
    with torch.no_grad():
        full = m(t, hr, c)[0]; _, pre = m(t[:, :CTX], hr[:, :CTX], c); suf = None
        for h in range(3): lg, suf = fast_step(m, t[:, CTX + h, None], hr[:, CTX + h], c, pre, suf, h); d = (lg[:, 0] - full[:, CTX + h]).abs().max().item(); assert d < 1e-3, d
    print('быстрый шаг совпал с сетью', flush=True)

def qt(s, q): x = q * (s.shape[1] - 1); i = int(x); return s[:, i] + (x - i) * (s[:, min(i + 1, s.shape[1] - 1)] - s[:, i])
def log_score(s, x):
    """Та же формула, что logScore в src/quant/engine.ts."""
    n = s.shape[1]; m = s.mean(1); sd = s.std(1, unbiased=False); iqr = (qt(s, .75) - qt(s, .25)) / 1.349; bw = .9 * torch.minimum(sd, torch.where(iqr > 0, iqr, sd)) * n ** -.2
    u = (x[:, None] - s) / bw[:, None]; k = torch.where(u.abs() < 6, torch.exp(-.5 * u * u), 0).sum(1); w = 3 * sd; zz = (x - m) / w
    return torch.log(.99 * k * .3989423 / (n * bw) + .01 * .36755 / (w * (1 + zz * zz / 3) ** 2))

def test(part='test', N=2000):
    check_fast(); torch.manual_seed(7); m, k = load_model(); d, edges, _ = prepare(); vals = torch.tensor(k['vals'], device=dev, dtype=torch.float32); assert np.allclose(edges, k['edges'])
    for ci, c in enumerate(COINS):
        x = d[c]; a, b = SPLIT[part]; t = x['t'] + 300; i = np.where((t % 7200 == 0) & (t >= a) & (t < b - 7200))[0]; i = i[(i >= CTX + VOL) & (i + H < len(t))]; i = i[x['bad'][i + H + 1] - x['bad'][i - CTX - VOL] == 0]; res = []
        for j in range(0, len(i), 5):
            if j % 1000 == 0: print(c, j, len(i), round(time.time()), flush=True)
            w = i[j:j + 5]; g = w[:, None] + np.arange(-CTX + 1, 1); T = torch.tensor(x['tok'][g], device=dev); hr = torch.tensor(((x['t'][g] + 300) // 3600 % 24).astype(int), device=dev); f = w[:, None] + np.arange(1, H + 1)
            hh = torch.tensor((x['t'][f] // 3600 % 24).astype(int), device=dev); hist = torch.tensor(x['r'][w[:, None] + np.arange(-VOL + 1, 1)], device=dev, dtype=torch.float32)
            with torch.autocast(dev, torch.bfloat16): P = rollout(m, edges, vals, T, hr, torch.full((len(w),), ci, device=dev), hist, hh, N).float()
            s = P[:, :, -1].sort(1).values.double(); y = torch.tensor(x['r'][f].sum(1), device=dev); up = (s > 0).double().mean(1); ls = log_score(s, y); ar = torch.arange(N, device=dev).double()
            cr = (s - y[:, None]).abs().mean(1) - ((2 * ar - N + 1) * s).sum(1) / N ** 2; q = torch.stack([qt(s, v) for v in (.025, .1, .25, .5, .75, .9, .975)], 1)
            res += [[int(tt), round(u, 4), round(l, 5), float(f'{cc:.5g}')] + [round(v * 1e6) for v in qq] for tt, u, l, cc, qq in zip(t[w], up.tolist(), ls.tolist(), cr.tolist(), q.tolist())]
        json.dump(res, open(OUT / f'ergo_{part}_{c}.json', 'w')); print(part, c, len(res), 'лог-оценка', round(float(np.mean([r[2] for r in res])), 4), flush=True)

class Wrap(nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, tok, hour, coin, past): lg, new = s.m(tok, hour, coin, past); return lg[:, -1].softmax(-1), new

def export():
    global dev; dev = 'cpu'; m, k = load_model(); SITE.mkdir(parents=True, exist_ok=True); w = Wrap(m).eval(); past = torch.zeros(2 * L, 2, HEADS, 3, D // HEADS); tok = torch.randint(0, 256, (2, 4))
    torch.onnx.export(w, (tok, tok % 24, torch.tensor([0, 1]), past), str(SITE / 'ergodic1.onnx'), dynamo=False, opset_version=17, input_names=['tok', 'hour', 'coin', 'past'], output_names=['prob', 'present'],
                      dynamic_axes={'tok': {0: 'b', 1: 't'}, 'hour': {0: 'b', 1: 't'}, 'coin': {0: 'b'}, 'past': {1: 'b', 3: 'p'}, 'prob': {0: 'b'}, 'present': {1: 'b', 3: 'n'}})
    import onnxruntime as ort
    s = ort.InferenceSession(str(SITE / 'ergodic1.onnx')); x = torch.randint(0, 256, (1, 96)); e = np.zeros((2 * L, 1, HEADS, 0, D // HEADS), np.float32)
    a, pr = s.run(None, {'tok': x.numpy(), 'hour': (x % 24).numpy(), 'coin': np.array([2]), 'past': e}); b = m(x, x % 24, torch.tensor([2]))[0][:, -1].softmax(-1).detach().numpy(); assert np.abs(a - b).max() < 1e-4, 'ONNX расходится с PyTorch'
    meta = dict(name='Ergodic-1', version=f"1.0-{k['date']}", trained=k['date'], params=k['params'], layers=L, d=D, heads=HEADS, ctx=CTX, h=H, vol=VOL, coins=COINS, hours=24, split={p: [f'{datetime.fromtimestamp(max(v, 1502928000), timezone.utc):%Y-%m-%d}' for v in ab] for p, ab in SPLIT.items()},
                valLoss=round(k['val'], 4), uniLoss=round(k['uni'], 4), step=k['step'], edges=[float(f'{v:.6g}') for v in k['edges']], vals=[[float(f'{v:.6g}') for v in row] for row in k['vals']])
    json.dump(meta, open(SITE / 'ergodic1.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':')); print('готово', (SITE / 'ergodic1.onnx').stat().st_size // 1024, 'КБ')

if __name__ == '__main__':
    for a in sys.argv[1:] or ['train', 'test', 'export']: {'train': train, 'test': test, 'val': lambda: test('val'), 'export': export}[a]()
