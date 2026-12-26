import unittest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


class TestPortfolioStage2(unittest.TestCase):
    def test_multi_plot_diversification_without_aquaculture_by_default(self):
        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Plot A", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"},
                {"id": "p2", "name": "Plot B", "area": 1.5, "soil_type": "RED", "water_availability": "moderate"},
            ],
            "target_season": "KHARIF",
            "state": "Telangana",
            "language": "en",
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["success"])
        self.assertGreaterEqual(len(data["alternatives"]), 1)
        # Aquaculture must NOT be recommended without explicit pond declaration
        strategies = [alt["strategy"] for alt in data["alternatives"]]
        self.assertNotIn("integrated_farming", strategies)
        # Financials explicitly separate investment, gross revenue, and net return
        fin = data["alternatives"][0]["financials"]
        self.assertIn("estimated_total_investment", fin)
        self.assertIn("estimated_gross_revenue_min", fin)
        self.assertIn("estimated_net_return_min", fin)
        self.assertEqual(
            fin["estimated_net_return_min"],
            fin["estimated_gross_revenue_min"] - fin["estimated_total_investment"],
        )

    def test_integrated_aquaculture_included_only_when_pond_declared(self):
        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Plot A", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"},
            ],
            "target_season": "KHARIF",
            "has_pond": True,
            "pond_area_acres": 0.5,
        })
        self.assertEqual(res.status_code, 200)
        alts = res.json()["alternatives"]
        integrated = [a for a in alts if a["strategy"] == "integrated_farming"]
        self.assertEqual(len(integrated), 1)
        aqua_items = [x for x in integrated[0]["allocations"] if x.get("enterprise_type") == "aquaculture"]
        self.assertEqual(len(aqua_items), 1)
        self.assertEqual(aqua_items[0]["water_body_area_acres"], 0.5)
        self.assertEqual(aqua_items[0]["allocated_area_acres"], 0)

    def test_rainfed_plot_never_recommends_paddy(self):
        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Dry Plot", "area": 2.0, "soil_type": "BLACK", "water_availability": "rainfed"},
            ],
            "target_season": "KHARIF",
        })
        self.assertEqual(res.status_code, 200)
        for alt in res.json()["alternatives"]:
            crop_names = [a["item_name"].lower() for a in alt["allocations"] if a["item_kind"] == "crop"]
            self.assertNotIn("paddy", crop_names)

    def test_strict_max_budget_filters_out_expensive_portfolios(self):
        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Plot A", "area": 5.0, "soil_type": "BLACK", "water_availability": "moderate"},
            ],
            "target_season": "KHARIF",
            "max_budget": 1000,
        })
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["alternatives"], [])

    def test_missing_soil_and_water_marks_provisional(self):
        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Plot A", "area": 2.0, "soil_type": None, "water_availability": None},
            ],
            "target_season": "KHARIF",
        })
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["completeness"]["confidence"], "provisional")


if __name__ == "__main__":
    unittest.main()
