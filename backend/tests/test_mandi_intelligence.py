import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch, MagicMock, AsyncMock

import httpx
from fastapi.testclient import TestClient

from app.main import app
from app.core.config import settings
from app.models.mandi_models import MandiAdvisorRequest
from app.services.mandi_service import (
    MandiService,
    compute_trend,
    normalise_commodity,
    normalise_record,
    parse_arrival_date,
    parse_price,
)

client = TestClient(app)


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _iso_days_ago(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def _raw_record(**overrides):
    record = {
        "state": "TELANGANA",
        "district": "WARANGAL",
        "market": "ENUMAMULA",
        "commodity": "Chilli",
        "variety": "Teja",
        "grade": "FAQ",
        "arrival_date": "15/03/2024",
        "min_price": "14,500",
        "max_price": "18,200",
        "modal_price": "16,800",
    }
    record.update(overrides)
    return record


def _datagov_payload(records=None, total=None):
    records = records if records is not None else [_raw_record()]
    return {
        "total": total if total is not None else len(records),
        "count": len(records),
        "records": records,
    }


class _Chain:
    """Chainable Supabase query mock: every builder call returns itself."""

    def __init__(self, rows=None):
        self._rows = rows if rows is not None else []
        self.upsert_calls = []

    def select(self, *args, **kwargs):
        return self

    def eq(self, *args, **kwargs):
        return self

    def gte(self, *args, **kwargs):
        return self

    def lte(self, *args, **kwargs):
        return self

    def order(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def upsert(self, payload, **kwargs):
        self.upsert_calls.append((payload, kwargs))
        return self

    def execute(self):
        result = MagicMock()
        result.data = self._rows
        return result


def _db_mock(rows=None):
    db = MagicMock()
    chain = _Chain(rows)
    db.table.return_value = chain
    return db, chain


class TestMandiNormalisationHelpers(unittest.TestCase):
    """Pure helpers: commodity mapping, price sanitising, date parsing."""

    def test_commodity_alias_mapping(self):
        self.assertEqual(normalise_commodity("Chilli"), "Chilli")
        self.assertEqual(normalise_commodity("CHILLIES"), "Chilli")
        self.assertEqual(normalise_commodity("Red Chilli"), "Chilli")
        self.assertEqual(normalise_commodity("Paddy (Dhan)"), "Paddy")
        self.assertEqual(normalise_commodity("Paddy(Dhan)"), "Paddy")
        self.assertEqual(normalise_commodity("Cotton (Raw)"), "Cotton")
        self.assertEqual(normalise_commodity("TOMATO"), "Tomato")
        self.assertEqual(normalise_commodity("Onion"), "Onion")
        self.assertEqual(normalise_commodity("Potato"), "Potato")
        self.assertIsNone(normalise_commodity("Bengal Gram"))
        self.assertIsNone(normalise_commodity(None))

    def test_price_sanitising(self):
        self.assertEqual(parse_price("14,500"), 14500.0)
        self.assertEqual(parse_price("16800.5"), 16800.5)
        self.assertEqual(parse_price(1200), 1200.0)
        self.assertIsNone(parse_price("NA"))
        self.assertIsNone(parse_price("N/A"))
        self.assertIsNone(parse_price(""))
        self.assertIsNone(parse_price("-"))
        self.assertIsNone(parse_price(None))
        self.assertIsNone(parse_price("abc"))

    def test_arrival_date_parsing(self):
        self.assertEqual(parse_arrival_date("15/03/2024"), "2024-03-15")
        self.assertEqual(parse_arrival_date("1/3/2024"), "2024-03-01")
        self.assertEqual(parse_arrival_date("2024-03-15"), "2024-03-15")
        self.assertIsNone(parse_arrival_date("not-a-date"))
        self.assertIsNone(parse_arrival_date(None))

    def test_normalise_record_maps_fields(self):
        rec = normalise_record(_raw_record())
        self.assertEqual(rec["commodity"], "Chilli")
        self.assertEqual(rec["arrival_date"], "2024-03-15")
        self.assertEqual(rec["min_price"], 14500.0)
        self.assertEqual(rec["max_price"], 18200.0)
        self.assertEqual(rec["modal_price"], 16800.0)
        self.assertEqual(rec["unit"], "\u20b9/quintal")
        self.assertIn("data.gov.in", rec["source"])

    def test_normalise_record_drops_na_prices_not_fabricates(self):
        rec = normalise_record(_raw_record(min_price="NA", max_price="NA", modal_price="NA"))
        self.assertIsNone(rec["min_price"])
        self.assertIsNone(rec["max_price"])
        self.assertIsNone(rec["modal_price"])

    def test_compute_trend_from_real_points_only(self):
        increase = compute_trend([
            {"arrival_date": "2024-03-01", "avg_modal_price": 1000.0},
            {"arrival_date": "2024-03-02", "avg_modal_price": 1000.0},
            {"arrival_date": "2024-03-03", "avg_modal_price": 2000.0},
            {"arrival_date": "2024-03-04", "avg_modal_price": 2000.0},
        ])
        self.assertEqual(increase[0], "increase")
        decrease = compute_trend([
            {"arrival_date": "2024-03-01", "avg_modal_price": 2000.0},
            {"arrival_date": "2024-03-02", "avg_modal_price": 2000.0},
            {"arrival_date": "2024-03-03", "avg_modal_price": 1000.0},
            {"arrival_date": "2024-03-04", "avg_modal_price": 1000.0},
        ])
        self.assertEqual(decrease[0], "decrease")
        self.assertEqual(compute_trend([{"arrival_date": "2024-03-01", "avg_modal_price": 100.0}])[0], "insufficient_data")
        self.assertEqual(compute_trend([{"arrival_date": "2024-03-01", "avg_modal_price": None}])[0], "insufficient_data")


class TestMandiPricesEndpoint(unittest.TestCase):
    """GET /api/v1/mandi/prices against mocked data.gov.in (no network)."""

    def setUp(self):
        self.api_key_patcher = patch.object(settings, "DATA_GOV_API_KEY", "test-key")
        self.db_patcher = patch("app.services.mandi_service.get_supabase_client", return_value=None)
        self.llm_patcher = patch.object(settings, "FIREWORKS_API_KEY", "")
        self.api_key_patcher.start()
        self.db_patcher.start()
        self.llm_patcher.start()

    def tearDown(self):
        self.api_key_patcher.stop()
        self.db_patcher.stop()
        self.llm_patcher.stop()

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_01_valid_response_normalised(self, mock_client_cls):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload([
            _raw_record(),
            _raw_record(
                market="KHAMMAM", district="KHAMMAM", commodity="Chillies",
                variety="Wonder Hot", arrival_date="16/03/2024",
                min_price="13,800", max_price="17,500", modal_price="16,200",
            ),
        ])
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/prices?commodity=Chilli")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["success"])
        self.assertTrue(data["available"])
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["unit"], "\u20b9/quintal")
        self.assertIn("data.gov.in", data["source"])
        by_date = {p["arrival_date"]: p for p in data["prices"]}
        self.assertEqual(by_date["2024-03-15"]["commodity"], "Chilli")
        self.assertEqual(by_date["2024-03-15"]["modal_price"], 16800.0)
        self.assertEqual(by_date["2024-03-16"]["commodity"], "Chilli")
        self.assertEqual(by_date["2024-03-16"]["modal_price"], 16200.0)
        # Sorting: latest arrival date first
        self.assertEqual(data["prices"][0]["arrival_date"], "2024-03-16")

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_02_empty_response_no_fabrication(self, mock_client_cls):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload(records=[], total=0)
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/prices?commodity=Tomato")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["success"])
        self.assertEqual(data["prices"], [])
        self.assertEqual(data["count"], 0)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_03_na_prices_become_none_not_zero(self, mock_client_cls):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload([
            _raw_record(min_price="NA", max_price="NA", modal_price="NA"),
        ])
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/prices?commodity=Chilli")
        data = res.json()
        self.assertTrue(data["available"])
        prices = data["prices"][0]
        self.assertIsNone(prices["min_price"])
        self.assertIsNone(prices["max_price"])
        self.assertIsNone(prices["modal_price"])

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_04_timeout_returns_unavailable_without_prices(self, mock_client_cls):
        mock_client = AsyncMock()
        mock_client.get.side_effect = httpx.TimeoutException("timed out")
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/prices?commodity=Chilli")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["success"])
        self.assertFalse(data["available"])
        self.assertEqual(data["prices"], [])
        self.assertIsNotNone(data["unavailable_reason"])
        self.assertIn("timed out", data["unavailable_reason"])

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_05_quota_capped_demo_key_detected(self, mock_client_cls):
        capped_records = [
            _raw_record(market=f"MARKET-{i}", arrival_date="15/03/2024", modal_price=str(1000 + i))
            for i in range(10)
        ]
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload(capped_records, total=5000)
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/prices?commodity=Chilli")
        data = res.json()
        self.assertTrue(data["available"])
        self.assertTrue(data["quota_capped"])
        self.assertIsNotNone(data["quota_notice"])
        self.assertIn("demo key", data["quota_notice"].lower())
        self.assertEqual(data["count"], 10)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_06_missing_api_key_is_unavailable(self, mock_client_cls):
        with patch.object(settings, "DATA_GOV_API_KEY", ""):
            res = client.get("/api/v1/mandi/prices?commodity=Chilli")
        data = res.json()
        self.assertFalse(data["available"])
        self.assertEqual(data["prices"], [])
        self.assertIn("DATA_GOV_API_KEY", data["unavailable_reason"])
        mock_client_cls.assert_not_called()

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_07_q_and_date_filters_applied_locally(self, mock_client_cls):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload([
            _raw_record(market="ENUMAMULA", arrival_date="10/03/2024", modal_price="100"),
            _raw_record(market="KHAMMAM", arrival_date="20/03/2024", modal_price="200"),
        ])
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/prices?commodity=Chilli&q=KHAMMAM")
        data = res.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["prices"][0]["market"], "KHAMMAM")

        res2 = client.get(
            "/api/v1/mandi/prices?commodity=Chilli&date_from=2024-03-15&date_to=2024-03-25"
        )
        data2 = res2.json()
        self.assertEqual(data2["count"], 1)
        self.assertEqual(data2["prices"][0]["arrival_date"], "2024-03-20")


