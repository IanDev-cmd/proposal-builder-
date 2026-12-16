"""Approved cost PDF row order."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from approved_cost import render_approved_cost_pdf


class ApprovedCostPdfTest(unittest.TestCase):
    def test_vat_summary_then_profit_rows(self) -> None:
        pdf = render_approved_cost_pdf(
            {
                "costToClient": 10256,
                "vat": 2051,
                "grand": 12307,
                "marginPercent": 15,
                "marginAmount": 1338,
                "discountPercent": 5,
                "discountAmount": 67,
                "commissionPercent": 10,
                "commissionAmount": 1026,
                "updatedProfit": 245,
            }
        )
        doc = fitz.open(stream=pdf, filetype="pdf")
        text = doc[0].get_text()
        doc.close()
        labels = [
            "Cost before VAT",
            "VAT (20%)",
            "Grand total (inc. VAT)",
            "Margin",
            "Repeat Client Discount",
            "Agent Commission",
            "Updated Profit",
        ]
        indexes = [text.index(label) for label in labels]
        self.assertEqual(indexes, sorted(indexes))


if __name__ == "__main__":
    unittest.main()
