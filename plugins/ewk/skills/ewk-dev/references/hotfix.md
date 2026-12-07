# Срочная правка прода

Только по прямой просьбе человека.

1. `git fetch <remote>`, затем `git switch --no-track -c hotfix/кратко-w-<id> <remote>/main`.
2. Исправь, прогони проверки, `git push <remote> <ветка>`, PR: `ewk pr create --repo <репозиторий> --head <ветка> --base main --task <id> --title "…"`.
3. В `main` вливает человек: дай ему команду `ewk pr merge <репозиторий>#<n> --confirm prod`.
4. Затем влей `main` в `dev` (если `dev` есть) — отдельным PR `ewk pr create --repo <репозиторий> --head main --base dev --task <id> --title "…"` и `ewk pr merge <репозиторий>#<n>`.