class TestMandiCacheRoundTrip(unittest.TestCase):
    """Supabase snapshot cache: upsert-on-fetch + TTL-aware read."""

    def setUp(self):
        self.api_key_patcher = patch.object(settings, "DATA_GOV_API_KEY", "test-key")
        self.llm_patcher = patch.object(settings, "FIREWORKS_API_KEY", "")
        self.api_key_patcher.start()
        self.llm_patcher.start()

    def tearDown(self):
        self.api_key_patcher.stop()
        self.llm_patcher.stop()

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_01_fetch_upserts_then_serves_from_cache(self, mock_client_cls):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload([_raw_record()])
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        service = MandiService()

        # First call: cache miss (no rows) -> live fetch -> upsert
        with patch("app.services.mandi_service.get_supabase_client") as mock_get_db:
            db, chain = _db_mock(rows=[])
            mock_get_db.return_value = db
            result = asyncio.run(service.get_prices(commodity="Chilli"))
            self.assertTrue(result["available"])
            self.assertFalse(result["from_cache"])
            self.assertEqual(result["count"], 1)
            self.assertEqual(len(chain.upsert_calls), 1)
            payload = chain.upsert_calls[0][0]
            self.assertEqual(payload[0]["commodity"], "Chilli")
            self.assertEqual(payload[0]["arrival_date"], "2024-03-15")
            self.assertEqual(payload[0]["modal_price"], 16800.0)

        # Second call: fresh cache rows -> served from cache, no extra HTTP call
        cached_row = {
            "commodity": "Chilli",
            "variety": "Teja",
            "grade": "FAQ",
            "market": "ENUMAMULA",
            "district": "WARANGAL",
            "state": "TELANGANA",
            "arrival_date": "2024-03-15",
            "min_price": 14500.0,
            "max_price": 18200.0,
            "modal_price": 16800.0,
            "fetched_at": _iso_now(),
        }
        with patch("app.services.mandi_service.get_supabase_client") as mock_get_db:
            db, chain = _db_mock(rows=[cached_row])
            mock_get_db.return_value = db
            result2 = asyncio.run(service.get_prices(commodity="Chilli"))
            self.assertTrue(result2["available"])
            self.assertTrue(result2["from_cache"])
            self.assertEqual(result2["count"], 1)
            self.assertEqual(result2["prices"][0]["modal_price"], 16800.0)

        # Only one live HTTP request was made across both calls
        self.assertEqual(mock_client.get.call_count, 1)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_02_stale_cache_is_not_used_as_fresh(self, mock_client_cls):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload([_raw_record(modal_price="17,000")])
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        stale_row = {
            "commodity": "Chilli",
            "market": "ENUMAMULA",
            "district": "WARANGAL",
            "state": "TELANGANA",
            "arrival_date": "2024-03-10",
            "modal_price": 9999.0,
            "fetched_at": _iso_days_ago(48),
        }
        db, chain = _db_mock(rows=[stale_row])
        with patch("app.services.mandi_service.get_supabase_client", return_value=db):
            service = MandiService()
            result = asyncio.run(service.get_prices(commodity="Chilli"))
            self.assertTrue(result["available"])
            self.assertFalse(result["from_cache"])
            self.assertEqual(result["prices"][0]["modal_price"], 17000.0)

    def test_03_live_failure_falls_back_to_cached_snapshots_only(self):
        service = MandiService()
        cached_row = {
            "commodity": "Chilli",
            "market": "ENUMAMULA",
            "district": "WARANGAL",
            "state": "TELANGANA",
            "arrival_date": "2024-03-10",
            "modal_price": 15500.0,
            "fetched_at": _iso_days_ago(48),
        }
        db, chain = _db_mock(rows=[cached_row])

        async def _run():
            with patch("app.services.mandi_service.get_supabase_client", return_value=db), \
                 patch.object(service, "_fetch_records", new=AsyncMock(return_value={
                     "available": False,
                     "records": [],
                     "quota_capped": False,
                     "quota_notice": None,
                     "unavailable_reason": "data.gov.in request timed out",
                 })):
                return await service.get_prices(commodity="Chilli")

        result = asyncio.run(_run())
        self.assertTrue(result["available"])
        self.assertTrue(result["from_cache"])
        self.assertEqual(result["prices"][0]["modal_price"], 15500.0)
        self.assertIn("unreachable", result["unavailable_reason"])


