#!/usr/bin/env python3
"""
Converts the 'Contas.xlsx' workbook (Google Sheets export) into 'contas_db.json' (schema v2)
and writes a validation report comparing recalculated totals with the totals cached in the sheet.

Usage:
  pip install openpyxl
  python scripts/migrate_xlsx_to_json.py Contas.xlsx contas_db.json migration_report.md

Personal rules (names of people, contracts and accounts) live in the optional, git-ignored file
scripts/migration_config.local.json; see scripts/migration_config.example.json for the format.
"""
import calendar
import json
import os
import re
import sys
import uuid
from collections import defaultdict
from datetime import date, datetime, timezone

import openpyxl
from openpyxl.worksheet.formula import ArrayFormula

MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
BLOCKS = {
    'SAÍDAS': 'saidas',
    'ENTRADAS': 'entradas',
    'Investimentos & C.C.': 'investimentos',
    'Emprestados': 'emprestados',
    'Dívidas': 'dividas',
    'Bens & Direitos': 'bensDireitos',
}
SKIP_DESC = {'-', 'Total', 'Saldo', 'Invest.', 'Saldo projetado'}
RATE_LABELS = {'USD/BRL': 'usdBrl', 'BTC/BRL': 'btcBrl'}
EPS = 0.01


def load_local_config():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'migration_config.local.json')
    if not os.path.exists(path):
        return {}
    with open(path, encoding='utf-8') as f:
        return json.load(f)


LOCAL = load_local_config()
INVESTMENT_RENAMES = LOCAL.get('investmentRenames', {})
VINCULOS_BY_TIPO = LOCAL.get('vinculosByTipo', {})
EXTRA_TIPO_RULES = [tuple(r) for r in LOCAL.get('tipoRules', [])]
LOAN_DEBTS = set(LOCAL.get('loanDebts', []))
DATE_IN_DESC_RE = re.compile(r'(?<![\d/])(\d{1,2})/(\d{1,2})(?![\d/])')


def due_day(desc, parcel):
    for m in DATE_IN_DESC_RE.finditer(desc):
        day, month = int(m.group(1)), int(m.group(2))
        if parcel and (day, month) == parcel:
            continue
        if 1 <= day <= 31 and 1 <= month <= 12:
            return day
    return None


def uid():
    return str(uuid.uuid4())


def formula_text(cell):
    v = cell.value
    if isinstance(v, ArrayFormula):
        v = v.text
    return v if isinstance(v, str) and v.startswith('=') else None


def num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def month_end(month_id):
    y, m = map(int, month_id.split('-'))
    return date(y, m, calendar.monthrange(y, m)[1])


def find_header_row_cols(ws):
    cols = {}
    for c in ws[1]:
        if isinstance(c.value, str) and c.value.strip() in BLOCKS:
            cols[BLOCKS[c.value.strip()]] = c.column
    return cols


def find_total_row(ws, desc_col):
    for r in range(2, ws.max_row + 1):
        if str(ws.cell(r, desc_col).value or '').strip() in ('Total', 'Saldo'):
            return r
    raise ValueError(f'{ws.title}: total row not found')


def parse_rates(ws, wsf):
    rates, prices, label_by_cell = {'usdBrl': 0.0, 'btcBrl': 0.0}, {}, {}
    for r in range(20, ws.max_row + 1):
        label = ws.cell(r, 1).value
        value = num(ws.cell(r, 2).value)
        if not isinstance(label, str) or value is None:
            continue
        label = label.strip()
        label_by_cell[f'B{r}'] = label
        if label in RATE_LABELS:
            rates[RATE_LABELS[label]] = value
        else:
            prices[label] = value
    rates['precos'] = prices
    return rates, label_by_cell


TICKER_RE = re.compile(r'GOOGLEFINANCE\(""?([A-Z0-9:]+)""?\)')
REF_RE = re.compile(r'\$?B\$?(\d+)')
DATE_RE = re.compile(r'DATE\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\)')


