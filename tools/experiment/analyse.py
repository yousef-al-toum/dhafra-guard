"""Analyse the staged A/B experiment (manual workflow vs Dhafra Guard).

Reads docs/evidence/experiment-sheet.csv (one row per trial) and docs/evidence/inventory-sheet.csv
(one row per staged item), prints a summary, writes docs/evidence/RESULTS.md and, if matplotlib is
installed, docs/evidence/results-chart.png. The decision rule is the one pre-registered in
docs/evidence/EXPERIMENT_PROTOCOL.md; this script only applies it.

Usage:
  python -P tools/experiment/analyse.py [--sheet CSV] [--inventory CSV] [--out-md MD] [--out-png PNG]

Times may be written as minutes (4.5) or as m:ss (4:30). Lines starting with # are ignored.
This is a staged experiment with placed items. It says nothing about real-world clean-up results.
"""
import argparse, csv, math, os, statistics, sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EV = os.path.join(REPO, 'docs', 'evidence')
NUM = ['items_placed', 'items_found', 'items_missed', 'false_reports', 'messages', 'system_actions',
       'items_recovered', 'items_left_on_plot', 'weight_recovered_g', 'ai_boxes_kept', 'ai_boxes_rejected', 'boxes_drawn']
TIMES = ['t_first_report_min', 't_all_reported_min', 't_assigned_min', 't_verified_clean_min']
LABEL = {'items_found': 'Items found', 'items_missed': 'Items missed', 'false_reports': 'False reports',
         't_first_report_min': 'Time to first report (min)', 't_all_reported_min': 'Time to all reported (min)',
         't_assigned_min': 'Time to assign (min)', 't_verified_clean_min': 'Time to verified clean (min)',
         'messages': 'Messages between people', 'system_actions': 'System actions (audit log or sheet edits)',
         'items_recovered': 'Items recovered', 'items_left_on_plot': 'Items left after "verified clean"',
         'weight_recovered_g': 'Weight recovered (g)', 'ai_boxes_kept': 'Smart Vision boxes kept (B)',
         'ai_boxes_rejected': 'Smart Vision boxes rejected (B)', 'boxes_drawn': 'Boxes drawn by the reviewer (B)'}
# Pre-registered tolerance for "finds at least as many": B may find up to this many fewer items than A.
FIND_MARGIN = 2


def rows(path):
    if not os.path.exists(path):
        return []
    with open(path, newline='', encoding='utf-8-sig') as f:
        return [r for r in csv.DictReader(l for l in f if l.strip() and not l.lstrip().startswith('#'))
                if any((v or '').strip() for v in r.values())]


def num(v):
    v = (v or '').strip()
    if not v:
        return None
    if ':' in v:
        m, s = v.split(':', 1)
        return int(m) + int(s) / 60
    return float(v)


def load_trials(path):
    out = []
    for r in rows(path):
        t = dict(r)
        t['method'] = (r.get('method') or '').strip().upper()
        if t['method'] not in ('A', 'B'):
            sys.exit(f"Trial {r.get('trial_id')}: method must be A or B, got {r.get('method')!r}")
        for k in NUM + TIMES:
            try:
                t[k] = num(r.get(k))
            except ValueError:
                sys.exit(f"Trial {r.get('trial_id')}: {k} is not a number or m:ss: {r.get(k)!r}")
        out.append(t)
    return out


def check_inventory(trials, inv):
    """Cross-check found counts in the trial sheet against the item-by-item inventory."""
    notes = []
    if not inv:
        return notes
    yes = lambda v: (v or '').strip().lower() in ('1', 'y', 'yes', 'true', 'x')
    for t in trials:
        lay = (t.get('layout') or '').strip()
        items = [i for i in inv if (i.get('layout') or '').strip() == lay]
        if not items:
            continue
        found = sum(yes(i.get(f"found_{t['method']}")) for i in items)
        if t['items_placed'] is not None and int(t['items_placed']) != len(items):
            notes.append(f"Trial {t['trial_id']}: items_placed {int(t['items_placed'])} but the inventory lists {len(items)} items for layout {lay}.")
        if t['items_found'] is not None and int(t['items_found']) != found:
            notes.append(f"Trial {t['trial_id']}: items_found {int(t['items_found'])} but the inventory marks {found} as found_{t['method']} for layout {lay}.")
    return notes


def pairs_of(trials):
    by = {}
    for t in trials:
        by.setdefault((t.get('pair_id') or '').strip(), {})[t['method']] = t
    return {p: v for p, v in by.items() if p and 'A' in v and 'B' in v}


