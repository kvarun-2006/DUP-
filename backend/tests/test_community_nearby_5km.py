import unittest
from unittest.mock import MagicMock, patch

from app.services import community_service


class _FakeQuery:
    def __init__(self, rows):
        self._rows = list(rows)

    def select(self, *args, **kwargs):
        return self

    def eq(self, col, val):
        self._rows = [r for r in self._rows if str(r.get(col)) == str(val)]
        return self

    def in_(self, col, vals):
        val_set = {str(v) for v in vals}
        self._rows = [r for r in self._rows if str(r.get(col)) in val_set]
        return self

    def not_(self, *args, **kwargs):
        return self

    def is_(self, col, val):
        if val == "null":
            self._rows = [r for r in self._rows if r.get(col) is not None]
        return self

    def order(self, *args, **kwargs):
        return self

    def limit(self, n):
        self._rows = self._rows[:n]
        return self

    def delete(self):
        return self

    def execute(self):
        return MagicMock(data=self._rows)


class _FakeSupabase:
    def __init__(self, tables):
        self._tables = tables

    def table(self, name):
        q = _FakeQuery(self._tables.get(name, []))
        q.not_ = q
        return q


class TestCommunityNearby5Km(unittest.TestCase):
    def setUp(self):
        community_service.invalidate_community_cache()

    def test_haversine_distances(self):
        base_lat, base_lng = 17.4500, 78.6700
        # ~1.0 km north (0.009 deg lat)
        d1 = community_service.haversine_km(base_lat, base_lng, base_lat + 0.009, base_lng)
        self.assertGreater(d1, 0.9)
        self.assertLess(d1, 1.1)
        # ~4.5 km north
        d45 = community_service.haversine_km(base_lat, base_lng, base_lat + 0.0405, base_lng)
        self.assertGreater(d45, 4.3)
        self.assertLess(d45, 4.7)
        # ~8 km north (outside 5 km)
        d8 = community_service.haversine_km(base_lat, base_lng, base_lat + 0.072, base_lng)
        self.assertGreater(d8, 7.5)

    def test_missing_location_requires_location_without_hardcoded_fallback(self):
        fake_db = _FakeSupabase({"farmers": [], "incidents": [], "community_posts": []})
        with patch.object(community_service, "get_supabase_client", return_value=fake_db):
            res = community_service.list_posts(scope="nearby")
        self.assertTrue(res["location_required"])
        self.assertEqual(res["posts"], [])
        self.assertEqual(res["radius_km"], 5.0)

    def test_5km_filtering_sorting_and_privacy(self):
        base_lat, base_lng = 17.4500, 78.6700
        tables = {
            "farmers": [
                {"id": "f-me", "name": "Me", "phone": "+919000000001", "village": "My Village", "location": f"SRID=4326;POINT({base_lng} {base_lat})"},
                {"id": "f-1", "name": "Farmer One", "phone": "+919000000002", "village": "Near 1", "district": "Medchal", "location": None},
                {"id": "f-2", "name": "Farmer Two", "phone": "+919000000003", "village": "Near 3", "district": "Medchal", "location": None},
                {"id": "f-3", "name": "Farmer Three", "phone": "+919000000004", "village": "Near 4.5", "district": "Medchal", "location": None},
                {"id": "f-far", "name": "Far Farmer", "phone": "+919000000005", "village": "Far Town", "district": "Other", "location": None},
            ],
            "incidents": [
                {"id": "inc-3km", "farmer_id": "f-2", "crop": "Cotton", "description": "Cotton whitefly issue reported in field", "location": f"SRID=4326;POINT({base_lng} {base_lat + 0.027})", "created_at": "2026-12-26T10:00:00+00:00"},
                {"id": "inc-1km", "farmer_id": "f-1", "crop": "Chilli", "description": "Chilli leaf curl spotted in rows", "location": f"SRID=4326;POINT({base_lng} {base_lat + 0.009})", "created_at": "2026-12-26T09:00:00+00:00"},
                {"id": "inc-45km", "farmer_id": "f-3", "crop": "Paddy", "description": "Paddy brown spots on leaves", "location": f"SRID=4326;POINT({base_lng} {base_lat + 0.0405})", "created_at": "2026-12-26T11:00:00+00:00"},
                {"id": "inc-8km", "farmer_id": "f-far", "crop": "Maize", "description": "Maize fall armyworm outside radius", "location": f"SRID=4326;POINT({base_lng} {base_lat + 0.072})", "created_at": "2026-12-26T12:00:00+00:00"},
                {"id": "inc-noloc", "farmer_id": "f-2", "crop": "Tomato", "description": "Tomato blight without gps coordinates", "location": None, "created_at": "2026-12-26T12:00:00+00:00"},
            ],
            "community_posts": [],
            "community_comments": [],
            "community_comment_reactions": [],
            "ai_analysis": [],
        }
        fake_db = _FakeSupabase(tables)
        with patch.object(community_service, "get_supabase_client", return_value=fake_db):
            res = community_service.list_posts(current_farmer_id="f-me", scope="nearby", radius_km=5.0)

        ids = [p["id"] for p in res["posts"]]
        # Ordered closest-first, strictly within 5 km, excluding 8 km and missing coords
        self.assertEqual(ids, ["inc-1km", "inc-3km", "inc-45km"])
        self.assertNotIn("inc-8km", ids)
        self.assertNotIn("inc-noloc", ids)
        self.assertEqual(res["location_source"], "saved_profile")

        # Privacy check: no phone, no raw lat/lng in public author payload
        for p in res["posts"]:
            self.assertNotIn("phone", p["author"])
            self.assertNotIn("latitude", p)
            self.assertNotIn("longitude", p)
            self.assertLessEqual(p["distance_km"], 5.0)

    def test_delete_comment_enforces_ownership(self):
        tables = {
            "farmers": [
                {"id": "f-owner", "name": "Owner", "phone": "+919111111111"},
                {"id": "f-other", "name": "Other", "phone": "+919222222222"},
            ],
            "community_comments": [
                {"id": "c-1", "farmer_id": "f-owner", "content": "Try neem oil"},
            ],
        }
        fake_db = _FakeSupabase(tables)
        with patch.object(community_service, "get_supabase_client", return_value=fake_db):
            with self.assertRaises(PermissionError):
                community_service.delete_comment("c-1", farmer_id="f-other")
            deleted = community_service.delete_comment("c-1", farmer_id="f-owner")
            self.assertTrue(deleted["success"])


if __name__ == "__main__":
    unittest.main()
