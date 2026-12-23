#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Ponte Profit Rico -> FlowGraph (somente localhost).

Como funciona
-------------
O Profit (Nelogica) exporta dados em tempo real para o Excel pela
funcao RTD, com o ProgID "RTDTrading.RTDServer". Este coletor:

1. gera uma planilha .xlsx com as formulas RTD dos papeis pedidos
   (ultimo preco, volume, negocios, hora e os indicadores de
   agressao 98 compra / 89 venda / 97 saldo / 103 acumulado);
2. le os valores calculados pelo Excel (via PowerShell/COM, no
   Windows) sem enviar nada para fora do computador;
3. serve um JSON em http://127.0.0.1:8766/agressao.json para o
   prototipo do FlowGraph consumir.

Limitacoes honestas (Nelogica):
- Indicadores via RTD so no Profit Pro/Ultra e exportados no
  tempo DIARIO: os volumes de agressao sao os do dia, atualizados
  em tempo real, nao por candle intradiario.
- So um programa pode ler o RTD por vez: feche outras planilhas
  RTD do Profit enquanto a ponte estiver rodando.
- O Profit e o Excel precisam ficar abertos durante o pregao.

Sem dependencias: apenas a biblioteca padrao do Python 3.
"""
import argparse
import json
import math
import os
import random
import subprocess
import sys
import threading
import time
import zipfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from xml.sax.saxutils import escape

PROG_ID = "RTDTrading.RTDServer"
DEFAULT_PORT = 8766
# coluna -> (cabecalho, atributo RTD)
COLUMNS = [
    ("ticker", "Papel", None),
    ("ultimo", "Ultimo", "ULT"),
    ("volume", "Volume", "VOL"),
    ("negocios", "Negocios", "NEG"),
    ("hora", "Hora", "HOR"),
    ("agressao_compra", "Agressao compra (98)", "98"),
    ("agressao_venda", "Agressao venda (89)", "89"),
    ("saldo", "Saldo agressao (97)", "97"),
    ("acumulado", "Acumulo agressao (103)", "103"),
]
ALLOWED_ORIGINS = {
    "https://rafaeldevwp.github.io",
    "http://127.0.0.1:8765", "http://localhost:8765",
    "http://127.0.0.1:8766", "http://localhost:8766",
}


def rtd_formula(ticker, attr):
    """Formula RTD como o Excel grava no .xlsx (virgulas)."""
    return 'RTD("%s",,"%s_B_0","%s")' % (PROG_ID, ticker.upper(), attr)


def build_xlsx(path, tickers):
    """Gera .xlsx minimo (zip + XML) com formulas RTD, sem libs."""
    rows = []
    header = "".join(
        '<c r="%s1" t="inlineStr"><is><t>%s</t></is></c>'
        % (chr(65 + i), escape(label))
        for i, (_, label, _) in enumerate(COLUMNS))
    rows.append('<row r="1">%s</row>' % header)
    for r, ticker in enumerate(tickers, start=2):
        cells = ['<c r="A%d" t="inlineStr"><is><t>%s</t></is></c>'
                 % (r, escape(ticker.upper()))]
        for i, (_, _, attr) in enumerate(COLUMNS):
            if attr is None:
                continue
            cells.append('<c r="%s%d"><f>%s</f></c>'
                         % (chr(65 + i), r, escape(rtd_formula(ticker, attr))))
        rows.append('<row r="%d">%s</row>' % (r, "".join(cells)))
    sheet = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
             '<worksheet xmlns="http://schemas.openxmlformats.org/'
             'spreadsheetml/2006/main"><sheetData>%s</sheetData>'
             '</worksheet>' % "".join(rows))
    workbook = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<workbook xmlns="http://schemas.openxmlformats.org/'
                'spreadsheetml/2006/main" xmlns:r="http://schemas.'
                'openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="FlowGraph RTD" sheetId="1" '
                'r:id="rId1"/></sheets>'
                '<calcPr fullCalcOnLoad="1"/></workbook>')
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/'
            'package/2006/relationships"><Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/'
            '2006/relationships/worksheet" Target="worksheets/'
            'sheet1.xml"/></Relationships>')
    root_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                 '<Relationships xmlns="http://schemas.openxmlformats.org/'
                 'package/2006/relationships"><Relationship Id="rId1" '
                 'Type="http://schemas.openxmlformats.org/officeDocument/'
                 '2006/relationships/officeDocument" Target="xl/'
                 'workbook.xml"/></Relationships>')
    types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
             '<Types xmlns="http://schemas.openxmlformats.org/package/'
             '2006/content-types"><Default Extension="rels" ContentType='
             '"application/vnd.openxmlformats-package.relationships+xml"/>'
             '<Default Extension="xml" ContentType="application/xml"/>'
             '<Override PartName="/xl/workbook.xml" ContentType="'
             'application/vnd.openxmlformats-officedocument.'
             'spreadsheetml.sheet.main+xml"/>'
             '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="'
             'application/vnd.openxmlformats-officedocument.'
             'spreadsheetml.worksheet+xml"/></Types>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", types)
        z.writestr("_rels/.rels", root_rels)
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", rels)
        z.writestr("xl/worksheets/sheet1.xml", sheet)
    return path


def to_number(value):
    """Aceita numero, texto pt-BR ('1.234,56') e erros do RTD."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(value) else None
    s = str(value).strip()
    if not s or s.startswith("#") or s.lower() in (
            "rtd desativado", "ativo inválido", "ativo invalido",
            "atributo inválido", "atributo invalido", "pausado"):
        return None
    s = s.replace("R$", "").replace(" ", "")
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        v = float(s)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


