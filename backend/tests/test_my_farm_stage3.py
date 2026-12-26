import unittest
from unittest.mock import patch

from app.services import context_engine_service, farm_service, portfolio_service


class TestMyFarmStage3(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        for k in farm_service._MEMORY_STORE:
            farm_service._MEMORY_STORE[k].clear()
        for k in portfolio_service._PORTFOLIO_MEMORY_STORE:
            portfolio_service._PORTFOLIO_MEMORY_STORE[k].clear()

        self.p1 = patch("app.services.farm_service.get_supabase_client", return_value=None)
        self.p2 = patch("app.services.portfolio_service.get_supabase_client", return_value=None)
        self.p3 = patch("app.services.context_engine_service.get_supabase_client", return_value=None)
        self.p1.start()
        self.p2.start()
        self.p3.start()

    def tearDown(self):
        self.p1.stop()
        self.p2.stop()
        self.p3.stop()

    async def test_unified_context_returns_multiple_plots_cycles_history_and_enterprises(self):
        farmer = await farm_service.get_or_create_farmer(phone="9876543210", name="Lakshmi")
        farm = await farm_service.create_farm(farmer["id"], {"name": "Green Valley Farm", "total_area": 5.0})
        plot_a = await farm_service.create_field(farm["id"], {"name": "Plot A", "area": 3.0})
        plot_b = await farm_service.create_field(farm["id"], {"name": "Plot B", "area": 2.0})

        cyc_a = await farm_service.create_crop_cycle(plot_a["id"], {"crop_name": "Cotton", "area": 3.0, "status": "active"})
        cyc_b = await farm_service.create_crop_cycle(plot_b["id"], {"crop_name": "Red Gram", "area": 2.0, "status": "active"})
        await farm_service.create_crop_cycle(plot_a["id"], {"crop_name": "Bengal Gram", "area": 3.0, "status": "harvested"})

        await portfolio_service.create_enterprise_for_farm(
            farm["id"],
            {
                "enterprise_type": "aquaculture",
                "name": "Fish Pond",
                "water_body_area_acres": 0.5,
            },
            farmer_id=farmer["id"],
            lifecycle_status="active",
        )

        ctx = await context_engine_service.get_farm_context(farmer_phone="9876543210")
        self.assertTrue(ctx["success"])
        self.assertEqual(len(ctx["fields"]), 2)
        self.assertEqual(len(ctx["active_crop_cycles"]), 2)
        self.assertEqual(len(ctx["historical_crop_cycles"]), 1)
        self.assertEqual(len(ctx["enterprises"]), 1)
        self.assertEqual(ctx["total_farm_area_acres"], 5.0)
        self.assertEqual(ctx["enterprises"][0]["enterprise_type"], "aquaculture")

        # Selecting Plot B / Red Gram explicitly updates active crop context
        ctx_b = await context_engine_service.get_farm_context(
            farmer_phone="9876543210",
            field_id=plot_b["id"],
            crop_cycle_id=cyc_b["id"],
        )
        self.assertEqual(ctx_b["crop"]["id"], cyc_b["id"])
        self.assertEqual(ctx_b["crop"]["crop_name"], "Red Gram")
        self.assertEqual(ctx_b["field"]["id"], plot_b["id"])

    async def test_no_active_cycles_returns_none_never_cancelled_historical_crop(self):
        farmer = await farm_service.get_or_create_farmer(phone="9347025781", name="Rishik")
        farm = await farm_service.create_farm(farmer["id"], {"name": "Rishik Farm", "total_area": 5.0})
        plot = await farm_service.create_field(farm["id"], {"name": "Main Plot", "area": 5.0})
        await farm_service.create_crop_cycle(plot["id"], {
            "crop_name": "Groundnut",
            "area": 5.0,
            "status": "cancelled",
        })

        ctx = await context_engine_service.get_farm_context(farmer_phone="9347025781")
        self.assertTrue(ctx["success"])
        self.assertIsNone(ctx["crop"])
        self.assertEqual(ctx["active_crop_cycles"], [])
        self.assertEqual(len(ctx["historical_crop_cycles"]), 1)

    async def test_newest_active_cycle_selected_deterministically(self):
        farmer = await farm_service.get_or_create_farmer(phone="9347025782", name="Test")
        farm = await farm_service.create_farm(farmer["id"], {"name": "Test Farm", "total_area": 5.0})
        plot = await farm_service.create_field(farm["id"], {"name": "Main Plot", "area": 5.0})
        older = await farm_service.create_crop_cycle(plot["id"], {
            "crop_name": "Cotton",
            "area": 2.5,
            "status": "active",
        })
        older["created_at"] = "2026-10-01T00:00:00+00:00"
        newer = await farm_service.create_crop_cycle(plot["id"], {
            "crop_name": "Maize",
            "area": 2.5,
            "status": "active",
        })
        newer["created_at"] = "2026-12-26T10:00:00+00:00"

        ctx = await context_engine_service.get_farm_context(farmer_phone="9347025782")
        self.assertEqual(ctx["crop"]["id"], newer["id"])
        self.assertEqual(ctx["crop"]["crop_name"], "Maize")


if __name__ == "__main__":
    unittest.main()
