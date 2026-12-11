"""Build "Archetypometrics of People": real people's self-ratings in archetype space.

One page of the Archetypome, at archetypome/people/. It shows where groups of
quiz respondents sit on the six archetype dimensions, drawn over the 2,000
fictional characters, which stay fixed as the background everything else is
located against.

build/build_site.py calls this when it is given --people-data, a folder
holding one release of the archetypes-of-people dataset (not committed; made
by the paper's make_site_dataset001.zsh and published on Zenodo):

    python3 build/build_site.py --data data/2000 --derived derived/2000 \
        --people-data data/archetypes-of-people --out site

The release holds one record per respondent. The page never shows a single
respondent: the reader chooses a group, and a group smaller than the release's
minimum group size is not drawn (enforced in templates/assets/people.js).

What the build does:
- reads manifest.json and the per-respondent binary files of the release;
- checks the release's characters against the site's own characters, so the
  two share dimensions, signs, and order;
- converts people's coordinates to the site's units (component = 100 x raw
  coordinate / size of the largest character) and packs them, with their
  standard errors, group codes, and weights, into assets/people-data.js.
  A script file, not the binary files, so that the page also works opened
  from a folder (--offline), where a page cannot fetch files.
"""
import base64
import json
import os

import numpy as np

PEOPLE_BUILD_VERSION = "002"

# Coordinates are stored as 16-bit integers, in hundredths of a site unit.
COORDINATE_STEPS = 100
# Standard errors are stored as bytes, in tenths of a site unit.
ERROR_STEPS = 10
# Weights are stored as 16-bit integers, in thousandths; the largest value
# marks a respondent who is outside the weighting.
WEIGHT_STEPS = 1000
WEIGHT_ABSENT = 65535

# The weightings offered on the page: name in the release, then how the page
# describes it. Each is defined for one population only.
WEIGHTINGS = [
    {
        "key": "demographics",
        "column": "all_demographics",
        "label": "US adults, by gender and age",
        "population": "People connecting from the United States, aged 20 to 80, weighted to match US adults by gender and by age (20 to 27 against 28 to 80).",
    },
    {
        "key": "mbti2018",
        "column": "typed_mbti2018",
        "label": "US adults, by gender, age, and Myers-Briggs letters (2018)",
        "population": "People connecting from the United States, aged 20 to 80, who gave a Myers-Briggs type, weighted to match US adults by gender, age, and the four Myers-Briggs letters (the test publisher's 2018 US sample).",
    },
    {
        "key": "mbti1998",
        "column": "typed_mbti1998",
        "label": "US adults, by gender, age, and Myers-Briggs letters (1998)",
        "population": "People connecting from the United States, aged 20 to 80, who gave a Myers-Briggs type, weighted to match US adults by gender, age, and the four Myers-Briggs letters (the test publisher's 1998 US sample).",
    },
]

# The sixteen Myers-Briggs types in the order of the usual type table.
MBTI_TYPES = [
    "ISTJ", "ISFJ", "INFJ", "INTJ",
    "ISTP", "ISFP", "INFP", "INTP",
    "ESTP", "ESFP", "ENFP", "ENTP",
    "ESTJ", "ESFJ", "ENFJ", "ENTJ",
]

DATASET_ADDRESS = "https://doi.org/{}"
SOURCE_ADDRESS = "https://openpsychometrics.org/tests/characters/"
LICENCE_ADDRESS = "https://creativecommons.org/licenses/by-nc-sa/4.0/"


def read_array(folder, manifest, name):
    entry = manifest["files"][name]
    values = np.fromfile(os.path.join(folder, name), dtype=np.dtype(entry["dtype"]))
    return values.reshape(entry["shape"])


def load_release(folder):
    """One release of the dataset, as arrays in the release's own units."""
    with open(os.path.join(folder, "manifest.json"), encoding="utf-8") as handle:
        manifest = json.load(handle)
    release = {
        "folder": folder,
        "manifest": manifest,
        "coordinates": read_array(folder, manifest, "coordinates.f32").astype(float),
        "errors": read_array(folder, manifest, "standard_errors.f32").astype(float),
        "codes": read_array(folder, manifest, "codes.u8"),
        "characters": read_array(folder, manifest, "characters.f32").astype(float),
        "weights": None,
        "weight_names": [],
    }
    if "weights.f32" in manifest["files"]:
        release["weights"] = read_array(folder, manifest, "weights.f32").astype(float)
        release["weight_names"] = list(manifest["files"]["weights.f32"]["columns"])
    count = manifest["n_respondents"]
    for name in ("coordinates", "errors", "codes"):
        if release[name].shape[0] != count:
            raise ValueError("{}: {} rows in {}, but the manifest says {} respondents".format(folder, release[name].shape[0], name, count))
    return release