class AggressionStore:
    """Estado por papel + deltas desde que o coletor ligou."""

    def __init__(self, source="Profit RTD"):
        self.source = source
        self.lock = threading.Lock()
        self.data = {}
        self.started = time.time()

    def update(self, rows, now=None):
        now = now or time.time()
        with self.lock:
            for row in rows:
                ticker = str(row.get("ticker") or "").upper().strip()
                if not ticker:
                    continue
                prev = self.data.get(ticker, {})
                buy = to_number(row.get("agressao_compra"))
                sell = to_number(row.get("agressao_venda"))
                saldo = to_number(row.get("saldo"))
                if saldo is None and buy is not None and sell is not None:
                    saldo = buy - sell
                base_buy = prev.get("_base_buy", buy)
                base_sell = prev.get("_base_sell", sell)
                entry = {
                    "ticker": ticker,
                    "ultimo": to_number(row.get("ultimo")),
                    "volume": to_number(row.get("volume")),
                    "negocios": to_number(row.get("negocios")),
                    "hora": row.get("hora"),
                    "agressao_compra": buy,
                    "agressao_venda": sell,
                    "saldo": saldo,
                    "acumulado": to_number(row.get("acumulado")),
                    "delta_compra": (buy - base_buy
                                     if buy is not None and base_buy is not None
                                     else None),
                    "delta_venda": (sell - base_sell
                                    if sell is not None and base_sell is not None
                                    else None),
                    "atualizado_em": datetime.fromtimestamp(
                        now, timezone.utc).isoformat(),
                    "atualizado_ts": now,
                    "fonte": self.source,
                    "_base_buy": base_buy, "_base_sell": base_sell,
                }
                if entry["delta_compra"] is not None and \
                        entry["delta_venda"] is not None:
                    entry["delta_saldo"] = (entry["delta_compra"]
                                            - entry["delta_venda"])
                else:
                    entry["delta_saldo"] = None
                self.data[ticker] = entry

    def snapshot(self):
        with self.lock:
            papers = {}
            for ticker, entry in self.data.items():
                papers[ticker] = {k: v for k, v in entry.items()
                                  if not k.startswith("_")}
            return {
                "ok": True,
                "fonte": self.source,
                "gerado_em": datetime.now(timezone.utc).isoformat(),
                "papeis": papers,
            }


