import json
import os
import sys
import threading
import unittest
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import coletor  # noqa: E402


class TestParse(unittest.TestCase):
    def test_number_ptbr_and_errors(self):
        self.assertEqual(coletor.to_number("1.234,56"), 1234.56)
        self.assertEqual(coletor.to_number("41,04"), 41.04)
        self.assertEqual(coletor.to_number(7), 7.0)
        self.assertIsNone(coletor.to_number("RTD Desativado"))
        self.assertIsNone(coletor.to_number("#N/A"))
        self.assertIsNone(coletor.to_number(None))

    def test_rtd_formula(self):
        self.assertEqual(
            coletor.rtd_formula("petr4", "98"),
            'RTD("RTDTrading.RTDServer",,"PETR4_B_0","98")')


class TestStore(unittest.TestCase):
    def test_delta_and_saldo(self):
        store = coletor.AggressionStore("Profit RTD")
        store.update([{"ticker": "PETR4", "ultimo": "41,04",
                       "agressao_compra": 1000, "agressao_venda": 800}])
        store.update([{"ticker": "PETR4", "ultimo": 41.10,
                       "agressao_compra": 1500, "agressao_venda": 900}])
        entry = store.snapshot()["papeis"]["PETR4"]
        self.assertEqual(entry["saldo"], 600)
        self.assertEqual(entry["delta_compra"], 500)
        self.assertEqual(entry["delta_venda"], 100)
        self.assertEqual(entry["delta_saldo"], 400)
        self.assertEqual(entry["fonte"], "Profit RTD")


class TestSimulatorAndServer(unittest.TestCase):
    def test_simulator_rows(self):
        sim = coletor.Simulator(["PETR4"], seed=1)
        rows = sim.rows()
        self.assertEqual(rows[0]["ticker"], "PETR4")
        self.assertGreater(rows[0]["agressao_compra"], 0)

    def test_server_endpoints_and_token(self):
        store = coletor.AggressionStore("Simulador (dados falsos)")
        store.update(coletor.Simulator(["PETR4"]).rows())
        server = ThreadingHTTPServer(
            ("127.0.0.1", 0), coletor.make_handler(store, token="abc"))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:%d" % server.server_address[1]
        try:
            with self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(base + "/agressao.json", timeout=5)
            with urllib.request.urlopen(
                    base + "/agressao.json?token=abc", timeout=5) as resp:
                payload = json.loads(resp.read())
            self.assertIn("PETR4", payload["papeis"])
            with urllib.request.urlopen(
                    base + "/agressao/PETR4.json?token=abc",
                    timeout=5) as resp:
                self.assertEqual(json.loads(resp.read())["ticker"], "PETR4")
        finally:
            server.shutdown()


class TestWorkbook(unittest.TestCase):
    def test_xlsx_has_rtd_formulas(self):
        path = os.path.join(os.path.dirname(__file__), "_tmp.xlsx")
        try:
            coletor.build_xlsx(path, ["PETR4", "VALE3"])
            with zipfile.ZipFile(path) as z:
                sheet = z.read("xl/worksheets/sheet1.xml").decode()
            self.assertIn("RTDTrading.RTDServer", sheet)
            self.assertIn("PETR4_B_0", sheet)
            self.assertIn('"98"', sheet.replace("&quot;", '"'))
        finally:
            if os.path.exists(path):
                os.remove(path)


if __name__ == "__main__":
    unittest.main()
