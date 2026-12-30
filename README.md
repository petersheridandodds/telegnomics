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

    python3 analysis/robustness.py --data data/2000 --out derived/2000/robustness_003.csv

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
    archetypome/people/                               Archetypometrics of People (needs --people-data)

The view and list order are carried in the address: `?view=advanced`,
`?order=alignment`. Without them, the reader's last choice is used.

## Archetype methods

- The headline archetype comes from the tiered method in
  `build/archetype_assignment.py`. A character's six archetype energies are
  sorted, and the strongest starts the archetype. A second archetype joins a
  single one if its component is at least tan(22.5°) = 0.414 of the first's,
  the boundary between a pole's cone and a diagonal's cone on a plane view,
  so the archetype always agrees with the character's strongest plane. A
  third or later archetype joins if its energy is at least half the tier's
  mean energy. The rest is tiered the same way; the second tier is the
  sub-archetype. The archetype ratio is the archetype's energy over the
  sub-archetype's. The build-a-character page runs the same method in the
  browser.
- Names of combinations (`config/archetype_names.json`): the twelve duals and
  eight triples of the three primary dimensions have names (Goofball,
  Martinet, Tyrant, ...). A character whose archetype contains one shows the
  name, singular, above its capsule; archetypes from the secondary dimensions
  are modifiers ("Brute-Outcast Saint"), or follow the name when there are
  three ("Commander, with Geek, Outcast, and Diva").