class Simulator:
    """Dados falsos rotulados, para testar sem pregao/Profit."""

    def __init__(self, tickers, seed=7):
        self.rng = random.Random(seed)
        self.state = {}
        for t in tickers:
            self.state[t.upper()] = {
                "ticker": t.upper(), "ultimo": 40.0,
                "volume": 1_000_000, "negocios": 5000,
                "agressao_compra": 400_000, "agressao_venda": 380_000,
                "acumulado": 20_000,
            }

    def rows(self):
        out = []
        for s in self.state.values():
            buy = self.rng.randint(0, 9000)
            sell = self.rng.randint(0, 9000)
            s["agressao_compra"] += buy
            s["agressao_venda"] += sell
            s["acumulado"] = s["agressao_compra"] - s["agressao_venda"]
            s["volume"] += buy + sell
            s["negocios"] += self.rng.randint(1, 40)
            s["ultimo"] = round(max(1.0, s["ultimo"] +
                                    (buy - sell) / 900000.0), 2)
            row = dict(s)
            row["saldo"] = s["agressao_compra"] - s["agressao_venda"]
            row["hora"] = datetime.now().strftime("%H:%M:%S")
            out.append(row)
        return out


POWERSHELL_READER = r"""
param([string]$WorkbookPath, [int]$Rows)
$ErrorActionPreference = 'Stop'
try { $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') }
catch { $excel = New-Object -ComObject Excel.Application; $excel.Visible = $true }
$wb = $null
foreach ($w in $excel.Workbooks) {
  if ($w.FullName -eq $WorkbookPath) { $wb = $w; break }
}
if (-not $wb) { $wb = $excel.Workbooks.Open($WorkbookPath) }
$sheet = $wb.Worksheets.Item(1)
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $data = @()
  for ($r = 2; $r -le $Rows + 1; $r++) {
    $vals = @()
    for ($c = 1; $c -le 9; $c++) {
      $v = $sheet.Cells.Item($r, $c).Value2
      if ($null -eq $v) { $vals += $null } else { $vals += $v }
    }
    $data += ,$vals
  }
  [Console]::Out.WriteLine(($data | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
}
"""


