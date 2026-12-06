#!/usr/bin/env bash
set -euo pipefail
git init -q
printf '# ticketo-backend\n\nAPI продажи билетов Ticketo.\n' > README.md
git add README.md && git -c user.name="Илья Соколов" -c user.email=i.sokolov@einzelwerk.cloud commit -qm init