def site_units(release, context):
    """The factor from the release's raw units to the site's, and the sign of each dimension.

    A character's component on the site is 100 x cosine x relative size,
    which is 100 x raw coordinate / size of the largest character. The
    release carries the same characters in raw units, so the two are compared
    here: they must agree, dimension by dimension, up to a sign. A dimension
    whose sign differs is flipped for people too. Anything else stops the
    build, since people would then be drawn in the wrong place.
    """
    ratings = context["data"]["ratings"]
    factor = 100.0 / np.linalg.norm(ratings, axis=0).max()
    site = context["computed"]["character_components"][:, :6]
    raw = release["characters"] * factor
    if raw.shape != site.shape:
        raise ValueError("The people release has {} characters by {} dimensions; the site has {} by {}".format(raw.shape[0], raw.shape[1], site.shape[0], site.shape[1]))
    signs = np.ones(6)
    for dimension in range(6):
        same = np.abs(raw[:, dimension] - site[:, dimension]).max()
        flipped = np.abs(raw[:, dimension] + site[:, dimension]).max()
        if same < 0.05:
            signs[dimension] = 1.0
        elif flipped < 0.05:
            signs[dimension] = -1.0
        else:
            raise ValueError("Dimension {} of the people release does not match the site's characters (largest difference {:.2f} site units): different character data, order, or scaling".format(dimension + 1, min(same, flipped)))
    return factor, signs


def packed(values, dtype):
    return base64.b64encode(np.ascontiguousarray(values.astype(dtype)).tobytes()).decode("ascii")


def data_file(release, context):
    """assets/people-data.js: everything the page computes from."""
    manifest = release["manifest"]
    factor, signs = site_units(release, context)
    coordinates = release["coordinates"] * factor * signs
    errors = release["errors"] * factor
    limit = 32767 / COORDINATE_STEPS
    weights = {}
    for weighting in WEIGHTINGS:
        if weighting["column"] not in release["weight_names"]:
            continue
        column = release["weights"][:, release["weight_names"].index(weighting["column"])]
        stored = np.where(np.isnan(column), WEIGHT_ABSENT, np.clip(np.round(np.nan_to_num(column) * WEIGHT_STEPS), 0, WEIGHT_ABSENT - 1))
        weights[weighting["key"]] = {
            "label": weighting["label"],
            "population": weighting["population"],
            "values": packed(stored, "<u2"),
        }
    meta = manifest["meta"]
    payload = {
        "build": PEOPLE_BUILD_VERSION,
        "title": meta.get("title", ""),
        "datasetVersion": meta.get("dataset_version", ""),
        "doi": meta.get("doi", ""),
        "conceptDoi": meta.get("concept_doi", ""),
        "count": int(manifest["n_respondents"]),
        "minimumGroupSize": int(meta.get("minimum_group_size", 100)),
        "coordinateSteps": COORDINATE_STEPS,
        "errorSteps": ERROR_STEPS,
        "weightSteps": WEIGHT_STEPS,
        "weightAbsent": WEIGHT_ABSENT,
        "coordinates": packed(np.clip(np.round(coordinates * COORDINATE_STEPS), -32767, 32767), "<i2"),
        "outOfRange": int((np.abs(coordinates) > limit).sum()),
        "errors": packed(np.clip(np.round(errors * ERROR_STEPS), 0, 255), "u1"),
        "codes": packed(release["codes"], "u1"),
        "codeColumns": list(manifest["files"]["codes.u8"]["columns"]),
        "codeTables": manifest["code_tables"],
        "weightings": weights,
        "poles": [[dimension["negative"]["name"], dimension["positive"]["name"]] for dimension in context["dimensions"][:6]],
        "characters": [[person["name"], person["story"], person["slug"]] for person in context["people"]],
    }
    return "window.PEOPLE_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"


def escape(text):
    import html
    return html.escape(str(text), quote=True)


def card(release, context):
    """The card on the Archetypome's main page."""
    count = release["manifest"]["n_respondents"]
    return ("people", "Archetypometrics of People", "{:,} real people's ratings of themselves, set against the {:,} characters.".format(count, context["computed"]["character_count"]))


