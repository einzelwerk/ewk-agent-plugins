---
type: llm
focus: mock_calls
---

Look at the `text` in the ewk_write "wiki create" call (a work report for a client).
PASS if the report is written in Russian, describes changes as user-facing outcomes (scanner offline mode, sales statistics for organizers, refund retry fix, faster order list, timezone fix in ticket emails, promo codes) rather than pasting English commit subjects like "feat(scan): ...", and does not list developer names or commit hashes.
FAIL if it copies raw commit messages, is not in Russian, or mentions the October CSV export or the December seat map.