class TestMandiHistoryCompareAdvisor(unittest.TestCase):
    """History ranges, multi-mandi comparison deltas, advisor wording."""

    def setUp(self):
        self.api_key_patcher = patch.object(settings, "DATA_GOV_API_KEY", "test-key")
        self.db_patcher = patch("app.services.mandi_service.get_supabase_client", return_value=None)
        self.llm_patcher = patch.object(settings, "FIREWORKS_API_KEY", "")
        self.rate_patcher = patch.object(settings, "MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL", 2.0)
        self.backfill_patcher = patch.object(settings, "MANDI_HISTORY_BACKFILL_MAX_DAYS", 0)
        self.api_key_patcher.start()
        self.db_patcher.start()
        self.llm_patcher.start()
        self.rate_patcher.start()
        self.backfill_patcher.start()

    def tearDown(self):
        self.api_key_patcher.stop()
        self.db_patcher.stop()
        self.llm_patcher.stop()
        self.rate_patcher.stop()
        self.backfill_patcher.stop()

    def _history_records(self):
        today = datetime.now(timezone.utc).date()

        def _d(days_ago):
            return (today - timedelta(days=days_ago)).strftime("%d/%m/%Y")

        return [
            _raw_record(market="ENUMAMULA", arrival_date=_d(30), modal_price="10,000", min_price="9,000", max_price="11,000"),
            _raw_record(market="ENUMAMULA", arrival_date=_d(20), modal_price="10,000", min_price="9,000", max_price="11,000"),
            _raw_record(market="ENUMAMULA", arrival_date=_d(10), modal_price="12,000", min_price="11,000", max_price="13,000"),
            _raw_record(market="ENUMAMULA", arrival_date=_d(2), modal_price="12,000", min_price="11,000", max_price="13,000"),
        ]

    def _patch_pages(self, mock_client_cls, payloads):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.side_effect = list(payloads)
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

    def _patch_page_repeat(self, mock_client_cls, payload):
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.side_effect = lambda *args, **kwargs: payload
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_01_history_ranges_and_trend(self, mock_client_cls):
        self._patch_page_repeat(mock_client_cls, _datagov_payload(self._history_records(), total=4))

        for range_key, min_expected_points in [("7d", 1), ("30d", 4)]:
            res = client.get(
                f"/api/v1/mandi/history?commodity=Chilli&market=ENUMAMULA&range={range_key}"
            )
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertTrue(data["available"])
            self.assertEqual(data["range"], range_key)
            self.assertGreaterEqual(len(data["points"]), min_expected_points)
            for point in data["points"]:
                self.assertIn("arrival_date", point)
            self.assertEqual(data["unit"], "\u20b9/quintal")

        res30 = client.get("/api/v1/mandi/history?commodity=Chilli&market=ENUMAMULA&range=30d")
        data30 = res30.json()
        self.assertEqual(data30["trend"], "increase")
        self.assertIsNotNone(data30["trend_pct"])
        self.assertIn("data.gov.in", data30["disclaimer"] + data30["source"])

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_02_history_1y_note_about_backfill_limits(self, mock_client_cls):
        self._patch_pages(mock_client_cls, [_datagov_payload(self._history_records(), total=4)])
        res = client.get("/api/v1/mandi/history?commodity=Chilli&market=ENUMAMULA&range=1y")
        data = res.json()
        self.assertEqual(data["range"], "1y")
        self.assertIsNotNone(data["note"])
        self.assertIn("backfill", data["note"].lower())
        self.assertIn("days without reported prices are left empty", data["note"].lower())

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_03_compare_deltas_and_reporting_dates(self, mock_client_cls):
        today = datetime.now(timezone.utc).date()
        page_a = _datagov_payload([
            _raw_record(market="ENUMAMULA", arrival_date=today.strftime("%d/%m/%Y"), modal_price="10,000")
        ])
        page_b = _datagov_payload([
            _raw_record(market="KHAMMAM", arrival_date=(today - timedelta(days=1)).strftime("%d/%m/%Y"), modal_price="11,500")
        ])
        self._patch_pages(mock_client_cls, [page_a, page_b])

        res = client.get(
            "/api/v1/mandi/compare?commodity=Chilli&markets=ENUMAMULA&markets=KHAMMAM"
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["available"])
        self.assertEqual(data["baseline_market"], "ENUMAMULA")
        markets = {m["market"]: m for m in data["markets"]}
        self.assertEqual(markets["ENUMAMULA"]["modal_price"], 10000.0)
        self.assertEqual(markets["KHAMMAM"]["modal_price"], 11500.0)
        self.assertEqual(markets["KHAMMAM"]["delta_vs_baseline"], 1500.0)
        self.assertEqual(markets["KHAMMAM"]["delta_pct"], 15.0)
        self.assertEqual(markets["ENUMAMULA"]["arrival_date"], today.isoformat())
        self.assertEqual(
            markets["KHAMMAM"]["arrival_date"], (today - timedelta(days=1)).isoformat()
        )

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_03b_compare_same_variety_only_and_reports_variety(self, mock_client_cls):
        today = datetime.now(timezone.utc).date()
        day = today.strftime("%d/%m/%Y")
        page_a = _datagov_payload([
            _raw_record(market="ENUMAMULA", variety="Teja", arrival_date=day, modal_price="10,000"),
            _raw_record(market="ENUMAMULA", variety="Sannam", arrival_date=day, modal_price="9,000"),
        ])
        page_b = _datagov_payload([
            _raw_record(market="KHAMMAM", variety="Teja", arrival_date=day, modal_price="11,500"),
        ])

        # variety=Teja: the Sannam row must not leak into the comparison
        self._patch_pages(mock_client_cls, [page_a, page_b])
        res = client.get(
            "/api/v1/mandi/compare?commodity=Chilli&markets=ENUMAMULA&markets=KHAMMAM&variety=Teja"
        )
        self.assertEqual(res.status_code, 200)
        markets = {m["market"]: m for m in res.json()["markets"]}
        self.assertEqual(markets["ENUMAMULA"]["modal_price"], 10000.0)
        self.assertEqual(markets["ENUMAMULA"]["variety"], "Teja")
        self.assertEqual(markets["KHAMMAM"]["variety"], "Teja")

        # variety=Sannam: KHAMMAM has no such record -> reported as missing, not invented
        self._patch_pages(mock_client_cls, [page_a, page_b])
        res2 = client.get(
            "/api/v1/mandi/compare?commodity=Chilli&markets=ENUMAMULA&markets=KHAMMAM&variety=Sannam"
        )
        markets2 = {m["market"]: m for m in res2.json()["markets"]}
        self.assertEqual(markets2["ENUMAMULA"]["modal_price"], 9000.0)
        self.assertIsNone(markets2["KHAMMAM"]["modal_price"])
        self.assertIsNone(markets2["KHAMMAM"]["arrival_date"])

        # no variety filter: the reported variety of the chosen record is included
        self._patch_pages(mock_client_cls, [page_a, page_b])
        res3 = client.get(
            "/api/v1/mandi/compare?commodity=Chilli&markets=ENUMAMULA&markets=KHAMMAM"
        )
        markets3 = {m["market"]: m for m in res3.json()["markets"]}
        self.assertEqual(markets3["ENUMAMULA"]["variety"], "Teja")
        self.assertIn(markets3["ENUMAMULA"]["arrival_date"], [today.isoformat()])

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_03c_compare_scopes_each_market_to_its_own_region(self, mock_client_cls):
        today = datetime.now(timezone.utc).date()
        day = today.strftime("%d/%m/%Y")
        page_a = _datagov_payload([
            _raw_record(market="ENUMAMULA", state="TELANGANA", district="WARANGAL",
                        arrival_date=day, modal_price="10,000"),
        ])
        page_b = _datagov_payload([
            _raw_record(market="MYSURU", state="KARNATAKA", district="MYSURU",
                        arrival_date=day, modal_price="12,500"),
        ])
        self._patch_pages(mock_client_cls, [page_a, page_b])

        # Cross-state comparison: each market resolves in its own region
        res = client.get(
            "/api/v1/mandi/compare?commodity=Chilli&markets=ENUMAMULA&markets=MYSURU"
            "&market_states=TELANGANA&market_states=KARNATAKA"
            "&market_districts=WARANGAL&market_districts=MYSURU"
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["available"])
        markets = {m["market"]: m for m in data["markets"]}
        self.assertEqual(markets["ENUMAMULA"]["modal_price"], 10000.0)
        self.assertEqual(markets["ENUMAMULA"]["state"], "TELANGANA")
        self.assertEqual(markets["MYSURU"]["modal_price"], 12500.0)
        self.assertEqual(markets["MYSURU"]["state"], "KARNATAKA")

        # Each live request carried the per-market region filters
        request_params = [call.kwargs.get("params") for call in mock_client_cls.return_value.__aenter__.return_value.get.call_args_list]
        states_requested = {p.get("filters[state]") or p.get("filters[state.keyword]") for p in request_params}
        self.assertIn("TELANGANA", states_requested)
        self.assertIn("KARNATAKA", states_requested)
        districts_requested = {p.get("filters[district]") for p in request_params}
        self.assertIn("WARANGAL", districts_requested)
        self.assertIn("MYSURU", districts_requested)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_04_advisor_trend_transport_and_mandatory_disclaimer(self, mock_client_cls):
        history_records = self._history_records()
        home_page = _datagov_payload([
            r for r in history_records if r["market"] == "ENUMAMULA"
        ], total=4)
        far_page = _datagov_payload([
            _raw_record(market="KHAMMAM", arrival_date=datetime.now(timezone.utc).date().strftime("%d/%m/%Y"),
                        modal_price="12,500")
        ])
        # request order: home history, home latest (compare), far latest (compare)
        self._patch_pages(mock_client_cls, [home_page, home_page, far_page])

        payload = MandiAdvisorRequest(
            commodity="Chilli",
            home_market="ENUMAMULA",
            target_markets=["KHAMMAM"],
            distances_km={"ENUMAMULA": 10, "KHAMMAM": 50},
            quantity_quintal=2.0,
        )
        service = MandiService()
        result = asyncio.run(service.advisor(payload))

        self.assertTrue(result["success"])
        self.assertEqual(result["trend"], "increase")
        self.assertIn("data.gov.in", result["trend_explanation"])
        # Transport rate is the configurable, clearly labelled rate
        self.assertEqual(result["transport_rate_per_km_per_quintal"], 2.0)
        estimates = {e["market"]: e for e in result["transport_estimates"]}
        self.assertEqual(estimates["ENUMAMULA"]["transport_cost"], 40.0)  # 2.0 * 10km * 2q
        self.assertEqual(estimates["KHAMMAM"]["transport_cost"], 200.0)  # 2.0 * 50km * 2q
        self.assertEqual(estimates["ENUMAMULA"]["gross_value"], 24000.0)  # 12000 * 2q
        self.assertEqual(estimates["KHAMMAM"]["net_value"], 24800.0)  # 25000 - 200
        self.assertEqual(estimates["KHAMMAM"]["delta_vs_home"], 840.0)  # 24800 - 23960
        self.assertFalse(result["used_llm"])

        # Mandatory disclaimer everywhere
        self.assertIn("Historical trend", result["disclaimer"])
        self.assertIn("future prediction", result["disclaimer"])
        self.assertIn("Historical trend", result["advisor_text"])
        self.assertIn("future prediction", result["advisor_text"])

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_05_advisor_without_distance_still_advises_with_labelled_note(self, mock_client_cls):
        today = datetime.now(timezone.utc).date().strftime("%d/%m/%Y")
        self._patch_pages(mock_client_cls, [
            _datagov_payload([_raw_record(market="ENUMAMULA", arrival_date=today, modal_price="10,000")]),
            _datagov_payload([_raw_record(market="ENUMAMULA", arrival_date=today, modal_price="10,000")]),
            _datagov_payload([_raw_record(market="KHAMMAM", arrival_date=today, modal_price="11,000")]),
        ])
        payload = MandiAdvisorRequest(
            commodity="Chilli", home_market="ENUMAMULA", target_markets=["KHAMMAM"],
            quantity_quintal=1.0,
        )
        result = asyncio.run(MandiService().advisor(payload))
        self.assertTrue(result["success"])
        self.assertIn("future prediction", result["advisor_text"])
        # No distance -> no fabricated transport cost
        for est in result["transport_estimates"]:
            if est["market"] == "KHAMMAM":
                self.assertIsNone(est["transport_cost"])
                self.assertIn("Distance not provided", est["note"])

    def test_06_advisor_requires_commodity_and_home_market(self):
        result = asyncio.run(MandiService().advisor(MandiAdvisorRequest(
            commodity="Chilli", home_market="   ",
        )))
        self.assertFalse(result["success"])
        self.assertIn("home_market", result["unavailable_reason"])


