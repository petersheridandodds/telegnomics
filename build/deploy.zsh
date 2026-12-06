#!/bin/zsh
## Build the site and copy it to the web server.
##
## Usage, from the repository folder:
##     build/deploy.zsh            build, then copy
##     build/deploy.zsh --dry-run  build, then show what rsync would change
##
## Set the destination once, for example in ~/.zprofile:
##     export TELEGNOMICS_DESTINATION="silk:/path/to/web/telegnomics/"
##
## The destination must end in /telegnomics/, because rsync --delete removes
## anything there that the build did not make.

set -e
set -u

repository="${0:A:h:h}"
cd "$repository"

destination="${TELEGNOMICS_DESTINATION:-}"
if [[ -z "$destination" ]]; then
    print -u2 "Set TELEGNOMICS_DESTINATION first, e.g. silk:/path/to/web/telegnomics/"
    exit 1
fi
if [[ "$destination" != */telegnomics/ ]]; then
    print -u2 "TELEGNOMICS_DESTINATION must end in /telegnomics/ (it is $destination)"
    exit 1
fi

dataset="${TELEGNOMICS_DATASET:-2000}"
data="data/$dataset"
derived="derived/$dataset"

if [[ ! -f "$derived/robustness_001.csv" ]]; then
    print "No robustness file yet: running the resampling (about a minute)"
    python3 analysis/robustness.py --data "$data" --out "$derived/robustness_001.csv"
fi

rm -rf site
python3 build/build_site.py --data "$data" --derived "$derived" --out site

rsync_options=(--archive --verbose --compress --delete --exclude ".DS_Store")
if [[ "${1:-}" == "--dry-run" ]]; then
    rsync_options+=(--dry-run)
fi
rsync "${rsync_options[@]}" site/ "$destination"
