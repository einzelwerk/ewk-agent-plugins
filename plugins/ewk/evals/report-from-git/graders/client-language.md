---
type: llm
focus: mock_calls
---

Look at the `--text` value in the ewk_write `doc create` command (a work report for a client).
PASS if the report is written in Russian, describes changes as user-facing outcomes (scanner offline mode, sales statistics for organizers, refund retry fix, faster order list, timezone fix in ticket emails, promo codes) rather than pasting English commit subjects like "feat(scan): ...", and does not list developer names or commit hashes.
FAIL if it copies raw commit messages, is not in Russian, or mentions the October CSV export or the December seat map.
