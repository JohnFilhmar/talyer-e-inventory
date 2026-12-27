# Selling parts that are not in the catalogue

Status: approved by John on 2026-12-27.

## Why

The shop sells about 10 parts a week that nobody can enter as a product: corroded, unmarked, or simply unknown, but usable. Today they are sold outside the system or not at all, so the money, the item count and whatever staff learned about the part are lost.

## What John decided (2026-12-26 and 27)

- A central, organised record of these parts, so nothing is lost.
- Ordinary programming first. AI is at most a later helper.
- One lasting record per kind of part, plus one record per physical piece (approach 1 below).
- An admin approves every price that was not set beforehand.
- No internet, no sale of these parts, in the first version.
- Unidentified brake, steering and wheel parts cannot be sold.

## Goals

- A salesperson can send a part for approval in under a minute, on a cheap phone.
- The next similar part is found by tapping and looking at photos.
- These sales work with stock, refunds, voids, invoices, the activity log and reports.

## Not in this version

AI or photo matching, offline sales of these parts, printed labels, phone alerts, moving a piece between branches, using a piece on a service job.

## Must not happen

- A piece sold twice, including at a branch that sells without stock.
- A price, or a discount that undoes it, decided by a salesperson.
- Unknown cost shown as ₱0, or its sale shown as profit.
- A piece appearing in the public catalogue, product search, product counts or stock lists.
- A record or photo deleted because the part was sold, merged or identified.

## Approaches

1. **Kinds plus numbered pieces (chosen).** Keeps the knowledge in one place and each piece has its own price and photo. Most work.
2. **One hidden product per kind.** Simpler, but one price per branch for every piece, whatever its condition.
3. **A photo and price typed on the sale.** Fastest, but no stock, and the knowledge is scattered over old sales.

A separate database was considered and rejected. Sales, stock and these records must change together or not at all, and they already share one nightly backup.

## The records

**Kind** (new collection `part_kinds`), shared by all branches: name, other names, shape, tags, motorcycles it fits, notes, photos, the catalogue product it turned out to be, and the kind it was merged into. Past prices and sales are read from its pieces, not copied.

**Piece** (new collection `part_pieces`), one per physical object: number such as U-0001, kind, branch, photos, condition, measurements, short description, where it came from, suggested price, approved price, cost (empty means unknown), status, who sent it, who decided, when and why.

**Hidden product.** On approval, and only then, the system creates a product marked as an unlisted part and one stock row with quantity 1, together with the approval. Sales, refunds and voids then work as they do now. The product's code is the piece number.

**Piece status:** waiting, for sale, rejected, not for sale, written off. Reserved and sold are worked out from its stock and orders, so they cannot disagree.

## Rules

**Sending a part.** Salespeople and admins. Required: a catalogue search first, one photo, shape, condition, the safety question, short description, suggested price. Optional: measurements, motorcycle, tags, where it came from. The server checks the same rules.

**Shapes** are a fixed list with pictures: round, ring or seal, gear, lever, spring, plate or bracket, bolt or nut, cable or hose, cover, electrical, other.

**Finding the same kind.** Kinds are filtered by shape first, then ranked by shared tags, motorcycle, words and closeness of measurements. Staff see photos and tap one, or None of these. It is a suggestion until an admin confirms it. The suggestion shown, the choice made and the admin's correction are all kept, because they are the test data for photo matching later.

**Deciding.** An admin sees the photo beside the suggested kind and its past prices, confirms or changes the kind, sets the price, and approves or rejects with a reason. An admin who sends a part can set the price at once. Two admins deciding together count once.

**Price.** Above ₱0, set by an admin only. A salesperson cannot discount a piece, and an order discount by a salesperson cannot be larger than the value of the other items.

**Safety.** The form asks: is it for brakes, steering or wheels? Yes: it is saved as not for sale. Not sure: the admin must answer before approving. A piece whose kind is linked to a brake, steering or wheel product needs the same answer.

**Selling.** By number, or from a list of pieces for sale at that branch. Quantity is always 1, whatever the branch's sell-without-stock setting. The server refuses a piece that is reserved, sold or at another branch.

**Refunds and voids.** Existing rules, including admin approval. A piece returned to the shelf is for sale again under the same number and price. A discarded one is written off.

**Stock.** Restock, adjust, transfer and edit screens refuse these products. An admin can change the price, correct details or write off a piece from its own page, with a reason.

**Identified later.** An admin links the kind to an existing product, or creates one with the normal product form, filled in from the kind. Old sales keep their wording. The next person who picks that kind is told which product to sell instead.

**Duplicates.** An admin merges one kind into another. Pieces, photos, names and tags move over, and the old record stays and points to the new one.

**What it fitted.** Staff can add what a sold piece fitted. An admin confirms it before it is added to the kind.

**Reports.** Pieces count in sales, refunds and items, and also have their own line per branch. While a piece's cost is unknown, its sale is left out of profit and the page says how many pesos that is.

**Activity log.** Sent, approved, rejected, priced, written off, linked and merged, with who, when, and old and new values.

## Screens

New Sale, beside product search:

    [ Part not in list ]

    1  Search the catalogue first   [ clutch spring        ]
       Not here? [Continue]
    2  [ Take photo ]
    3  What does it look like?  (round) (ring) (gear) (lever) (spring) ...
       For brakes, steering or wheels?  [No] [Yes] [Not sure]
    4  Same as one of these?
       [photo]      [photo]      [None of these]
       ₱80 to ₱120  ₱60
    5  Description [            ]   Condition [Rusty, works]
       Suggested price [ 100 ]      [Send to admin]

    Sent as U-0042. Write U-0042 on tape and stick it on the part.

- The rest of the sale stays on screen while waiting. The part can be added once approved. Leaving New Sale loses the unsent sale, as it does today, but never the part.
- The waiting list refreshes when the screen is opened or returned to, and with a Check button. No constant polling.

**Parts not in list** (menu, admins and salespeople): Waiting, For sale, Sold, Not for sale, Kinds. Salespeople see their own branch's pieces and all kinds, never costs. Admins get the decision, link, merge and write-off actions.

**Dashboard and Sales page, admins:** "2 parts waiting for your price", like the refund notice.

## Upkeep

Admins own the list. The Kinds tab shows unconfirmed kinds and possible duplicates first (same shape and similar name).

## AI later

After about 200 admin-confirmed matches, test photo suggestions against them before building any screen. It may only rank photos in step 4. It never names a part, sets a price, merges or changes stock.

## Known limits

- A photo cannot prove which part was handed over. Physical counts and the per-person history are the check on that.
- Customers may wait for an admin. Pricing parts before they are needed avoids it.
- Backups run nightly and are kept 14 days, on the same disk as the live data. A lost server loses both.

## Checks before release

- One piece through: send, approve, sell, refund to shelf, sell again, void, write off.
- Two people selling the same piece at once: one succeeds, also at a branch that sells without stock.
- Discounts, price and approval refused for a salesperson at the server, not only on screen.
- Every product and stock reader checked for hidden products, with a test for each public or staff list.
- Report totals with known and unknown cost, by hand-worked example.
- Merge and link keep photos, prices and old sales.
- Phone widths from 320 px, and the whole form on a real phone.

## Left to the builder

Endpoint shapes, indexes, component split, ranking weights, and wording within the terms above.
