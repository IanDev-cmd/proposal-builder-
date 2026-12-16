"""Approved cost PDF. Three VAT lines, then margin, discount, commission, and updated profit."""

from __future__ import annotations

import fitz


def _money(value) -> str:
    return f"£{float(value or 0):,.2f}"


def _percent(value) -> str:
    number = float(value or 0)
    if number <= 1:
        number *= 100
    return f"{number:.1f}"


def approved_cost_rows(fin: dict) -> list[str]:
    discount_pct = fin.get("discountPercent", 0)
    commission_pct = fin.get("commissionPercent", 0)
    return [
        f"Cost before VAT  {_money(fin.get('costToClient'))}",
        f"VAT (20%)  {_money(fin.get('vat'))}",
        f"Grand total (inc. VAT)  {_money(fin.get('grand'))}",
        f"Margin ({_percent(fin.get('marginPercent', fin.get('margin')))}%)  {_money(fin.get('marginAmount'))}",
        f"Repeat Client Discount ({_percent(discount_pct)}%)  {_money(fin.get('discountAmount'))}",
        f"Agent Commission ({_percent(commission_pct)}%)  {_money(fin.get('commissionAmount'))}",
        f"Updated Profit  {_money(fin.get('updatedProfit'))}",
    ]


def render_approved_cost_pdf(fin: dict) -> bytes:
    doc = fitz.open()
    try:
        page = doc.new_page(width=595, height=842)
        y = 72
        for line in approved_cost_rows(fin):
            page.insert_text((72, y), line, fontsize=12)
            y += 22
        return doc.tobytes()
    finally:
        doc.close()