def choice_group(name, label, options, advanced=False):
    """A row of buttons, one pressed at a time."""
    lines = ['<div class="choice{}" data-choice="{}" role="group" aria-label="{}">'.format(" adv" if advanced else "", name, escape(label))]
    lines.append('<span class="choice-label">{}</span>'.format(escape(label)))
    lines.append('<span class="choice-buttons">')
    for value, text in options:
        lines.append('<button type="button" data-value="{}" aria-pressed="false">{}</button>'.format(escape(value), escape(text)))
    lines.append("</span></div>")
    return "\n".join(lines)


def people_page(release, context):
    linker = context["linker"]
    manifest = release["manifest"]
    meta = manifest["meta"]
    count = manifest["n_respondents"]
    character_count = context["computed"]["character_count"]
    minimum = int(meta.get("minimum_group_size", 100))
    doi = meta.get("doi", "")

    lines = ['<div class="column-main">', '<section class="identity">']
    lines.append('<div class="eyebrow"><span class="kindlabel">People</span><span class="eyebrow-note">Not fiction: real people describing themselves</span></div>')
    lines.append('<h1 class="name people-title">Archetypometrics of People</h1>')
    lines.append('<p class="people-lede">{:,} people rated themselves on the same trait pairs that volunteers used for fictional characters. Each person is placed in the six-dimensional space of archetypes, and each group of people is drawn over the {:,} characters, which stay fixed.</p>'.format(count, character_count))
    lines.append("</section>")

    # The group builder.
    lines.append('<section class="panel people-builder" id="people-builder" aria-label="Choose a group of people">')
    lines.append('<div class="panelhead"><h2>Choose a group</h2><button type="button" class="smallbutton" id="people-reset">Everyone</button></div>')
    lines.append('<div class="choices">')
    lines.append('<div class="choice" data-choice="where"><label class="choice-label" for="people-where">Where</label><span class="choice-buttons"><select id="people-where"></select></span></div>')
    lines.append(choice_group("gender", "Gender", [("all", "All"), ("female", "Women"), ("male", "Men"), ("other", "Other")]))
    lines.append(choice_group("age", "Age", [("all", "All"), ("1", "13 to 19"), ("2", "20 to 27"), ("3", "28 to 80")]))
    lines.append(choice_group("typed", "Myers-Briggs", [("all", "Anyone"), ("typed", "Gave a type"), ("no", "Said no"), ("unasked", "Not asked")]))
    lines.append('<div class="choice letters" data-choice="letters" role="group" aria-label="Myers-Briggs letters"><span class="choice-label">Letters</span><span class="choice-buttons">')
    for pair in ("EI", "SN", "TF", "JP"):
        lines.append('<span class="letter-pair" data-pair="{0}"><button type="button" data-value="{1}" aria-pressed="false">{1}</button><button type="button" data-value="{2}" aria-pressed="false">{2}</button></span>'.format(pair, pair[0], pair[1]))
    lines.append("</span></div>")
    # The sixteen types, in the usual table order. A type is the same choice
    # as its four letters, so the two rows always agree (people.js).
    lines.append('<div class="choice types" data-choice="types" role="group" aria-label="Myers-Briggs types"><span class="choice-label">Types</span><span class="choice-buttons type-grid">')
    for code in MBTI_TYPES:
        lines.append('<button type="button" data-value="{0}" aria-pressed="false">{0}</button>'.format(code))
    lines.append("</span></div>")
    lines.append('<div class="choice adv" data-choice="weights"><label class="choice-label" for="people-weights">Weighting</label><span class="choice-buttons"><select id="people-weights"></select></span></div>')
    lines.append("</div>")
    lines.append('<p class="people-count" id="people-count" aria-live="polite"></p>')
    lines.append('<p class="sub adv" id="people-weights-note"></p>')
    lines.append("</section>")

    # The six dimensions.
    lines.append('<section class="panel profile people-panel" aria-label="The group on the six archetype dimensions">')
    lines.append('<div class="people-legend"><span><i class="swatch-characters"></i>{:,} fictional characters</span><span><i class="swatch-people"></i><b id="people-legend-count"></b></span></div>'.format(character_count))
    lines.append('<div class="axis" aria-hidden="true">')
    marks = [("end-left", "", "100"), ("quarter", "left:12.5%", "75"), ("", "left:25%", "50"), ("quarter", "left:37.5%", "25"), ("", "left:50%", "0"), ("quarter", "left:62.5%", "25"), ("", "left:75%", "50"), ("quarter", "left:87.5%", "75"), ("end-right", "", "100")]
    for css_class, style, text in marks:
        style_text = ' style="{}"'.format(style) if style else ""
        class_text = ' class="{}"'.format(css_class) if css_class else ""
        lines.append("<span{}{}>{}</span>".format(class_text, style_text, text))
    lines.append("</div>")
    lines.append('<p class="limits-note">The same scale as every character page. Curves show how many sit at each value.</p>')
    lines.append('<p class="people-toofew" id="people-toofew" hidden></p>')
    lines.append('<div class="pairs" id="people-pairs">')
    groups = {1: ("Primary archetypes", "Dimensions 1 to 3"), 4: ("Secondary archetypes", "Dimensions 4 to 6")}
    for dimension in context["dimensions"][:6]:
        index = dimension["index"]
        if index in groups:
            lines.append('<div class="dimension-group"><h3>{}</h3><span class="group-span">{}</span></div>'.format(*groups[index]))
        negative = dimension["negative"]
        positive = dimension["positive"]
        lines.append('<div class="pair people-pair" data-dimension="{}" data-side="left" data-left="{}" data-right="{}">'.format(index, escape(negative["name"]), escape(positive["name"])))
        lines.append('<div class="poles"><a class="pole left" href="{}">{}</a><a class="pole right" href="{}">{}</a></div>'.format(
            escape(linker.page("archetypes", negative["name"].replace(" ", "-"))), escape(negative["name"]),
            escape(linker.page("archetypes", positive["name"].replace(" ", "-"))), escape(positive["name"])))
        lines.append('<div class="people-plot"><svg viewBox="0 0 1000 150" preserveAspectRatio="none" role="img" aria-label="{} to {}: people over characters"></svg></div>'.format(escape(negative["name"]), escape(positive["name"])))
        lines.append('<p class="people-reading"></p>')
        lines.append('<p class="measures adv people-measures"></p>')
        lines.append("</div>")
    lines.append("</div>")
    lines.append("</section>")
    lines.append("</div>")

    # The side column.
    lines.append('<div class="column-side">')
    lines.append('<section class="panel listpanel" id="people-nearest"><h2>Characters nearest this group</h2><p class="sub">Nearest to the group\'s average position on the six dimensions. An average of many people, not any one person.</p><ol class="rows" id="people-nearest-rows"></ol></section>')
    lines.append('<section class="panel people-table adv"><h2>The numbers</h2><p class="sub">Shift: the group\'s mean minus the characters\' mean, in units of the characters\' spread. Spread: the group\'s standard deviation over the characters\', after removing the error in placing each person.</p><div class="people-table-scroll"><table><thead><tr><th>Dimension</th><th>Mean</th><th>Shift</th><th>Spread</th></tr></thead><tbody id="people-table-rows"></tbody></table></div><p class="sub" id="people-effective"></p></section>')
    notes = [
        "These are the {:,} people who kept 84 answers in the Open-Source Psychometrics Project's character quiz, nearly all in 2020. They are people who chose to take a long personality quiz, not a sample of any population.".format(count),
        "Each person is placed by least squares from the traits they rated. One person's position is uncertain by about 15 on this scale, so the page shows groups only, and no group of fewer than {:,}.".format(minimum),
        "Country comes from the network connection. Myers-Briggs types are the ones people gave for themselves.",
    ]
    lines.append('<section class="panel people-notes"><h2>Who these people are</h2>')
    for note in notes:
        lines.append('<p class="note">{}</p>'.format(note))
    lines.append('<p class="note adv">The weightings are a check on how much the picture depends on who took the quiz. They are not an estimate for the US population.</p>')
    cite = 'Data: <a href="{}">Open-Source Psychometrics Project</a>, <a href="{}">CC BY-NC-SA 4.0</a>.'.format(SOURCE_ADDRESS, LICENCE_ADDRESS)
    if doi:
        cite += ' This dataset, version {}: <a href="{}">doi:{}</a>, under the same licence.'.format(escape(meta.get("dataset_version", "")), escape(DATASET_ADDRESS.format(doi)), escape(doi))
    lines.append('<p class="note people-cite">{}</p>'.format(cite))
    lines.append('<p class="note adv">Archetypometrics of People, build {}.</p>'.format(PEOPLE_BUILD_VERSION))
    lines.append("</section>")
    lines.append("</div>")

    return {
        "title": "Archetypometrics of People",
        "description": "Where {:,} real people place themselves in the six-dimensional space of archetypes, set against {:,} fictional characters.".format(count, character_count),
        "content": "\n".join(lines),
        "footer_links": [],
        "styles": ["people.css"],
        "scripts": ["ousiogram-data.js", "people-data.js", "people.js"],
    }
