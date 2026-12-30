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
## The Python that runs the build (it needs numpy) defaults to python3 on the
## PATH. To pin it, for example to a virtual environment:
##     export TELEGNOMICS_PYTHON="$HOME/venvs/research/bin/python3"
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

python="${TELEGNOMICS_PYTHON:-python3}"
if ! "$python" -c "import numpy" 2> /dev/null; then
    print -u2 "The build needs numpy, and $python ($(command -v "$python")) does not have it."
    print -u2 "Install it there, or set TELEGNOMICS_PYTHON to a Python that has it."
    exit 1
fi

dataset="${TELEGNOMICS_DATASET:-2000}"
data="data/$dataset"
derived="derived/$dataset"

if [[ ! -f "$derived/robustness_002.csv" ]]; then
    print "No robustness file yet: running the resampling (about two minutes)"
    "$python" analysis/robustness.py --data "$data" --out "$derived/robustness_002.csv"
fi

# The Ousiome is built too when its word scores are on hand. Without them the
# site would be deployed without the Ousiome, and rsync --delete would remove
# the Ousiome from the server, so that needs TELEGNOMICS_WITHOUT_OUSIOME=1.
ousiome_data="${TELEGNOMICS_OUSIOME_DATA:-data/ousiome}"
ousiome_options=()
if [[ -f "$ousiome_data/ousiometry_GPADS.txt" ]]; then
    ousiome_options=(--ousiome-data "$ousiome_data")
elif [[ "${TELEGNOMICS_WITHOUT_OUSIOME:-}" != "1" ]]; then
    print -u2 "No Ousiome word scores at $ousiome_data/ousiometry_GPADS.txt."
    print -u2 "Put them there, or set TELEGNOMICS_WITHOUT_OUSIOME=1 to deploy without the Ousiome."
    exit 1
fi

# Archetypometrics of People is built when a release of the people dataset is
# on hand (data/archetypes-of-people/, put there by the paper's
# sync_site_dataset001.zsh). Without it the page would be left out, and rsync
# --delete would remove it from the server, so that needs
# TELEGNOMICS_WITHOUT_PEOPLE=1.
people_data="${TELEGNOMICS_PEOPLE_DATA:-data/archetypes-of-people}"
people_options=()
if [[ -f "$people_data/manifest.json" ]]; then
    people_options=(--people-data "$people_data")
elif [[ "${TELEGNOMICS_WITHOUT_PEOPLE:-}" != "1" ]]; then
    print -u2 "No people dataset at $people_data/manifest.json."
    print -u2 "Put a release there, giving the folder in full so it works from anywhere:"
    print -u2 "    sync_site_dataset001.zsh VERSION ${people_data:A}"
    print -u2 "or set TELEGNOMICS_WITHOUT_PEOPLE=1 to deploy without Archetypometrics of People."
    exit 1
fi

rm -rf site
"$python" build/build_site.py --data "$data" --derived "$derived" --out site "${ousiome_options[@]}" "${people_options[@]}"

rsync_options=(--archive --verbose --compress --delete --exclude ".DS_Store")
if [[ "${1:-}" == "--dry-run" ]]; then
    rsync_options+=(--dry-run)
fi
rsync "${rsync_options[@]}" site/ "$destination"
