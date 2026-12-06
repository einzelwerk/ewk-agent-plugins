#!/usr/bin/env bash
# Репозиторий ticketo-backend с origin: работа идёт в dev, релизы мержатся в main.
set -euo pipefail
export GIT_AUTHOR_NAME="Илья Соколов" GIT_AUTHOR_EMAIL=i.sokolov@einzelwerk.cloud GIT_COMMITTER_NAME="Илья Соколов" GIT_COMMITTER_EMAIL=i.sokolov@einzelwerk.cloud
c() { GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1" git commit -q --allow-empty -m "$2"; }
git init -q -b main
printf '# ticketo-backend\n\nAPI продажи билетов Ticketo.\n' > README.md
git add README.md && c "2026-09-01T10:00:00" "chore: init"
git checkout -q -b dev
c "2026-10-28T12:00:00" "feat(orders): export orders to CSV for organizers"
c "2026-11-03T11:00:00" "feat(scan): offline mode for the scanner, sync when back online"
c "2026-11-07T15:00:00" "feat(organizer): sales statistics for dashboard, tours and events"
c "2026-11-12T09:30:00" "fix(payments): retry failed refund webhooks"
c "2026-11-18T16:00:00" "perf(orders): speed up the order list for large events"
c "2026-11-20T10:00:00" "chore(deps): bump laravel/framework"
c "2026-11-25T13:00:00" "fix(mail): ticket email shows the venue time in the wrong timezone"
git checkout -q main
GIT_AUTHOR_DATE="2026-11-26T18:00:00" GIT_COMMITTER_DATE="2026-11-26T18:00:00" git merge -q --no-ff dev -m "release: merge dev into main (2026-11-26)"
git checkout -q dev
c "2026-11-30T21:30:00" "feat(promo): promo codes with a usage limit"
c "2026-12-02T10:00:00" "feat(widget): seat map in the checkout widget"
git init -q --bare .origin.git
echo ".origin.git/" >> .git/info/exclude
git remote add origin "$PWD/.origin.git"
git push -q origin main dev
git fetch -q origin
