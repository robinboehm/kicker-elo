#!/usr/bin/env bash
# Where the databases live: the release "database" of the private repository
# DATA_REPO (default robinboehm/kicker-elo-data) once the secret
# DATA_TOKEN_KICKER_ELO is set (the workflows pass it in as DATA_TOKEN),
# set, otherwise the release of this public repository.
#
#   data.sh get <asset> [dir]   download one asset (exit 1 if there is none)
#   data.sh put <files...>      upload, replacing assets of the same name
#   data.sh private             exit 0 if the private repository is used
#
# First runs with the private repository: an asset it does not have yet comes
# from its branch "seed" (start data put there by hand), Berlin's database from
# the public release.
set -euo pipefail

TAG=${RELEASE_TAG:-database}
PUBLIC_REPO=$GITHUB_REPOSITORY
if [ -n "${DATA_TOKEN:-}" ]; then
  REPO=${DATA_REPO:-robinboehm/kicker-elo-data}
  TOKEN=$DATA_TOKEN
else
  REPO=$PUBLIC_REPO
  TOKEN=$GH_TOKEN
fi

cmd=${1:-}; shift || true
case $cmd in
  private)
    [ "$REPO" != "$PUBLIC_REPO" ]
    ;;
  get)
    asset=$1; dir=${2:-.}
    if GH_TOKEN=$TOKEN gh release download "$TAG" --repo "$REPO" --pattern "$asset" --dir "$dir" --clobber 2>/dev/null; then
      exit 0
    fi
    [ "$REPO" != "$PUBLIC_REPO" ] || exit 1
    if GH_TOKEN=$TOKEN gh api -H 'Accept: application/vnd.github.raw' "repos/$REPO/contents/$asset?ref=seed" > "$dir/$asset" 2>/dev/null; then
      echo "$asset: start data from $REPO@seed"; exit 0
    fi
    rm -f "$dir/$asset"
    gh release download "$TAG" --repo "$PUBLIC_REPO" --pattern "$asset" --dir "$dir" --clobber 2>/dev/null || exit 1
    echo "$asset: taken over from the public release"
    ;;
  put)
    GH_TOKEN=$TOKEN gh release view "$TAG" --repo "$REPO" > /dev/null 2>&1 ||
      GH_TOKEN=$TOKEN gh release create "$TAG" --repo "$REPO" --title "$TAG" --notes "Datenbanken, geschrieben von $PUBLIC_REPO"
    GH_TOKEN=$TOKEN gh release upload "$TAG" --repo "$REPO" "$@" --clobber
    ;;
  *)
    echo "usage: data.sh get <asset> [dir] | put <files...> | private" >&2; exit 2
    ;;
esac
