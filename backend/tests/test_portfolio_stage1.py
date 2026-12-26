import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.services import farm_service, portfolio_service

client = TestClient(app)


class TestPortfolioStage1(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        # Use isolated in-memory stores for deterministic unit tests
        farm_service._MEMORY_STORE["farmers"].clear()
        farm_service._MEMORY_STORE["farms"].clear()
        farm_service._MEMORY_STORE["fields"].clear()
        farm_service._MEMORY_STORE["crop_cycles"].clear()
        farm_service._MEMORY_STORE["soil_records"].clear()
        farm_service._MEMORY_STORE["farm_activities"].clear()
        portfolio_service._PORTFOLIO_MEMORY_STORE["enterprises"].clear()
        portfolio_service._PORTFOLIO_MEMORY_STORE["portfolios"].clear()
        portfolio_service._PORTFOLIO_MEMORY_STORE["allocations"].clear()

        self.db_patcher_farm = patch("app.services.farm_service.get_supabase_client", return_value=None)
        self.db_patcher_port = patch("app.services.portfolio_service.get_supabase_client", return_value=None)
        self.db_patcher_farm.start()
        self.db_patcher_port.start()

    def tearDown(self):
        self.db_patcher_farm.stop()
        self.db_patcher_port.stop()

    async def _seed_farm_with_two_plots(self):
        farmer = await farm_service.get_or_create_farmer(phone="9876543210", name="Sita")
        farm = await farm_service.create_farm(farmer["id"], {
            "name": "Sita Family Farm",
            "total_area": 5.0,
            "default_soil_type": "BLACK",
        })
        plot_a = await portfolio_service.create_plot_for_farm(
            farm["id"],
            {
                "name": "North Black Plot",
                "area": 3.0,
                "soil_type": "BLACK",
                "irrigation_method": "drip",
                "water_availability": "moderate",
            },
            farmer_id=farmer["id"],
        )
        plot_b = await portfolio_service.create_plot_for_farm(
            farm["id"],
            {
                "name": "South Rainfed Plot",
                "area": 2.0,
                "soil_type": "RED",
                "irrigation_method": "rainfed",
                "water_availability": "rainfed",
            },
            farmer_id=farmer["id"],
        )
        return farmer, farm, plot_a, plot_b

    async def test_multi_plot_portfolio_proposed_then_approved_creates_cycles_and_enterprise(self):
        farmer, farm, plot_a, plot_b = await self._seed_farm_with_two_plots()

        # 1. Create proposed portfolio (must NOT create active crop cycles yet)
        res = client.post("/api/v1/portfolios", json={
            "farm_id": farm["id"],
            "farmer_id": farmer["id"],
            "plan_name": "Kharif Diversified Plan",
            "target_season": "KHARIF",
            "max_budget": 100000,
            "allocations": [
                {
                    "plot_id": plot_a["id"],
                    "item_kind": "crop",
                    "item_name": "Cotton",
                    "allocation_type": "sole",
                    "allocated_area_acres": 3.0,
                    "estimated_cost": 50000,
                },
                {
                    "plot_id": plot_b["id"],
                    "item_kind": "crop",
                    "item_name": "Red Gram",
                    "allocation_type": "sole",
                    "allocated_area_acres": 2.0,
                    "estimated_cost": 25000,
                },
                {
                    "item_kind": "enterprise",
                    "enterprise_type": "aquaculture",
                    "item_name": "Backyard Fish Pond",
                    "allocation_type": "water_body",
                    "water_body_area_acres": 0.5,
                    "estimated_cost": 15000,
                },
            ],
        })
        self.assertEqual(res.status_code, 201)
        portfolio = res.json()["portfolio"]
        self.assertEqual(portfolio["status"], "proposed")
        self.assertEqual(len(farm_service._MEMORY_STORE["crop_cycles"]), 0)
        self.assertEqual(len(portfolio_service._PORTFOLIO_MEMORY_STORE["enterprises"]), 0)

        # 2. Approve explicitly -> creates 2 active crop cycles + 1 active enterprise
        approve = client.post(f"/api/v1/portfolios/{portfolio['id']}/approve", json={
            "farmer_id": farmer["id"],
        })
        self.assertEqual(approve.status_code, 200)
        body = approve.json()
        self.assertFalse(body["already_approved"])
        self.assertEqual(len(body["created_crop_cycles"]), 2)
        self.assertEqual(len(body["created_enterprises"]), 1)
        self.assertEqual(body["portfolio"]["status"], "approved")
        self.assertIsNotNone(body["portfolio"]["approved_at"])

        # 3. Re-approving is idempotent (no duplicates)
        approve_again = client.post(f"/api/v1/portfolios/{portfolio['id']}/approve", json={
            "farmer_id": farmer["id"],
        })
        self.assertEqual(approve_again.status_code, 200)
        self.assertTrue(approve_again.json()["already_approved"])
        self.assertEqual(len(farm_service._MEMORY_STORE["crop_cycles"]), 2)

        # 4. Approved portfolio cannot be mutated (preserves history)
        edit_res = client.patch(f"/api/v1/portfolios/{portfolio['id']}", json={
            "farmer_id": farmer["id"],
            "plan_name": "Mutated Name",
        })
        self.assertEqual(edit_res.status_code, 400)

    async def test_validation_rejects_over_allocation_budget_aquaculture_and_water_conflict(self):
        farmer, farm, plot_a, plot_b = await self._seed_farm_with_two_plots()

        # Over-allocated plot + budget exceeded + aquaculture without pond + Paddy on rainfed plot
        val_res = client.post("/api/v1/portfolios/validate-allocations", json={
            "farm_id": farm["id"],
            "farmer_id": farmer["id"],
            "max_budget": 10000,
            "allocations": [
                {
                    "plot_id": plot_a["id"],
                    "item_kind": "crop",
                    "item_name": "Cotton",
                    "allocated_area_acres": 4.0,  # exceeds 3.0
                    "estimated_cost": 20000,      # exceeds 10000
                },
                {
                    "plot_id": plot_b["id"],
                    "item_kind": "crop",
                    "item_name": "Paddy",         # very_high water on rainfed plot
                    "allocated_area_acres": 1.0,
                    "estimated_cost": 5000,
                },
                {
                    "item_kind": "enterprise",
                    "enterprise_type": "aquaculture",
                    "item_name": "Fish Pond",
                    "water_body_area_acres": 0,   # must be > 0
                },
            ],
        })
        self.assertEqual(val_res.status_code, 200)
        data = val_res.json()
        self.assertFalse(data["valid"])
        joined = " | ".join(data["errors"])
        self.assertIn("exceeds available 3.00 acres", joined)
        self.assertIn("exceeds your maximum budget", joined)
        self.assertIn("aquaculture requires explicit pond/water-body area", joined)
        self.assertIn("very high water availability", joined)

    async def test_intercropping_shares_plot_area_and_ownership_is_enforced(self):
        farmer, farm, plot_a, _ = await self._seed_farm_with_two_plots()

        # Valid intercropping on 3-acre plot (Cotton + Red Gram share the same 3 acres)
        val_res = client.post("/api/v1/portfolios/validate-allocations", json={
            "farm_id": farm["id"],
            "farmer_id": farmer["id"],
            "allocations": [
                {
                    "plot_id": plot_a["id"],
                    "item_kind": "crop",
                    "item_name": "Cotton",
                    "allocation_type": "intercropping",
                    "intercrop_group_id": "g1",
                    "allocated_area_acres": 3.0,
                },
                {
                    "plot_id": plot_a["id"],
                    "item_kind": "crop",
                    "item_name": "Red Gram",
                    "allocation_type": "intercropping",
                    "intercrop_group_id": "g1",
                    "allocated_area_acres": 3.0,
                },
            ],
        })
        self.assertEqual(val_res.status_code, 200)
        self.assertTrue(val_res.json()["valid"])

        # Ownership enforcement
        other_farmer = await farm_service.get_or_create_farmer(phone="9123456789", name="Other")
        forbidden_res = client.post(f"/api/v1/portfolios/farms/{farm['id']}/plots", json={
            "farmer_id": other_farmer["id"],
            "name": "Unauthorized Plot",
            "area": 1.0,
        })
        self.assertEqual(forbidden_res.status_code, 403)

    async def test_crop_catalog_and_farmer_soil_statement_not_verified(self):
        cat_res = client.get("/api/v1/portfolios/crop-catalog")
        self.assertEqual(cat_res.status_code, 200)
        self.assertGreaterEqual(cat_res.json()["count"], 5)

        # Verify Stage 0 bug fix: farmer statement soil record is NOT marked lab-verified
        result = await farm_service.select_crop_for_farm(
            farmer_phone="9876543211",
            crop_name="Cotton",
            area_acres=2.0,
            soil_type="BLACK",
            farmer_name="Ramesh",
        )
        self.assertTrue(result["success"])
        field_id = result["field"]["id"]
        soil_rec = await farm_service.get_soil_record_by_field(field_id)
        self.assertEqual(soil_rec["source"], "farmer_statement")
        self.assertFalse(soil_rec["is_verified"])


if __name__ == "__main__":
    unittest.main()