def parse_investment_formula(formula, label_by_cell):
    """Extracts ticker/quantity from formulas like '=100*B$33*B$31' or GOOGLEFINANCE("ABC")*1.5*B31."""
    if not formula:
        return {}
    labels = [label_by_cell.get(f'B{r}') for r in REF_RE.findall(formula)]
    uses_usd = 'USD/BRL' in labels
    ticker = next((l for l in labels if l and l not in RATE_LABELS), None)
    m = TICKER_RE.search(formula)
    if m and not m.group(1).startswith('CURRENCY'):
        ticker = m.group(1)
    if not ticker:
        if 'BTC/BRL' in labels:
            nums = [float(x) for x in re.findall(r'(?<![A-Z$\d.])(\d+(?:\.\d+)?)(?![\d(])', formula.split('IFERROR')[0])]
            return {'moeda': 'BTC', 'quantidade': nums[0]} if nums else {}
        return {}
    body = re.sub(TICKER_RE, '', formula.split('"),')[0])
    body = re.sub(r'\$?[A-Z]+\$?\d+', '', body)
    nums = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', body)]
    qty = 1.0
    for n in nums:
        qty *= n
    return {'ticker': ticker, 'quantidade': qty, 'moeda': 'USD' if uses_usd else 'BRL'}


PARCEL_RE = re.compile(r'(?<![\d/])(\d{1,3})/(\d{1,3})(?![\d/])')


def parse_parcel(desc):
    """Detects installments ('16/420 - 11/11', 'Geladeira 6/10') while ignoring dates ('Cartão X - 11/11')."""
    m = PARCEL_RE.search(desc)
    if not m:
        return None
    cur, tot = int(m.group(1)), int(m.group(2))
    if cur == 0 or cur > tot:
        return None
    at_start = m.start() == 0
    zero_padded = m.group(1).startswith('0') or m.group(2).startswith('0')
    after_dash = desc[:m.start()].rstrip().endswith('-')
    if tot > 12 or at_start or (not zero_padded and not after_dash):
        return cur, tot
    return None


def infer_tipo(desc, kind):
    d = desc.lower()
    rules = EXTRA_TIPO_RULES + [
        ('cartão', 'Cartão'), ('apto -', 'Aluguel'), ('proventos', 'Proventos'),
        ('salário', 'Salário'), ('va', 'VA/VR'), ('psic', 'Saúde'), ('neuro', 'Saúde'), ('consórcio', 'Consórcio'),
        ('financ', 'Financiamento'), ('emp.', 'Empréstimos'), ('contas casa', 'Moradia'),
    ]
    for key, tipo in rules:
        if d.startswith(key) or (len(key) > 3 and key in d):
            return tipo
    return 'Receita' if kind == 'entrada' else 'Geral'


def clean_tipo(raw, desc, kind):
    t = str(raw or '').strip()
    return t if t and t != '-' else infer_tipo(desc, kind)