def rule(pairs):
    """The pre-registered decision rule (see EXPERIMENT_PROTOCOL.md, section 'Pre-registered claim')."""
    n = len(pairs)
    need = n if n <= 2 else math.ceil(0.75 * n)
    checks = {
        'P1': ('B finds at least as many items as A, minus ' + str(FIND_MARGIN),
               lambda a, b: None if None in (a['items_found'], b['items_found']) else b['items_found'] >= a['items_found'] - FIND_MARGIN),
        'P2': ('B leaves no more items on the plot after "verified clean" than A',
               lambda a, b: None if None in (a['items_left_on_plot'], b['items_left_on_plot']) else b['items_left_on_plot'] <= a['items_left_on_plot']),
        'P3': ('B needs at most half the messages between people that A needs',
               lambda a, b: None if None in (a['messages'], b['messages']) else b['messages'] <= a['messages'] / 2),
        'S1': ('B reaches verified clean faster than A',
               lambda a, b: None if None in (a['t_verified_clean_min'], b['t_verified_clean_min']) else b['t_verified_clean_min'] < a['t_verified_clean_min']),
    }
    res = {}
    for key, (text, fn) in checks.items():
        per = {p: fn(v['A'], v['B']) for p, v in sorted(pairs.items())}
        held = sum(1 for x in per.values() if x is True)
        missing = sum(1 for x in per.values() if x is None)
        res[key] = {'text': text, 'per_pair': per, 'held': held, 'pairs': n, 'need': need,
                    'passed': (held >= need) if n and not missing else None}
    prim = [res[k]['passed'] for k in ('P1', 'P2', 'P3')]
    res['primary'] = None if (not n or None in prim) else all(prim)
    return res


def fmt(v, d=1):
    if v is None:
        return '-'
    return str(int(v)) if float(v).is_integer() else f'{v:.{d}f}'


def mean(vals):
    vals = [v for v in vals if v is not None]
    return statistics.mean(vals) if vals else None


def verdict(x):
    return {True: 'PASSED', False: 'FAILED', None: 'NOT DECIDED (missing data)'}[x]


def build(trials, inv, notes):
    pairs = pairs_of(trials)
    r = rule(pairs)
    n = len(pairs)
    L = ['# Results: staged experiment, manual workflow (A) vs Dhafra Guard (B)', '',
         'This is a **staged experiment**: the team placed safe, numbered items on a marked plot and removed them all afterwards. '
         'It compares two ways of finding, reporting, assigning and confirming clean-up of those items. '
         'It does not measure real-world litter, real clean-up results or any agency\'s performance.', '',
         'Protocol and pre-registered claim: [`EXPERIMENT_PROTOCOL.md`](EXPERIMENT_PROTOCOL.md). '
         'Raw data: [`experiment-sheet.csv`](experiment-sheet.csv), [`inventory-sheet.csv`](inventory-sheet.csv). '
         'Generated by `tools/experiment/analyse.py`.', '']
    if n == 0:
        L += ['No complete A/B pair yet: each pair needs one A trial and one B trial with the same `pair_id`.', '']
    elif n == 1:
        L += ['**Reduced version:** one A/B pair only. The decision rule is applied to that single pair; read it as one comparison, not a trend.', '']
    L += ['## Trials', '', '| Trial | Pair | Plot | Layout | Method | Order | Placed | Found | Missed | False | First report | All reported | Assigned | Verified clean | Messages | System actions | Recovered | Left on plot | Weight (g) |',
          '|' + '---|' * 19]
    for t in trials:
        L.append('| ' + ' | '.join([t.get('trial_id', ''), t.get('pair_id', ''), t.get('plot', ''), t.get('layout', ''), t['method'], t.get('order_in_day', '')] +
                                   [fmt(t[k]) for k in ['items_placed', 'items_found', 'items_missed', 'false_reports'] + TIMES + ['messages', 'system_actions', 'items_recovered', 'items_left_on_plot', 'weight_recovered_g']]) + ' |')
    L += ['', 'Times are minutes from the start signal. A = manual (chat messages and a spreadsheet). B = Dhafra Guard (photos, Smart Vision, cases, field app, after photo).', '',
          '## Means by method', '', '| Measure | A manual | B Dhafra Guard | B minus A |', '|---|---|---|---|']
    for k in ['items_found', 'items_missed', 'false_reports'] + TIMES + ['messages', 'system_actions', 'items_recovered', 'items_left_on_plot', 'weight_recovered_g', 'ai_boxes_kept', 'ai_boxes_rejected', 'boxes_drawn']:
        a = mean(t[k] for t in trials if t['method'] == 'A'); b = mean(t[k] for t in trials if t['method'] == 'B')
        L.append(f"| {LABEL[k]} | {fmt(a)} | {fmt(b)} | {fmt(b - a) if None not in (a, b) else '-'} |")
    if pairs:
        L += ['', '## Differences within each pair (B minus A)', '', '| Pair | Found | Left on plot | Messages | Time to verified clean (min) |', '|---|---|---|---|---|']
        for p, v in sorted(pairs.items()):
            d = lambda k: fmt(v['B'][k] - v['A'][k]) if None not in (v['A'][k], v['B'][k]) else '-'
            L.append(f"| {p} | {d('items_found')} | {d('items_left_on_plot')} | {d('messages')} | {d('t_verified_clean_min')} |")
    L += ['', '## Pre-registered decision rule', '',
          f"Complete pairs: {n}. Each check must hold in {r['P1']['need'] if n else '-'} of {n} pairs.", '',
          '| Check | Held in pairs | Result |', '|---|---|---|']
    for k in ('P1', 'P2', 'P3', 'S1'):
        c = r[k]
        L.append(f"| {k}. {c['text']} | {c['held']} of {c['pairs']} | {verdict(c['passed'])} |")
    L += ['', f"**Primary claim (P1, P2 and P3 together): {verdict(r['primary'])}.** S1 (time) is a secondary prediction and is reported either way.", '']
    if notes:
        L += ['## Data checks', ''] + [f'- {x}' for x in notes] + ['']
    L += ['## Limits', '', '- Staged items on small plots, run by the project team, over one or two days. Not a field trial.',
          '- The team built B, so it may be more practised with B. The protocol rotates roles and alternates order to reduce this; it does not remove it.',
          '- No drone was used. B used phone photos from standing height or a raised phone.', '']
    return '\n'.join(L), r