- Method 600 (rotated frames) is shown in the advanced view. For every
  combination of one to six archetype dimensions, the coordinates are rotated
  inside those dimensions so the equal-weight diagonal is an axis (method
  500's triple frame, for any size); its ratio is the energy along the
  diagonal over the largest energy on any other axis of that frame.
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

## Trait pages, both ways round

A trait pair has no primary direction, so each pair has two pages: one per
way round, such as `traits/realistic--ambitious/` and
`traits/ambitious--realistic/`. Everything on a page is written from the side
shown on the left: the archetype differential, every bar, the character
lists, and the similar traits (which link to their own matching way round).
The button under the title goes to the other page. Old addresses with
`?flip=1` forward there. On All Traits, each end of a pair links to the page
with that end on the left; in the builder, a trait's page link follows the
way round the trait is shown.

## Character comparisons

`archetypome/compare/` sets any two characters side by side, in the map and
list layout of the comparison cards (`figousiometer7373_character_comparison110.m`):

- **Map.** A two-dimensional histogram of the trait pairs by the two
  characters' raw scores (−0.5 to 0.5), turned 45 degrees: "like both" at the
  top, "unlike both" at the bottom, each character's own corner left and
  right. Every trait pair appears both ways round, so the map is symmetric
  about its centre. Dotted curves are lines of equal contribution to the
  similarity. Trait pairs around
  the edge of the cloud are named, found by walking the convex hull.
- **List.** The 40 trait pairs that contribute most to the similarity:
  shared ones to the right, opposing ones to the left (character 1's end on
  the left, character 2's on the right).
- **Similarity** is the inner product of the two characters' trait scores,
  scaled so that the most similar pair of different characters scores 100.
  **Alignment** is the cosine. Two small distributions show where the pair
  sits among all pairs of characters.

Two spaces: **traits** (raw trait scores x, vector χ) and **archetype space**
(essential trait scores y on the essential dimensions, vector ψ: the same
vector rotated by the SVD, so similarity and alignment are unchanged while the
map and list are not). In archetype space, dimensions 1 to 6 carry their archetype names, 7 to 11
their complex semantic differentials in full, and the rest just
"Essential Dimension #13" and so on, with no direction, each linking to its page. Shared and opposing are Okabe and
Ito's colour-blind-safe blue (#0072b2) and vermilion (#d55e00). The map shows one dot per point, as on the ousiograms;
the MATLAB cards' two-dimensional histogram is still there (`--cells`).

Basic view: plain words (Similarity, Cosine). Advanced view: the symbols
(⟨χ₁, χ₂⟩, cos θ), the offset axes with each character's scores (x₁, x₂),
and the inset axis labels. (The reduced major axis fit is gone from the site; the script draws it with `--rma`.)

The pair and space are in the address (`?a=<character>&b=<character>&space=archetypes`);
character pages link to it with themselves as character 1.

Files:

- `build/build_compare.py` writes the data: `assets/compare-meta.js` (trait
  pairs, characters, the scale, and the distributions over all pairs) and one
  small script per character under `archetypome/compare/data/` (their trait
  scores times 1000). Scripts rather than JSON, so the offline copy works.
- `templates/assets/comparison.js` does the drawing, as SVG text. It touches
  no page, so it runs in the browser and in node alike.
- `templates/assets/compare.js` and `compare.css` are the page around it.

### Ensembles

`archetypome/ensemble/?c=<character>,<character>,...` puts any group of
characters (up to 40) side by side:

- **Number lines**, one per archetype dimension (7 to 11 too in the advanced
  view): each character a dot at their component, so a profile reads across
  the lines. Pointing at a dot, a name, or a row picks one character out.
- **A grid** of the same numbers, shaded by each archetype's colour, sortable
  by any column.
- **The similarity of every pair**, blue where alike and vermilion where
  opposed; each square opens the Compare page for that pair.

Up to seven characters get Okabe and Ito's colours; past that, every dot is
ink and pointing picks one out. Story pages have tick boxes by each
character: Compare two (exactly two ticked), Ensemble (two or more), and
Whole cast. The Compare page links to the same pair as an ensemble.
`templates/assets/ensemble.js` does the page; `build_compare.ensemble_page`
writes its frame. Characters' components on dimensions 1 to 11 are in
`compare-meta.js`; the similarities use the same per-character score files.

### Figures from the command line

`build/compare_figure.js` (node, no packages to install) draws the same
figure, header included, as one SVG per pair, reading the data from a built
copy of the site:

    node build/compare_figure.js "buffy" "buffy" "bella swan" "twilight"
    node build/compare_figure.js --pairs config/comparison_examples.txt --pdf

By default it makes both spaces, as the MATLAB wrapper did (archetype-space
figures are named `comparison-archetypes-...`), in the advanced view; see
`--space`, `--view`, `--cells`, and `--rma`.
Characters are named as in the MATLAB wrapper: part of the name and part of
the story, any case. `--pdf` also prints each figure to a one-page PDF the
size of the figure, with Chrome or Chromium (`--chrome PATH` if it is not
found). Figures go to `figures/comparisons/` (not kept in the repository),
named `comparison-<character>-vs-<character>-2000-464-341`. Trait, character,
story, and archetype names in the figure link to the site (`--base-url`).
`config/comparison_examples.txt` holds the pairs of the MATLAB examples script.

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

## Archetypometrics of People

`archetypome/people/` shows real people in archetype space: quiz respondents
who rated themselves on the same trait pairs, each placed on the six archetype
dimensions by least squares from the traits they rated. The 2,000 characters
are the fixed background of every plot; a chosen group of people is drawn over
them.

Data, in `data/archetypes-of-people/` (not committed): one release of the
dataset "Archetypes of People" (Zenodo, doi:10.5281/zenodo.25028728), made in
the paper's folder by `make_site_dataset001.zsh` and copied here by

    sync_site_dataset001.zsh 1.0.0 /path/to/telegnomics/data/archetypes-of-people

Build with it:

    python3 build/build_site.py --data data/2000 --derived derived/2000 --people-data data/archetypes-of-people --out site

`build/deploy.zsh` adds `--people-data` when the folder is there, and stops when
it is not, because rsync `--delete` would remove the page from the server
(`TELEGNOMICS_PEOPLE_DATA` names another folder; `TELEGNOMICS_WITHOUT_PEOPLE=1`
deploys without the page on purpose). Without `--people-data` the page and its
card on the Archetypome's main page are simply left out.

Files:

    build/build_people.py          the page and its data file; PEOPLE_BUILD_VERSION
    templates/assets/people.css    additions to site.css; changes no other page
    templates/assets/people.js     the group builder, the plots, the lists

Address: the group is carried in the address,
`?where=US&gender=female&age=2&typed=typed&letters=IxFx&weights=mbti2018`
(`letters` has one place per Myers-Briggs pair, `x` for either). The sixteen
type buttons are the same choice as the letters: a type sets all four, and
with some letters chosen the types that still fit are marked.

How it is put together:

- The release holds one record per respondent. The page never shows one
  respondent: the reader chooses a group, and a group of fewer than the
  release's minimum group size (100) is not drawn. Under a weighting the
  minimum also applies to the effective number of people.
- The build packs people's coordinates, their standard errors, group codes,
  and weights into `assets/people-data.js` (about 4 MB for 103,404 people; the
  server should compress it), a script file so the page also works opened
  from a folder. Coordinates are converted to the site's units, component =
  100 x raw coordinate / size of the largest character, the same scale as
  every character page.
- The build checks the release's characters against the site's own, dimension
  by dimension. A dimension whose sign differs is flipped for people; any
  other difference stops the build.
- Curves are smoothed histograms (a Gaussian kernel whose width shrinks as the
  group grows). "Spread" compares standard deviations after removing the
  error in placing each person (variance minus mean squared standard error).
- Weightings (advanced view) reweight US adults to reference shares by gender,
  age, and Myers-Briggs letters. Each has its own fixed population, so the
  other choices are set aside while one is on. They show how much the picture
  depends on who took the quiz; they are not population estimates.
- "Characters nearest this group" are nearest to the group's mean on the six
  dimensions.
- Source data: Open-Source Psychometrics Project, CC BY-NC-SA 4.0. The page
  and the dataset carry the same licence terms.

## The Ousiome

The Ousiome is the second part of the site: pages for ousiometrics, the
power-danger-structure (PDS) framework for the essential meaning of words,
with goodness and aggression on the diagonals of the power-danger plane
(GPADS). It sits beside the Archetypome under `ousiome/` and uses the same
page shell, stylesheet, script, card layout, capsules, and compass.

Data, in `data/ousiome/` (not committed):

    ousiometry_GPADS.txt     word, goodness, power, aggression, danger, structure
    VAD_GAS_PDSdata.txt      the same words with valence, arousal, dominance (optional;
                             shown as original scores in the advanced view)

Build the whole site, both parts and the Telegnomics main page:

    python3 build/build_site.py --data data/2000 --derived derived/2000 --ousiome-data data/ousiome --out site

Build the Ousiome and the main page alone (about 20 seconds). The main page
then links to the Archetypome on the web, since it is not in the folder:

    python3 build/build_ousiome.py --data data/ousiome --out site
    python3 build/build_ousiome.py --data data/ousiome --out site-offline --offline

`build/deploy.zsh` builds both parts. It stops if `data/ousiome/` is missing,
because rsync `--delete` would otherwise remove the Ousiome from the server
(`TELEGNOMICS_OUSIOME_DATA` names another folder; `TELEGNOMICS_WITHOUT_OUSIOME=1`
deploys without it on purpose).

Files:

    build/build_ousiome.py           the Ousiome's pages; OUSIOME_BUILD_VERSION
    build/ousiome_data.py            loading and everything computed from the scores
    build/site_shell.py              the page shell for parts beside the Archetypome,
                                     and the Telegnomics main page (site/index.html)
    config/ousiome_framework.json    dimensions, poles, compass names, colours, sources
    config/ousiome_words_removed.json  words left out of every page, list, plot, and count
    templates/assets/ousiome.css     additions to site.css; changes no Archetypome page
    templates/assets/ousiome.js      the ousiogram, the words index, Random
    templates/assets/telegnomics.css the main page's cards

Addresses:

    ousiome/words/<word>/                 spaces and slashes become hyphens: great-surprise, soda-pop
    ousiome/words/                        ?q=, ?sort=size|power|danger|structure|goodness|aggression, ?direction=, ?reverse=1
    ousiome/directions/<Direction>/       Powerful, Aggressive, ..., Structured, Unstructured-Gentle, ...
    ousiome/dimensions/<name>/            power, danger, structure, goodness, aggression
    ousiome/emergence/                    the scrolling story; ?step=4
    ousiome/ousiogram/                    ?plane=1-3, ?plane=goodness-aggression, ?turn=x,y,z,w, ?words=calm,storm

How it is put together:

- Scores are shown times 100 (the files run from about -0.8 to 0.8), so word
  profiles read on the same 0 to 100 scale as character profiles.
- A word's direction is the nearest of the 26 directions of a 3 by 3 by 3
  cube around the centre (largest cosine): the eight compass directions of
  the power-danger plane (good, powerful, aggressive, dangerous, bad, weak,
  gentle, safe), the two structure poles, and their 16 combinations. Only the
  eight compass directions carry names; a combination is labelled by its
  parts, such as Unstructured-Gentle.
- Each pole takes the colour of its matching archetype: weak and powerful the
  Fool's and the Hero's, safe and dangerous the Angel's and the Demon's,
  structured and unstructured the Traditionalist's and the Adventurer's. A
  compass diagonal is one capsule segment blending its two poles' colours.
- The poles carry their names alone. The Ousiome has no complex semantic
  differentials (the Archetypome's slash-joined descriptor words): none
  have been defined for the word axes.
- "Closest in essential meaning" (synousionyms) are a word's nearest
  neighbours in power-danger-structure space; "opposite" (antousionyms) are
  the words nearest its mirror image through the centre. Percentiles compare
  with two million sampled word pairs.
- The ousiogram is one three-dimensional view of power, danger, and
  structure, with every word a point on a canvas. Dragging inside the disc
  tumbles the space; dragging on the ring spins it; arrow keys turn it in
  15° steps. Let go within 12° of a plane (`snapAngle` in `ousiome.js`) and
  the view settles onto it, and the plane's framework appears: the cones,
  the compass ring, and its curved labels. Between planes the ring gives way
  to three lines, one per dimension, each end carrying a small straight tag
  for its pole, so no label bends while the space turns. The planes are
  every way of laying two dimensions flat (24) and the power-danger plane
  turned by 45° so goodness and aggression lie along the screen (8).
  "Change plane" turns to a plane directly (cell i-j: dimension i across,
  j up). Seven planes have names in the address (`?plane=1-3`,
  `?plane=goodness-aggression`); any other view is `?turn=x,y,z,w`, a
  rotation as a quaternion. On a touch screen an up-or-down swipe still
  scrolls the page; a drag that starts sideways turns the space.
- The emergence page is a story told by scrolling: one ousiogram stays in
  view while seven steps scroll past, and each step turns the same cloud of
  words to a new view. It starts in valence, arousal, and dominance, whose
  correlations show as a cloud stretched off its axes, turns to goodness and
  aggression (the singular value decomposition), then by 45° to power and
  danger, lays the old lines back over that plane to show that none of them
  runs from safe to dangerous, and ends edge on to show structure. The original scores are the
  same cloud seen from another angle, because power, danger, and structure
  are a rotation of them. The steps and their numbers are in
  `emergence_page` in `build_ousiome.py`; it needs `VAD_GAS_PDSdata.txt`.
- The words index is drawn in the browser from `assets/ousiome-words.js` and
  `assets/ousiome-points.js`, since 20,000 rows are too many for one page of
  HTML. "Random word" loads the word list only when clicked.
- The shell: `build/site_shell.py` takes `templates/page.html` and swaps the
  Archetypome's section links and footer for the Ousiome's, so the two parts
  share one shell without the template or `render()` in `build_site.py`
  changing. If the template's shape changes so the blocks cannot be found,
  the build stops with a message.
- The Ousiome has its own three-digit build number, `OUSIOME_BUILD_VERSION`,
  shown in the footer beside the site's `BUILD_VERSION`, so the two parts can
  be worked on at once without both changing the same line.

## Mappings

The third part of the site: other frameworks for people and characters,
mapped into the Ousiome and the Archetypome. Dungeons & Dragons is first;
Cipolla's laws of stupidity, Myers-Briggs, the Big Five, and HEXACO are listed
as to come.

The Mappings need no data folder. Their numbers are small and committed, in
`config/mappings/`, so `build/build_site.py` always builds them, last, and
their build writes the Telegnomics main page. To build them alone (they then
link to the other parts on the web):

    python3 build/build_mappings.py --out site-mappings

Files:

    build/build_mappings.py                         the pages; MAPPINGS_BUILD_VERSION
    build/import_dnd_results.py                     the D&D paper's judge tables into config
    config/mappings/dungeons_and_dragons.json       judges, sources, Gygax's word lists, what is to come
    config/mappings/dungeons_and_dragons_results.json   the judges' vectors (made by the importer)
    config/mappings/alignment_evolution.json        the alignment charts, 1953 to the present, and the
                                                    1977 Monster Manual counts (a story step only)
    templates/assets/mappings.css                   additions to site.css; changes no other part's page
    templates/assets/mappings.js                    the turning view and the compasses

When the paper's judges are run again, refresh the numbers from its tables:

    python3 build/import_dnd_results.py \
        --pairs ~/work/stories/2026-09gygax-dimensions-to-traits/analysis/differential-matching-gygax/direct_route_pairs.csv \
        --poles ~/work/stories/2026-09gygax-dimensions-to-traits/analysis/differential-matching-gygax/direct_route_poles.csv

Addresses:

    mappings/                                       one card per mapping
    mappings/dungeons-and-dragons/                  the story, scrolled; ?step=4
    mappings/dungeons-and-dragons/war-games/        from Prussian wargames to Chainmail and D&D
    mappings/dungeons-and-dragons/alignment-chart/  the chart from 1953 on, morphing edition to
                                                    edition (evolution.js); ends with all nine
    mappings/dungeons-and-dragons/sources/          Gygax (1976) and the Player's Handbook (2000)
    mappings/dungeons-and-dragons/gygax-pairs/      Gygax's 13 antonym pairs
    mappings/dungeons-and-dragons/method/           how the judges were asked, and what is computed

How it is put together:

- Every vector is (hero, demon, adventurer), the components along archetype
  dimensions 1 to 3. A differential points from its Chaos or Evil end to its
  Law or Good end, and is drawn with both ends, since it has no direction.
- The story's picture is MATLAB's `view(az, el)` of the three primary
  dimensions, orthographic, then turned clockwise on the page by `roll`. Each
  step (`data-state` on its section) gives the view, the source, and whether
  the structure-danger plane's cones and the alignment chart's names show.
  `view(90, 0)` looks along Fool-Hero; a further quarter turn puts Angel up and
  Traditionalist left, the chart's layout: a turn, not a mirror image.
- The compasses are the structure-danger plane in the chart's orientation, with
  the archetypes in the ring and the Ousiome's safe, dangerous, structured,
  and unstructured outside it. Segments are drawn at their length in the
  plane, so a differential with a Hero component stops short of the ring.
- Per-judge angles, and the mean angle with each judge left out, are in the
  advanced view.

### The safety-bias page

`ousiome/safety-bias/` shows that the words people use lean to the safe side
of power and danger, for whole corpora, counting each word once (types) and
counting every use (tokens). The chosen corpus is in the address
(`?corpus=jane-austen`).

- `config/ousiome_corpora.json` lists the corpora in the order shown. A corpus
  with no counts yet is listed on the page as to come.
- The corpora themselves stay out of the repository. `build/ousiome_corpus_counts.py`
  reduces one corpus to two small files that are kept, in `config/ousiome_corpora/`:
  `<slug>_counts.tsv` (word, count, for words with scores) and `<slug>_totals.json`.
  The site build reads only these, so it needs no corpus on the machine.
- Every corpus is read by `build/telegnomics_parse.py`, the parser the whole
  site shares (see "Parsing texts" below): lowercased; only tokens of the kind
  word count, so punctuation, numbers, and clitics such as 's pass by and
  "man's" is a use of "man"; no stop list; the words in
  `config/ousiome_words_removed.json` are put to one side and never printed.

To add a corpus (zsh), then rebuild:

    python3 build/ousiome_corpus_counts.py --slug wikipedia --kind counts \
        --data data/ousiome path/to/word_counts.txt

`--kind counts` reads files of entry, tab, count made by someone else's
tokeniser and re-reads each entry by the parser's rules; `--kind text` parses
plain texts.

## The Mythome

The third of the big three: stories, and how each moves through the
Ousiome's space of meaning as it is read. A story's page is the ousiometric
time series of the paper's Figure 9 made interactive, in two layouts:

- Projections (screens 1,000 pixels wide and more): the power-danger plane as
  a disc with the compass ring of curved names, and each of the plane's four
  time series set around it as a projection. A panel's values lie along its
  direction of meaning at the plane's own scale, and narrative time runs
  outward, so the path traces outward into every panel as the story is read;
  a dashed line carries the head of the path out to each panel. Goodness sits
  to the northeast. Each other panel may sit on either side of its axis; the
  page tries every arrangement on a fixed 13-by-10 frame and keeps the one with
  the largest disc, so the arrangement is the same on every screen. Panels
  move only along their own time axis to clear each other, which keeps them
  projections. Structure, not in the plane, is its own panel below.
- As in the paper: the plane and the five series side by side. Phones always
  get this layout, with the timeline under the plane.

Colour for time (advanced view): continuous (plasma, perceptually even, dark
to light; light pages drop its palest end, dark pages its darkest), ten parts
as in the paper (turbo), or one hue per volume. The disc is centred on the
story by default, or on the centre of meaning. With no place in the address,
the story plays itself through once when the figure comes into view (not for
readers who ask for less motion). Les Misérables is first.

The Mythome needs no data folder. Each story is reduced once, from its token
series, to one small file that is committed, and `build/build_site.py` always
builds the Mythome (before the Mappings, which write the main page). To build
it alone (it then links to the other parts on the web):

    python3 build/build_mythome.py --out site-mythome

Reducing a story (the book's text never enters the repository):

    python3 build/mythome_series.py --slug Les-Miserables \
        --tokens ~/work/stories/2025-06ousiometric-time-series-books/data/narrativetimeseries/les_miserables_narrativetimeseries.txt \
        --words data/ousiome/ousiometry_GPADS.txt

The token series is the `<name>_series.txt` that `build/telegnomics_parse.py`
writes (one token per line; words, numbers, punctuation, and marks all count,
so a token's line number is its narrative time). The books project
`2026-12ousiometric-time-series-books` runs the same parser and, through
`mythome_series.py`, the same scoring, so its MATLAB figures and these pages
agree. A new story needs an entry in
`config/mythome/stories.json` first: its title, author, the Archetypome story
it matches (if any), and the words that open its headings.

Files:

    build/build_mythome.py                   the pages; MYTHOME_BUILD_VERSION
    build/mythome_series.py                  a story's token series reduced to config/mythome/stories/<slug>.json
    config/mythome/stories.json              the stories, their headings, and their Archetypome matches
    config/mythome/stories/<slug>.json       one story, reduced (made by mythome_series.py)
    templates/assets/mythome.css             additions to site.css; changes no other part's page
    templates/assets/mythome.js              the plane, the series, the timeline, Play, and the words

Addresses:

    mythome/                          one card per story
    mythome/stories/<slug>/           ?t=<token>&window=<tokens>&part=<volume-3>&layout=paper&colour=parts&centre=origin

A story's slug is its Archetypome slug where it has one, and its page links to
`archetypome/stories/<slug>/` for its characters.

How it is put together:

- Scoring follows the paper's lexical lens, with one rule for case: a token is
  scored as written; a capitalised token is scored lowercased only at the start
  of a sentence, and never when the story uses it as a name (its capitalised
  form is used mid-sentence more often than its lowercase form anywhere).
  "Jean" in Les Misérables is never denim. Words in capitals throughout
  (headings) are not scored. The Ousiome's removed words are never scored.
- The reduced file keeps, for each block of 100 tokens, the number of scored
  words and the sums of their five scores. A window of any multiple of 100
  tokens is a ratio of sums, so the page smooths at any width (2,500 to 40,000
  tokens, in the advanced view; 10,000 by default, as in the paper). Windows
  start at tokens 1, 101, 201, ..., as in `figtelegnomic_timeseries9017.m`.
- Colours mark ten equal parts of the story (turbo, as in the paper), sampled
  later in dark mode so the first part stays visible.
- The five time series share one vertical span, each centred on its own
  middle, as in the paper.
- "Words pulling this stretch" ranks the words of the current window by how far
  each pulls it from the story's average in the direction it leans: times used,
  times the word's distance along that direction. The reduced file keeps, for
  each 2,500 tokens, the 40 words that pull hardest there, as counts only.
- Headings (volume, book, chapter) are found in the token series: a heading
  word in capitals, a numeral, and a title in capitals. A heading word after
  OF, IN, THE, SEE, or "[" is a mention, not a heading.

## Parsing texts

`build/telegnomics_parse.py` is the one parser for every part of the site: the
Ousiome's corpora and the Mythome's books. It replaces `textspacify.pl` and
`ngrammify-latin-lowercase.pl`. The rules are at the top of the file; the hard
cases are in `build/test_telegnomics_parse.py` (run it after any change).

- The record of a text is its exact sequence of symbols, with spaces added to
  separate them, case kept, one paragraph per line. Nothing is thrown away.
- N-grams (1 to 3) are counted over the whole record, punctuation included,
  lowercased, within paragraphs. A measure that wants only words, such as the
  ousiometer, lets everything else pass by.
- Clitics are split off ('s, 're, 've, 'll, 'd, 'm); negatives stay whole
  (don't, can't, won't); elisions ('tis, 'em), abbreviations (Mr., M.),
  and acronyms (U.S.) are words; accented letters are letters.
- `<name>_series.txt` is the record with one token per line, the form the
  Mythome's `mythome_series.py` reads.

    python3 build/telegnomics_parse.py --out ~/corpora/parsed/jane-austen \
        --corpus jane-austen ~/corpora/2020-08gutenberg-jane-austen/data/*.txt

### Names and characters

Two layers on top of the parser's record; the record itself never changes.

- `build/telegnomics_names.py` finds which tokens are part of a name, one
  book at a time: a title and the capitalised words after it (Mr. Darcy,
  Lady Catherine de Bourgh), and any form the book capitalises in the middle
  of a sentence more often than it writes lowercase (Frank in Emma; "frank"
  lowercase stays a word).
- `build/telegnomics_cast.py` says which character a name means, from a cast
  list in `config/casts/<story>.json` (case-sensitive, longest name first),
  and writes the replaced view: `CHAR_Elizabeth-Bennet`.