def parse_month(ws, wsf, label, keep_empty):
    mon, yy = label.split()
    month_id = f'20{yy}-{MONTHS.index(mon) + 1:02d}'
    cols = find_header_row_cols(ws)
    total_row = find_total_row(ws, cols['saidas'])
    rates, label_by_cell = parse_rates(ws, wsf)
    end = month_end(month_id)
    month = {k: [] for k in BLOCKS.values()}
    warnings = []

    def flow(kind, key):
        c = cols[key]
        has_tipo = c > 1 and str(ws.cell(1, c - 1).value or '').strip() == 'Tipo'
        desc_col = c
        val_col = desc_col + 1
        pago_col = val_col + 1 if str(ws.cell(1, val_col + 1).value or '').strip() == 'Pago' else None
        for r in range(2, total_row):
            desc = ws.cell(r, desc_col).value
            if desc is None or str(desc).strip() in SKIP_DESC:
                continue
            desc = str(desc).strip()
            raw_val = ws.cell(r, val_col).value
            valor = num(raw_val)
            if valor is None and raw_val not in (None, ''):
                warnings.append(f'{key} "{desc}": non-numeric value {raw_val!r}')
                valor = 0.0
            valor = valor or 0.0
            if valor == 0 and not keep_empty:
                continue
            if valor < 0:
                warnings.append(f'{key} "{desc}": negative value {valor}')
            pago = bool(ws.cell(r, pago_col).value) if pago_col else True
            item = {
                'id': uid(), 'kind': kind,
                'tipo': clean_tipo(ws.cell(r, c - 1).value if has_tipo else None, desc, kind),
                'descricao': desc, 'valor': round(valor, 2), 'pago': pago if valor else False,
            }
            parcel = parse_parcel(desc)
            if parcel:
                item['parcelaAtual'], item['parcelaTotal'] = parcel
            if kind == 'saida' and item['tipo'] in VINCULOS_BY_TIPO:
                item['vinculos'] = [dict(v) for v in VINCULOS_BY_TIPO[item['tipo']]]
            month[key].append(item)

    flow('saida', 'saidas')
    flow('entrada', 'entradas')

    c = cols['investimentos']
    has_liq = str(ws.cell(1, c + 1).value or '').startswith('Liquidez')
    val_col = c + 2 if has_liq else c + 1
    for r in range(2, total_row):
        raw_nome = ws.cell(r, c).value
        if raw_nome is None or str(raw_nome).strip() in SKIP_DESC:
            continue
        # RSU tranches were named by their vesting date in 2025/2026 sheets.
        vest = raw_nome.date() if isinstance(raw_nome, datetime) else None
        nome = f'RSU {vest:%m/%Y}' if vest else str(raw_nome).strip()
        valor = num(ws.cell(r, val_col).value) or 0.0
        if valor == 0 and not keep_empty:
            continue
        inv = {'id': uid(), 'nome': nome, 'valorBrl': round(valor, 2), 'liquidezDias': 0}
        if has_liq:
            lf = formula_text(wsf.cell(r, c + 1)) or ''
            dm = DATE_RE.search(lf)
            if dm:
                inv['vencimento'] = date(*map(int, dm.groups())).isoformat()
            else:
                inv['liquidezDias'] = int(num(ws.cell(r, c + 1).value) or 0)
        if vest:
            inv['vencimento'] = vest.isoformat()
        inv.update(parse_investment_formula(formula_text(wsf.cell(r, val_col)), label_by_cell))
        # Inline GOOGLEFINANCE tickers have no price cell; back out the price from the cached value.
        tk, qty = inv.get('ticker'), inv.get('quantidade')
        if tk and qty and valor and tk not in rates['precos']:
            fx = rates['usdBrl'] if inv.get('moeda') == 'USD' else 1.0
            if fx:
                rates['precos'][tk] = round(valor / (qty * fx), 4)
        is_rsu_tranche = vest or re.match(r'^RSU \d{2}$', nome)
        unvested = re.search(r'n[aã]o concedida', nome, re.I) or (
            is_rsu_tranche and inv.get('vencimento') and date.fromisoformat(inv['vencimento']) > end)
        inv['contaNoSaldo'] = not unvested
        inv['nome'] = INVESTMENT_RENAMES.get(nome, nome)
        if is_rsu_tranche and inv.get('vencimento'):
            inv['vestingEm'] = inv['vencimento']
        month['investimentos'].append(inv)

    def simple(key, extra=None):
        c = cols[key]
        for r in range(2, total_row):
            desc = ws.cell(r, c).value
            if desc is None:
                continue
            desc = str(desc).strip()
            valor = num(ws.cell(r, c + 1).value)
            if desc == 'Invest.' and key == 'bensDireitos':
                invest_line[0] = valor or 0.0
            if desc in SKIP_DESC or valor is None:
                continue
            if valor < 0:
                warnings.append(f'{key} "{desc}": negative value {valor} kept as-is (credit)')
            item = {'id': uid(), 'descricao': desc, 'valor': round(valor, 2)}
            if extra:
                item.update(extra(desc))
            month[key].append(item)

    invest_line = [0.0]
    simple('emprestados')
    simple('dividas', lambda d: {'categoria': 'Cartão' if 'Cartão' in d else (
        'Empréstimo' if d in LOAN_DEBTS or d.startswith('Emp') else 'Financiamento')})
    simple('bensDireitos')

    cached = read_cached_totals(ws, cols, total_row)
    if cached['bensDireitos'] is not None:
        cached['bensDireitos'] -= invest_line[0]
    cached['investLine'] = invest_line[0]
    return {
        'id': month_id, 'label': label,
        'updatedAt': datetime.now(timezone.utc).isoformat(),
        'rates': rates, **month,
    }, cached, warnings


def read_cached_totals(ws, cols, total_row):
    def at(key, offset):
        return num(ws.cell(total_row, cols[key] + offset).value)

    new_layout = cols['saidas'] > 1
    inv_off = 2 if str(ws.cell(1, cols['investimentos'] + 1).value or '').startswith('Liquidez') else 1
    saldo = None
    for c in range(cols['bensDireitos'] + 2, ws.max_column + 1):
        if num(ws.cell(total_row, c).value) is not None:
            saldo = num(ws.cell(total_row, c).value)
            break
    return {
        'saidas': at('saidas', 1), 'entradas': at('entradas', 1), 'investimentos': at('investimentos', inv_off),
        'emprestados': at('emprestados', 1), 'dividas': at('dividas', 1), 'bensDireitos': at('bensDireitos', 1),
        'saldoProjetado': saldo, 'newLayout': new_layout,
    }


