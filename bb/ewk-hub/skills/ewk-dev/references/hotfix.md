# Срочная правка прода

Только по прямой просьбе человека.

1. `git fetch <remote>`, затем `git switch --no-track -c hotfix/кратко-w-<id> <remote>/main`.
2. Исправь, прогони проверки, `git push <remote> <ветка>`, PR: `gh pr create --base main --head <ветка> …`.
3. Влей только после явного «влей в main» в этом разговоре: `gh pr merge <n> --merge --delete-branch`.
4. Затем влей `main` в `dev` (если `dev` есть) — отдельным PR `gh pr create --base dev --head main …`.
