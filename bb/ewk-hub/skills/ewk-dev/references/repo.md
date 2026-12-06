# Репозиторий без AGENTS.md и заметки о проекте

- Нет AGENTS.md (и CLAUDE.md) — найди команды сборки, линтера и тестов сам (package.json, Makefile, composer.json, CI в `.github/workflows`) и предложи человеку завести AGENTS.md отдельным PR.
- Ветки: `ewk repo show <репо>` и `git branch -r` показывают, есть ли `dev`. Нет — интеграционная `main`, а влитие в неё — только с разрешения.
- Параллельные задачи — в отдельных worktree (`git worktree add`).
- Устойчивый факт о проекте (команда, ловушка) — правкой AGENTS.md отдельным коммитом в том же PR. Договорённость команды — в wiki (скилл project-docs).
