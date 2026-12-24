#!/usr/bin/env python3
"""Snapshot de fundamentos do Warren IA a partir da CVM (dados abertos).

Fonte oficial e gratuita: FCA (mapa ticker -> companhia), ITR e DFP
(demonstrações consolidadas). Sem chave, sem custo. O snapshot cobre os
papéis de data-pro/index.json que são companhias abertas brasileiras;
BDR/ETF/FII ficam fora e aparecem como "sem dados" no app — nada é
inventado. Rode de novo a cada temporada de balanços para atualizar.

Uso: python3 scripts/build_fundamentos.py [--cache /tmp/cvm]
"""
import csv, io, json, os, sys, urllib.request, zipfile
from datetime import date, datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else '/tmp/cvm'
BASE = 'https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/{}/DADOS/{}'
YEAR = date.today().year

def fetch_zip(kind, name):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path) or os.path.getsize(path) < 1000:
        url = BASE.format(kind, name)
        print('baixando', url)
        urllib.request.urlretrieve(url, path)
    return zipfile.ZipFile(path)

def rows(zf, member):
    raw = zf.read(member)
    text = raw.decode('iso-8859-1')
    return csv.DictReader(io.StringIO(text), delimiter=';')

def num(v):
    try:
        return float(str(v).replace('.', '').replace(',', '.')) if ',' in str(v) else float(v)
    except (TypeError, ValueError):
        return None

def scale(row):
    return 1000.0 if (row.get('ESCALA_MOEDA') or '').upper().startswith('MIL') else 1.0

# --- mapa ticker -> companhia (FCA) ---
tickers = json.load(open(os.path.join(ROOT, 'data-pro/index.json')))['tickers']
fca = fetch_zip('FCA', f'fca_cia_aberta_{YEAR}.zip')
ticker_cnpj, ticker_name = {}, {}
for r in rows(fca, f'fca_cia_aberta_valor_mobiliario_{YEAR}.csv'):
    code = (r.get('Codigo_Negociacao') or '').strip().upper()
    if code in tickers and not (r.get('Data_Fim_Negociacao') or '').strip():
        ticker_cnpj[code] = r['CNPJ_Companhia'].strip()
        ticker_name[code] = (r.get('Nome_Empresarial') or '').strip().title()
cnpjs = set(ticker_cnpj.values())
print(f'{len(ticker_cnpj)}/{len(tickers)} papéis mapeados para companhias CVM')

# --- contas consolidadas: DRE (fluxo YTD) e BPP/BPA (estoque) ---
# Bancos têm plano de contas próprio: lucro é 3.09 e PL é 2.08.
# Por isso a conta é casada também pela descrição, não só pelo código.
DRE_ACCOUNTS = {'3.01': 'receita', '3.11.01': 'lucro', '3.11': 'lucro_alt',
                '3.09.01': 'lucro', '3.09': 'lucro_alt'}
BPP_ACCOUNTS = {'2.01.04': 'div_cp', '2.02.01': 'div_lp'}
BPA_ACCOUNTS = {'1.01.01': 'caixa'}

def collect(kind, year, suffix, accounts, ytd_only):
    """Retorna {cnpj: {dt_refer: {campo: valor}}} só do exercício atual."""
    zf = fetch_zip(kind, f'{kind.lower()}_cia_aberta_{year}.zip')
    member = f'{kind.lower()}_cia_aberta_{suffix}_con_{year}.csv'
    out = {}
    for r in rows(zf, member):
        cnpj = (r.get('CNPJ_CIA') or '').strip()
        if cnpj not in cnpjs:
            continue
        if (r.get('ORDEM_EXERC') or '').strip().upper() not in ('ÚLTIMO', 'ULTIMO'):
            continue
        conta = (r.get('CD_CONTA') or '').strip()
        desc = (r.get('DS_CONTA') or '').strip().lower()
        if suffix == 'BPP' and 'patrim' in desc and 'l' in desc and 'consolidado' in desc \
                and conta in ('2.03', '2.08'):
            field = 'pl'
        elif conta in accounts:
            field = accounts[conta]
        else:
            continue
        if ytd_only:
            ini = (r.get('DT_INI_EXERC') or '').strip()
            if not ini.endswith('-01-01'):
                continue  # só acumulado do ano, não o trimestre isolado
        v = num(r.get('VL_CONTA'))
        if v is None:
            continue
        ref = (r.get('DT_REFER') or '').strip()
        out.setdefault(cnpj, {}).setdefault(ref, {})[field] = v * scale(r)
    return out

def latest(d, cnpj):
    refs = sorted((d.get(cnpj) or {}).keys())
    return (refs[-1], d[cnpj][refs[-1]]) if refs else (None, {})

def at_ref(d, cnpj, ref):
    return (d.get(cnpj) or {}).get(ref, {})

