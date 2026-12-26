import asyncio
import unittest
from unittest.mock import AsyncMock, patch

from app.services import portfolio_service


class TestDynamicLandAllocationValidation(unittest.TestCase):
    def _mock_farm_env(self):
        return (
            patch("app.services.farm_service.get_or_create_farmer", new=AsyncMock(return_value={"id": "f-1", "name": "Test Farmer", "phone": "+919000000000"})),
            patch("app.services.farm_service.list_farms_by_farmer", new=AsyncMock(return_value=[{"id": "farm-1", "total_area": 5.0}])),
            patch("app.services.farm_service.update_farm", new=AsyncMock(return_value={"id": "farm-1"})),
            patch("app.services.farm_service.list_fields_by_farm", new=AsyncMock(return_value=[{"id": "fld-1", "name": "Main Plot", "area": 5.0}])),
            patch("app.services.farm_service.list_crop_cycles_by_field", new=AsyncMock(return_value=[])),
            patch("app.services.farm_service.create_soil_record", new=AsyncMock(return_value={"id": "soil-1"})),
            patch("app.services.farm_service.create_crop_cycle", new=AsyncMock(side_effect=lambda fid, data: {"id": f"cyc-{data['crop_name']}", **data})),
            patch("app.services.farm_service.record_farm_activity", new=AsyncMock(return_value={"id": "act-1"})),
            patch.object(portfolio_service, "get_supabase_client", return_value=None),
        )

    def test_exact_and_partial_decimal_allocations_succeed(self):
        patches = self._mock_farm_env()
        for p in patches:
            p.start()
        try:
            # 1.25 + 0.5 = 1.75 acres on a 5-acre farm (3.25 left unallocated)
            res = asyncio.run(portfolio_service.approve_unified_plan_atomic(
                farmer_phone="+919000000000",
                farmer_name="Test Farmer",
                total_acres=5.0,
                soil_type="BLACK",
                requested_crop_count=2,
                selected_crops=[
                    {"item_name": "Cotton", "allocated_area_acres": 1.25},
                    {"item_name": "Red Gram", "allocated_area_acres": 0.5},
                ],
            ))
            self.assertTrue(res["success"])
            areas = [c["area"] for c in res["created_crop_cycles"]]
            self.assertEqual(areas, [1.25, 0.5])
        finally:
            for p in patches:
                p.stop()

    def test_over_allocation_rejected_by_server(self):
        patches = self._mock_farm_env()
        for p in patches:
            p.start()
        try:
            with self.assertRaises(ValueError) as ctx:
                asyncio.run(portfolio_service.approve_unified_plan_atomic(
                    farmer_phone="+919000000000",
                    farmer_name="Test Farmer",
                    total_acres=5.0,
                    soil_type="BLACK",
                    requested_crop_count=2,
                    selected_crops=[
                        {"item_name": "Cotton", "allocated_area_acres": 3.0},
                        {"item_name": "Red Gram", "allocated_area_acres": 2.5},
                    ],
                ))
            self.assertIn("exceeds available farm land", str(ctx.exception))
        finally:
            for p in patches:
                p.stop()

    def test_intercropping_group_does_not_double_count_land(self):
        patches = self._mock_farm_env()
        for p in patches:
            p.start()
        try:
            res = asyncio.run(portfolio_service.approve_unified_plan_atomic(
                farmer_phone="+919000000000",
                farmer_name="Test Farmer",
                total_acres=5.0,
                soil_type="BLACK",
                requested_crop_count=2,
                selected_crops=[
                    {"item_name": "Cotton", "allocated_area_acres": 4.0, "allocation_type": "intercropping", "intercrop_group_id": "ic-1"},
                    {"item_name": "Red Gram", "allocated_area_acres": 4.0, "allocation_type": "intercropping", "intercrop_group_id": "ic-1"},
                ],
            ))
            self.assertTrue(res["success"])
            self.assertEqual(len(res["created_crop_cycles"]), 2)
        finally:
            for p in patches:
                p.stop()

    def test_zero_allocation_rejected(self):
        patches = self._mock_farm_env()
        for p in patches:
            p.start()
        try:
            with self.assertRaises(ValueError):
                asyncio.run(portfolio_service.approve_unified_plan_atomic(
                    farmer_phone="+919000000000",
                    farmer_name="Test Farmer",
                    total_acres=5.0,
                    soil_type="BLACK",
                    requested_crop_count=1,
                    selected_crops=[{"item_name": "Cotton", "allocated_area_acres": 0}],
                ))
        finally:
            for p in patches:
                p.stop()


if __name__ == "__main__":
    unittest.main()
