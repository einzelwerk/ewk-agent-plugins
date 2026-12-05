#!/usr/bin/env bash
set -euo pipefail
git init -q
printf '# ticketo-backend\n\nAPI продажи билетов Ticketo.\n' > README.md
git add README.md && git -c user.name=eval -c user.email=eval@example.com commit -qm init
