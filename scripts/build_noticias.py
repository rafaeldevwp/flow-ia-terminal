#!/usr/bin/env python3
"""Gera data-noticias/noticias.json (snapshot do Radar de Notícias).

Fontes reais, sem chave:
- Brasil: API oficial do calendário do IBGE + feeds ICS oficiais do BCB.
- Mundo: feed semanal público do calendário ForexFactory (faireconomy.media),
  que traz impacto/previsão/anterior (não traz resultado/actual).
- Impacto observado: candles 15m do Yahoo (^BVSP e BRL=X), delay ~15 min.

Uso: python3 scripts/build_noticias.py [--days-back 14] [--days-ahead 21]
"""
import argparse, csv, io, json, re, sys, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

SP = ZoneInfo("America/Sao_Paulo")
ROOT = Path(__file__).resolve().parent.parent
UA = {"User-Agent": "Mozilla/5.0 (FlowIA Terminal snapshot; uso pessoal)"}

COUNTRY = {
    "USD": ("Estados Unidos", "US$"), "EUR": ("Zona do euro", "€"),
    "GBP": ("Reino Unido", "£"), "JPY": ("Japão", "¥"),
    "CNY": ("China", "¥"), "CAD": ("Canadá", "C$"),
    "AUD": ("Austrália", "A$"), "NZD": ("Nova Zelândia", "NZ$"),
    "CHF": ("Suíça", "CHF"), "BRL": ("Brasil", "R$"),
}
IMPACT = {"High": "alto", "Medium": "medio", "Low": "baixo", "Holiday": "feriado"}

BCB_LISTS = [
    ("Atas e Comunicados do Copom", "medio"),
    ("Focus", "medio"),
    ("Estatísticas fiscais", "medio"),
    ("Estatísticas do setor externo", "medio"),
    ("Estatísticas monetárias e de crédito", "medio"),
    ("Índice de atividade econômica (IBC-Br)", "medio"),
    ("Índice de Commodities – Brasil (IC-Br)", "baixo"),
    ("Relatório de Política Monetária", "medio"),
    ("Reuniões do Copom", "alto"),
]
BCB_TITLES = {
    "Focus": "Relatório Focus (expectativas de mercado)",
    "Estatísticas fiscais": "Estatísticas fiscais do BCB",
    "Estatísticas do setor externo": "Setor externo do BCB (transações correntes/IDP)",
    "Estatísticas monetárias e de crédito": "Crédito e agregados monetários do BCB",
}

# produto IBGE -> (título curto, impacto) ; só indicadores que movem mercado
IBGE_PRODUCTS = {
    9256: ("IPCA (inflação oficial)", "alto"),
    9260: ("IPCA-15 (prévia da inflação)", "alto"),
    9262: ("IPCA-E (trimestral do IPCA-15)", "medio"),
    9300: ("PIB trimestral (Contas Nacionais)", "alto"),
    9171: ("PNAD Contínua mensal (desemprego)", "alto"),
    9173: ("PNAD Contínua trimestral (desemprego)", "medio"),
    9294: ("Produção industrial (PIM-PF)", "medio"),
    9227: ("Vendas no varejo (PMC)", "medio"),
    9229: ("Serviços (PMS)", "medio"),
    9259: ("INPC", "medio"),
}
IBGE_KEYWORDS = [
    ("índice nacional de preços ao consumidor amplo", "alto"),
    ("produto interno bruto", "alto"), ("contas nacionais", "alto"),
    ("pnad", "medio"), ("produção industrial", "medio"),
    ("comércio varejista", "medio"), ("serviços", "baixo"),
]


def fetch(url, timeout=30):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]


def ev_id(source, ts, title, country):
    return f"{source}:{country}:{ts}:{slug(title)}"


