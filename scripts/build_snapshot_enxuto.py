#!/usr/bin/env python3
"""Regera o snapshot enxuto da fase 1 a partir do Laboratório de Backtest.

Uso: python3 scripts/build_snapshot_enxuto.py [pasta-do-laboratorio]
Padrão da origem: ../laboratorio-backtest (irmão deste repo).

- data-pro/index.json: cópia integral (universo da busca, 253 papéis).
- data-pro/<TICKER>.json: todos os papéis com dados, séries aparadas para
  os últimos 260/260/390/390 candles (15m/30m/60m/1d). A atualização ao
  vivo mescla mais candles reais por cima.
- data-radar/radar.json: só linhas com métricas e campos usados na tela.
Resultado ~13,7 MiB no total: cabe em um push < 16 MiB.
"""
import json
import os
import shutil
import sys

LIMITS = {"15m": 260, "30m": 260, "60m": 390, "1d": 390}
RADAR_FIELDS = ["price", "changePct", "relVol", "finVol20", "rsi", "mom20",
                "pattern", "trigger", "stop", "target", "components",
                "anomaly", "reasons"]


def main() -> None:
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        os.path.dirname(here), "laboratorio-backtest")
    os.makedirs(os.path.join(here, "data-pro"), exist_ok=True)
    os.makedirs(os.path.join(here, "data-radar"), exist_ok=True)

    shutil.copy(os.path.join(src, "data-pro/index.json"),
                os.path.join(here, "data-pro/index.json"))
    with open(os.path.join(src, "data-pro/index.json"), encoding="utf-8") as f:
        index = json.load(f)
    copied = 0
    for ticker in index["withData"]:
        path = os.path.join(src, "data-pro", ticker + ".json")
        if not os.path.exists(path):
            print("FALTA", ticker)
            continue
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        data["series"] = {
            tf: (rows[-LIMITS[tf]:] if tf in LIMITS else rows)
            for tf, rows in data["series"].items()
        }
        data["snapshotNote"] = (
            "Snapshot enxuto fase 1: ultimos 260/260/390/390 candles "
            "(15m/30m/60m/1d); atualizacao ao vivo mescla mais candles reais.")
        with open(os.path.join(here, "data-pro", ticker + ".json"), "w",
                  encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        copied += 1
    print("papéis copiados:", copied)

    with open(os.path.join(src, "data-radar/radar.json"), encoding="utf-8") as f:
        radar = json.load(f)
    rows = []
    for row in radar["rows"]:
        metrics = row.get("metrics")
        if not metrics:
            continue
        slim = {k: metrics.get(k) for k in RADAR_FIELDS}
        slim["reasons"] = (slim["reasons"] or [])[:3]
        rows.append({
            "ticker": row["ticker"], "name": row.get("name"),
            "sector": row.get("sector"), "type": row.get("type"),
            "subType": row.get("subType"), "metrics": slim,
        })
    out = {k: radar[k] for k in
           ["generatedAt", "sources", "universeNote", "total", "withData",
            "withoutData", "byType", "byTypeWithData"]}
    out["rows"] = rows
    out["snapshotNote"] = (
        "Snapshot enxuto fase 1: apenas linhas com metricas e campos "
        "usados pela tela; universo total no campo total.")
    with open(os.path.join(here, "data-radar/radar.json"), "w",
              encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("radar rows:", len(rows))


if __name__ == "__main__":
    main()
