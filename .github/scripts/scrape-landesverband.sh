#!/usr/bin/env bash
# Updates the rating of one Landesverband (a SportsManager site of
# src/scraper/sites.ts, whose id is also its region id in src/regions.ts):
# (Bayern: src/scraper/sportdirector.ts instead)
# download db-<site>.sqlite, find new league competitions, scrape the two
# newest tournament seasons and recent games, draws and missing Challenger/
# Landesmeisterschaften from the Kickertool cache of the Germany-wide rating
# (de-cache.sqlite, if present), verify, upload.
# The first full scrape (all seasons) takes hours and is done by hand; without
# a stored database this does nothing.
#
#   scrape-landesverband.sh <site> <refresh days> [latest|all]
set -uo pipefail
site=$1; refresh=${2:-45}; seasons=${3:-latest}
db=db-$site.sqlite
here=$(dirname "$0")

if ! "$here/data.sh" get "$db.gz"; then
  echo "$site: no database stored yet, skipped"; exit 0
fi
gunzip -f "$db.gz" || exit 1
# the state before this run, kept next to it (db-<site>.previous.sqlite.gz) to find out what a run changed
gzip -1 -c "$db" > "db-$site.previous.sqlite.gz"
if [ "$site" = bayern ]; then
  # btfv.de: own league system (Sport-Director), leagues only
  npx tsx src/scraper/sportdirector.ts "$db" -t "$seasons" --refresh-days "$refresh" --licenses-max 400
else
  npx tsx src/scraper/discover-sources.ts "sources/$site-league.sources" "$site" || echo "$site: discovery failed, known leagues only"
  kickertool=()
  [ -f de-cache.sqlite ] && kickertool=(--kickertool-cache de-cache.sqlite)
  # newly found leagues can mean thousands of games: read what fits, the next run continues
  # (the workflow stops a site after 30 minutes, with seasons=all after 60)
  budget=18; [ "$seasons" = all ] && budget=45
  npm run scrape -- "$db" -l "sources/$site-league.sources" -s "$site" -t "$seasons" \
    --refresh-days "$refresh" --licenses --licenses-max 400 --max-league-minutes "$budget" "${kickertool[@]}"
fi
rc=$?
[ $rc -eq 0 ] || [ $rc -eq 2 ] || exit $rc
set -e
# Challenger, Mini-Challenger and Landesmeisterschaften from the DTFB calendar that the
# site does not have (Bayern: all its tournaments), see src/scraper/kickertool-tournaments.ts
if [ -f de-cache.sqlite ]; then
  npx tsx src/scraper/import-kickertool.ts "$db" --cache de-cache.sqlite --region "$site"
fi
npm run verify:elo -- "$db"
sqlite3 "$db" 'VACUUM'
gzip -9 -k -f "$db"
"$here/data.sh" put "$db.gz" "db-$site.previous.sqlite.gz"
