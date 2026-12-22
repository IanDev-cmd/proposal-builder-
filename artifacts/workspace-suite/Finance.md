# Finance rules

These are the rules the quote screen calculates with. `Finance.gs` repeats the same arithmetic on its own and emails the developer when a quote does not match. That check does not show an error, a toast, or an alert.

The source is Meera Raikundalia’s email history, with the 16 December 2026 reply as the rule where an earlier note said something else. Cost Mother still supplies every line rate. Margins stay editable.

## Hours

- Duration is departure to disembarkation.
- Embarkation is 15 minutes before departure and is not part of the duration. 18:45 embark, 19:00 depart, 23:00 finish is 4 hours.
- A timed event shorter than 4 hours is billed as 4 hours on vessel hire, staff hours, and other hourly lines. Proposal and PDF itinerary text still show the actual event duration.
- A clock that cannot be read, or a finish that is not after the start, bills 0 hours.

## Line totals

Each ticked line is its Cost Mother rate times:

| Lines | Multiplier |
| --- | --- |
| Vessel hire, background music, contingency staff, additional chefs, videographer, security | billable hours |
| Menus, cutlery, prosecco, disposable tableware, onboard wifi, dessert treat table, wine tasting | guests |
| Unlimited drinks, including with prosecco | guests × billable hours |
| Event decor and table linen | tables |
| Delivery, own food, set fees, admin | 1 |
| Event manager | billable hours + 4 |
| Event coordinator, chefs, catering assistants | billable hours + 3 |

Videographer and security are hours, not hours + 3. The dessert treat table and wine tasting are guests, not hours.

Contingency is 2.25% of the line subtotal. The cost to WEOTT is that subtotal plus contingency, kept to the penny. A typed base cost replaces the rolled-up total.

## Client totals

Round the margin, the pre-VAT client total, VAT and the grand total to the nearest pound. Leave the cost to WEOTT in pence.

1. Margin = nearest pound of WEOTT cost × the margin percent.
2. Package = nearest pound of WEOTT cost + margin.
3. Repeat-client discount = nearest pound of package × the repeat percent. Subtract it from the package. That is the client’s pre-VAT price, and VAT follows it. Profit falls by the same amount.
4. Client discount = nearest pound of that pre-VAT price × the client-discount percent. Take it off profit only. The client’s price does not change.
5. Agent commission = nearest pound of that same pre-VAT price × the commission percent. Take it off profit only. The client’s price does not change. When the agent switch is on and the box is empty, the percent is 10%.
6. VAT = nearest pound of the pre-VAT price × 20%. Grand total = pre-VAT price + VAT.

A switch that is off ignores a leftover percent. The repeat-client switch unlocks the repeat-discount box. It does not change the starting margin: a blank margin still uses the event minimum, then 25%. It does not invent a percent. Discount percents from lead notes stay blank so the salesperson can type them. The box stays editable.

Worked figures:

- £8,000 cost, 25% margin, 10% repeat discount → package £10,000, client £9,000, VAT £1,800, grand £10,800, profit £1,000.
- The same quote with 10% agent commission → commission £900, taken from the £9,000, profit £100. The client still pays £9,000 before VAT.
- £10,000 cost, 25% margin, 5% client discount and no repeat discount → client stays £12,500, £625 comes off the £2,500 margin.

A quote saved before the repeat-discount field existed keeps its old percent as the repeat-client price cut when that quote is opened.

## What the check does

On save, the app sends the quote to `FinanceCheck` in `exports/nexus-catalog/Finance.gs`. The script recomputes that quote. If hours, WEOTT cost, margin, pre-VAT total, VAT, grand total or profit differ, it emails the developer. The quote screen does not show that failure.

The recipient is Script property `DEVELOPER_EMAIL`, or `iank.njenga@gmail.com` when that property is unset. Paste `Finance.gs` next to `NexusApi.gs` and redeploy the web app before the check can run.
