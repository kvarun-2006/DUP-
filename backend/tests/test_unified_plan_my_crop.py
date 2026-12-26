import unittest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


class TestUnifiedPlanMyCrop(unittest.TestCase):
    def test_one_two_and_three_requested_main_crops(self):
        for count in (1, 2, 3):
            res = client.post("/api/v1/portfolios/recommend", json={
                "plots": [
                    {"id": "p1", "name": "Main Plot", "area": 3.0, "soil_type": "BLACK", "water_availability": "moderate"},
                ],
                "target_season": "KHARIF",
                "requested_crop_count": count,
                "additional_opportunities_mode": "none",
            })
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertEqual(data["requested_crop_count"], count)
            self.assertEqual(len(data["main_crop_plan"]), count)
            self.assertEqual(data["additional_opportunities"], [])

    def test_insufficient_suitable_crops_explains_instead_of_forcing(self):
        # RED soil + rainfed + ZAID has fewer than 5 grounded suitable crops
        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Dry Plot", "area": 2.0, "soil_type": "RED", "water_availability": "rainfed"},
            ],
            "target_season": "ZAID",
            "requested_crop_count": 5,
            "additional_opportunities_mode": "none",
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertLess(len(data["main_crop_plan"]), 5)
        self.assertIsNotNone(data["requested_crop_count_note"])
        self.assertIn("will not force unsuitable crops", data["requested_crop_count_note"])

    def test_additional_opportunities_modes_and_aquaculture_pond_rule(self):
        # low_management returns only 'low' effort activities (not poultry/dairy/mushroom)
        r_low = client.post("/api/v1/portfolios/recommend", json={
            "plots": [{"id": "p1", "name": "Main", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"}],
            "target_season": "KHARIF",
            "requested_crop_count": 1,
            "additional_opportunities_mode": "low_management",
            "has_pond": False,
        })
        self.assertEqual(r_low.status_code, 200)
        low_opps = r_low.json()["additional_opportunities"]
        self.assertTrue(all(o["management_effort"] == "low" for o in low_opps))
        self.assertNotIn("aquaculture", [o["enterprise_type"] for o in low_opps])

        # all_suitable WITHOUT pond -> aquaculture MUST be excluded
        r_all_no_pond = client.post("/api/v1/portfolios/recommend", json={
            "plots": [{"id": "p1", "name": "Main", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"}],
            "target_season": "KHARIF",
            "requested_crop_count": 1,
            "additional_opportunities_mode": "all_suitable",
            "has_pond": False,
        })
        no_pond_types = [o["enterprise_type"] for o in r_all_no_pond.json()["additional_opportunities"]]
        self.assertNotIn("aquaculture", no_pond_types)
        self.assertIn("beekeeping", no_pond_types)
        self.assertIn("poultry", no_pond_types)

        # all_suitable WITH explicit pond -> aquaculture included
        r_all_pond = client.post("/api/v1/portfolios/recommend", json={
            "plots": [{"id": "p1", "name": "Main", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"}],
            "target_season": "KHARIF",
            "requested_crop_count": 1,
            "additional_opportunities_mode": "all_suitable",
            "has_pond": True,
            "pond_area_acres": 0.5,
        })
        pond_types = [o["enterprise_type"] for o in r_all_pond.json()["additional_opportunities"]]
        self.assertIn("aquaculture", pond_types)


if __name__ == "__main__":
    unittest.main()