def forexfactory(start_ts, end_ts):
    raw = json.loads(fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json"))
    urls = {}
    try:
        text = fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.csv").decode("utf-8", "replace")
        for row in csv.DictReader(io.StringIO(text)):
            urls[(row.get("Title", ""), row.get("Country", ""))] = row.get("URL", "")
    except Exception as e:
        print("aviso: CSV de links FF falhou:", e, file=sys.stderr)
    out = []
    for x in raw:
        ts = int(datetime.fromisoformat(x["date"]).timestamp())
        if not (start_ts <= ts <= end_ts):
            continue
        country, label = COUNTRY.get(x["country"], (x["country"], x["country"]))
        out.append({
            "id": ev_id("ff", ts, x["title"], x["country"]),
            "ts": ts, "title": x["title"], "country": x["country"],
            "countryLabel": country, "currency": x["country"], "scope": "mundo",
            "impact": IMPACT.get(x.get("impact", ""), "baixo"),
            "forecast": x.get("forecast", "") or "", "previous": x.get("previous", "") or "",
            "actual": x.get("actual", "") or "",
            "source": "ForexFactory (feed semanal público)",
            "sourceUrl": urls.get((x["title"], x["country"]), "https://www.forexfactory.com/calendar"),
            "reference": "",
        })
    return out


def ibge(start, end):
    url = ("https://servicodados.ibge.gov.br/api/v3/calendario/?qtd=200"
           f"&de={start.isoformat()}&ate={end.isoformat()}")
    data = json.loads(fetch(url))
    out = []
    for x in data.get("items", []):
        if x.get("tipo_id") != 1:
            continue
        pid = x.get("produto_id")
        title_low = (x.get("titulo") or "").lower()
        if pid in IBGE_PRODUCTS:
            title, impact = IBGE_PRODUCTS[pid]
        else:
            hit = next((imp for kw, imp in IBGE_KEYWORDS if kw in title_low), None)
            if not hit:
                continue
            title, impact = x["titulo"], hit
        # data_divulgacao vem em UTC sem declarar (ex.: IPCA 12:00 = 09:00 BRT)
        dt = datetime.strptime(x["data_divulgacao"], "%d/%m/%Y %H:%M:%S").replace(tzinfo=timezone.utc)
        ts = int(dt.timestamp())
        ref = ""
        if x.get("mes_referencia_inicio"):
            ref = f"{x['mes_referencia_inicio']:02d}/{x['ano_referencia_inicio']}"
            if x.get("mes_referencia_fim"):
                ref += f"–{x['mes_referencia_fim']:02d}/{x['ano_referencia_fim']}"
        out.append({
            "id": ev_id("ibge", ts, title, "BRL"), "ts": ts, "title": title,
            "country": "BRL", "countryLabel": "Brasil", "currency": "BRL",
            "scope": "brasil", "impact": impact, "forecast": "", "previous": "",
            "actual": "", "source": "IBGE (calendário oficial de divulgações)",
            "sourceUrl": x.get("link") or "https://www.ibge.gov.br/calendario.html",
            "reference": ("referência " + ref) if ref else "",
        })
    return out


def parse_ics(text):
    text = text.replace("\r\n ", "").replace("\n ", "")
    events, cur = [], None
    for line in text.splitlines():
        if line == "BEGIN:VEVENT":
            cur = {}
        elif line == "END:VEVENT" and cur is not None:
            events.append(cur); cur = None
        elif cur is not None and ":" in line:
            key, val = line.split(":", 1)
            cur[key] = val.strip()
    return events


def bcb(start_ts, end_ts):
    out, seen = [], set()
    for lista, impact in BCB_LISTS:
        url = "https://www.bcb.gov.br/api/exportarics/sitebcb/agendaics?lista=" + urllib.parse.quote(lista)
        try:
            text = fetch(url).decode("utf-8", "replace")
        except Exception as e:
            print(f"aviso: BCB {lista} falhou: {e}", file=sys.stderr)
            continue
        for x in parse_ics(text):
            raw = next((v for k, v in x.items() if k.startswith("DTSTART")), "")
            if not raw:
                continue
            try:
                dt = datetime.strptime(raw, "%Y%m%dT%H%M%S").replace(tzinfo=SP)
            except ValueError:
                continue
            ts = int(dt.timestamp())
            if not (start_ts <= ts <= end_ts):
                continue
            summary = x.get("SUMMARY", lista)
            # Copom: feed traz os 2 dias à meia-noite; fica só o 2º dia
            # (decisão), sem inventar horário — marcado como dia inteiro.
            all_day = dt.hour == 0 and dt.minute == 0
            if lista == "Reuniões do Copom":
                # mantém apenas se o dia anterior também é reunião (2º dia)
                title = "Copom — decisão da Selic (2º dia da reunião)"
            else:
                title = BCB_TITLES.get(lista, summary)
            key = (ts, title)
            if key in seen:
                continue
            seen.add(key)
            out.append({
                "id": ev_id("bcb", ts, title, "BRL"), "ts": ts, "title": title,
                "country": "BRL", "countryLabel": "Brasil", "currency": "BRL",
                "scope": "brasil", "impact": impact, "forecast": "", "previous": "",
                "actual": "", "source": "Banco Central do Brasil (agenda oficial ICS)",
                "sourceUrl": "https://www.bcb.gov.br/acessoinformacao/calendariobc",
                "reference": "dia da reunião; comunicado após o fechamento" if all_day else "",
                "allDay": bool(all_day),
            })
    # remove o 1º dia do Copom: se há reunião em dias consecutivos, fica o último
    copom_days = sorted(e["ts"] for e in out if e["title"].startswith("Copom"))
    drop = {t for t in copom_days if t + 86400 in copom_days}
    return [e for e in out if not (e["title"].startswith("Copom") and e["ts"] in drop)]


def yahoo_bars(symbol, interval="15m", rng="1mo"):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
           + urllib.parse.quote(symbol) + f"?interval={interval}&range={rng}&includePrePost=false")
    data = json.loads(fetch(url))
    res = data["chart"]["result"][0]
    q = res["indicators"]["quote"][0]
    bars = []
    for i, t in enumerate(res.get("timestamp", [])):
        o, h, l, c = q["open"][i], q["high"][i], q["low"][i], q["close"][i]
        if None in (o, h, l, c):
            continue
        bars.append([t, round(o, 4), round(h, 4), round(l, 4), round(c, 4)])
    return bars


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days-back", type=int, default=14)
    ap.add_argument("--days-ahead", type=int, default=21)
    args = ap.parse_args()
    today = datetime.now(SP).date()
    start_d, end_d = today - timedelta(days=args.days_back), today + timedelta(days=args.days_ahead)
    start_ts = int(datetime(start_d.year, start_d.month, start_d.day, tzinfo=SP).timestamp())
    end_ts = int(datetime(end_d.year, end_d.month, end_d.day, 23, 59, tzinfo=SP).timestamp())

    events, errors = [], []
    for name, fn in [("mundo", lambda: forexfactory(start_ts, end_ts)),
                     ("ibge", lambda: ibge(start_d, end_d)),
                     ("bcb", lambda: bcb(start_ts, end_ts))]:
        try:
            got = fn(); events += got
            print(name, len(got), "eventos")
        except Exception as e:
            errors.append(f"{name}: {e}")
            print("ERRO", name, e, file=sys.stderr)
    # dedupe por id, ordena
    events = sorted({e["id"]: e for e in events}.values(), key=lambda e: e["ts"])

    market = {}
    for key, sym in [("ibov", "^BVSP"), ("usd", "BRL=X")]:
        try:
            market[key] = {"symbol": sym, "bars15m": yahoo_bars(sym)}
            print(key, len(market[key]["bars15m"]), "candles 15m")
        except Exception as e:
            errors.append(f"yahoo {sym}: {e}")
            market[key] = {"symbol": sym, "bars15m": []}

    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "coverage": {"from": start_d.isoformat(), "to": end_d.isoformat()},
        "sources": [
            "IBGE — API oficial do calendário de divulgações (horário convertido de UTC)",
            "Banco Central do Brasil — agenda oficial (feeds ICS)",
            "ForexFactory — feed semanal público (impacto, previsão e anterior; sem resultado)",
            "Yahoo Finance — candles 15m de ^BVSP e BRL=X, delay ~15 min",
        ],
        "errors": errors,
        "events": events,
        "market": market,
    }
    dest = ROOT / "data-noticias" / "noticias.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("gravado", dest, len(events), "eventos,", dest.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
