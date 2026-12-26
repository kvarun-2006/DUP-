import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.services import farm_service, portfolio_service

client = TestClient(app)


class TestCultivateStage4(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        for k in farm_service._MEMORY_STORE:
            farm_service._MEMORY_STORE[k].clear()
        for k in portfolio_service._PORTFOLIO_MEMORY_STORE:
            portfolio_service._PORTFOLIO_MEMORY_STORE[k].clear()
        portfolio_service._ENTERPRISE_ACTIVITIES_MEMORY.clear()

        self.p1 = patch("app.services.farm_service.get_supabase_client", return_value=None)
        self.p2 = patch("app.services.portfolio_service.get_supabase_client", return_value=None)
        self.p1.start()
        self.p2.start()

    def tearDown(self):
        self.p1.stop()
        self.p2.stop()

    async def test_crop_cycle_activities_are_strictly_isolated_even_on_same_plot(self):
        farmer = await farm_service.get_or_create_farmer(phone="9876543210", name="Sita")
        farm = await farm_service.create_farm(farmer["id"], {"name": "Test Farm", "total_area": 3.0})
        plot = await farm_service.create_field(farm["id"], {"name": "Intercrop Plot", "area": 3.0})
        cyc_cotton = await farm_service.create_crop_cycle(plot["id"], {"crop_name": "Cotton", "area": 3.0, "status": "active"})
        cyc_gram = await farm_service.create_crop_cycle(plot["id"], {"crop_name": "Red Gram", "area": 3.0, "status": "active"})

        # Log irrigation on Cotton cycle ONLY
        r1 = client.post(f"/api/v1/portfolios/crop-cycles/{cyc_cotton['id']}/activities", json={
            "activity_type": "irrigation",
            "title": "Drip irrigation 2 hrs",
            "description": "Morning irrigation for Cotton",
        })
        self.assertEqual(r1.status_code, 201)

        # Log fertilizer on Red Gram cycle ONLY
        r2 = client.post(f"/api/v1/portfolios/crop-cycles/{cyc_gram['id']}/activities", json={
            "activity_type": "fertilizer",
            "title": "Basal DAP applied",
        })
        self.assertEqual(r2.status_code, 201)

        cotton_acts = client.get(f"/api/v1/portfolios/crop-cycles/{cyc_cotton['id']}/activities").json()
        gram_acts = client.get(f"/api/v1/portfolios/crop-cycles/{cyc_gram['id']}/activities").json()

        self.assertEqual(cotton_acts["count"], 1)
        self.assertEqual(cotton_acts["activities"][0]["title"], "Drip irrigation 2 hrs")
        self.assertEqual(gram_acts["count"], 1)
        self.assertEqual(gram_acts["activities"][0]["title"], "Basal DAP applied")

    async def test_enterprise_activities_are_tracked_separately(self):
        farmer = await farm_service.get_or_create_farmer(phone="9876543210", name="Sita")
        farm = await farm_service.create_farm(farmer["id"], {"name": "IFS Farm", "total_area": 3.0})
        pond = await portfolio_service.create_enterprise_for_farm(
            farm["id"],
            {
                "enterprise_type": "aquaculture",
                "name": "East Fish Pond",
                "water_body_area_acres": 0.5,
            },
            farmer_id=farmer["id"],
            lifecycle_status="active",
        )

        r = client.post(f"/api/v1/portfolios/enterprises/{pond['id']}/activities", json={
            "activity_type": "observation",
            "title": "Water pH check",
            "description": "pH 7.4, DO normal",
        })
        self.assertEqual(r.status_code, 201)

        res = client.get(f"/api/v1/portfolios/enterprises/{pond['id']}/activities")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["count"], 1)
        self.assertEqual(res.json()["activities"][0]["enterprise_type"], "aquaculture")


if __name__ == "__main__":
    unittest.main()
