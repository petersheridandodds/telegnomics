# Telegnomics

The website for the ousiome (meaning), the archetypome (characters), and the
mythome (stories), built as plain pages from data files.

This version builds the archetypome: pages for every character, archetype,
trait, and all 464 essential dimensions, plus an index page for each. All
four kinds share one card layout (`card_layout` in `build/build_site.py`):
an eyebrow line, a title, an archetype line, facts, an advanced block, one
main panel, and a column of ranked lists.

## Layout

    analysis/    computations whose results the build reads (robustness resampling)
    build/       Python scripts: build the site, print PDFs, deploy
    config/      hand-written settings: archetype poles, descriptor words, names
    templates/   the page shell, stylesheet, and script
    data/        one folder per dataset (not committed)
    derived/     output of analysis/ (not committed; remade from data/)
    site/        the built site (not committed)

## Data

Put one dataset's files in `data/2000/`:

    data_raw_A.txt
    data_raw_Acounts.tsv
    data_raw_Astds.txt
    data_characters.tsv
    data_traits.tsv
    data_archetype_space_character_alignment_cosines.txt

## Build and deploy

Once per dataset, or whenever the data change (about a minute):

    python3 analysis/robustness.py --data data/2000 --out derived/2000/robustness_001.csv

Build the whole site (a few seconds):

    python3 build/build_site.py --data data/2000 --derived derived/2000 --out site

Preview on the laptop, and on a phone on the same network:

    python3 -m http.server 8000 --directory site

then open `http://localhost:8000/archetypome/`, or the laptop's address on
the phone.

Deploy to silk (builds first, then rsync):

    export TELEGNOMICS_DESTINATION="silk:/path/to/web/telegnomics/"
    build/deploy.zsh --dry-run
    build/deploy.zsh

A copy that works opened from a folder, with no server (as for a Zenodo
snapshot):

    python3 build/build_site.py --data data/2000 --derived derived/2000 --out site-offline --offline

## PDF

    python3 build/make_pdf.py site/archetypome/characters/Veep-Gary-Walsh/index.html cards/Veep-Gary-Walsh.pdf

The PDF keeps the page's links. `--view basic` prints the basic view.

## Addresses

    archetypome/characters/<Story-Character>/
    archetypome/archetypes/<Archetype-Archetype>/     highest dimension first, as on the cards
    archetypome/traits/<left--right>/
    archetypome/dimensions/<001>/
    archetypome/build-a-character/                    ?from=<Story-Character> starts from a character

The view and list order are carried in the address: `?view=advanced`,
`?order=alignment`. Without them, the reader's last choice is used.

## Archetype methods

- The headline archetype comes from the tiered method (in development) in
  `build/archetype_assignment.py`: a dominant tier and a sub-archetype tier.
- Version 1 (method 500) is shown in the advanced view, with its ratio. It
  is a Python version of `tabessential_archetypes500.m` and should be checked
  against that script's output.
- "Also close to" comes from `analysis/robustness.py`: 1,000 resamples of each
  character's ratings from their standard errors.

## Build a character

`archetypome/build-a-character/` (prototype) treats a character as its 464
trait ratings. The controls are the six archetype dimensions and essential
dimensions 7 to 11, complex character traits (`BUILDER_CONTROLS`). Moving a control changes the unlocked
traits as little as possible to reach the new value while holding the other
controls. Traits move inside a soft bound, rating = 0.6 tanh(z)
(`BUILDER_SOFT_BOUND`), with the smallest change in z, so traits near an end
resist and the change spreads. The bound 0.6 makes characters rebuilt from
their first ten components have as many traits at balance 95 or more as real
characters (0.056% against 0.058%; a plain clipped least-squares fit gives
0.82%). Trait sliders change one rating; locked controls are held by adjusting
the other unlocked traits. A band under each slider spans the observed range
of the characters, and a built character's overall size is capped at 120% of
the largest base character, Joffrey Baratheon (`BUILDER_SIZE_CAP`). The page loads `assets/builder-data.js` (the SVD basis and
every character's ratings, about 4 MB; the server should compress it). A
shared link carries the ratings in `?c=`, plus key traits (`key=`) and
flipped traits (`flip=`). Characters can be saved in the browser
(localStorage key `telegnomics.builder.saved`), downloaded as CSV (name,
archetype, components 1 to 11, and all 464 ratings, one row each) or as JSON
(`format: telegnomics-character`, version 1), and a downloaded JSON file can be
opened again. Opening checks that the trait list matches.

## Stories

`archetypome/stories/<story>/` lists a story's characters, ranked by relative
size, beside an ousiogram. The ousiogram shows one plane of archetype space,
chosen with the selector matrix that opens from "Change plane" (cell i–j:
dimension i across, j up). All base characters are small grey points over the
compass's eight cones in two alternating shades; when the plane changes, the
points glide to their new places. "Random story" opens another story with the
same plane in view. Labels are horizontal and pushed apart;
each label's number is the character's distance from the centre in the
plane. Cell 3–2 is D&D: from there, the down button leads to the Upside Down,
with dimension 2 flipped and the axes read as lawful/chaotic and good/evil.
The plane is kept in the address (`?plane=1-2`, `?plane=upside-down`). The
page loads `assets/ousiogram-data.js` (all characters' first six components)
and `assets/ousiogram.js`.

## Outside links and genres

`build/fetch_story_links.py` finds each story's English Wikipedia article (the
title in `config/story_links.json`'s `wikipedia` list if given, otherwise the
story's corrected title, then common disambiguated forms) and its Wikidata
item, and writes `config/story_links_wikidata.json`: IMDb ID (P345), TV Tropes
identifier (P6839), Fandom wiki (P4073) or English Fandom article (P6262),
genres (P136), and types (P31). The build reads that file, so it never needs
the network. Run the script again after changing the `wikipedia` list; it waits
whenever Wikimedia asks it to. Story pages show exact links where known, and
searches otherwise. Genres and media are grouped broadly in `GENRE_GROUPS` and
`MEDIUM_GROUPS` in `build/build_site.py` for the story tags and the stories
index filters.

## Notes

- Fonts (Fraunces and Schibsted Grotesk, both open licence) load from Google
  Fonts for now. They need to be copied into the site before a Zenodo
  snapshot, so that the snapshot works offline.
- Each of the twelve archetypes has its own colour, set in
  `templates/assets/site.css`, with light and dark values. Both poles of a
  dimension share a hue, one pale and one deep.
- Story links still go to the PDF story cards.
- Dimensions 12 to 464 have no hand-written words; their pages use the words
  of their three strongest trait pairs.
- PDFs are always printed in the light theme.