itr_dre = collect('ITR', YEAR, 'DRE', DRE_ACCOUNTS, True)
itr_dre_prev = collect('ITR', YEAR - 1, 'DRE', DRE_ACCOUNTS, True)
dfp_dre = collect('DFP', YEAR - 1, 'DRE', DRE_ACCOUNTS, True)
itr_bpp = collect('ITR', YEAR, 'BPP', BPP_ACCOUNTS, False)
itr_bpa = collect('ITR', YEAR, 'BPA', BPA_ACCOUNTS, False)

# --- número de ações (composição do capital, ITR) ---
shares = {}
zf = fetch_zip('ITR', f'itr_cia_aberta_{YEAR}.zip')
for r in rows(zf, f'itr_cia_aberta_composicao_capital_{YEAR}.csv'):
    cnpj = (r.get('CNPJ_CIA') or '').strip()
    if cnpj not in cnpjs:
        continue
    total = num(r.get('QT_ACAO_TOTAL_CAP_INTEGR')) or 0
    tesouro = num(r.get('QT_ACAO_TOTAL_TESOURO')) or 0
    ref = (r.get('DT_REFER') or '').strip()
    if total > 0 and (cnpj not in shares or ref > shares[cnpj][0]):
        shares[cnpj] = (ref, total - tesouro)

def lucro(d):
    return d.get('lucro', d.get('lucro_alt'))

out = {}
for ticker, cnpj in sorted(ticker_cnpj.items()):
    ref, dre = latest(itr_dre, cnpj)
    if not ref:
        ref, dre = latest(dfp_dre, cnpj)
        prev_ref = None
        ttm = lucro(dre)
        receita_ttm = dre.get('receita')
        ytd, ytd_prev = None, None
    else:
        prev_ref = f'{int(ref[:4]) - 1}{ref[4:]}'
        dre_prev = at_ref(itr_dre_prev, cnpj, prev_ref)
        _, dfp = latest(dfp_dre, cnpj)
        ytd, ytd_prev = lucro(dre), lucro(dre_prev)
        # TTM = ano fechado anterior + acumulado atual - acumulado ano anterior
        ttm = None
        if None not in (lucro(dfp), ytd, ytd_prev):
            ttm = lucro(dfp) + ytd - ytd_prev
        receita_ttm = None
        if None not in (dfp.get('receita'), dre.get('receita'), dre_prev.get('receita')):
            receita_ttm = dfp['receita'] + dre['receita'] - dre_prev['receita']
    _, bpp = latest(itr_bpp, cnpj)
    _, bpa = latest(itr_bpa, cnpj)
    pl = bpp.get('pl')
    div_bruta = None
    if bpp.get('div_cp') is not None or bpp.get('div_lp') is not None:
        div_bruta = (bpp.get('div_cp') or 0) + (bpp.get('div_lp') or 0)
    div_liq = div_bruta - bpa['caixa'] if div_bruta is not None and bpa.get('caixa') is not None else None
    n_shares = shares.get(cnpj, (None, None))[1]
    # A CVM mistura unidades e milhares neste campo; abaixo de 50 mi
    # o valor vem em milhares (ex.: VALE3 4.072.366 = 4,07 bi de ações).
    if n_shares and n_shares < 50_000_000:
        n_shares *= 1000
    rec = {
        'empresa': ticker_name.get(ticker),
        'balancoRef': ref,
        'lucro12m': round(ttm) if ttm is not None else None,
        'lucroYtd': round(ytd) if ytd is not None else None,
        'lucroYtdAnterior': round(ytd_prev) if ytd_prev is not None else None,
        'receita12m': round(receita_ttm) if receita_ttm is not None else None,
        'pl': round(pl) if pl is not None else None,
        'dividaBruta': round(div_bruta) if div_bruta is not None else None,
        'dividaLiquida': round(div_liq) if div_liq is not None else None,
        'acoes': int(n_shares) if n_shares else None,
    }
    if rec['lucro12m'] is not None or rec['pl'] is not None:
        out[ticker] = rec

snapshot = {
    'generatedAt': datetime.now(timezone.utc).isoformat(),
    'source': 'CVM dados abertos (FCA + ITR/DFP consolidados)',
    'note': 'Lucro/receita 12m = DFP ano anterior + ITR acumulado - ITR acumulado ano anterior. '
            'BDR/ETF/FII fora da CVM aparecem sem dados. Atualizar a cada temporada de balanços: '
            'python3 scripts/build_fundamentos.py',
    'coverage': f'{len(out)}/{len(tickers)}',
    'tickers': out,
}
os.makedirs(os.path.join(ROOT, 'data-fundamentos'), exist_ok=True)
path = os.path.join(ROOT, 'data-fundamentos/fundamentos.json')
with open(path, 'w') as f:
    json.dump(snapshot, f, ensure_ascii=False, separators=(',', ':'))
print(f'{len(out)}/{len(tickers)} com fundamentos -> {path} ({os.path.getsize(path)//1024} KB)')
for t in ('UGPA3', 'PETR4', 'ITUB4', 'VALE3'):
    print(t, out.get(t))
