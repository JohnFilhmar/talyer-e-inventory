# Sales reports per branch

Status: approved by John on 2026-12-26.

## Why

John wants to see each branch's sales by day, week and month, with item counts and profit, to judge how the branches are doing. The shop is still in a dry run, so ₱0 prices and costs are expected and must not break the counts.

## What John decided (2026-12-26)

- A sale is an order that is completed and paid.
- Unpaid, cancelled and similar orders are optional parts of the report.
- Item counts matter as much as pesos.
- Profit is included.
- Admins only, for the report and for changing the payment on a finished sale.
- Which day a refund belongs to was left to us: the day the money went back.
- ₱0 prices and costs are not a problem to solve now.

## Goals

- One Reports page: Day, Week, Month or custom dates, for all branches or one.
- Totals that open to the orders behind them.
- Daily totals add up to the week and month totals.

## Not in this version

Scheduled or emailed reports, spreadsheet files, charts, service jobs, rent and salaries, cash counts.

## Must not happen

- An unpaid or cancelled amount added into sales.
- Costs or profit reaching a salesperson or mechanic, on screen or in an API answer.
- Two screens showing different sales for the same day.

## Approaches

1. **Work it out from the orders each time (chosen).** Orders hold items, discounts, refunds and dates, so every part of the report comes from one place. Fast enough at this size.
2. **Use the income ledger.** It already has one dated row per paid sale and per refund, but no items, unpaid or cancelled orders.
3. **Save a finished report each night.** Fast, and past days never move, but a mistake is frozen in and today is always missing. Reconsider when cash shifts close a day.

## Rules

**Sale.** Status `completed`, and nothing left to pay: payment status `paid` or `refunded`, or a total of ₱0. The ₱0 case is needed because the system leaves a ₱0 order that received ₱0 as unpaid, which would drop its items from the counts.

**Day of a sale.** The later of the completion time and the paid time, in Manila time. An unpaid sale settled on Friday is Friday's sale.

**Refunds.** Taken off on the day of the refund, shown on their own line. A period with more refunds than sales can be negative.

**Net sales** = sales - refunds.

**Profit** = net sales, less VAT, less the cost of the items. It is before rent, salaries and other expenses, and the page says so. An item returned to the shelf gives its cost back; a discarded one does not.

**Cost.** Saved on each order line when the order is completed, from that branch's stock cost at that moment, so a later cost change does not rewrite old profit. A line with no saved cost counts as ₱0, and the page says how many units that covers.

**Item count** = units sold - units refunded.

**Optional parts** are listed separately with a count, units and amount, and never added to sales:

- Unpaid: completed, money still owed, by completion day.
- Open: pending or processing, by the day created.
- Cancelled: by the day created. The system does not store when an order was cancelled.

**Periods.** Weeks run Monday to Sunday. The previous period is shown for comparison in pesos and units. A period still running is compared with the same number of days.

**Finished sales.** On an order that is completed and paid, only an admin may change the payment. Lowering it below the total moves the order from sales to unpaid until it is settled, and the activity log records who did it.

## Screen

`/reports`, admins only, in the menu.

    Reports                                  [Print]
    [Day] [Week] [Month] [Custom]   <  Mon 21 to Sun 27 Dec  >
    Branch: All
    Show: [x] Items  [x] Profit  [ ] Unpaid  [ ] Open
          [ ] Cancelled  [ ] By staff  [ ] By payment method

    All branches
      Net sales ₱11,880   Items sold 96   Profit ₱3,240
      Previous week: ₱10,200, 81 items

    Main Branch
      Sales ₱12,400   Refunds -₱520   Net ₱11,880
      42 orders, 96 items, profit ₱3,240
    JMS 2
      No sales recorded

    By day       days with sales or refunds: orders, items, net, profit
    Items sold   product, units, sales, cost, profit
    Orders       opens each order

- The choices live in the page address, so a report can be bookmarked or sent to another admin.
- Tables become cards on phones, from 320 px.
- Print hides the menu and controls and keeps the title, branch, dates and time printed.

## Changes elsewhere

- The dashboard card, the sales page totals and the branch page's fixed ₱0 use the same rules, so every screen agrees. The one refund so far will move from its sale's day to its own.
- `GET /api/reports/sales`, admins only, with the filters checked like the other routes.
- Order answers never include the saved cost.

## Checks before release

- A hand-worked example: paid, unpaid then paid later, partly refunded, returned and discarded items, discount, VAT, ₱0, cancelled, and sales either side of midnight in Manila.
- Days add up to the week and the month, and branches add up to the total.
- Dashboard, sales page and report agree.
- Salespeople and mechanics are refused, and no order answer shows them a cost.
- Phone and desktop widths, and the printed page.

## Left to the builder

Query shape, indexes, component split, and wording within the terms above.
