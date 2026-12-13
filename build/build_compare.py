"""Character comparisons: the data and the page.

A comparison sets two characters' raw trait scores against each other: a map
(a two-dimensional histogram of the trait pairs, turned 45 degrees so that
"like both" is at the top) beside a list of the trait pairs that contribute
most to the characters' similarity. Similarity is the inner product of the
two characters' trait vectors, scaled so that the most similar pair of
different characters scores 100.

The drawing is done by templates/assets/comparison.js, which runs both in
the browser (the Compare page) and in node (build/compare_figure.js, for
figures). This module writes what that script needs:

  assets/compare-meta.js              the trait pairs, the characters, the
                                      scale, and the distributions of
                                      similarity and alignment over all pairs
  archetypome/compare/data/<slug>.js  one character's trait scores, times 1000

The data files are scripts, not JSON, so that the offline copy of the site
(opened from disk, where fetch is not allowed) can load them too.
"""

import json
import os

import numpy as np

SCORE_SCALE = 1000
HISTOGRAM_BINS = 100
QUANTILE_COUNT = 1001
NAMED_DIMENSIONS = 11
DEFAULT_PAIR = ("Buffy Summers", "Buffy the Vampire Slayer", "Bella Swan", "Twilight")


def pair_distributions(ratings):
    """Similarity (scaled inner product) and alignment (cosine) over every
    pair of different characters: the scale, histograms, and quantiles."""
    gram = ratings.T @ ratings
    upper = np.triu_indices(gram.shape[0], 1)
    raw = gram[upper]
    scale = 100.0 / raw.max()
    similarities = scale * raw
    sizes = np.sqrt(np.diag(gram))
    cosines = raw / (sizes[upper[0]] * sizes[upper[1]])
    result = {"scale": float(scale), "pairs": int(raw.size)}
    for name, values, low, high in (("similarity", similarities, -100.0, 100.0), ("alignment", cosines, -1.0, 1.0)):
        counts, edges = np.histogram(values, bins=HISTOGRAM_BINS, range=(low, high))
        quantiles = np.quantile(values, np.linspace(0, 1, QUANTILE_COUNT))
        digits = 3 if name == "similarity" else 5
        result[name] = {
            "low": low,
            "high": high,
            "counts": [int(count) for count in counts],
            "quantiles": [round(float(value), digits) for value in quantiles],
        }
    return result


