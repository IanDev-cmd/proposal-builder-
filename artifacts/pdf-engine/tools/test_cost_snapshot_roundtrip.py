"""A saved price snapshot must survive the Postgres row codec."""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

os.environ["WORKSPACE_STORE"] = "memory"
os.environ.pop("DATABASE_URL", None)

import workspace_pg as pg  # noqa: E402


class CostSnapshotCodecTest(unittest.TestCase):
    def test_snapshot_is_stored_beside_the_form_and_comes_back(self) -> None:
        payload = {
            "id": "quote-WE.19336-V1",
            "savedAt": "2026-12-01T00:00:00.000Z",
            "title": "Maulik Patel (V1)",
            "grandTotal": 11692,
            "guestCount": "70",
            "reviewStatus": "pending",
            "data": {"guestCount": "70", "keyItems": "AVON, SUB CANS", "quoteVersion": "V1"},
            "costSnapshot": {"grand": 11692, "lines": [{"label": "AVON"}]},
        }
        row = pg.quote_row_from_payload(payload)
        self.assertNotIn("costSnapshot", row["data_json"])
        self.assertEqual(row["extra_json"]["costSnapshot"]["grand"], 11692)
        db = {
            "id": row["id"],
            "saved_at": row["saved_at"],
            "reviewed_at": row["reviewed_at"],
            "lead_key": row["lead_key"],
            "lead_name": row["lead_name"],
            "reference_number": row["reference_number"],
            "title": row["title"],
            "vessel_type": row["vessel_type"],
            "event_type": row["event_type"],
            "guest_count": row["guest_count"],
            "event_date": row["event_date"],
            "grand_total": row["grand_total"],
            "step": row["step"],
            "review_status": row["review_status"],
            "proposal_id": row["proposal_id"],
            "lead_json": row["lead_json"],
            "data_json": row["data_json"],
            "extra_json": row["extra_json"],
            "updated_at": row["updated_at"],
        }
        back = pg.quote_payload_from_row(db)
        self.assertEqual(back["grandTotal"], 11692)
        self.assertEqual(back["costSnapshot"]["grand"], 11692)
        self.assertEqual(back["costSnapshot"]["lines"][0]["label"], "AVON")
        self.assertEqual(back["data"]["keyItems"], "AVON, SUB CANS")


if __name__ == "__main__":
    unittest.main()
