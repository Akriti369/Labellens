# Root Cause Analysis — Sender Phone Leakage into `receiverPhone`

## Observed Failure Mode

When a parcel label contains a receiver block (`To:`, `Ship To:`, `Consignee:`) **without** a receiver phone number, and a sender block (`From:`, `Sender:`, `Return To:`) **with** a mobile number (e.g. `Mobile: 9876543210`, OCR score `0.99`), the baseline fallback (`salvageFromLines`) scans all lines on the label, favors lower mobile numbers, and marks `sure = true` when OCR confidence exceeds `0.85`.

## Why It Happened

1. **Confidence Conflation:** High OCR character confidence (`0.99`) was treated as sufficient evidence to mark a salvaged phone candidate as `sure = true`.
2. **Missing Block Ownership Check:** `salvageFromLines` ranked mobile candidates by vertical position (`y`-coordinate) and OCR score without checking whether the candidate's bounding box belonged to a `Sender`, `Buyer/Bill To`, `Courier`, or `Tracking` region.
3. **Multi-Block & Side-by-Side Labels:** In real Indian B2B/courier labels (observed in the 80-image dataset), `Consignee (Ship to)` frequently omits a phone number while `Sender`, `Buyer (Bill to)`, `Other References`, or courier hub stickers contain 10-digit numbers.

## Implemented Fix (`parse-label.ts`)

1. **Spatial Block Segmentation (`segmentBlocks`):** Groups lines into `receiver`, `sender`, `buyer`, `courier`, `tracking`, and `unknown` blocks while keeping side-by-side columns separate.
2. **Receiver-First Extraction (`phoneBelow`):** Extracts phone candidates strictly inside explicit `receiver` blocks first.
3. **Block-Aware Fallback (`salvageFromLines`):** Explicitly excludes candidates owned by `sender`, `buyer`, `courier`, or `tracking` blocks (recording each exclusion in `decisionTrace`), and refuses to salvage unowned numbers when an explicit `receiver` block exists without a phone.
4. **Manual Review Flagging:** Returns `receiverPhone: null`, `receiverOwnershipConfidence: 0`, `sure: false`, and `needsReview: true` whenever receiver ownership cannot be established.