def meta_file(context, build_site):
    """window.COMPARE_META: everything but the characters' scores."""
    computed = context["computed"]
    data = context["data"]
    story_of = {}
    for story_slug, story in context["stories"].items():
        for index in story["members"]:
            story_of[int(index)] = (story["name"], story_slug)
    characters = []
    for index, person in enumerate(context["people"]):
        names, slug = build_site.ordered_archetype(int(computed["dominant"][index]), computed["cosines"][index])
        story_name, story_slug = story_of.get(index, (person["story"], person["story_slug"]))
        characters.append({
            "n": person["name"],
            "k": person["slug"],
            "s": story_name,
            "ss": story_slug,
            "a": names,
            "as": slug,
            "r": round(float(computed["archetype_ratio"][index]), 1),
        })
    traits = [[trait["left"], trait["right"], trait["slug"], trait["reverse_slug"]] for trait in context["trait_people"]]
    # The essential dimensions, for the comparison in archetype space. Only
    # the first eleven carry words: the six archetype dimensions by their
    # poles' names, and 7 to 11 by their complex semantic differentials in
    # full (words joined by slashes: or). The rest are numbers alone, with
    # no direction, since
    # words for them would mean little; each links to its own page.
    dimensions = []
    for dimension in context["dimensions"]:
        index = int(dimension["index"])
        code = "{:03d}".format(index)
        if index <= NAMED_DIMENSIONS:
            sides = [dimension[side].get("name") or "/".join(dimension[side]["words"]) for side in ("negative", "positive")]
            dimensions.append([sides[0], sides[1], code, code])
        else:
            # one name, no direction: the fifth entry says so
            name = "Essential Dimension #{}".format(index)
            dimensions.append([name, name, code, code, 1])
    default = []
    for name, story in (DEFAULT_PAIR[:2], DEFAULT_PAIR[2:]):
        matches = [person["slug"] for person in context["people"] if person["name"] == name and person["story"] == story]
        if matches:
            default.append(matches[0])
    if len(default) < 2:
        default = [context["people"][0]["slug"], context["people"][1]["slug"]]
    payload = {
        "scoreScale": SCORE_SCALE,
        "traits": traits,
        "dimensions": dimensions,
        "characters": characters,
        "default": default,
        "counts": {"characters": int(computed["character_count"]), "traits": int(computed["trait_count"]), "stories": int(context["story_count"])},
    }
    payload.update(pair_distributions(data["ratings"]))
    return "(function (root) { root.COMPARE_META = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "; })(typeof window !== \"undefined\" ? window : globalThis);\n"


def character_files(context):
    """(slug, text) for each character: their raw trait scores and their
    essential trait scores (the same vector on the essential dimensions),
    both times 1000. The rotation keeps inner products, so similarity is the
    same in both spaces; only the list of contributions differs."""
    ratings = context["data"]["ratings"]
    essential = context["computed"]["basis"].T @ ratings
    scaled = np.round(ratings * SCORE_SCALE).astype(int)
    scaled_essential = np.round(essential * SCORE_SCALE).astype(int)
    for index, person in enumerate(context["people"]):
        values = ",".join(str(int(value)) for value in scaled[:, index])
        essential_values = ",".join(str(int(value)) for value in scaled_essential[:, index])
        yield person["slug"], "compareLoaded(" + json.dumps(person["slug"]) + ",[" + values + "],[" + essential_values + "]);\n"


def write_data(context, out, build_site, write_text):
    write_text(os.path.join(out, "assets", "compare-meta.js"), meta_file(context, build_site))
    count = 0
    for slug, text in character_files(context):
        write_text(os.path.join(out, "archetypome", "compare", "data", slug + ".js"), text)
        count += 1
    return count


def compare_page(context):
    """The Compare page: two character pickers, the map, and the list. The
    page is drawn in the browser by comparison.js and compare.js."""
    linker = context["linker"]
    computed = context["computed"]
    lines = [
        '<section class="story-head"><div class="eyebrow"><span class="kindlabel">Compare</span>'
        '<a class="eyebrow-action" href="{}">Individual Characters</a></div>'
        '<h1 class="story-title">Compare two characters</h1></section>'.format(linker.page("characters"))
    ]
    lines.append(
        '<section class="panel compare-controls">'
        '<div class="compare-picker" data-side="a"><label for="compare-search-a">Choose a character:</label>'
        '<div class="explore-search"><input type="search" id="compare-search-a" placeholder="Find a character" autocomplete="off">'
        '<ul class="explore-results" id="compare-results-a" role="listbox" hidden></ul></div></div>'
        '<div class="compare-buttons">'
        '<div class="viewtoggle" id="compare-space" role="group" aria-label="Space">'
        '<button type="button" data-space="traits" aria-pressed="true">Traits</button>'
        '<button type="button" data-space="archetypes" aria-pressed="false">Archetype space</button>'
        '</div>'
        '<button type="button" class="smallbutton" id="compare-swap" title="Swap the two characters">⇄ Swap</button>'
        '<button type="button" class="smallbutton" id="compare-random" title="Two characters at random">Random pair</button>'
        '</div>'
        '<div class="compare-picker" data-side="b"><label for="compare-search-b">Choose a character:</label>'
        '<div class="explore-search"><input type="search" id="compare-search-b" placeholder="Find a character" autocomplete="off">'
        '<ul class="explore-results" id="compare-results-b" role="listbox" hidden></ul></div></div>'
        "</section>"
    )
    lines.append('<section class="compare-head" id="compare-head" aria-live="polite"></section>')
    lines.append(
        '<div class="compare-layout">'
        '<section class="panel compare-map"><div id="compare-map"></div></section>'
        '<section class="panel compare-list"><div id="compare-list"></div></section>'
        "</div>"
    )
    lines.append(
        '<p class="sub compare-note">Each dot on the map is a trait pair, placed by the two characters’ scores on it (from −0.5 to 0.5), with every pair shown both ways round. '
        "Blue dots are pairs the two characters share; vermilion dots are pairs they split on. "
        "Pairs near the top describe both characters; pairs to the left and right describe one and not the other. "
        "Similarity is the inner product of the two characters’ scores over all {traits} trait pairs, scaled so that the most similar two of the {characters:,} characters score 100. "
        "Alignment is the cosine of the angle between them. "
        "In archetype space, the same two characters are written on the essential dimensions instead of the trait pairs: the six archetype dimensions first, then the rest. "
        "Similarity and alignment do not change; the map and the list do. "
        "Dimensions 1 to 6 are named by their archetypes and 7 to 11 by their complex semantic differentials; the rest are given by number alone, and each links to its own page. "
        'Shared and opposing are shown in blue and vermilion, a pair chosen by Masataka Okabe and Kei Ito to stay distinct for people with <a href="https://en.wikipedia.org/wiki/Color_blindness">colour blindness</a> '
        '(<a href="https://jfly.uni-koeln.de/color/">Okabe and Ito, Color Universal Design</a>); place on the map and side of the list tell them apart as well.</p>'.format(traits=computed["trait_count"], characters=computed["character_count"])
    )
    page_data = {
        "prefix": linker.prefix + "archetypome/",
        "dataPrefix": linker.prefix + "archetypome/compare/data/",
        "pageSuffix": "index.html" if context["offline"] else "",
    }
    lines.append("<script>window.COMPARE_PAGE = " + json.dumps(page_data, separators=(",", ":")) + ";</script>")
    return {
        "title": "Compare two characters",
        "description": "Any two characters of the archetypome side by side: a map of their trait scores and the trait pairs that most join and most separate them.",
        "content": "\n".join(lines),
        "footer_links": [],
        "styles": ["compare.css"],
        "scripts": ["compare-meta.js", "comparison.js", "compare.js"],
        "page_class": "storiespage comparepage",
    }
