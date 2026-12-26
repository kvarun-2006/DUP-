import io
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.incident_service import (
    create_farmer_incident,
    normalize_client_submission_id,
)

client = TestClient(app)


def _sample_incident_row(submission_id="sub-12345"):
    return {
        "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        "farmer_id": "11111111-2222-3333-4444-555555555555",
        "crop": "Cotton",
        "description": "Yellow spots on leaves",
        "language": "Telugu",
        "photos": ["https://example.com/photo1.jpg"],
        "photo_url": "https://example.com/photo1.jpg",
        "status": "NEW",
        "priority": "LOW",
        "client_submission_id": submission_id,
    }


def _sample_response(submission_id="sub-12345", idempotent_replay=False):
    row = _sample_incident_row(submission_id)
    res = {
        "success": True,
        "incident_id": row["id"],
        "farmer_id": row["farmer_id"],
        "reference_id": f"RB-{row['id'][:8].upper()}",
        "photos": row["photos"],
        "photo_url": row["photo_url"],
        "message": "Your problem has been reported successfully.",
        "client_submission_id": submission_id,
        "incident": row,
    }
    if idempotent_replay:
        res["idempotent_replay"] = True
    return res


class TestIncidentIdempotency(unittest.TestCase):
    def test_normalize_client_submission_id(self):
        self.assertIsNone(normalize_client_submission_id(None))
        self.assertIsNone(normalize_client_submission_id("   "))
        self.assertEqual(normalize_client_submission_id("  abc-123  "), "abc-123")
        with self.assertRaises(ValueError):
            normalize_client_submission_id("x" * 129)

    @patch("app.api.v1.incidents.get_incident_by_client_submission_id")
    @patch("app.api.v1.incidents.create_farmer_incident")
    @patch("app.api.v1.incidents.process_voice_for_incident", new_callable=AsyncMock)
    @patch("app.api.v1.incidents.process_multiple_vision_for_incident")
    @patch("app.api.v1.incidents.evaluate_multimodal_evidence", new_callable=AsyncMock)
    def test_upload_replay_returns_existing_without_creation_or_ai(
        self,
        mock_multimodal,
        mock_vision,
        mock_voice,
        mock_create,
        mock_lookup,
    ):
        mock_lookup.return_value = _sample_response("sub-retry-1", idempotent_replay=True)

        response = client.post(
            "/api/v1/incidents/upload",
            data={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "Yellow spots on leaves",
                "crop": "Cotton",
                "language": "Telugu",
                "client_submission_id": "sub-retry-1",
            },
            files=[("photos", ("leaf.jpg", io.BytesIO(b"fake-image-bytes"), "image/jpeg"))],
        )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["success"])
        self.assertTrue(data["idempotent_replay"])
        self.assertEqual(data["incident_id"], "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
        self.assertEqual(data["reference_id"], "RB-AAAAAAAA")
        mock_lookup.assert_called_once_with("sub-retry-1")
        mock_create.assert_not_called()
        mock_voice.assert_not_called()
        mock_vision.assert_not_called()
        mock_multimodal.assert_not_called()

    @patch("app.api.v1.incidents.get_incident_by_client_submission_id")
    @patch("app.api.v1.incidents.create_farmer_incident")
    def test_upload_header_idempotency_key_replay(self, mock_create, mock_lookup):
        mock_lookup.return_value = _sample_response("hdr-key-99", idempotent_replay=True)

        response = client.post(
            "/api/v1/incidents/upload",
            headers={"Idempotency-Key": "hdr-key-99"},
            data={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "Pest issue",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["idempotent_replay"])
        mock_lookup.assert_called_once_with("hdr-key-99")
        mock_create.assert_not_called()

    @patch("app.api.v1.incidents.get_incident_by_client_submission_id", return_value=None)
    @patch("app.api.v1.incidents.create_farmer_incident")
    @patch("app.api.v1.incidents.process_voice_for_incident", new_callable=AsyncMock)
    @patch("app.api.v1.incidents.process_multiple_vision_for_incident")
    @patch("app.api.v1.incidents.evaluate_multimodal_evidence", new_callable=AsyncMock)
    def test_upload_concurrent_race_skips_post_insert_ai(
        self,
        mock_multimodal,
        mock_vision,
        mock_voice,
        mock_create,
        mock_lookup,
    ):
        mock_create.return_value = _sample_response("sub-race-1", idempotent_replay=True)

        response = client.post(
            "/api/v1/incidents/upload",
            data={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "Leaf curl",
                "client_submission_id": "sub-race-1",
            },
            files=[
                ("photos", ("leaf.jpg", io.BytesIO(b"img"), "image/jpeg")),
                ("audio", ("voice.webm", io.BytesIO(b"audio"), "audio/webm")),
            ],
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["idempotent_replay"])
        mock_create.assert_called_once()
        mock_voice.assert_not_called()
        mock_vision.assert_not_called()
        mock_multimodal.assert_not_called()

    @patch("app.api.v1.incidents.get_incident_by_client_submission_id", return_value=None)
    @patch("app.api.v1.incidents.create_farmer_incident")
    @patch("app.api.v1.incidents.process_multiple_vision_for_incident", return_value={"images": []})
    @patch("app.api.v1.incidents.evaluate_multimodal_evidence", new_callable=AsyncMock, return_value={"images": []})
    def test_upload_first_submission_creates_and_passes_key(
        self,
        mock_multimodal,
        mock_vision,
        mock_create,
        mock_lookup,
    ):
        mock_create.return_value = _sample_response("sub-new-1", idempotent_replay=False)

        response = client.post(
            "/api/v1/incidents/upload",
            data={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "Brown spots",
                "crop": "Paddy",
                "client_submission_id": "sub-new-1",
            },
            files=[("photos", ("leaf.jpg", io.BytesIO(b"img"), "image/jpeg"))],
        )

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["success"])
        self.assertNotIn("idempotent_replay", data)
        self.assertEqual(mock_create.call_args.kwargs["client_submission_id"], "sub-new-1")
        mock_vision.assert_called_once()
        mock_multimodal.assert_called_once()

    @patch("app.api.v1.incidents.create_farmer_incident")
    def test_legacy_upload_without_submission_id_stays_compatible(self, mock_create):
        mock_create.return_value = _sample_response(None, idempotent_replay=False)

        response = client.post(
            "/api/v1/incidents/upload",
            data={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "Legacy report",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertIsNone(mock_create.call_args.kwargs["client_submission_id"])

    @patch("app.api.v1.incidents.get_incident_by_client_submission_id")
    @patch("app.api.v1.incidents.create_farmer_incident")
    def test_json_endpoint_replay_returns_200(self, mock_create, mock_lookup):
        mock_lookup.return_value = _sample_response("json-key-1", idempotent_replay=True)

        response = client.post(
            "/api/v1/incidents",
            json={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "JSON complaint",
                "client_submission_id": "json-key-1",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["idempotent_replay"])
        mock_create.assert_not_called()

    def test_invalid_overlong_submission_id_returns_400(self):
        response = client.post(
            "/api/v1/incidents/upload",
            data={
                "farmer_name": "Ramesh",
                "farmer_phone": "9876543210",
                "description": "Too long key",
                "client_submission_id": "a" * 129,
            },
        )
        self.assertEqual(response.status_code, 400)

    @patch("app.services.incident_service.get_supabase_client")
    @patch("app.services.incident_service.get_or_create_farmer", return_value=("11111111-2222-3333-4444-555555555555", False))
    @patch("app.services.incident_service.get_incident_by_client_submission_id")
    def test_service_handles_postgres_unique_violation(
        self,
        mock_get_existing,
        mock_get_farmer,
        mock_get_client,
    ):
        mock_supabase = MagicMock()
        mock_supabase.table.return_value.insert.return_value.execute.side_effect = Exception(
            'duplicate key value violates unique constraint "idx_incidents_client_submission_id" (23505)'
        )
        mock_get_client.return_value = mock_supabase
        mock_get_existing.return_value = _sample_response("sub-dup-23505", idempotent_replay=True)

        result = create_farmer_incident(
            farmer_name="Ramesh",
            farmer_phone="9876543210",
            description="Yellow spots",
            crop="Cotton",
            client_submission_id="sub-dup-23505",
        )

        self.assertTrue(result["idempotent_replay"])
        self.assertEqual(result["incident_id"], "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
        mock_get_existing.assert_called_once_with("sub-dup-23505")


if __name__ == "__main__":
    unittest.main()
