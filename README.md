# Telegnomics

The website for the ousiome (meaning), the archetypome (characters), and the
mythome (stories), built as plain pages from data files.

This first version builds the character pages of the archetypome.

## Layout

    build/       Python scripts: build pages and make PDFs
    config/      small hand-written settings (archetype poles and descriptor words)
    templates/   page templates, stylesheet, script
    data/        one folder per dataset (not committed; see below)
    site/        the built site (generated, not committed)
    standalone/  self-contained single-file pages (generated, not committed)

## Data

Put one dataset's files in `data/2000/`:

    data_raw_A.txt
    data_raw_Acounts.tsv
    data_raw_Astds.txt
    data_characters.tsv
    data_traits.tsv
    data_archetype_space_character_alignment_cosines.txt
    robustness_adjacent_002.csv      (optional: resampling results)

## Build

All pages, as a site with shared assets:

    python3 build/build_characters.py --data data/2000 --out site --links site

One page as a single self-contained file:

    python3 build/build_characters.py --data data/2000 --out standalone --standalone --only Veep-Gary-Walsh

Preview on the laptop, and on a phone on the same network:

    python3 -m http.server 8000 --directory site

## PDF

    python3 build/make_pdf.py standalone/Veep-Gary-Walsh.html cards/Veep-Gary-Walsh.pdf

The PDF keeps the page's links. `--view basic` prints the basic view.

## Notes on this version

- Archetype classes and ratios come from `build/archetype_assignment.py`, a
  Python version of the 500 method. They should be replaced by, or checked
  against, the output of `tabessential_archetypes500.m`.
- Links between pages still point to the PDF cards at
  `compstorylab.org/archetypometrics/cards/` unless `--links site` is given.
- The view (basic or advanced) is carried in the address: `?view=advanced`
  on the site, `#advanced` in single-file pages.
- Fonts (Fraunces and Schibsted Grotesk, both open licence) load from Google
  Fonts for now. They need to be copied into the site before a Zenodo
  snapshot, so that the snapshot works offline.
- Each archetype dimension has one colour, set in `templates/assets/site.css`
  as `--d1` to `--d6`, with light and dark values.
- PDFs are always printed in the light theme.