class TestMandiHistoryBackfill(unittest.TestCase):
    """Real-record history backfill from the AGMARKNET historical resource."""

    def setUp(self):
        self.api_key_patcher = patch.object(settings, "DATA_GOV_API_KEY", "test-key")
        self.db_patcher = patch("app.services.mandi_service.get_supabase_client", return_value=None)
        self.llm_patcher = patch.object(settings, "FIREWORKS_API_KEY", "")
        self.api_key_patcher.start()
        self.db_patcher.start()
        self.llm_patcher.start()
        from app.services.mandi_service import _HISTORICAL_DAY_CACHE
        _HISTORICAL_DAY_CACHE.clear()

    def tearDown(self):
        self.api_key_patcher.stop()
        self.db_patcher.stop()
        self.llm_patcher.stop()
        from app.services.mandi_service import _HISTORICAL_DAY_CACHE
        _HISTORICAL_DAY_CACHE.clear()

    @staticmethod
    def _hist_record(date_ddmmyyyy, market="ENUMAMULA", variety="Teja", modal=1000):
        return {
            "State": "TELANGANA",
            "District": "WARANGAL",
            "Market": market,
            "Commodity": "Chilli",
            "Commodity_Code": "10",
            "Variety": variety,
            "Grade": "FAQ",
            "Arrival_Date": date_ddmmyyyy,
            "Min_Price": str(int(modal) - 100),
            "Max_Price": str(int(modal) + 100),
            "Modal_Price": str(modal),
        }

    def _patch_resource_router(self, mock_client_cls, daily_payload, hist_payload_fn):
        def fake_get(url, params=None, **kwargs):
            resp = MagicMock(status_code=200)
            if "35985678" in url:
                resp.json.return_value = hist_payload_fn(params or {})
            else:
                resp.json.return_value = daily_payload
            return resp

        mock_client = AsyncMock()
        mock_client.get.side_effect = fake_get
        mock_client_cls.return_value.__aenter__.return_value = mock_client
        return mock_client

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_01_backfills_missing_dates_with_real_records(self, mock_client_cls):
        today = datetime.now(timezone.utc).date()

        def hist_payload(params):
            d = params.get("filters[Arrival_Date]")
            iso = datetime.strptime(d, "%d/%m/%Y").date()
            modal = 1000 + (iso - (today - timedelta(days=7))).days * 50
            return _datagov_payload(
                [
                    self._hist_record(d, variety="Teja", modal=modal),
                    self._hist_record(d, variety="Other", modal=99999),
                ]
            )

        mock_client = self._patch_resource_router(
            mock_client_cls, _datagov_payload(records=[]), hist_payload
        )

        service = MandiService()
        result = asyncio.run(service.get_history(
            commodity="Chilli", market="ENUMAMULA", range_key="7d",
            state="TELANGANA", variety="Teja",
        ))

        self.assertTrue(result["available"])
        self.assertEqual(len(result["points"]), 8)  # today-7 .. today, one point per day
        for point in result["points"]:
            self.assertIn("arrival_date", point)
            # 'Other' variety (modal 99999) must be excluded by the variety filter
            self.assertLess(point["avg_modal_price"], 99999)
        # strictly real rows only: each day contributes exactly 1 counted record
        self.assertTrue(all(p["records"] == 1 for p in result["points"]))
        # historical resource was queried with exact DD/MM/YYYY filters
        hist_calls = [
            c for c in mock_client.get.call_args_list
            if "35985678" in c.args[0]
        ]
        self.assertGreaterEqual(len(hist_calls), 8)
        sent_dates = {c.kwargs["params"]["filters[Arrival_Date]"] for c in hist_calls}
        self.assertTrue(all(len(d) == 10 and d[2] == "/" for d in sent_dates))
        self.assertEqual(len(result["disclaimer"]) > 0, True)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_02_no_history_message_when_nothing_reported(self, mock_client_cls):
        def hist_payload(_params):
            return _datagov_payload(records=[], total=0)

        self._patch_resource_router(
            mock_client_cls, _datagov_payload(records=[]), hist_payload
        )

        service = MandiService()
        result = asyncio.run(service.get_history(
            commodity="Chilli", market="ENUMAMULA", range_key="7d",
        ))
        self.assertTrue(result["available"])
        self.assertEqual(result["points"], [])
        self.assertEqual(result["trend"], "insufficient_data")

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_03_variety_filter_excludes_other_varieties_from_daily_rows(self, mock_client_cls):
        today = datetime.now(timezone.utc).date().strftime("%d/%m/%Y")
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = _datagov_payload([
            _raw_record(market="ENUMAMULA", variety="Teja", arrival_date=today, modal_price="1000"),
            _raw_record(market="ENUMAMULA", variety="Other", arrival_date=today, modal_price="5000"),
        ])
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        service = MandiService()
        result = asyncio.run(service.get_history(
            commodity="Chilli", market="ENUMAMULA", range_key="7d", variety="Teja",
        ))
        self.assertTrue(result["available"])
        self.assertEqual(len(result["points"]), 1)
        self.assertEqual(result["points"][0]["avg_modal_price"], 1000.0)
        self.assertEqual(result["points"][0]["records"], 1)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    @patch("app.services.mandi_service.get_supabase_client")
    def test_04_backfilled_rows_are_cached_for_fast_repeat_queries(self, mock_sb_cls, mock_client_cls):
        def hist_payload(params):
            d = params.get("filters[Arrival_Date]")
            return _datagov_payload([self._hist_record(d, variety="Teja", modal=1000)])

        cache_db, cache_chain = _db_mock(rows=[])
        mock_sb_cls.return_value = cache_db
        self._patch_resource_router(mock_client_cls, _datagov_payload(records=[]), hist_payload)

        service = MandiService()
        first = asyncio.run(service.get_history(
            commodity="Chilli", market="ENUMAMULA", range_key="7d", state="TELANGANA",
        ))
        self.assertTrue(first["available"])
        self.assertGreaterEqual(len(first["points"]), 1)

        # Real backfilled rows were persisted to the snapshot cache
        self.assertTrue(cache_chain.upsert_calls)
        written = cache_chain.upsert_calls[0][0]
        self.assertTrue(all(r["market"] == "ENUMAMULA" for r in written))
        self.assertGreaterEqual(len(written), 1)

        # Repeat query is served from the cache: zero HTTP requests
        cache_db2, _ = _db_mock(rows=[{**r, "fetched_at": _iso_now()} for r in written])
        mock_sb_cls.return_value = cache_db2
        mock_client2 = AsyncMock()
        mock_client_cls.return_value.__aenter__.return_value = mock_client2

        second = asyncio.run(service.get_history(
            commodity="Chilli", market="ENUMAMULA", range_key="7d", state="TELANGANA",
        ))
        self.assertTrue(second["available"])
        self.assertEqual(len(second["points"]), len(first["points"]))
        self.assertFalse(mock_client2.get.called)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_05_market_name_variants_do_not_silently_drop_history(self, mock_client_cls):
        """AGMARKNET spells market names differently between resources; a
        variant spelling must not reduce the graph to a single stub."""
        today = datetime.now(timezone.utc).date()

        def hist_payload(params):
            d = params.get("filters[Arrival_Date]")
            # Historical resource reports the market with inner double spaces
            rec = self._hist_record(d, market="HARJ  APMC", variety="Teja", modal=1000)
            return _datagov_payload([rec])

        self._patch_resource_router(mock_client_cls, _datagov_payload(records=[]), hist_payload)

        service = MandiService()
        result = asyncio.run(service.get_history(
            commodity="Chilli", market="Harj APMC", range_key="7d",
        ))
        self.assertTrue(result["available"])
        self.assertEqual(len(result["points"]), 8)  # all days kept despite spelling variant

        # Containment variant: query 'Harj APMC' vs rows reported as 'Harj'
        from app.services.mandi_service import _HISTORICAL_DAY_CACHE
        _HISTORICAL_DAY_CACHE.clear()

        def hist_payload_short(params):
            d = params.get("filters[Arrival_Date]")
            return _datagov_payload([self._hist_record(d, market="Harj", variety="Teja", modal=700)])

        self._patch_resource_router(mock_client_cls, _datagov_payload(records=[]), hist_payload_short)
        result2 = asyncio.run(service.get_history(
            commodity="Chilli", market="Harj APMC", range_key="7d",
        ))
        self.assertTrue(result2["available"])
        self.assertEqual(len(result2["points"]), 8)
        self.assertTrue(all(p["avg_modal_price"] == 700 for p in result2["points"]))

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_06_historical_day_fetch_paginates_beyond_first_page(self, mock_client_cls):
        """A single page must not silently truncate the day's markets."""
        def hist_payload(params):
            d = params.get("filters[Arrival_Date]")
            offset = int(params.get("offset") or 0)
            if offset == 0:
                # Full first page (100 rows) of OTHER markets
                rows = [
                    self._hist_record(d, market=f"OTHER{i}", variety="Teja", modal=100)
                    for i in range(100)
                ]
            else:
                rows = [self._hist_record(d, market="ENUMAMULA", variety="Teja", modal=999)]
            return _datagov_payload(rows)

        self._patch_resource_router(mock_client_cls, _datagov_payload(records=[]), hist_payload)

        service = MandiService()
        result = asyncio.run(service.get_history(
            commodity="Chilli", market="ENUMAMULA", range_key="7d",
        ))
        self.assertTrue(result["available"])
        # ENUMAMULA only appears on page 2 of each day - it must still reach the graph
        self.assertEqual(len(result["points"]), 8)
        self.assertTrue(all(p["avg_modal_price"] == 999.0 for p in result["points"]))
        hist_calls = [c for c in mock_client_cls.return_value.__aenter__.return_value.get.call_args_list if "35985678" in c.args[0]]
        offsets = {c.kwargs["params"].get("offset") for c in hist_calls}
        self.assertIn(100, offsets)  # second page was requested