def summarize(m):
    s = lambda xs, k='valor': sum(x[k] for x in xs)
    inv_all = s(m['investimentos'], 'valorBrl')
    inv_saldo = sum(x['valorBrl'] for x in m['investimentos'] if x['contaNoSaldo'])
    return {
        'saidas': s(m['saidas']), 'entradas': s(m['entradas']),
        'entradasPagas': sum(x['valor'] for x in m['entradas'] if x['pago']),
        'investimentos': inv_all, 'investimentosSaldo': inv_saldo,
        'emprestados': s(m['emprestados']), 'dividas': s(m['dividas']), 'bensDireitos': s(m['bensDireitos']),
        'saldoProjetado': inv_saldo + s(m['bensDireitos']) + s(m['emprestados']) - s(m['dividas']),
    }


NORMALIZE_RE = re.compile(r'(\d{1,3}/\d{1,3}(/\d{2,4})?)|(\b\d{1,2}\s+[a-z]{3}\b)|deb auto|déb auto|[-–]', re.I)


def norm_key(item):
    return (item['kind'], item['tipo'], re.sub(r'\s+', ' ', NORMALIZE_RE.sub(' ', item['descricao'])).strip().lower())


def shift_month(month_id, delta):
    y, m = map(int, month_id.split('-'))
    idx = y * 12 + (m - 1) + delta
    return f'{idx // 12}-{idx % 12 + 1:02d}'


def derive_recurrences(months, window=4, min_hits=3):
    recent = months[-window:]
    hits = defaultdict(list)
    for m in recent:
        for it in m['saidas'] + m['entradas']:
            hits[norm_key(it)].append(it)
    recs = []
    last = months[-1]
    for it in last['saidas'] + last['entradas']:
        key = norm_key(it)
        seen = hits[key]
        if len({id(x) for x in seen}) < min_hits and not it.get('parcelaTotal'):
            continue
        values = [x['valor'] for x in seen if x['valor']]
        fixed = len(values) >= 3 and max(values[-3:]) - min(values[-3:]) < EPS
        rec = {
            'id': uid(), 'kind': it['kind'], 'tipo': it['tipo'],
            'descricao': re.sub(r'\s+', ' ', NORMALIZE_RE.sub(' ', it['descricao'])).strip() or it['tipo'],
            'valorFixo': values[-1] if fixed else None,
            'ativo': True,
            'updatedAt': datetime.now(timezone.utc).isoformat(),
        }
        if it.get('parcelaTotal'):
            rec['mesInicial'] = shift_month(last['id'], 1 - it['parcelaAtual'])
            rec['parcelaTotal'] = it['parcelaTotal']
        if it.get('vinculos'):
            rec['vinculos'] = it['vinculos']
        day = due_day(it['descricao'], (it.get('parcelaAtual'), it.get('parcelaTotal')) if it.get('parcelaTotal') else None)
        if day:
            rec['diaVencimento'] = day
            it['diaVencimento'] = day
        recs.append(rec)
        it['recorrenciaId'] = rec['id']
    return recs


def fmt(v):
    return '—' if v is None else f'{v:,.2f}'


def build_report(rows, warnings, months, recs):
    out = ['# Migration report', '',
           'Recalculated totals (from items) vs totals cached in the sheet. Only differences > 0.01 are listed.', '',
           '| Month | Field | Sheet | Recalculated | Diff | Likely cause |', '|---|---|---|---|---|---|']
    for label, field, sheet, calc, cause in rows:
        out.append(f'| {label} | {field} | {fmt(sheet)} | {fmt(calc)} | {fmt(None if sheet is None else calc - sheet)} | {cause} |')
    out += ['', '## Installments detected', '']
    seen = set()
    for m in months[-3:]:
        for it in m['saidas'] + m['entradas']:
            if it.get('parcelaTotal') and it['descricao'] not in seen:
                seen.add(it['descricao'])
                out.append(f"- {m['label']}: `{it['descricao']}` → {it['parcelaAtual']}/{it['parcelaTotal']}")
    out += ['', '## Investments excluded from Saldo projetado (unvested)', '']
    for m in months[-3:]:
        for inv in m['investimentos']:
            if not inv['contaNoSaldo']:
                out.append(f"- {m['label']}: {inv['nome']} = {fmt(inv['valorBrl'])}")
    out += ['', '## Investments with ticker (auto-priced)', '']
    for inv in months[-1]['investimentos']:
        if inv.get('ticker') or inv.get('moeda') == 'BTC':
            out.append(f"- {inv['nome']}: {inv.get('quantidade')} × {inv.get('ticker', 'BTC')} ({inv.get('moeda')})")
    out += ['', '## Recurrences derived from the last 4 months', '']
    for r in recs:
        p = f" parcelas desde {r['mesInicial']} ({r['parcelaTotal']}x)" if r.get('parcelaTotal') else ''
        d = f" vence dia {r['diaVencimento']}" if r.get('diaVencimento') else ''
        out.append(f"- [{r['kind']}] {r['tipo']} / {r['descricao']}: {fmt(r['valorFixo']) if r['valorFixo'] else 'variável'}{p}{d}")
    out += ['', '## Warnings', ''] + [f'- {w}' for w in warnings]
    return '\n'.join(out) + '\n'


