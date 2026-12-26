import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

from app.services import daily_plan_service
from app.services.crop_lifecycle_service import determine_crop_stage


class TestDailyPlan24HourLock(unittest.TestCase):
    def setUp(self):
        daily_plan_service._DAILY_PLAN_CACHE.clear()

    def test_bengal_gram_stage_resolved(self):
        stage = determine_crop_stage("Bengal Gram (Chickpea)", 1)
        self.assertEqual(stage["current_stage"], "Germination & Establishment")
        self.assertTrue(stage["lifecycle_supported"])

    def test_generates_once_and_locks_for_24_hours(self):
        maize_cycle = {
            "id": "cyc-maize-1",
            "field_id": "fld-1",
            "crop_name": "Maize",
            "area": 2.5,
            "sowing_date": datetime.now(timezone.utc).date().isoformat(),
            "status": "active",
        }
        gram_cycle = {
            "id": "cyc-gram-1",
            "field_id": "fld-1",
            "crop_name": "Bengal Gram (Chickpea)",
            "area": 2.5,
            "sowing_date": datetime.now(timezone.utc).date().isoformat(),
            "status": "active",
        }
        fake_weather = {
            "temperature_c": 29.0,
            "relative_humidity_pct": 55.0,
            "precipitation_probability_pct": 10,
            "wind_speed_kmh": 8.0,
            "precipitation_mm": 0.0,
            "weather_condition": "Mainly clear",
            "source": "Open-Meteo",
        }

        async def _get_cycle(cid):
            return maize_cycle if cid == "cyc-maize-1" else gram_cycle

        with (
            patch.object(daily_plan_service, "get_crop_cycle_by_id", side_effect=_get_cycle),
            patch.object(daily_plan_service, "get_field_by_id", new=AsyncMock(return_value={"id": "fld-1", "farm_id": "farm-1"})),
            patch.object(daily_plan_service, "get_farm_by_id", new=AsyncMock(return_value={"id": "farm-1", "default_soil_type": "BLACK"})),
            patch.object(daily_plan_service, "get_soil_record_by_field", new=AsyncMock(return_value={"soil_type": "BLACK"})),
            patch.object(daily_plan_service, "_find_persisted_daily_plan", new=AsyncMock(return_value=None)),
            patch.object(daily_plan_service, "get_weather_context", new=AsyncMock(return_value=fake_weather)),
            patch.object(daily_plan_service, "_try_generate_ai_plan", new=AsyncMock(return_value=None)) as mock_ai,
            patch.object(daily_plan_service, "record_farm_activity", new=AsyncMock(return_value={"id": "act-1"})) as mock_rec,
        ):
            # First call generates fresh plan for Maize
            p1 = asyncio.run(daily_plan_service.get_or_generate_daily_plan("cyc-maize-1"))
            self.assertFalse(p1["from_cache"])
            self.assertEqual(p1["crop_name"], "Maize")
            self.assertEqual(mock_ai.call_count, 1)
            self.assertEqual(mock_rec.call_count, 1)

            # Second call within 24h returns locked cached plan without regenerating
            p2 = asyncio.run(daily_plan_service.get_or_generate_daily_plan("cyc-maize-1"))
            self.assertTrue(p2["from_cache"])
            self.assertEqual(p2["generated_at"], p1["generated_at"])
            self.assertEqual(mock_ai.call_count, 1)
            self.assertEqual(mock_rec.call_count, 1)

            # Different crop cycle (Bengal Gram) gets its OWN distinct plan!
            p_gram = asyncio.run(daily_plan_service.get_or_generate_daily_plan("cyc-gram-1"))
            self.assertFalse(p_gram["from_cache"])
            self.assertEqual(p_gram["crop_name"], "Bengal Gram (Chickpea)")
            self.assertEqual(p_gram["stage"], "Germination & Establishment")
            self.assertNotEqual(p_gram["tasks"][0]["detail"], p1["tasks"][0]["detail"])

            # Simulate expiration after 24 hours -> regenerates fresh plan
            expired_at = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
            daily_plan_service._DAILY_PLAN_CACHE["cyc-maize-1::en"]["expires_at"] = expired_at
            p3 = asyncio.run(daily_plan_service.get_or_generate_daily_plan("cyc-maize-1"))
            self.assertFalse(p3["from_cache"])
            self.assertGreater(mock_rec.call_count, 2)

            # Switching language to Telugu ('te') generates a separate Telugu-locked plan
            p_te = asyncio.run(daily_plan_service.get_or_generate_daily_plan("cyc-maize-1", language="te"))
            self.assertFalse(p_te["from_cache"])
            self.assertEqual(p_te["language"], "te")
            self.assertIn("రోజు", p_te["summary"])
            # Cached on repeat Telugu request
            p_te2 = asyncio.run(daily_plan_service.get_or_generate_daily_plan("cyc-maize-1", language="te"))
            self.assertTrue(p_te2["from_cache"])


if __name__ == "__main__":
    unittest.main()
