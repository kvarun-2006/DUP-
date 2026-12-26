import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


class TestPortfolioStage5(unittest.TestCase):
    @patch("app.services.weather_service.get_weather_context", new_callable=AsyncMock)
    def test_live_weather_is_attached_and_marked_verified_when_available(self, mock_weather):
        mock_weather.return_value = {
            "available": True,
            "source": "Open-Meteo",
            "temperature_c": 31.2,
            "humidity_pct": 72,
            "precipitation_probability": 40,
            "agricultural_hints": ["Favorable weather window for field operations."],
        }

        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Plot A", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"},
            ],
            "target_season": "KHARIF",
            "latitude": 17.448,
            "longitude": 78.672,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["completeness"]["factors"]["weather"], "verified")
        self.assertTrue(data["weather"]["available"])
        self.assertEqual(data["weather"]["temperature_c"], 31.2)

    @patch("app.services.weather_service.get_weather_context", new_callable=AsyncMock)
    def test_weather_failure_is_marked_missing_never_fabricated(self, mock_weather):
        mock_weather.side_effect = RuntimeError("Open-Meteo timeout")

        res = client.post("/api/v1/portfolios/recommend", json={
            "plots": [
                {"id": "p1", "name": "Plot A", "area": 2.0, "soil_type": "BLACK", "water_availability": "moderate"},
            ],
            "target_season": "KHARIF",
            "latitude": 17.448,
            "longitude": 78.672,
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIsNone(data["weather"])
        self.assertEqual(data["completeness"]["factors"]["weather"], "missing")
        self.assertIn("weather", data["completeness"]["missing_factors"])


if __name__ == "__main__":
    unittest.main()