class ExcelReader:
    """Le a planilha RTD pelo Excel aberto (Windows, via PowerShell)."""

    def __init__(self, workbook, tickers):
        self.workbook = os.path.abspath(workbook)
        self.tickers = tickers
        self.proc = None

    def start(self):
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                              "ler_excel.ps1")
        with open(script, "w", encoding="utf-8") as fh:
            fh.write(POWERSHELL_READER)
        self.proc = subprocess.Popen(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
             "-File", script, "-WorkbookPath", self.workbook,
             "-Rows", str(len(self.tickers))],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, encoding="utf-8")

    def rows(self):
        if self.proc is None or self.proc.poll() is not None:
            self.start()
        self.proc.stdin.write("ler\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            err = self.proc.stderr.read() if self.proc.stderr else ""
            raise RuntimeError("Excel nao respondeu. " + err.strip()[:300])
        raw = json.loads(line)
        if raw and not isinstance(raw[0], list):
            raw = [raw]
        keys = [k for k, _, _ in COLUMNS]
        return [dict(zip(keys, vals)) for vals in raw]

    def stop(self):
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.stdin.close()
                self.proc.wait(timeout=3)
            except Exception:
                self.proc.kill()


def make_handler(store, token=None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, code, payload):
            body = json.dumps(payload).encode("utf-8")
            origin = self.headers.get("Origin", "")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            if origin in ALLOWED_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            origin = self.headers.get("Origin", "")
            self.send_response(204)
            if origin in ALLOWED_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            parsed = urlparse(self.path)
            if token and parse_qs(parsed.query).get("token", [""])[0] != token:
                return self._send(401, {"ok": False, "erro": "token invalido"})
            if parsed.path in ("/", "/health"):
                snap = store.snapshot()
                return self._send(200, {"ok": True, "fonte": snap["fonte"],
                                        "papeis": sorted(snap["papeis"])})
            if parsed.path == "/agressao.json":
                return self._send(200, store.snapshot())
            if parsed.path.startswith("/agressao/") and \
                    parsed.path.endswith(".json"):
                ticker = parsed.path[10:-5].upper()
                snap = store.snapshot()
                entry = snap["papeis"].get(ticker)
                if entry is None:
                    return self._send(404, {"ok": False,
                                            "erro": "papel sem dados",
                                            "ticker": ticker})
                return self._send(200, {"ok": True, **entry})
            return self._send(404, {"ok": False, "erro": "rota nao existe"})

    return Handler


def diagnostic(tickers):
    print("Diagnostico da ponte Profit -> FlowGraph")
    print("- ProgID RTD esperado:", PROG_ID)
    print("- Formula de exemplo:", "=" + rtd_formula(tickers[0], "ULT"))
    print("- Agressao compra/venda/saldo/acumulado: indicadores "
          "98 / 89 / 97 / 103 (so Profit Pro/Ultra, tempo diario)")
    if os.name != "nt":
        print("- Este sistema nao e Windows: o Excel/Profit nao roda "
              "aqui. Use --simulador para testar a ponte.")
        return 0
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\\%s\\CLSID' "
             "-ErrorAction SilentlyContinue | Select-Object -ExpandProperty "
             "'(default)'" % PROG_ID],
            capture_output=True, text=True, timeout=20)
        clsid = out.stdout.strip()
        print("- ProgID registrado no Windows:",
              clsid if clsid else "NAO encontrado (Profit nao instalado "
              "ou RTD nunca ativado)")
    except Exception as exc:
        print("- Nao consegui consultar o registro:", exc)
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--papeis", default="PETR4,VALE3,UGPA3",
                    help="papeis separados por virgula")
    ap.add_argument("--porta", type=int, default=DEFAULT_PORT)
    ap.add_argument("--planilha", default="flowgraph-rtd.xlsx")
    ap.add_argument("--simulador", action="store_true",
                    help="dados falsos rotulados, sem Profit")
    ap.add_argument("--diagnostico", action="store_true")
    ap.add_argument("--gerar-planilha", action="store_true",
                    help="so gera a planilha RTD e sai")
    ap.add_argument("--token", default=None,
                    help="token local opcional (?token=...)")
    ap.add_argument("--intervalo", type=float, default=1.0)
    args = ap.parse_args(argv)
    tickers = [t.strip().upper() for t in args.papeis.split(",") if t.strip()]

    if args.diagnostico:
        return diagnostic(tickers)
    build_xlsx(args.planilha, tickers)
    print("Planilha RTD gerada:", os.path.abspath(args.planilha))
    if args.gerar_planilha:
        return 0

    if args.simulador:
        source = "Simulador (dados falsos)"
        sim = Simulator(tickers)
        read_rows = sim.rows
        reader = None
    else:
        if os.name != "nt":
            print("Fora do Windows nao ha Excel/Profit: rode com "
                  "--simulador para testar, ou rode no seu PC.")
            return 2
        source = "Profit RTD"
        reader = ExcelReader(args.planilha, tickers)
        read_rows = reader.rows

    store = AggressionStore(source)
    server = ThreadingHTTPServer(("127.0.0.1", args.porta),
                                 make_handler(store, args.token))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    print("Ponte no ar em http://127.0.0.1:%d/agressao.json (%s)"
          % (args.porta, source))
    print("Abra o prototipo de agressao do FlowGraph. Ctrl+C para parar.")
    try:
        while True:
            try:
                store.update(read_rows())
            except Exception as exc:
                print("Aguardando Excel/Profit:", exc, file=sys.stderr)
                time.sleep(3)
            time.sleep(args.intervalo)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        if reader:
            reader.stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