def chart(trials, path):
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
    except ImportError:
        print('matplotlib not installed: skipped the chart.')
        return False
    keys = [('items_found', 'Items found'), ('items_left_on_plot', 'Left after\n"verified clean"'), ('messages', 'Messages\nbetween people'), ('t_verified_clean_min', 'Minutes to\nverified clean')]
    a = [mean(t[k] for t in trials if t['method'] == 'A') or 0 for k, _ in keys]
    b = [mean(t[k] for t in trials if t['method'] == 'B') or 0 for k, _ in keys]
    fig, ax = plt.subplots(figsize=(8, 4.2), dpi=150)
    x = range(len(keys)); w = 0.38
    ba = ax.bar([i - w / 2 for i in x], a, w, label='A manual', color='#8A9499')
    bb = ax.bar([i + w / 2 for i in x], b, w, label='B Dhafra Guard', color='#006588')
    for bars in (ba, bb):
        for r_ in bars:
            ax.annotate(fmt(r_.get_height()), (r_.get_x() + r_.get_width() / 2, r_.get_height()), ha='center', va='bottom', fontsize=8, xytext=(0, 2), textcoords='offset points')
    ax.set_xticks(list(x)); ax.set_xticklabels([l for _, l in keys], fontsize=9)
    ax.spines[['top', 'right']].set_visible(False)
    ax.set_title('Staged experiment: mean per trial, A manual vs B Dhafra Guard', fontsize=10, loc='left')
    ax.legend(frameon=False, fontsize=9)
    fig.text(0.01, 0.01, 'Staged items on a marked plot. Not a measure of real-world clean-up.', fontsize=7, color='#555555')
    fig.tight_layout(rect=(0, 0.04, 1, 1))
    fig.savefig(path); plt.close(fig)
    return True


def main():
    ap = argparse.ArgumentParser(description='Analyse the staged A/B experiment.')
    ap.add_argument('--sheet', default=os.path.join(EV, 'experiment-sheet.csv'))
    ap.add_argument('--inventory', default=os.path.join(EV, 'inventory-sheet.csv'))
    ap.add_argument('--out-md', default=os.path.join(EV, 'RESULTS.md'))
    ap.add_argument('--out-png', default=os.path.join(EV, 'results-chart.png'))
    a = ap.parse_args()
    trials = load_trials(a.sheet)
    if not trials:
        sys.exit(f'No trials in {a.sheet} yet. Fill in one row per trial first.')
    inv = rows(a.inventory)
    notes = check_inventory(trials, inv)
    md, r = build(trials, inv, notes)
    if chart(trials, a.out_png):
        md += f'\n![Means per trial, A vs B]({os.path.basename(a.out_png)})\n'
    open(a.out_md, 'w', encoding='utf-8').write(md)
    print('Staged experiment (placed items, not real-world clean-up).')
    print(f'Trials: {len(trials)}, complete A/B pairs: {r["P1"]["pairs"]}')
    for k in ('P1', 'P2', 'P3', 'S1'):
        c = r[k]; print(f"  {k} {c['text']}: held in {c['held']} of {c['pairs']} -> {verdict(c['passed'])}")
    print(f"Primary claim: {verdict(r['primary'])}")
    for x in notes:
        print('Check:', x)
    print(f'Wrote {a.out_md}')


if __name__ == '__main__':
    main()
