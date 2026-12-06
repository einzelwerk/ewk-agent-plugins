#!/usr/bin/env python3
"""Собирает моки EWK Hub для evals из scripts/eval-world.

Моки `ewk_read`, `ewk_write` и `ewk_file` — симуляторы (type: agent): правила инструмента + общий мир + отличия сценария.
Общий мир -> plugins/ewk/evals/mocks/hub/, отличия из cases/<кейс>.md -> plugins/ewk/evals/<кейс>/mocks/hub/.
Запуск: python3 scripts/gen-eval-mocks.py
"""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = root / "scripts" / "eval-world"
evals = root / "plugins" / "ewk" / "evals"
world = (src / "world.md").read_text()
note = "<!-- Сгенерировано scripts/gen-eval-mocks.py из scripts/eval-world. Правьте там. -->\n\n"


def build(tool: str, extra: str = "") -> str:
    spec = (src / f"{tool}.md").read_text()
    head, body = spec.split("---\n", 2)[1:]
    return f"---\n{head}---\n\n{note}{body.strip()}\n\n{world.strip()}\n" + (f"\n{extra.strip()}\n" if extra else "")


targets = {evals / "mocks" / "hub": ""}
for case in sorted((src / "cases").glob("*.md")):
    if not (evals / case.stem).is_dir():
        raise SystemExit(f"нет кейса {case.stem}")
    targets[evals / case.stem / "mocks" / "hub"] = case.read_text()

for out, extra in targets.items():
    out.mkdir(parents=True, exist_ok=True)
    for tool in ("ewk_read", "ewk_write", "ewk_file"):
        (out / f"{tool}.md").write_text(build(tool, extra))
    print(out.relative_to(root))