class TestMandiNoFabricationGuarantee(unittest.TestCase):
    """Hard guarantee: failures never yield invented prices."""

    def setUp(self):
        self.api_key_patcher = patch.object(settings, "DATA_GOV_API_KEY", "test-key")
        self.db_patcher = patch("app.services.mandi_service.get_supabase_client", return_value=None)
        self.llm_patcher = patch.object(settings, "FIREWORKS_API_KEY", "")
        self.api_key_patcher.start()
        self.db_patcher.start()
        self.llm_patcher.start()

    def tearDown(self):
        self.api_key_patcher.stop()
        self.db_patcher.stop()
        self.llm_patcher.stop()

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_01_timeout_yields_no_numeric_prices_anywhere(self, mock_client_cls):
        mock_client = AsyncMock()
        mock_client.get.side_effect = httpx.TimeoutException("timed out")
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        for path in [
            "/api/v1/mandi/prices?commodity=Chilli",
            "/api/v1/mandi/history?commodity=Chilli&market=ENUMAMULA&range=30d",
        ]:
            res = client.get(path)
            self.assertEqual(res.status_code, 200)
            body = res.text
            data = res.json()
            self.assertFalse(data.get("available"))
            self.assertEqual(data.get("prices", []), [])
            self.assertEqual(data.get("points", []), [])
            # No indicative/synthetic numbers may leak into failure responses
            self.assertNotIn("16800", body)
            self.assertNotIn("16,800", body)
            self.assertNotIn("14500", body)

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_02_compare_failure_lists_no_prices(self, mock_client_cls):
        mock_client = AsyncMock()
        mock_client.get.side_effect = httpx.ConnectError("connection refused")
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.get("/api/v1/mandi/compare?commodity=Chilli&markets=A&markets=B")
        data = res.json()
        self.assertFalse(data["available"])
        for entry in data["markets"]:
            self.assertIsNone(entry["modal_price"])
            self.assertIsNone(entry["min_price"])
            self.assertIsNone(entry["max_price"])
            self.assertIsNone(entry["delta_vs_baseline"])

    @patch("app.services.mandi_service.httpx.AsyncClient")
    def test_03_advisor_failure_has_disclaimer_but_no_prices(self, mock_client_cls):
        mock_client = AsyncMock()
        mock_client.get.side_effect = httpx.TimeoutException("timed out")
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        res = client.post("/api/v1/mandi/advisor", json={
            "commodity": "Chilli",
            "home_market": "ENUMAMULA",
            "target_markets": ["KHAMMAM"],
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertFalse(data["available"])
        self.assertIn("future prediction", data["disclaimer"])
        self.assertIn("future prediction", data["advisor_text"])
        self.assertNotIn("16800", res.text)


class TestMandiEndpointWiring(unittest.TestCase):
    """Route registration sanity (no network, cache disabled)."""

    def setUp(self):
        self.db_patcher = patch("app.services.mandi_service.get_supabase_client", return_value=None)
        self.db_patcher.start()

    def tearDown(self):
        self.db_patcher.stop()

    def test_01_commodities_endpoint_lists_supported(self):
        res = client.get("/api/v1/mandi/commodities")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["success"])
        self.assertTrue(data["available"])
        self.assertIn("Tomato", data["commodities"])
        self.assertIn("Chilli", data["commodities"])
        self.assertIn("Paddy", data["commodities"])
        self.assertIn("Cotton", data["commodities"])

    def test_02_locations_without_api_key_is_unavailable(self):
        with patch.object(settings, "DATA_GOV_API_KEY", ""):
            res = client.get("/api/v1/mandi/locations")
        data = res.json()
        self.assertTrue(data["success"])
        self.assertFalse(data["available"])
        self.assertEqual(data["states"], [])
        self.assertEqual(data["markets"], [])
        self.assertEqual(data["market_details"], [])
        self.assertIsNotNone(data["unavailable_reason"])

    def test_03_locations_derived_from_real_records(self):
        with patch.object(settings, "DATA_GOV_API_KEY", "test-key"), \
             patch("app.services.mandi_service.httpx.AsyncClient") as mock_client_cls:
            mock_resp = MagicMock(status_code=200)
            mock_resp.json.return_value = _datagov_payload([
                _raw_record(state="TELANGANA", district="WARANGAL", market="ENUMAMULA"),
                _raw_record(state="TELANGANA", district="KHAMMAM", market="KHAMMAM"),
            ])
            mock_client = AsyncMock()
            mock_client.get.return_value = mock_resp
            mock_client_cls.return_value.__aenter__.return_value = mock_client

            res = client.get("/api/v1/mandi/locations")
            data = res.json()
            self.assertTrue(data["available"])
            self.assertIn("TELANGANA", data["states"])
            self.assertIn("ENUMAMULA", data["markets"])
            self.assertIn("KHAMMAM", data["districts"])
            details = {d["market"]: d for d in data["market_details"]}
            self.assertEqual(details["ENUMAMULA"]["district"], "WARANGAL")
            self.assertEqual(details["ENUMAMULA"]["state"], "TELANGANA")
            self.assertEqual(details["KHAMMAM"]["district"], "KHAMMAM")


class TestMandiDistanceDetection(unittest.TestCase):
    """Automatic farm-to-mandi distance detection (geocoding + routing + fallback)."""

    def setUp(self):
        self.db_patcher = patch("app.services.mandi_geo_service.get_supabase_client", return_value=None)
        self.db_patcher.start()
        self.llm_patcher = patch.object(settings, "FIREWORKS_API_KEY", "")
        self.llm_patcher.start()
        from app.services import mandi_geo_service as geo_module
        geo_module._MEM_CACHE.clear()

    def tearDown(self):
        self.db_patcher.stop()
        self.llm_patcher.stop()
        from app.services import mandi_geo_service as geo_module
        geo_module._MEM_CACHE.clear()

    @staticmethod
    def _geo_http_mock(mock_client_cls, *, geocode_rows=None, route_meters=None, route_fail=False):
        """Async httpx mock serving Nominatim /search and OSRM /route responses."""

        async def fake_get(url, **kwargs):
            resp = MagicMock(status_code=200)
            if "/search" in url:
                resp.json.return_value = geocode_rows if geocode_rows is not None else []
            else:
                if route_fail:
                    resp.status_code = 500
                    resp.json.return_value = {}
                else:
                    resp.json.return_value = {"code": "Ok", "routes": [{"distance": route_meters}]}
            return resp

        mock_client = AsyncMock()
        mock_client.get.side_effect = fake_get
        mock_client_cls.return_value.__aenter__.return_value = mock_client
        return mock_client

    @patch("app.services.mandi_geo_service.httpx.AsyncClient")
    def test_01_distances_endpoint_resolves_coordinates_and_road_distance(self, mock_client_cls):
        self._geo_http_mock(
            mock_client_cls,
            geocode_rows=[{"lat": "17.5000", "lon": "78.7000", "display_name": "ENUMAMULA, India"}],
            route_meters=42500.0,
        )
        res = client.post(
            "/api/v1/mandi/distances",
            json={
                "origin_latitude": 17.4575,
                "origin_longitude": 78.6604,
                "markets": [{"market": "ENUMAMULA", "state": "TELANGANA", "district": "WARANGAL"}],
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["available"])
        est = data["estimates"][0]
        self.assertEqual(est["market"], "ENUMAMULA")
        self.assertEqual(est["latitude"], 17.5)
        self.assertEqual(est["longitude"], 78.7)
        self.assertEqual(est["distance_km"], 42.5)  # 42500 m -> km
        self.assertEqual(est["distance_source"], "road")

    @patch("app.services.mandi_geo_service.httpx.AsyncClient")
    def test_02_routing_failure_falls_back_to_labelled_haversine_estimate(self, mock_client_cls):
        self._geo_http_mock(
            mock_client_cls,
            geocode_rows=[{"lat": "17.5000", "lon": "78.7000", "display_name": "ENUMAMULA, India"}],
            route_fail=True,
        )
        res = client.post(
            "/api/v1/mandi/distances",
            json={
                "origin_latitude": 17.4575,
                "origin_longitude": 78.6604,
                "markets": [{"market": "ENUMAMULA"}],
            },
        )
        self.assertEqual(res.status_code, 200)
        est = res.json()["estimates"][0]
        self.assertEqual(est["distance_source"], "approximate")
        self.assertIsNotNone(est["distance_km"])
        self.assertGreater(est["distance_km"], 0)
        # Explicitly labelled as an estimate, not a measured route
        self.assertIn("estimate", (est["note"] or "").lower())
        # Haversine x factor check (1.3 default)
        from app.services.incident_service import haversine_distance_km
        expected = round(haversine_distance_km(17.4575, 78.6604, 17.5, 78.7) * 1.3, 2)
        self.assertEqual(est["distance_km"], expected)

    @patch("app.services.mandi_geo_service.httpx.AsyncClient")
    def test_03_unresolvable_market_reports_null_coordinates_never_fabricated(self, mock_client_cls):
        self._geo_http_mock(mock_client_cls, geocode_rows=[])
        res = client.post(
            "/api/v1/mandi/distances",
            json={
                "origin_latitude": 17.4575,
                "origin_longitude": 78.6604,
                "markets": [{"market": "NO SUCH MANDI XYZ"}],
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertFalse(data["available"])
        est = data["estimates"][0]
        self.assertIsNone(est["latitude"])
        self.assertIsNone(est["longitude"])
        self.assertIsNone(est["distance_km"])
        self.assertIsNone(est["distance_source"])
        self.assertIn("could not be resolved", est["note"])

    @patch("app.services.mandi_geo_service.get_supabase_client")
    @patch("app.services.mandi_geo_service.httpx.AsyncClient")
    def test_04_geocoded_coordinates_cached_in_supabase(self, mock_client_cls, mock_sb_cls):
        cache = MagicMock()
        cache.table.return_value.select.return_value.eq.return_value.eq.return_value.eq.return_value.gte.return_value.limit.return_value.execute.return_value.data = []
        mock_sb_cls.return_value = cache
        self._geo_http_mock(
            mock_client_cls,
            geocode_rows=[{"lat": "17.5000", "lon": "78.7000", "display_name": "ENUMAMULA, India"}],
            route_meters=10000.0,
        )

        res = client.post(
            "/api/v1/mandi/distances",
            json={"origin_latitude": 17.4575, "origin_longitude": 78.6604, "markets": [{"market": "ENUMAMULA"}]},
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["available"])

        # Verified coordinates upserted into the cache table
        upsert = cache.table.return_value.upsert
        self.assertTrue(upsert.called)
        payload = upsert.call_args[0][0]
        self.assertEqual(payload["market"], "ENUMAMULA")
        self.assertEqual(payload["latitude"], 17.5)
        self.assertEqual(payload["longitude"], 78.7)
        self.assertEqual(upsert.call_args[1]["on_conflict"], "market,state,district")

    def test_05_advisor_auto_fills_missing_distances_from_farm_gps(self):
        with patch.object(settings, "DATA_GOV_API_KEY", "test-key"), \
             patch("app.services.mandi_service.get_supabase_client", return_value=None), \
             patch("app.services.mandi_service.httpx.AsyncClient") as mock_client_cls, \
             patch("app.services.mandi_geo_service.httpx.AsyncClient") as mock_geo_cls, \
             patch.object(settings, "MANDI_HISTORY_BACKFILL_MAX_DAYS", 0), \
             patch.object(settings, "MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL", 2.0):
            today = datetime.now(timezone.utc).date().strftime("%d/%m/%Y")
            home_page = _datagov_payload([_raw_record(market="ENUMAMULA", arrival_date=today, modal_price="10,000")])
            far_page = _datagov_payload([_raw_record(market="KHAMMAM", arrival_date=today, modal_price="11,500")])
            # request order: home history, home latest (compare), far latest (compare)
            mock_resp = MagicMock(status_code=200)
            mock_resp.json.side_effect = [home_page, home_page, far_page]
            mock_client = AsyncMock()
            mock_client.get.return_value = mock_resp
            mock_client_cls.return_value.__aenter__.return_value = mock_client

            self._geo_http_mock(
                mock_geo_cls,
                geocode_rows=[{"lat": "17.5000", "lon": "78.7000", "display_name": "M, India"}],
                route_meters=20000.0,
            )

            payload = MandiAdvisorRequest(
                commodity="Chilli",
                home_market="ENUMAMULA",
                target_markets=["KHAMMAM"],
                quantity_quintal=1.0,
                farm_latitude=17.4575,
                farm_longitude=78.6604,
            )
            result = asyncio.run(MandiService().advisor(payload))
            self.assertTrue(result["success"])
            estimates = {e["market"]: e for e in result["transport_estimates"]}
            # Both mandis auto-resolved to 20 km via road routing
            self.assertEqual(estimates["ENUMAMULA"]["distance_km"], 20.0)
            self.assertEqual(estimates["ENUMAMULA"]["transport_cost"], 40.0)  # 2.0 * 20km * 1q
            self.assertIn("auto-detected", estimates["ENUMAMULA"]["note"].lower())

    def test_06_advisor_keeps_manual_distances_and_notes_provided_source(self):
        with patch.object(settings, "DATA_GOV_API_KEY", "test-key"), \
             patch("app.services.mandi_service.get_supabase_client", return_value=None), \
             patch("app.services.mandi_service.httpx.AsyncClient") as mock_client_cls, \
             patch.object(settings, "MANDI_HISTORY_BACKFILL_MAX_DAYS", 0), \
             patch.object(settings, "MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL", 2.0):
            today = datetime.now(timezone.utc).date().strftime("%d/%m/%Y")
            home_page = _datagov_payload([_raw_record(market="ENUMAMULA", arrival_date=today, modal_price="10,000")])
            far_page = _datagov_payload([_raw_record(market="KHAMMAM", arrival_date=today, modal_price="11,500")])
            mock_resp = MagicMock(status_code=200)
            mock_resp.json.side_effect = [home_page, home_page, far_page]
            mock_client = AsyncMock()
            mock_client.get.return_value = mock_resp
            mock_client_cls.return_value.__aenter__.return_value = mock_client

            payload = MandiAdvisorRequest(
                commodity="Chilli",
                home_market="ENUMAMULA",
                target_markets=["KHAMMAM"],
                quantity_quintal=1.0,
                distances_km={"ENUMAMULA": 10.0, "KHAMMAM": 50.0},
                farm_latitude=17.4575,
                farm_longitude=78.6604,
            )
            result = asyncio.run(MandiService().advisor(payload))
            estimates = {e["market"]: e for e in result["transport_estimates"]}
            # Manual distances win - unchanged values, no auto-detected note
            self.assertEqual(estimates["ENUMAMULA"]["distance_km"], 10.0)
            self.assertEqual(estimates["KHAMMAM"]["distance_km"], 50.0)
            self.assertEqual(estimates["ENUMAMULA"]["transport_cost"], 20.0)
            self.assertIsNone(estimates["ENUMAMULA"]["note"])


if __name__ == "__main__":
    unittest.main()