def compare(label, calc, cached):
    rows = []
    checks = [
        ('saidas', -calc['saidas'] if cached['saidas'] is not None and cached['saidas'] < 0 else calc['saidas'], 'formula/row range'),
        ('investimentos', calc['investimentos'], 'sum range skips rows (e.g. M3:M28 drops M2)'),
        ('emprestados', calc['emprestados'], 'sum range'),
        ('dividas', -calc['dividas'], 'sum range'),
        ('bensDireitos', calc['bensDireitos'], 'sheet sum range (Invest. line already removed)'),
    ]
    for field, value, cause in checks:
        sheet = cached[field]
        if sheet is None:
            rows.append((label, field, None, value, 'total missing in sheet'))
        elif abs(sheet - value) > EPS:
            rows.append((label, field, sheet, value, cause))
    ent = cached['entradas']
    if ent is None:
        rows.append((label, 'entradas', None, calc['entradas'], 'total missing in sheet'))
    elif abs(ent - calc['entradas']) > EPS:
        cause = 'sheet sums only paid entries' if abs(ent - calc['entradasPagas']) <= EPS else 'formula/row range'
        rows.append((label, 'entradas', ent, calc['entradas'], cause))
    sp = cached['saldoProjetado']
    if sp is None or abs(sp - calc['saldoProjetado']) > EPS:
        with_unvested = calc['saldoProjetado'] + calc['investimentos'] - calc['investimentosSaldo']
        if sp is None:
            cause = 'total missing in sheet'
        elif abs(sp - with_unvested) <= 1:
            cause = 'sheet counted unvested RSU in the balance'
        elif abs(sp - calc['saldoProjetado'] - cached['investLine']) <= 1:
            cause = 'sheet counted investments twice (Invest. line not subtracted)'
        elif sp < calc['saldoProjetado']:
            cause = 'sheet subtracted investments that count (double subtraction or skipped rows)'
        else:
            cause = 'other: check items'
        rows.append((label, 'saldoProjetado', sp, calc['saldoProjetado'], cause))
    return rows


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    wb_v = openpyxl.load_workbook(sys.argv[1], data_only=True)
    wb_f = openpyxl.load_workbook(sys.argv[1])
    sheets = [n for n in wb_v.sheetnames if len(n.split()) == 2 and n.split()[0] in MONTHS]
    sheets.sort(key=lambda n: (n.split()[1], MONTHS.index(n.split()[0])))
    months, rows, warnings = [], [], []
    for i, name in enumerate(sheets):
        keep_empty = i >= len(sheets) - 2
        m, cached, warns = parse_month(wb_v[name], wb_f[name], name, keep_empty)
        months.append(m)
        warnings += [f'{name}: {w}' for w in warns]
        rows += compare(name, summarize(m), cached)
    recs = derive_recurrences(months)
    payload = {
        'schemaVersion': 2,
        'exportedAt': datetime.now(timezone.utc).isoformat(),
        'deviceTag': 'Migracao-Planilha',
        'months': months,
        'recorrencias': recs,
    }
    with open(sys.argv[2], 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    with open(sys.argv[3], 'w', encoding='utf-8') as f:
        f.write(build_report(rows, warnings, months, recs))
    print(f'{len(months)} months, {len(recs)} recurrences, {len(rows)} diffs, {len(warnings)} warnings')


if __name__ == '__main__':
    main()
