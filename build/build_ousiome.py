"""Build the Ousiome pages: words, directions, dimensions, and the ousiogram.

Usage, for the Ousiome alone (with the Telegnomics main page):
    python3 build/build_ousiome.py --data data/ousiome --out site
    python3 build/build_ousiome.py --data data/ousiome --out site-offline --offline

build/build_site.py calls build() here when given --ousiome-data, so one
command builds the whole site.

Pages are written to <out>/ousiome/<kind>/<slug>/index.html, with shared
files in <out>/assets. The page shell, stylesheet, and script are the
Archetypome's (templates/page.html, site.css, site.js); the Ousiome adds
ousiome.css and ousiome.js. The Ousiome uses the Archetypome's formalism:
the same card layout, profile bars, capsules, ranked lists, and compass.

    ousiome/                              main page
    ousiome/words/                        index of all words (drawn in the browser)
    ousiome/words/<word>/                 one page per word
    ousiome/directions/                   index of the 26 directions
    ousiome/directions/<Direction>/       the eight compass directions, the two
                                          structure poles, and their combinations
    ousiome/dimensions/                   index
    ousiome/dimensions/<name>/            power, danger, structure; goodness, aggression
    ousiome/emergence/                    a scrolling story: from valence, arousal, and dominance
                                          to power, danger, and structure; ?step=4
    ousiome/ousiogram/                    all words in three dimensions; ?plane=1-3, ?turn=x,y,z,w, ?words=a,b
"""
import argparse
import base64
import datetime
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import build_site as archetypome
import ousiome_data
import site_shell

OUSIOME_BUILD_VERSION = "011"
TOP_COUNT = 20
MORE_COUNT = 100
LANDMARK_SECTORS = 16
OUSIOGRAM_MEMBER_COUNT = 10
LABEL_GAP = 9.0
DIMENSION_MEMBER_COUNT = 5
WORD_OUSIOGRAM_NEIGHBOURS = 5
POINT_SCALE = 100
HISTOGRAM_BINS = 40
SAFETY_BINS = 36
SAFETY_TOP_WORDS = 10

escape = archetypome.escape
number = archetypome.number
write_text = archetypome.write_text
read_text = archetypome.read_text
ranked_row = archetypome.ranked_row
list_section = archetypome.list_section
card_layout = archetypome.card_layout
filter_bar = archetypome.filter_bar


# ---------------------------------------------------------------------------
# Links

class Linker:
    """Relative links from an Ousiome page at a given depth below the site root."""

    def __init__(self, depth, offline, archetypome_base):
        self.prefix = "../" * depth
        self.offline = offline
        self.archetypome_base = archetypome_base

    def page(self, kind, slug=None):
        path = self.prefix + "ousiome/" + kind + "/"
        if slug is not None:
            path += slug + "/"
        if self.offline:
            path += "index.html"
        return path

    def home(self):
        path = self.prefix + "ousiome/"
        if self.offline:
            path += "index.html"
        return path

    def root(self):
        if self.offline:
            return self.prefix + "index.html"
        return self.prefix or "./"

    def asset(self, name):
        return self.prefix + "assets/" + name

    def archetype(self, slug):
        """The matching archetype's page in the Archetypome."""
        if self.archetypome_base is None:
            path = self.prefix + "archetypome/archetypes/" + slug + "/"
            if self.offline:
                path += "index.html"
            return path
        return self.archetypome_base + "archetypes/" + slug + "/"


# ---------------------------------------------------------------------------
# Capsules: the Archetypome's pills, for directions

def pills(segments):
    """Segments of one capsule. A compass diagonal is one segment that blends
    its two poles' colours; each segment but the last carries the next colour."""
    pieces = []
    for position, segment in enumerate(segments):
        classes = "part a-" + segment["colours"][0]
        styles = []
        if len(segment["colours"]) == 2:
            classes += " o-blend"
            styles.append("--mate: var(--{})".format(segment["colours"][1]))
        if position + 1 < len(segments):
            styles.append("--next: var(--{})".format(segments[position + 1]["colours"][0]))
        style = ' style="{}"'.format("; ".join(styles)) if styles else ""
        pieces.append('<span class="{}"{}>{}</span>'.format(classes, style, escape(segment["text"])))
    return "".join(pieces)


def capsule(record, linker, css_class="", structure_first=True):
    """A direction's capsule, linked to its page. The usual order is structure,
    then the compass name. For a word, the weaker part comes first, as on the
    Archetypome's cards, so structure_first is False when structure is the stronger part."""
    segments = list(record["segments"])
    if not structure_first and len(segments) == 2:
        segments.reverse()
    classes = "parts" + (" " + css_class if css_class else "")
    return '<a class="{}" href="{}">{}</a>'.format(classes, escape(linker.page("directions", record["slug"])), pills(segments))


def pole_segments(record, colour_of):
    """A direction as its base poles, highest dimension first, as on the Archetypome's cards."""
    return [{"text": pole, "colours": [colour_of[pole]]} for pole in reversed(record["poles"])]


def word_capsule(index, context, linker, css_class=""):
    computed = context["computed"]
    record = computed["table"][int(computed["direction"][index])]
    structure_first = True
    if len(record["segments"]) == 2:
        energies = computed["energies"][index]
        structure_first = bool(energies[2] <= energies[0] + energies[1])
    return capsule(record, linker, css_class, structure_first=structure_first)


def word_row(index, value_percent, value_text, context, linker, position, extra_html=""):
    label = "<b>{}</b>".format(escape(context["data"]["words"][index]))
    return ranked_row(linker.page("words", context["data"]["slugs"][index]), value_percent, label, value_text, extra_html, position)


def word_rows(order, values, context, linker, start=1, scale=1.0):
    rows = []
    for position, index in enumerate(order, start=start):
        rows.append(word_row(int(index), scale * values[index], number(values[index]), context, linker, position))
    return rows


def plain_join(names, lower=True):
    lowered = [name.lower() if lower else name for name in names]
    if len(lowered) == 1:
        return lowered[0]
    if len(lowered) == 2:
        return lowered[0] + " and " + lowered[1]
    return ", ".join(lowered[:-1]) + ", and " + lowered[-1]


# ---------------------------------------------------------------------------
# Profile: the Archetypome's paired bars, for power, danger, and structure

def profile_panel(index, context, linker):
    data = context["data"]
    computed = context["computed"]
    framework = context["framework"]
    components = data["components"][index]
    energies = computed["energies"][index]
    lines = ['<section class="panel profile" aria-label="Power, danger, and structure">']
    lines.append('<div class="axis" aria-hidden="true">')
    marks = [("end-left", "", "100"), ("quarter", "left:12.5%", "75"), ("", "left:25%", "50"), ("quarter", "left:37.5%", "25"), ("", "left:50%", "0"), ("quarter", "left:62.5%", "25"), ("", "left:75%", "50"), ("quarter", "left:87.5%", "75"), ("end-right", "", "100")]
    for css_class, style, text in marks:
        style_text = ' style="{}"'.format(style) if style else ""
        class_text = ' class="{}"'.format(css_class) if css_class else ""
        lines.append("<span{}{}>{}</span>".format(class_text, style_text, text))
    lines.append("</div>")
    lines.append('<p class="limits-note">Grey tracks reach the largest values among the {:,} words.</p>'.format(computed["count"]))
    lines.append('<div class="legend adv"><span><i></i>Component, compared across all words</span><span><i class="faded"></i>Energy, share of this word\'s total</span></div>')
    lines.append('<div class="pairs">')
    lines.append('<div class="dimension-group"><h3>Essential meaning</h3><span class="group-span">Power, danger, and structure</span></div>')
    for position, dimension in enumerate(framework["dimensions"]):
        component = components[position]
        side = "right" if component > 0 else "left"
        negative = dimension["negative"]
        positive = dimension["positive"]
        pole = positive if component > 0 else negative
        on_left = " on" if side == "left" else ""
        on_right = " on" if side == "right" else ""
        address_negative = linker.page("directions", negative["name"])
        address_positive = linker.page("directions", positive["name"])
        lines.append('<div class="pair a-{}" data-side="{}" style="--v:{};--e:{};--lo:{:.1f};--hi:{:.1f}">'.format(pole["colour"], side, number(min(abs(component), 100)), number(energies[position]), computed["limits"][0][position], computed["limits"][1][position]))
        lines.append('<div class="poles"><a class="pole left{}" href="{}">{}</a><a class="pole right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), escape(negative["name"]), on_right, escape(address_positive), escape(positive["name"])))
        lines.append('<div class="track"><span class="bar"></span><span class="value">{}</span></div>'.format(number(abs(component))))
        lines.append('<div class="track energy adv"><span class="bar"></span><span class="value">{}%</span></div>'.format(number(energies[position])))
        lines.append("</div>")
    lines.append('<div class="dimension-group adv"><h3>The diagonals</h3><span class="group-span">Goodness and aggression</span><span class="group-note">The same power-danger plane, read along its diagonals.</span></div>')
    for position, diagonal in enumerate(framework["diagonals"]):
        component = data["diagonals"][index][position]
        side = "right" if component > 0 else "left"
        on_left = " on" if side == "left" else ""
        on_right = " on" if side == "right" else ""
        address_negative = linker.page("directions", diagonal["negative"]["name"])
        address_positive = linker.page("directions", diagonal["positive"]["name"])
        lines.append('<div class="pair minor adv dx" data-side="{}" style="--v:{};--e:0;--lo:{:.1f};--hi:{:.1f}">'.format(side, number(min(abs(component), 100)), computed["diagonal_limits"][0][position], computed["diagonal_limits"][1][position]))
        lines.append('<div class="poles"><a class="pole left{}" href="{}">{}</a><a class="pole right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), escape(diagonal["negative"]["name"]), on_right, escape(address_positive), escape(diagonal["positive"]["name"])))
        lines.append('<div class="track"><span class="bar"></span><span class="value">{}</span></div>'.format(number(abs(component))))
        lines.append("</div>")
    lines.append("</div>")
    lines.append("</section>")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# The ousiogram panel (drawn by ousiome.js)

def ousiogram_panel(css_class, random_label=""):
    random_button = '<button type="button" class="smallbutton" id="oo-random">{}</button>'.format(escape(random_label)) if random_label else ""
    return (
        '<section class="panel ousiome-ousiogram {css_class}">'
        '<div class="og-head"><h2 id="oo-title">Ousiogram: Power vs danger</h2>'
        '<div class="plane-chooser">'
        '<button type="button" class="smallbutton plane-button" id="oo-plane-button" aria-expanded="false" aria-controls="oo-plane-popup">Change plane</button>'
        "{random_button}"
        '<div class="plane-popup" id="oo-plane-popup" hidden><span class="plane-title">Planes: across–up</span><div class="plane-selector three" id="oo-plane-selector" role="group" aria-label="Choose a plane"></div>'
        '<button type="button" class="smallbutton plane-extra" id="oo-plane-diagonals" data-plane="goodness-aggression">Goodness–aggression</button></div>'
        "</div></div>"
        '<div class="ousiogram" id="oo-ousiogram"><div class="og-plot"><canvas id="oo-canvas" aria-hidden="true"></canvas><svg id="oo-svg" role="img" aria-label="Ousiogram"></svg></div></div>'
        '<p class="sub og-caption" id="oo-caption"></p>'
        "</section>"
    ).format(css_class=css_class, random_button=random_button)


def ousiogram_script(members, context, linker, plane="1-2", explorer=False):
    payload = {
        "members": members,
        "plane": plane,
        "explorer": explorer,
        "wordPrefix": linker.prefix + "ousiome/words/",
        "directionPrefix": linker.prefix + "ousiome/directions/",
        "pageSuffix": "index.html" if context["offline"] else "",
    }
    return "<script>window.OUSIOGRAM = " + json.dumps(payload, separators=(",", ":")).replace("</", "<\\/") + ";</script>"


def member(index, context, linker, main=False):
    record = {
        "index": int(index),
        "name": context["data"]["words"][index],
        "href": linker.page("words", context["data"]["slugs"][index]),
    }
    if main:
        record["main"] = True
    return record


def spread(ranked, context, count):
    """Walk down a ranked list of words, keeping only words at least
    LABEL_GAP apart, so labels on the ousiogram do not pile up."""
    components = context["data"]["components"]
    kept = []
    for index in ranked:
        if all(np.linalg.norm(components[index] - components[other]) >= LABEL_GAP for other in kept):
            kept.append(int(index))
        if len(kept) == count:
            break
    return kept


def landmarks(context, first, second, sectors=LANDMARK_SECTORS):
    """The farthest word from the centre in each sector of a plane."""
    components = context["data"]["components"]
    across = components[:, first]
    up = components[:, second]
    radius = np.hypot(across, up)
    angle = np.degrees(np.arctan2(up, across)) % 360
    width = 360.0 / sectors
    sector = np.floor(((angle + width / 2) % 360) / width).astype(int)
    found = []
    for position in range(sectors):
        inside = np.where(sector == position)[0]
        if len(inside):
            found.append(int(inside[np.argmax(radius[inside])]))
    return found


# ---------------------------------------------------------------------------
# Word page

def word_page(index, context):
    data = context["data"]
    computed = context["computed"]
    framework = context["framework"]
    linker = context["linker"]
    word = data["words"][index]
    slug = data["slugs"][index]
    total = computed["count"]
    record = computed["table"][int(computed["direction"][index])]

    previous_index = context["alphabetical_previous"][index]
    next_index = context["alphabetical_next"][index]
    steps = []
    if previous_index is not None:
        steps.append('<a href="{}" title="Previous word, alphabetically">← {}</a>'.format(escape(linker.page("words", data["slugs"][previous_index])), escape(data["words"][previous_index])))
    if next_index is not None:
        steps.append('<a href="{}" title="Next word, alphabetically">{} →</a>'.format(escape(linker.page("words", data["slugs"][next_index])), escape(data["words"][next_index])))
    eyebrow = '<span class="kindlabel">Word</span><span class="eyebrow-note word-steps">{}</span>'.format(" · ".join(steps))
    eyebrow += '<a class="eyebrow-action" href="{}?words={}">Open in the ousiogram</a>'.format(escape(linker.page("ousiogram")), escape(slug))

    archetype = ['<span class="kind">Essential meaning</span>']
    archetype.append('<div class="tier">' + word_capsule(index, context, linker) + "</div>")
    if len(record["poles"]) > 1:
        archetype.append('<div class="near">{}</div>'.format(escape(direction_sentence(record))))

    measures = []
    measures.append("Size <b>{}</b>, rank {} of {:,}{}".format(number(computed["size"][index]), computed["size_rank"][index], total, context["steppers"][index]))
    measures.append("Alignment with {} <b>{}%</b>".format(capsule(record, linker, "inline"), number(100 * computed["direction_cosine"][index], 0)))
    measures.append("Angle in the power-danger plane <b>{}°</b>, anticlockwise from powerful".format(number(computed["plane_angle"][index], 0)))
    advanced = ['<div class="measures">' + "".join("<span>{}</span>".format(item) for item in measures) + "</div>"]
    score_lines = []
    names = [dimension["name"] for dimension in framework["dimensions"]] + [diagonal["name"] for diagonal in framework["diagonals"]]
    for position, name in enumerate(names):
        value = computed["axes"][index, position]
        rank = computed["axis_ranks"][position][index]
        score_lines.append("<span>{} <b>{}</b>, rank {} of {:,}</span>".format(escape(name), signed(value), rank, total))
    advanced.append('<div class="measures">' + "".join(score_lines) + "</div>")
    if data["original"] is not None:
        originals = ["{} <b>{}</b>".format(escape(item["name"]), signed(value, 3)) for item, value in zip(framework["original"], data["original"][index])]
        advanced.append('<div class="measures"><span>Original scores, centred on 0:</span>' + "".join("<span>{}</span>".format(item) for item in originals) + "</div>")

    neighbour_rows = []
    for position, other in enumerate(computed["neighbours"][index], start=1):
        percentile = ousiome_data.percentile_farther(computed["pair_distances"], computed["neighbour_distances"][index][position - 1])
        neighbour_rows.append(word_row(int(other), percentile, number(percentile) + "%", context, linker, position))
    opposite_rows = []
    for position, other in enumerate(computed["opposites"][index], start=1):
        percentile = ousiome_data.percentile_farther(computed["pair_distances"], computed["opposite_distances"][index][position - 1])
        opposite_rows.append(word_row(int(other), percentile, number(percentile) + "%", context, linker, position))

    plot_members = [member(index, context, linker, main=True)]
    for other in computed["neighbours"][index][:WORD_OUSIOGRAM_NEIGHBOURS]:
        plot_members.append(member(int(other), context, linker))
    panel = profile_panel(index, context, linker) + "\n" + ousiogram_panel("word-ousiogram") + "\n" + ousiogram_script(plot_members, context, linker)

    outside = archetypome.outside_links_html([
        ("Wiktionary", "https://en.wiktionary.org/wiki/Special:Search?search=" + archetypome.quote_query(word)),
        ("Wikipedia", "https://en.wikipedia.org/wiki/Special:Search?search=" + archetypome.quote_query(word)),
    ], "Look up")
    card = {
        "eyebrow": eyebrow,
        "title_html": escape(word),
        "archetype_html": "".join(archetype),
        "advanced": "".join(advanced),
        "outside": outside,
        "panel": panel,
        "lists": [
            list_section("Closest in essential meaning", neighbour_rows, note="Words with nearly the same power, danger, and structure. They need not be synonyms.", advanced_note="Synousionyms. Similarity percentile: the share of all word pairs that are farther apart.", css_class="long-list", show_all=len(neighbour_rows)),
            list_section("Opposite in essential meaning", opposite_rows, note="Words nearest this word’s mirror image through the centre.", advanced_note="Antousionyms. Percentile: the share of all word pairs that are farther apart than this word is from the mirror image."),
        ],
    }
    return {
        "title": word,
        "description": "The essential meaning of “{}”: {}. Its power, danger, and structure, and the words closest and opposite in meaning.".format(word, record["label"].lower()),
        "content": card_layout(card),
        "scripts": ["ousiome-points.js"],
    }


def signed(value, digits=1):
    text = "{:.{digits}f}".format(abs(value), digits=digits)
    if float(text) == 0:
        return text
    return ("−" if value < 0 else "+") + text


def direction_sentence(record):
    """A plain reading of a direction: "Aggressive: powerful and dangerous."."""
    if record["plane_name"] and len(record["plane_poles"]) == 2:
        text = "{}: {}".format(record["plane_name"], plain_join(record["plane_poles"]))
        if record["structure_pole"]:
            text += ", and {}".format(record["structure_pole"].lower())
        return text + "."
    return plain_join(record["poles"]).capitalize() + "."


# ---------------------------------------------------------------------------
# Direction page

def direction_kind(record):
    if record["named"]:
        return "Compass direction"
    if not record["plane_name"]:
        return "Structure pole"
    return "Direction"


def compass_order(context):
    """Codes of the eight compass directions, anticlockwise from good (the south-east)."""
    table = context["computed"]["table"]
    plane = [record for record in table.values() if record["named"]]
    return [record["code"] for record in sorted(plane, key=lambda record: (record["angle"] - 315.0) % 360)]


def direction_neighbours(record, context):
    """Previous and next direction: round the compass at the same structure level,
    or the other pole for structure alone."""
    table = context["computed"]["table"]
    signs = record["signs"]
    if not record["plane_name"]:
        other = table[ousiome_data.code_of_signs((0, 0, -signs[2]))]
        return other, other
    ring = compass_order(context)
    plane_code = ousiome_data.code_of_signs((signs[0], signs[1], 0))
    position = ring.index(plane_code)
    found = []
    for step in (-1, 1):
        plane_signs = table[ring[(position + step) % len(ring)]]["signs"]
        found.append(table[ousiome_data.code_of_signs((plane_signs[0], plane_signs[1], signs[2]))])
    return found[0], found[1]


def direction_page(code, context):
    data = context["data"]
    computed = context["computed"]
    framework = context["framework"]
    linker = context["linker"]
    table = computed["table"]
    record = table[code]
    total = computed["count"]
    members = np.where(computed["direction"] == code)[0]
    position_in_codes = computed["codes"].index(code)
    alignment = computed["cosines"][:, position_in_codes]
    component = alignment * computed["size"]

    previous_record, next_record = direction_neighbours(record, context)
    eyebrow = '<span class="kindlabel">{}</span>'.format(direction_kind(record))
    if len(record["plane_poles"]) == 2 and not record["structure_pole"]:
        eyebrow += '<span class="eyebrow-note">{}</span>'.format(escape(plain_join(record["plane_poles"])))
    if previous_record is next_record:
        eyebrow += '<span class="eyebrow-note word-steps"><a href="{}">{} ⇔</a></span>'.format(escape(linker.page("directions", previous_record["slug"])), escape(previous_record["label"]))
    else:
        eyebrow += '<span class="eyebrow-note word-steps"><a href="{}" title="Previous round the compass">← {}</a> · <a href="{}" title="Next round the compass">{} →</a></span>'.format(escape(linker.page("directions", previous_record["slug"])), escape(previous_record["label"]), escape(linker.page("directions", next_record["slug"])), escape(next_record["label"]))
    eyebrow += '<a class="eyebrow-action" href="{}">All directions</a>'.format(escape(linker.page("directions")))

    archetype = ['<span class="kind">Made of</span>']
    archetype.append('<div class="tier"><span class="parts">' + pills(pole_segments(record, context["colour_of"])) + "</span></div>")
    match = framework["archetypes"].get(record["label"])
    if match:
        archetype.append('<div class="near">Matches the <a class="textlink" href="{}">{}</a> in the Archetypome.</div>'.format(escape(linker.archetype(match["slug"])), escape(match["name"])))
    opposite = table[ousiome_data.code_of_signs(tuple(-sign for sign in record["signs"]))]
    facts = [
        "<b>{:,}</b> words point this way".format(len(members)),
        "{}% of {:,}".format(number(100.0 * len(members) / total), total),
        "Opposite {}".format(capsule(opposite, linker, "inline")),
    ]
    measures = []
    measures.append("Each word takes the nearest of the 26 directions (largest cosine)")
    if len(members):
        measures.append("Mean size of its words <b>{}</b>".format(number(float(computed["size"][members].mean()))))
        share = 100.0 * float((computed["size"][members] ** 2).sum()) / float((computed["size"] ** 2).sum())
        measures.append("Share of all energy <b>{}%</b>".format(number(share)))
    advanced = '<div class="measures">' + "".join("<span>{}</span>".format(item) for item in measures) + "</div>"

    lists = []
    by_component = members[np.argsort(-component[members], kind="stable")]
    by_alignment = members[np.argsort(-alignment[members], kind="stable")]
    top = max(1e-9, float(component[by_component[0]])) if len(members) else 1.0
    rows = {
        "component": [word_row(int(index), 100 * component[index] / top, number(component[index]), context, linker, position) for position, index in enumerate(by_component[:TOP_COUNT], start=1)],
        "alignment": [word_row(int(index), 100 * alignment[index], number(100 * alignment[index]), context, linker, position) for position, index in enumerate(by_alignment[:TOP_COUNT], start=1)],
    }
    more = None
    more_label = ""
    if len(by_component) > TOP_COUNT:
        shown = min(len(by_component), MORE_COUNT)
        more = [word_row(int(index), 100 * component[index] / top, number(component[index]), context, linker, position) for position, index in enumerate(by_component[TOP_COUNT:shown], start=TOP_COUNT + 1)]
        more_label = "Words {} to {} by component size".format(TOP_COUNT + 1, shown)
    lists.append(list_section(
        "Words pointing this way",
        rows,
        note='<span class="by-component">Component size: how far each word goes in this direction.</span><span class="by-alignment">Alignment: how closely each word points in this direction, whatever its size.</span>',
        more_rows=more,
        more_label=more_label,
    ))
    adjacent_rows = []
    adjacent = []
    for position in range(ousiome_data.DIMENSION_COUNT):
        for step in (-1, 1):
            signs = list(record["signs"])
            signs[position] += step
            if abs(signs[position]) > 1 or not any(signs):
                continue
            adjacent.append(table[ousiome_data.code_of_signs(tuple(signs))])
    largest = max(1, max(int(np.sum(computed["direction"] == item["code"])) for item in adjacent))
    for item in adjacent:
        count = int(np.sum(computed["direction"] == item["code"]))
        label = '<span class="parts inline">' + pills(item["segments"]) + "</span>"
        adjacent_rows.append(ranked_row(linker.page("directions", item["slug"]), 100.0 * count / largest, label, "{:,}".format(count)))
    lists.append(list_section("Neighbouring directions", adjacent_rows, note="One step away on the cube, with the number of words pointing each way."))

    plane = "1-2"
    if not record["plane_name"]:
        plane = "1-3"
    elif record["structure_pole"] and len(record["plane_poles"]) == 1:
        plane = "1-3" if record["signs"][0] != 0 else "2-3"
    plot_members = [member(index, context, linker) for index in spread(by_component, context, OUSIOGRAM_MEMBER_COUNT)]
    panel = ousiogram_panel("direction-ousiogram") + "\n" + ousiogram_script(plot_members, context, linker, plane=plane)

    card = {
        "eyebrow": eyebrow,
        "title_html": escape(record["label"]),
        "archetype_html": "".join(archetype),
        "facts": facts,
        "advanced": advanced,
        "panel": panel,
        "lists": lists,
    }
    return {
        "title": record["label"],
        "description": "The direction {} in the space of essential meaning: {} The words that point this way.".format(record["label"], direction_sentence(record)),
        "content": card_layout(card),
        "scripts": ["ousiome-points.js"],
    }


# ---------------------------------------------------------------------------
# Dimension page

def axis_records(context):
    """The five axes: power, danger, and structure, then goodness and aggression."""
    framework = context["framework"]
    records = []
    for position, dimension in enumerate(framework["dimensions"]):
        records.append({
            "position": position,
            "slug": dimension["slug"],
            "name": dimension["name"],
            "negative": dimension["negative"]["name"],
            "positive": dimension["positive"]["name"],
            "primary": True,
            "number": position + 1,
        })
    for position, diagonal in enumerate(framework["diagonals"]):
        records.append({
            "position": len(framework["dimensions"]) + position,
            "slug": diagonal["slug"],
            "name": diagonal["name"],
            "negative": diagonal["negative"]["name"],
            "positive": diagonal["positive"]["name"],
            "primary": False,
            "number": None,
        })
    return records


def distribution_panel(axis, context):
    """How the words are spread along one axis: a histogram with the median marked."""
    computed = context["computed"]
    table = computed["table"]
    values = computed["axes"][:, axis["position"]]
    stats = computed["axis_stats"][axis["position"]]
    reach = context["reach"]
    counts, edges = np.histogram(values, bins=HISTOGRAM_BINS, range=(-reach, reach))
    width = 400
    height = 240
    left = 12
    right = 12
    top = 34
    bottom = 46
    tallest = max(1, int(counts.max()))
    span = width - left - right
    drop = height - top - bottom

    def x_of(value):
        return left + (value + reach) / (2.0 * reach) * span

    negative_record = table[context["pole_code"][axis["negative"]]]
    positive_record = table[context["pole_code"][axis["positive"]]]
    parts = ['<svg class="strength-chart distribution-chart" viewBox="0 0 {} {}" role="img" aria-label="Number of words along {}, from {} to {}">'.format(width, height, escape(axis["name"].lower()), escape(axis["negative"].lower()), escape(axis["positive"].lower()))]
    for position, count in enumerate(counts):
        if count == 0:
            continue
        x_left = x_of(edges[position])
        x_right = x_of(edges[position + 1])
        bar_height = count / tallest * drop
        record = negative_record if edges[position] < 0 else positive_record
        colours = record["segments"][0]["colours"]
        fill = "var(--{})".format(colours[0]) if len(colours) == 1 else "color-mix(in srgb, var(--{}) 50%, var(--{}))".format(colours[0], colours[1])
        parts.append('<rect x="{:.1f}" y="{:.1f}" width="{:.1f}" height="{:.1f}" style="fill: {}"/>'.format(x_left + 0.5, top + drop - bar_height, max(0.5, x_right - x_left - 1), bar_height, fill))
    parts.append('<line class="grid" x1="{:.1f}" x2="{:.1f}" y1="{:.1f}" y2="{:.1f}"/>'.format(left, width - right, top + drop, top + drop))
    for tick in range(-int(reach), int(reach) + 1, 20):
        parts.append('<text class="tick" x="{:.1f}" y="{:.1f}" text-anchor="middle">{}</text>'.format(x_of(tick), top + drop + 16, abs(tick)))
    parts.append('<line class="grid" x1="{0:.1f}" x2="{0:.1f}" y1="{1:.1f}" y2="{2:.1f}"/>'.format(x_of(0), top, top + drop))
    median_x = x_of(stats["median"])
    parts.append('<line class="marker" x1="{0:.1f}" x2="{0:.1f}" y1="{1:.1f}" y2="{2:.1f}"/>'.format(median_x, top - 8, top + drop))
    anchor = "end" if stats["median"] < 0 else "start"
    offset = -6 if anchor == "end" else 6
    parts.append('<text class="herelabel" x="{:.1f}" y="{:.1f}" text-anchor="{}">median {}</text>'.format(median_x + offset, top - 12, anchor, signed(stats["median"])))
    parts.append('<text class="axislabel" x="{:.1f}" y="{:.1f}" text-anchor="start">← {}</text>'.format(left, height - 4, escape(axis["negative"])))
    parts.append('<text class="axislabel" x="{:.1f}" y="{:.1f}" text-anchor="end">{} →</text>'.format(width - right, height - 4, escape(axis["positive"])))
    parts.append("</svg>")
    share = 100.0 * stats["share_positive"]
    note = "How the {:,} words are spread from {} to {}. {}% sit on the {} side.".format(computed["count"], axis["negative"].lower(), axis["positive"].lower(), number(max(share, 100.0 - share), 0), (axis["positive"] if share >= 50 else axis["negative"]).lower())
    return '<section class="panel profile strength"><p class="note">{}</p>{}</section>'.format(escape(note), "".join(parts))


def dimension_page(axis, context):
    computed = context["computed"]
    framework = context["framework"]
    linker = context["linker"]
    table = computed["table"]
    axes = context["axes"]
    values = computed["axes"][:, axis["position"]]
    stats = computed["axis_stats"][axis["position"]]
    negative_record = table[context["pole_code"][axis["negative"]]]
    positive_record = table[context["pole_code"][axis["positive"]]]

    place = axes.index(axis)
    steps = []
    if place > 0:
        steps.append('<a href="{}">← {}</a>'.format(escape(linker.page("dimensions", axes[place - 1]["slug"])), escape(axes[place - 1]["name"])))
    if place < len(axes) - 1:
        steps.append('<a href="{}">{} →</a>'.format(escape(linker.page("dimensions", axes[place + 1]["slug"])), escape(axes[place + 1]["name"])))
    if axis["primary"]:
        eyebrow = '<span class="kindlabel">Dimension</span><span class="eyebrow-note">{} of {} · {}</span>'.format(axis["number"], len(framework["dimensions"]), escape(axis["name"]))
    else:
        eyebrow = '<span class="kindlabel">Diagonal</span><span class="eyebrow-note">{} · a diagonal of the power-danger plane</span>'.format(escape(axis["name"]))
    eyebrow += '<span class="eyebrow-note word-steps">{}</span>'.format(" · ".join(steps))
    eyebrow += '<a class="eyebrow-action" href="{}">All dimensions</a>'.format(escape(linker.page("dimensions")))

    title_html = '{}<span class="vs">⇔</span>{}'.format(escape(axis["negative"]), escape(axis["positive"]))
    archetype = ['<span class="kind">Ends</span>']
    for record in (negative_record, positive_record):
        archetype.append('<div class="tier">{}</div>'.format(capsule(record, linker)))
    facts = ["Share of variance <b>{}%</b>".format(number(100 * stats["variance"]))]
    if axis["primary"]:
        together = 100 * sum(computed["axis_stats"][position]["variance"] for position in range(axis["number"]))
        if axis["number"] > 1:
            facts.append("Dimensions 1 to {} together <b>{}%</b>".format(axis["number"], number(together)))
    measures = ["Median <b>{}</b>".format(signed(stats["median"])), "Largest {} <b>{}</b>, largest {} <b>{}</b>".format(escape(axis["negative"].lower()), number(abs(stats["minimum"])), escape(axis["positive"].lower()), number(stats["maximum"]))]
    if "loadings" in stats:
        terms = ["{} {}".format(signed(value, 2), item["name"].lower()) for item, value in zip(framework["original"], stats["loadings"])]
        measures.append("From the original scores: {}".format(escape(" ".join(terms))))
    if axis["slug"] in ("power", "danger"):
        measures.append("Correlation of power and danger <b>{}</b>".format(signed(computed["correlation_power_danger"], 2)))
    if axis["slug"] in ("goodness", "aggression", "structure"):
        measures.append("A dimension of the singular value decomposition of the original scores")
    else:
        measures.append("The goodness-aggression plane turned by 45°")
    advanced = '<div class="measures">' + "".join("<span>{}</span>".format(item) for item in measures) + "</div>"

    lists = []
    plot_members = []
    for pole, sign in ((axis["negative"], -1.0), (axis["positive"], 1.0)):
        toward = sign * values
        cosine = 100.0 * toward / np.maximum(computed["size"], 1e-12)
        by_component = np.argsort(-toward, kind="stable")[:TOP_COUNT]
        plot_members += [member(index, context, linker) for index in spread(by_component, context, DIMENSION_MEMBER_COUNT)]
        by_alignment = np.argsort(-cosine, kind="stable")[:TOP_COUNT]
        top = max(1e-9, float(toward[by_component[0]]))
        rows = {
            "component": [word_row(int(index), 100 * toward[index] / top, number(toward[index]), context, linker, position) for position, index in enumerate(by_component, start=1)],
            "alignment": [word_row(int(index), cosine[index], number(cosine[index]), context, linker, position) for position, index in enumerate(by_alignment, start=1)],
        }
        lists.append(list_section("Words toward {}".format(escape(pole)), rows))

    plane = "1-2"
    if axis["slug"] == "structure":
        plane = "1-3"
    elif not axis["primary"]:
        plane = "goodness-aggression"
    card = {
        "eyebrow": eyebrow,
        "title_html": title_html,
        "title_class": " title-poles",
        "archetype_html": "".join(archetype),
        "facts": facts,
        "advanced": advanced,
        "panel": distribution_panel(axis, context) + "\n" + ousiogram_panel("dimension-ousiogram") + "\n" + ousiogram_script(plot_members, context, linker, plane=plane),
        "lists": lists,
    }
    title = "{}: {} ⇔ {}".format(axis["name"], axis["negative"], axis["positive"])
    return {
        "title": title,
        "description": "{}: the words at each end, and how the words are spread between them.".format(title),
        "content": card_layout(card),
        "scripts": ["ousiome-points.js"],
    }


# ---------------------------------------------------------------------------
# Indexes, the ousiogram page, and the main page

def words_index(context):
    computed = context["computed"]
    table = computed["table"]
    options = ['<option value="">Any direction</option>']
    for code in context["direction_order"]:
        options.append('<option value="{}">{}</option>'.format(escape(table[code]["slug"]), escape(table[code]["label"])))
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Words</h1><p>{:,} English words and phrases, each placed by its power, danger, and structure.</p></section>'.format(computed["count"])]
    lines.append(
        '<div class="filterbar sortbar">'
        '<input type="search" id="word-filter" placeholder="Find a word" aria-label="Find a word" autocomplete="off" autocapitalize="off" spellcheck="false">'
        '<label class="sort-label">Order <select id="word-sort">'
        '<option value="name">Alphabetical</option>'
        '<option value="size">Size</option>'
        '<option value="power">Power</option>'
        '<option value="danger">Danger</option>'
        '<option value="structure">Structure</option>'
        '<option value="goodness">Goodness</option>'
        '<option value="aggression">Aggression</option>'
        "</select></label>"
        '<label class="sort-label">Direction <select id="word-direction">' + "".join(options) + "</select></label>"
        '<button type="button" class="smallbutton" id="word-reverse" aria-pressed="false">Reverse</button>'
        '<span id="word-count"></span></div>'
    )
    lines.append('<p class="sub sort-note" id="word-note"></p>')
    lines.append('<ol class="character-list word-list" id="word-list"></ol>')
    lines.append('<p class="word-more"><button type="button" class="smallbutton" id="word-more" hidden>Show more</button></p>')
    lines.append('<noscript><p class="sub">This index is drawn in the browser and needs JavaScript. Every word also has its own page at words/the-word/.</p></noscript>')
    return {"title": "Words", "description": "All words in the ousiome.", "content": "\n".join(lines), "scripts": ["ousiome-points.js", "ousiome-words.js"]}


def directions_index(context):
    computed = context["computed"]
    framework = context["framework"]
    linker = context["linker"]
    table = computed["table"]
    counts = {code: int(np.sum(computed["direction"] == code)) for code in computed["codes"]}
    ring = compass_order(context)
    structure_codes = [context["pole_code"][framework["dimensions"][2]["negative"]["name"]], context["pole_code"][framework["dimensions"][2]["positive"]["name"]]]
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Directions</h1><p>Three dimensions, six poles, and their combinations: the 26 directions a word can point from the centre of meaning. The eight directions of the power-danger plane are the compass, and each has a name. Combinations with structure are labelled by their parts. The number beside each is how many words point that way.</p></section>']
    lines.append(filter_bar("Find a direction"))
    lines.append('<div class="groups">')
    sections = [("The compass: power and danger", ring, "Round the power-danger plane, starting from good.")]
    sections.append(("Structure", structure_codes, "The third dimension alone."))
    for sign, heading in ((-1, "Structured level"), (1, "Unstructured level")):
        level = [ousiome_data.code_of_signs((table[code]["signs"][0], table[code]["signs"][1], sign)) for code in ring]
        sections.append((heading, level, "The compass again, one level {} on the cube.".format("down" if sign < 0 else "up")))
    for heading, group, note in sections:
        lines.append('<section class="group" data-group><h2>{}<span class="count">{}</span></h2><p class="sub group-note">{}</p><ul class="entries">'.format(escape(heading), len(group), escape(note)))
        for code in group:
            record = table[code]
            search = " ".join([record["label"].replace("-", " ")] + record["poles"]).lower()
            label = '<span class="parts small">' + pills(record["segments"]) + "</span>"
            lines.append('<li data-search="{}"><a href="{}"><span>{}</span><span class="meta">{:,}</span></a></li>'.format(escape(search), escape(linker.page("directions", record["slug"])), label, counts[code]))
        lines.append("</ul></section>")
    lines.append("</div>")
    return {"title": "Directions", "description": "The compass directions of essential meaning and their combinations with structure.", "content": "\n".join(lines)}


def dimensions_index(context):
    computed = context["computed"]
    linker = context["linker"]
    axes = context["axes"]
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Dimensions</h1><p>Essential meaning has three dimensions: power, danger, and structure. Goodness and aggression are the diagonals of the power-danger plane. The number beside each is its share of the variance.</p></section>']
    lines.append('<div class="groups">')
    groups = [
        ("Power, danger, and structure", [axis for axis in axes if axis["primary"]], "The three dimensions of essential meaning."),
        ("Goodness and aggression", [axis for axis in axes if not axis["primary"]], "The diagonals of the power-danger plane: good is powerful and safe, aggressive is powerful and dangerous."),
    ]
    for heading, group, note in groups:
        lines.append('<section class="group" data-group><h2>{}<span class="count">{}</span></h2><p class="sub group-note">{}</p><ul class="entries">'.format(escape(heading), len(group), escape(note)))
        for axis in group:
            lead = "<b>{}.</b> ".format(axis["number"]) if axis["number"] else ""
            text = "{}{}: {} ⇔ {}".format(lead, escape(axis["name"]), escape(axis["negative"]), escape(axis["positive"]))
            lines.append('<li><a href="{}"><span>{}</span><span class="meta">{}%</span></a></li>'.format(escape(linker.page("dimensions", axis["slug"])), text, number(100 * computed["axis_stats"][axis["position"]]["variance"])))
        lines.append("</ul></section>")
    lines.append("</div>")
    return {"title": "Dimensions", "description": "The dimensions of essential meaning.", "content": "\n".join(lines)}


def ousiogram_page(context):
    computed = context["computed"]
    linker = context["linker"]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Ousiogram</span><span class="eyebrow-note">{:,} words</span></div><h1 class="story-title">All words</h1></section>'.format(computed["count"])]
    lines.append('<div class="story-layout">')
    lines.append(
        '<section class="panel story-cast"><h2>Labelled words</h2>'
        '<p class="sub" id="oo-cast-note">The farthest word from the centre in each of {} directions of this view. Add any word to label it.</p>'
        '<form class="filterbar oo-add" id="oo-add-form"><input type="search" id="oo-add" placeholder="Add a word" aria-label="Add a word" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="submit" class="smallbutton">Add</button></form>'
        '<div class="oo-suggestions" id="oo-suggestions"></div>'
        '<div class="oo-actions"><button type="button" class="smallbutton" id="oo-landmarks">Landmarks</button><button type="button" class="smallbutton" id="oo-random-words">Random words</button></div>'
        '<p class="sub" id="oo-message" role="status"></p>'
        '<ol class="cast" id="oo-cast"></ol></section>'.format(LANDMARK_SECTORS)
    )
    lines.append(ousiogram_panel("story-ousiogram"))
    lines.append("</div>")
    members = [member(index, context, linker) for index in landmarks(context, 0, 1)]
    lines.append(ousiogram_script(members, context, linker, explorer=True))
    return {"title": "Ousiogram", "description": "All {:,} words on a plane of essential meaning: power, danger, and structure.".format(computed["count"]), "content": "\n".join(lines), "scripts": ["ousiome-points.js", "ousiome-words.js"], "page_class": "storiespage"}


def home_page(context):
    computed = context["computed"]
    linker = context["linker"]
    lines = ['<section class="intro"><h1>The Ousiome</h1><p>Where {:,} English words and phrases sit in a space of essential meaning. Three dimensions emerge: Weak ⇔ Powerful, Safe ⇔ Dangerous, and Structured ⇔ Unstructured. Along the diagonals of power and danger run Bad ⇔ Good and Gentle ⇔ Aggressive.</p></section>'.format(computed["count"])]
    cards = [
        ("words", "Words", "{:,} words, each with its power, danger, and structure.".format(computed["count"])),
        ("ousiogram", "Ousiogram", "All the words in three dimensions. Turn the space, settle on a plane, and label any word."),
        ("directions", "Directions", "The eight compass directions of power and danger, and their combinations with structure."),
        ("dimensions", "Dimensions", "Power, danger, and structure, with goodness and aggression on the diagonals."),
    ]
    if computed["original_stats"] is not None:
        cards.append(("emergence", "Emergence", "A story to scroll: how the three dimensions emerge from valence, arousal, and dominance."))
    if context["safety"]["corpora"]:
        cards.append(("safety-bias", "Safety bias", "The words people use lean safe. Shown for whole corpora, counting each word once and counting every use."))
    lines.append('<div class="story-layout home-layout">')
    lines.append('<div class="cards home-cards">')
    for kind, title, text in cards:
        lines.append('<a href="{}"><b>{}</b><span>{}</span></a>'.format(escape(linker.page(kind)), title, text))
    lines.append("</div>")
    lines.append(ousiogram_panel("home-ousiogram"))
    lines.append("</div>")
    members = [member(index, context, linker) for index in landmarks(context, 0, 1, sectors=8)]
    lines.append(ousiogram_script(members, context, linker))
    return {"title": "The Ousiome", "description": "Words in a three-dimensional space of essential meaning: power, danger, and structure.", "content": "\n".join(lines), "home": True, "scripts": ["ousiome-points.js"]}


# ---------------------------------------------------------------------------
# From valence, arousal, and dominance to power, danger, and structure: a
# story told by scrolling. One ousiogram stays in view while the steps scroll
# past; each step turns the same cloud of words to a new view (ousiome.js).

def emergence_page(context):
    computed = context["computed"]
    framework = context["framework"]
    linker = context["linker"]
    stats = computed["original_stats"]
    names = [item["name"] for item in framework["original"]]
    variance = [100 * value for value in stats["variance"]]
    correlation = stats["correlation"]
    rotation = stats["rotation"]
    axis_variance = [100 * item["variance"] for item in computed["axis_stats"]]
    power, danger, structure, goodness, aggression = axis_variance
    # each original score as a direction in power-danger-structure space
    directions = [[float(value) for value in rotation[:, position]] for position in range(3)]
    count = "{:,}".format(computed["count"])

    examples = [context["data"]["words"].index(word) for word in ("homicide", "great surprise")]
    example_original = [context["data"]["original"][index][1] for index in examples]
    example_danger = [context["data"]["components"][index][1] for index in examples]

    def pair_view(first, second):
        return {"across": directions[first], "up": directions[second], "axes": "original"}

    steps = [
        {
            "heading": "Three scores for every word",
            "title": "Valence vs arousal",
            "view": pair_view(0, 1),
            "text": [
                "For decades the meaning of a word has been boiled down to three scores: valence (bad to good), arousal (calm to excited), and dominance (controlled to in control). Here are {} English words and phrases, scored by people, with valence across and arousal up.".format(count),
                "If the three were separate dimensions of meaning, this cloud would be round, or stretched along the lines. It is stretched along a diagonal instead.",
            ],
            "numbers": "Share of variance: valence {}%, arousal {}%, dominance {}%. Correlation of valence and arousal {}.".format(number(variance[0]), number(variance[1]), number(variance[2]), signed(correlation[0, 1], 2)),
        },
        {
            "heading": "Valence and dominance move together",
            "title": "Valence vs dominance",
            "view": pair_view(0, 2),
            "text": [
                "Turn the cloud so dominance runs up. Words that people score as good they also tend to score as in control, and bad words as controlled. The two scores are not telling us two separate things.",
            ],
            "numbers": "Correlation of valence and dominance {}.".format(signed(correlation[0, 2], 2)),
        },
        {
            "heading": "So do arousal and dominance",
            "title": "Arousal vs dominance",
            "view": pair_view(1, 2),
            "text": [
                "The same holds, more weakly, for arousal and dominance. All three scores are tangled together, so the three lines are not the natural axes of this cloud.",
            ],
            "numbers": "Correlation of arousal and dominance {}.".format(signed(correlation[1, 2], 2)),
        },
        {
            "heading": "Let the words choose the axes",
            "title": "Goodness vs aggression",
            "view": {"plane": "goodness-aggression"},
            "text": [
                "A singular value decomposition finds the directions along which the cloud is longest, with no tangling left between them. Turned that way, the cloud lines up with its axes. The words at the ends say what the axes mean: bad to good across, gentle to aggressive up.",
                "These two carry nearly all of the variation. Dominance was never a third dimension: it lies inside this plane.",
            ],
            "numbers": "Share of variance: goodness {}%, aggression {}%, and a third dimension {}%. The first two together carry {}%, against {}% for valence and arousal.".format(number(goodness), number(aggression), number(structure), number(goodness + aggression), number(variance[0] + variance[1])),
        },
        {
            "heading": "Turn the plane by 45°",
            "title": "Power vs danger",
            "view": {"plane": "1-2"},
            "text": [
                "The same plane can be read along its diagonals. Good and aggressive together is powerful; bad and aggressive together is dangerous. Turned by 45°, the plane runs from weak to powerful across and from safe to dangerous up.",
                "Goodness and aggression, power and danger: four axes of one plane, each the sum or difference of its neighbours. The strongest words now sit on the axes: success at powerful, murderer at dangerous.",
            ],
            "numbers": "Share of variance: power {}%, danger {}%. Correlation of power and danger {}.".format(number(power), number(danger), signed(computed["correlation_power_danger"], 2)),
        },
        {
            "heading": "What the three scores missed: danger",
            "title": "Power vs danger, with the old lines",
            "view": {"plane": "1-2", "axes": "original"},
            "text": [
                "Lay the three old lines back over this plane. None of them runs from safe to dangerous. Danger sits between two of them: it is low valence and high arousal together, in nearly equal parts.",
                "So valence, arousal, and dominance had no place for danger and safety. Part of danger was read as arousal: dangerous as high energy, safe as low energy. But arousal is a blend of danger with power and with lack of structure. Homicide and great surprise score almost the same for arousal; one is among the most dangerous words, the other is not dangerous at all.",
            ],
            "numbers": "Danger = {} valence {} arousal {} dominance. Arousal = {} power {} danger {} structure. Arousal scores: homicide {}, great surprise {}; danger: {} and {}.".format(
                signed(rotation[1, 0], 2), signed(rotation[1, 1], 2), signed(rotation[1, 2], 2),
                signed(rotation[0, 1], 2), signed(rotation[1, 1], 2), signed(rotation[2, 1], 2),
                signed(100 * example_original[0], 0), signed(100 * example_original[1], 0), signed(example_danger[0], 0), signed(example_danger[1], 0),
            ),
        },
        {
            "heading": "And the third dimension is structure",
            "title": "Power vs structure",
            "view": {"plane": "1-3"},
            "text": [
                "Seen edge on, the cloud is thin. The third dimension runs from structured (stone, protocol, corporation) to unstructured (jest, confetti, popcorn). It matters far less than the other two.",
                "Power, danger, and structure: the three dimensions of essential meaning. Drag the cloud to turn it yourself.",
            ],
            "numbers": "Share of variance: structure {}%.".format(number(structure)),
        },
    ]

    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Story</span><span class="eyebrow-note">Scroll to turn the words</span></div><h1 class="story-title">How power, danger, and structure emerge</h1></section>']
    lines.append('<div class="oo-story">')
    lines.append('<div class="oo-story-plot">' + ousiogram_panel("story-plot") + "</div>")
    lines.append('<div class="oo-steps" id="oo-steps">')
    script_steps = []
    for position, step in enumerate(steps, start=1):
        paragraphs = "".join("<p>{}</p>".format(escape(text)) for text in step["text"])
        lines.append('<section class="oo-step" data-step="{}" id="step-{}"><span class="kindlabel">{} of {}</span><h2>{}</h2>{}<p class="sub adv">{}</p></section>'.format(position, position, position, len(steps), escape(step["heading"]), paragraphs, escape(step["numbers"])))
        script_steps.append({"title": step["title"], "view": step["view"]})
    lines.append('<section class="oo-step oo-step-end"><p>Next: <a class="textlink" href="{}">open the ousiogram</a>, or <a class="textlink" href="{}">look up a word</a>.</p></section>'.format(escape(linker.page("ousiogram")), escape(linker.page("words"))))
    lines.append("</div>")
    lines.append("</div>")
    members = [member(index, context, linker) for index in landmarks(context, 0, 1, sectors=8)]
    payload = {
        "members": members,
        "plane": "1-2",
        "explorer": False,
        "story": {
            "steps": script_steps,
            "original": [{"vector": directions[position], "name": names[position].lower()} for position in range(3)],
        },
        "wordPrefix": linker.prefix + "ousiome/words/",
        "directionPrefix": linker.prefix + "ousiome/directions/",
        "pageSuffix": "index.html" if context["offline"] else "",
    }
    lines.append("<script>window.OUSIOGRAM = " + json.dumps(payload, separators=(",", ":")).replace("</", "<\\/") + ";</script>")
    return {
        "title": "How power, danger, and structure emerge",
        "description": "From valence, arousal, and dominance to power, danger, and structure: how the three dimensions of essential meaning emerge from {} words.".format(count),
        "content": "\n".join(lines),
        "scripts": ["ousiome-points.js"],
        "page_class": "storiespage",
    }


# ---------------------------------------------------------------------------
# The safety bias: the words people use lean to the safe side of power and
# danger. Shown for each corpus two ways: every word once (types), and every
# word as often as it is used (tokens). The plots are drawn in the browser
# (ousiome-safety.js) from the bin counts written here.

def weighting_summary(weights, context):
    """Where a set of weighted words sits in the power-danger plane."""
    computed = context["computed"]
    power = computed["axes"][:, 0]
    danger = computed["axes"][:, 1]
    reach = context["reach"]
    total = float(weights.sum())
    grid, _, _ = np.histogram2d(power, danger, bins=SAFETY_BINS, range=[[-reach, reach], [-reach, reach]], weights=weights)
    # rows added up: how the words spread along danger; columns: along power
    marginal = grid.sum(axis=0)
    power_marginal = grid.sum(axis=1)
    cells = []
    for across in range(SAFETY_BINS):
        for up in range(SAFETY_BINS):
            if grid[across, up] > 0:
                cells += [across, up, int(round(grid[across, up]))]
    return {
        "total": total,
        "safe_share": float(weights[danger < 0].sum()) / total,
        "powerful_share": float(weights[power > 0].sum()) / total,
        "median_danger": ousiome_data.weighted_median(danger, weights),
        "median_power": ousiome_data.weighted_median(power, weights),
        "cells": cells,
        "marginal": [int(round(value)) for value in marginal],
        "power_marginal": [int(round(value)) for value in power_marginal],
    }


def safety_summaries(context):
    """The word list alone, then each corpus that has its counts, as types and as tokens."""
    computed = context["computed"]
    everything = np.ones(computed["count"])
    summaries = {"lexicon": weighting_summary(everything, context), "corpora": []}
    for corpus in context["corpora"]:
        if corpus["counts"] is None:
            continue
        present = (corpus["counts"] > 0).astype(float)
        summaries["corpora"].append({
            "corpus": corpus,
            "types": weighting_summary(present, context),
            "tokens": weighting_summary(corpus["counts"], context),
        })
    return summaries


def safety_chart(summaries):
    """Share of words on the safe side, each word once against each use: one row per corpus."""
    rows = [("The word list", summaries["lexicon"]["safe_share"], None)]
    for item in summaries["corpora"]:
        rows.append((item["corpus"]["name"], item["types"]["safe_share"], item["tokens"]["safe_share"]))
    width = 400
    row_height = 46
    top = 30
    left = 22
    right = 46
    height = top + row_height * len(rows) + 30
    low = 50.0
    high = 100.0
    span = width - left - right

    def x_of(share):
        return left + (100.0 * share - low) / (high - low) * span

    parts = ['<svg class="strength-chart sb-chart" viewBox="0 0 {} {}" role="img" aria-label="Share of words on the safe side, counting each word once and counting each use">'.format(width, height)]
    bottom = top + row_height * len(rows)
    for tick in (50, 60, 70, 80, 90, 100):
        x = left + (tick - low) / (high - low) * span
        parts.append('<line class="grid" x1="{0:.1f}" x2="{0:.1f}" y1="{1}" y2="{2}"/>'.format(x, top - 6, bottom))
        parts.append('<text class="tick" x="{:.1f}" y="{}" text-anchor="middle">{}%</text>'.format(x, bottom + 16, tick))
    for position, (name, types_share, tokens_share) in enumerate(rows):
        y = top + row_height * position + 30
        parts.append('<text class="sb-rowname" x="{}" y="{}">{}</text>'.format(left, y - 15, escape(name)))
        if tokens_share is not None:
            parts.append('<line class="sb-link" x1="{:.1f}" x2="{:.1f}" y1="{}" y2="{}"/>'.format(x_of(types_share), x_of(tokens_share), y, y))
            parts.append('<circle class="sb-tokens" cx="{:.1f}" cy="{}" r="7"/>'.format(x_of(tokens_share), y))
            parts.append('<text class="sb-value" x="{:.1f}" y="{}" text-anchor="start">{}%</text>'.format(x_of(tokens_share) + 11, y + 5, number(100 * tokens_share, 0)))
        parts.append('<circle class="sb-types" cx="{:.1f}" cy="{}" r="6"/>'.format(x_of(types_share), y))
        parts.append('<text class="sb-value sb-value-types" x="{:.1f}" y="{}" text-anchor="{}">{}%</text>'.format(x_of(types_share) + (11 if tokens_share is None else -11), y + 5, "start" if tokens_share is None else "end", number(100 * types_share, 0)))
    parts.append("</svg>")
    legend = '<p class="sb-legend"><span class="sb-key"><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="sb-types" cx="8" cy="8" r="6"/></svg>Each word once</span><span class="sb-key"><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="sb-tokens" cx="8" cy="8" r="7"/></svg>Each use of a word</span></p>'
    return legend + "".join(parts)


def safety_page(context):
    computed = context["computed"]
    data = context["data"]
    linker = context["linker"]
    summaries = context["safety"]
    lexicon = summaries["lexicon"]
    ready = summaries["corpora"]
    pending = [corpus for corpus in context["corpora"] if corpus["counts"] is None]
    danger = computed["axes"][:, 1]
    suffix = "index.html" if context["offline"] else ""

    def corpus_address(slug):
        return suffix + "?corpus=" + slug

    token_shares = [100 * item["tokens"]["safe_share"] for item in ready]
    eyebrow = "{} of {} corpora".format(len(ready), len(context["corpora"])) if pending else "{} corpora".format(len(ready))
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Safety bias</span><span class="eyebrow-note">{}</span></div><h1 class="story-title">The words we use lean safe</h1></section>'.format(eyebrow)]

    lines.append(
        '<div class="sb-top">'
        '<section class="panel sb-text"><h2>The Pollyanna Principle</h2>'
        '<p>In 1969, Boucher and Osgood put forward the <a class="textlink" href="https://doi.org/10.1016/S0022-5371(69)80002-2" rel="noopener">Pollyanna hypothesis</a>: Human communication leans positive. In 2015, a study of 100,000 words across 24 corpora in 10 languages found <a class="textlink" href="https://doi.org/10.1073/pnas.1411678112" rel="noopener">a positivity bias in every one</a>.</p>'
        '<p>Power and danger show what lies under it. Good is powerful and safe together, and gentle is weak and safe together. A lean towards good and a lean towards gentle are two views of one thing: The words people use sit on the safe side of <a class="textlink" href="{}">danger</a>. The positivity bias is a safety bias.</p>'
        '<h2>Types and tokens</h2>'
        '<p>A word list counts every word once. Each word is a type. A text uses some words far more than others, and each use is a token. The two counts give different answers.</p>'
        '<p>Count each of the {:,} words of the list once, and {}% are on the safe side. Take a corpus, count each word it uses once, and the share is a little higher. Count every use, and it is {}. The bias is not only in which words exist. It is in which words get used. Tokens matter.</p>'
        '<p class="sub">No stop list: Every word that has scores is counted, however common.</p>'
        '</section>'.format(
            escape(linker.page("dimensions", "danger")),
            computed["count"],
            number(100 * lexicon["safe_share"], 0),
            "{}% to {}%".format(number(min(token_shares), 0), number(max(token_shares), 0)) if len(ready) > 1 else "{}%".format(number(token_shares[0], 0)),
        )
    )
    lines.append('<section class="panel sb-summary"><h2>Share of words on the safe side</h2>{}<p class="sub adv">Safe side: danger below zero. Median danger of the word list {}; median power {}.</p></section>'.format(safety_chart(summaries), signed(lexicon["median_danger"]), signed(lexicon["median_power"])))
    lines.append("</div>")

    chooser = []
    for corpus in context["corpora"]:
        if corpus["counts"] is None:
            chooser.append('<span class="smallbutton sb-pending" title="To come">{} <small>to come</small></span>'.format(escape(corpus["name"])))
        else:
            chooser.append('<a class="smallbutton sb-choice" data-corpus="{}" href="{}">{}</a>'.format(corpus["slug"], escape(corpus_address(corpus["slug"])), escape(corpus["name"])))
    lines.append('<section class="sb-chooser" id="corpora"><h2 class="sb-heading">Corpora</h2><div class="sb-choices">{}</div></section>'.format("".join(chooser)))

    # the eight directions of the compass round each map, as on the ousiograms:
    # angle from powerful (east), turning towards dangerous (north)
    table = computed["table"]
    compass = []
    for angle, code in ((0, 1), (45, 4), (90, 3), (135, 5), (180, 2), (225, 8), (270, 6), (315, 7)):
        record = table[code]
        compass.append({
            "angle": angle,
            "text": record["segments"][0]["text"].lower(),
            "colours": list(record["segments"][0]["colours"]),
            "href": linker.page("directions", record["slug"]),
        })
    payload = {"bins": SAFETY_BINS, "reach": context["reach"], "compass": compass, "corpora": []}
    for position, item in enumerate(ready):
        corpus = item["corpus"]
        totals = corpus["totals"]
        types = item["types"]
        tokens = item["tokens"]
        coverage = 100.0 * totals["scored_tokens"] / totals["word_tokens"]
        maps = []
        for kind, summary, title in (("types", types, "Each word once"), ("tokens", tokens, "Each use of a word")):
            maps.append(
                '<figure class="sb-figure"><figcaption><b>{}</b><span>{}% safe</span><span class="adv">median danger {}, median power {}</span></figcaption>'
                '<div class="sb-map" data-corpus="{}" data-count="{}" role="group" aria-label="{}: {} in the power-danger plane, {}% on the safe side"></div></figure>'.format(
                    title, number(100 * summary["safe_share"], 0), signed(summary["median_danger"]), signed(summary["median_power"]),
                    corpus["slug"], kind, escape(corpus["name"]), title.lower(), number(100 * summary["safe_share"], 0),
                )
            )
        most_used = np.argsort(-corpus["counts"], kind="stable")[:SAFETY_TOP_WORDS]
        word_items = []
        for index in most_used:
            side = "safe" if danger[index] < 0 else "dangerous"
            word_items.append(
                '<li><a class="who" href="{}">{}</a><span class="sb-share">{}%</span><span class="sb-side sb-{}">{} {}</span></li>'.format(
                    escape(linker.page("words", data["slugs"][index])), escape(data["words"][index]),
                    number(100.0 * corpus["counts"][index] / tokens["total"], 1), side, side, signed(danger[index], 0),
                )
            )
        steps = []
        if position > 0:
            previous = ready[position - 1]["corpus"]
            steps.append('<a class="sb-step" data-corpus="{}" href="{}">← {}</a>'.format(previous["slug"], escape(corpus_address(previous["slug"])), escape(previous["name"])))
        if position + 1 < len(ready):
            following = ready[position + 1]["corpus"]
            steps.append('<a class="sb-step" data-corpus="{}" href="{}">{} →</a>'.format(following["slug"], escape(corpus_address(following["slug"])), escape(following["name"])))
        lines.append(
            '<section class="panel sb-corpus" data-corpus="{slug}" id="corpus-{slug}">'
            '<div class="sb-corpus-head"><h2>{name}</h2><span class="word-steps">{steps}</span></div>'
            '<p class="note">{description} {words:,} words, of which the word list scores {coverage}%: {scored_types:,} different words.</p>'
            '<div class="sb-maps">{maps}</div>'
            '<p class="note">Across: weak to powerful. Up: safe to dangerous. Round the edge: the eight directions of the compass. The stronger a cell, the more words. The bars on the left add up each row, and the bars on top each column. The small circle marks the median.</p>'
            '<h3 class="sb-subheading">Most used words with scores</h3>'
            '<p class="sub">Share of all scored uses, and where the word sits on danger.</p>'
            '<ol class="sb-words">{word_items}</ol>'
            '<p class="measures adv"><span>Words <b>{words:,}</b></span><span>Different words <b>{word_types:,}</b></span><span>Scored uses <b>{scored:,}</b></span><span>Scored words <b>{scored_types:,}</b></span><span>Safe, each word once <b>{types_share}%</b></span><span>Safe, each use <b>{tokens_share}%</b></span><span>Powerful, each use <b>{powerful_share}%</b></span><span>Set aside <b>{set_aside:,}</b> uses of <b>{set_aside_types}</b> words left out of the Ousiome</span></p>'
            '<p class="sub adv">Lowercased. Only words are counted: punctuation, numbers, and endings such as \u2019s pass by, so man\u2019s is a use of man. Source: {source}.</p>'
            '</section>'.format(
                slug=corpus["slug"], name=escape(corpus["name"]), steps=" ".join(steps), description=escape(corpus["description"]),
                words=totals["word_tokens"], coverage=number(coverage, 0), scored_types=totals["scored_types"], maps="".join(maps),
                word_items="".join(word_items), word_types=totals["word_types"], scored=totals["scored_tokens"],
                types_share=number(100 * types["safe_share"]), tokens_share=number(100 * tokens["safe_share"]), powerful_share=number(100 * tokens["powerful_share"]),
                set_aside=totals["set_aside_tokens"], set_aside_types=totals["set_aside_types"], source=escape(corpus["source"]),
            )
        )
        payload["corpora"].append({
            "slug": corpus["slug"],
            "name": corpus["name"],
            "types": {"cells": types["cells"], "marginal": types["marginal"], "powerMarginal": types["power_marginal"], "median": [round(types["median_power"], 2), round(types["median_danger"], 2)]},
            "tokens": {"cells": tokens["cells"], "marginal": tokens["marginal"], "powerMarginal": tokens["power_marginal"], "median": [round(tokens["median_power"], 2), round(tokens["median_danger"], 2)]},
        })
    if pending:
        lines.append('<p class="note sb-to-come">To come: {}.</p>'.format(escape(plain_join([corpus["name"] for corpus in pending], lower=False))))
    lines.append("<script>window.SAFETY = " + json.dumps(payload, separators=(",", ":")).replace("</", "<\\/") + ";</script>")
    return {
        "title": "The safety bias",
        "description": "The words people use lean to the safe side of power and danger. Shown for {} by counting each word once, and by counting every use.".format(plain_join([item["corpus"]["name"] for item in ready], lower=False)),
        "content": "\n".join(lines),
        "scripts": ["ousiome-safety.js"],
        "page_class": "storiespage safetypage",
    }


# ---------------------------------------------------------------------------
# Data files for the browser

def points_file(context):
    """Every word's power, danger, and structure, for the ousiogram and the words index."""
    components = context["data"]["components"]
    packed = np.round(components * POINT_SCALE).astype("<i2")
    payload = {
        "scale": POINT_SCALE,
        "count": int(components.shape[0]),
        "dimensions": ousiome_data.DIMENSION_COUNT,
        "reach": context["reach"],
        "components": base64.b64encode(packed.tobytes()).decode("ascii"),
    }
    return "window.OUSIOME_POINTS = " + json.dumps(payload, separators=(",", ":")) + ";\n"


def words_file(context):
    """Every word and its direction, for the words index, the ousiogram page, and Random word."""
    computed = context["computed"]
    payload = {
        "words": "\n".join(context["data"]["words"]),
        "directions": base64.b64encode(computed["direction"].astype("u1").tobytes()).decode("ascii"),
    }
    return "window.OUSIOME_WORDS = " + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n"


def catalog_file(context):
    """Small facts every Ousiome page needs: the directions, the dimensions, and the labels."""
    computed = context["computed"]
    framework = context["framework"]
    directions = {}
    for code, record in computed["table"].items():
        directions[str(code)] = {
            "label": record["label"],
            "slug": record["slug"],
            "segments": record["segments"],
            "signs": list(record["signs"]),
        }
    payload = {
        "count": computed["count"],
        "directions": directions,
        "directionOrder": context["direction_order"],
        "dimensions": [axis["slug"] for axis in context["axes"]],
        "dimensionNames": [dimension["name"] for dimension in framework["dimensions"]],
        "poles": [[dimension["negative"]["name"], dimension["positive"]["name"]] for dimension in framework["dimensions"]],
        "diagonalNames": [diagonal["name"] for diagonal in framework["diagonals"]],
        "diagonalPoles": [[diagonal["negative"]["name"], diagonal["positive"]["name"]] for diagonal in framework["diagonals"]],
        "labels": {"words": "word", "directions": "direction", "dimensions": "dimension"},
    }
    return "window.OUSIOME_CATALOG = " + json.dumps(payload, separators=(",", ":")) + ";\n"


# ---------------------------------------------------------------------------
# Writing

def render(page, kind, depth, context, shell):
    linker = Linker(depth, context["offline"], context["archetypome_base"])
    context["linker"] = linker
    built = page()
    head_assets = '<link rel="stylesheet" href="{}">\n<link rel="stylesheet" href="{}">'.format(linker.asset("site.css"), linker.asset("ousiome.css"))
    names = ["ousiome-catalog.js", "site.js"] + built.get("scripts", []) + ["ousiome.js"]
    body_assets = "\n".join('<script src="{}"></script>'.format(linker.asset(name)) for name in names)
    random_kind = kind if kind in ("directions", "dimensions") else "words"
    random_label = {"words": "Random word", "directions": "Random direction", "dimensions": "Random dimension"}[random_kind]
    nav = site_shell.nav_html(
        [
            ("Words", linker.page("words")),
            ("Ousiogram", linker.page("ousiogram")),
            ("Directions", linker.page("directions")),
            ("Dimensions", linker.page("dimensions")),
        ] + ([("Emergence", linker.page("emergence"))] if context["computed"]["original_stats"] is not None else [])
        + ([("Safety bias", linker.page("safety-bias"))] if context["safety"]["corpora"] else []),
        extra='<button type="button" class="linkbutton" id="ousiome-random" data-random-kind="{}">{}</button>'.format(random_kind, random_label),
    )
    home = bool(built.get("home"))
    values = {
        "title": escape(built["title"] + ("" if home else " · The Ousiome")),
        "description": escape(built["description"]),
        "head_assets": head_assets,
        "body_assets": body_assets,
        "kind": kind,
        "root": "../" * depth,
        "offline": "true" if context["offline"] else "false",
        "address_mode": "query",
        "page_class": built.get("page_class", kind + "page" if kind else "indexpage"),
        "url_home": linker.root() if home else linker.home(),
        # Top left: "Telegnomics" on the Ousiome's main page, leading to the
        # Telegnomics main page; elsewhere "Telegnomics:" stacked over "The Ousiome".
        "brand": site_shell.brand_html(linker.root()) if home else site_shell.brand_html(linker.root(), "The Ousiome", linker.home()),
        "brand_class": "brand" if home else "brand stacked",
        "nav": nav,
        "content": built["content"],
        "footer": context["footer"],
    }
    return site_shell.fill(shell, values)


def build(data_folder, out, offline, root=None, quiet=False):
    """Write the Ousiome pages and the Telegnomics main page into out."""
    root = root or archetypome.ROOT
    framework, removed = ousiome_data.load_framework(root)
    data = ousiome_data.load(data_folder, framework, removed)
    computed = ousiome_data.compute(data, framework)
    table = computed["table"]

    template = read_text("templates", "page.html")
    shell = site_shell.part_shell(template, "ousiome")
    version_line = "Telegnomics build {}, Ousiome build {}, {}.".format(archetypome.BUILD_VERSION, OUSIOME_BUILD_VERSION, datetime.date.today().isoformat())
    about = "Based on {:,} English words and phrases from the NRC VAD lexicon, placed by power, danger, and structure through a singular value decomposition of their valence, arousal, and dominance scores.".format(computed["count"])
    archetypome_present = os.path.exists(os.path.join(out, "archetypome", "index.html"))

    colour_of = {}
    pole_code = {}
    for record in table.values():
        if record["size"] == 1:
            colour_of[record["poles"][0]] = record["segments"][0]["colours"][0]
        if not (record["structure_pole"] and record["plane_name"]):
            pole_code[record["label"]] = record["code"]
    order = sorted(range(len(data["words"])), key=lambda index: data["words"][index])
    alphabetical_previous = [None] * len(order)
    alphabetical_next = [None] * len(order)
    for position, index in enumerate(order):
        if position > 0:
            alphabetical_previous[index] = order[position - 1]
        if position < len(order) - 1:
            alphabetical_next[index] = order[position + 1]

    context = {
        "data": data,
        "computed": computed,
        "framework": framework,
        "offline": offline,
        "archetypome_base": None if archetypome_present else framework["archetypome_address"],
        "footer": site_shell.footer_html(about, [(source["label"], source["address"]) for source in framework["sources"]], version_line),
        "colour_of": colour_of,
        "pole_code": pole_code,
        "reach": int(np.ceil(computed["largest"] / 10.0) * 10),
        "alphabetical_previous": alphabetical_previous,
        "alphabetical_next": alphabetical_next,
    }
    context["axes"] = axis_records(context)
    context["corpora"] = ousiome_data.load_corpora(root, data["words"])
    context["safety"] = safety_summaries(context)
    ring = compass_order(context)
    structure_names = [framework["dimensions"][2]["negative"]["name"], framework["dimensions"][2]["positive"]["name"]]
    direction_order = list(ring) + [pole_code[name] for name in structure_names]
    for sign in (-1, 1):
        direction_order += [ousiome_data.code_of_signs((table[code]["signs"][0], table[code]["signs"][1], sign)) for code in ring]
    context["direction_order"] = direction_order

    page_linker = Linker(3, offline, context["archetypome_base"])
    by_size = np.argsort(computed["size_rank"])
    steppers = []
    for index in range(computed["count"]):
        position = computed["size_rank"][index] - 1
        links = []
        if position > 0:
            links.append('<a href="{}" title="Previous by size">↑</a>'.format(escape(page_linker.page("words", data["slugs"][by_size[position - 1]]))))
        if position < computed["count"] - 1:
            links.append('<a href="{}" title="Next by size">↓</a>'.format(escape(page_linker.page("words", data["slugs"][by_size[position + 1]]))))
        steppers.append(' <span class="stepper">' + "".join(links) + "</span>")
    context["steppers"] = steppers

    write_text(os.path.join(out, "assets", "site.css"), read_text("templates", "assets", "site.css"))
    write_text(os.path.join(out, "assets", "site.js"), read_text("templates", "assets", "site.js"))
    write_text(os.path.join(out, "assets", "ousiome.css"), read_text("templates", "assets", "ousiome.css"))
    write_text(os.path.join(out, "assets", "ousiome.js"), read_text("templates", "assets", "ousiome.js"))
    write_text(os.path.join(out, "assets", "ousiome-safety.js"), read_text("templates", "assets", "ousiome-safety.js"))
    write_text(os.path.join(out, "assets", "ousiome-points.js"), points_file(context))
    write_text(os.path.join(out, "assets", "ousiome-words.js"), words_file(context))
    write_text(os.path.join(out, "assets", "ousiome-catalog.js"), catalog_file(context))

    written = 0

    def emit(path_parts, kind, depth, page):
        nonlocal written
        write_text(os.path.join(out, *path_parts), render(page, kind, depth, context, shell))
        written += 1

    emit(["ousiome", "index.html"], "", 1, lambda: home_page(context))
    emit(["ousiome", "words", "index.html"], "words", 2, lambda: words_index(context))
    emit(["ousiome", "directions", "index.html"], "directions", 2, lambda: directions_index(context))
    emit(["ousiome", "dimensions", "index.html"], "dimensions", 2, lambda: dimensions_index(context))
    emit(["ousiome", "ousiogram", "index.html"], "ousiogram", 2, lambda: ousiogram_page(context))
    if computed["original_stats"] is not None:
        emit(["ousiome", "emergence", "index.html"], "emergence", 2, lambda: emergence_page(context))
    if context["safety"]["corpora"]:
        emit(["ousiome", "safety-bias", "index.html"], "safety-bias", 2, lambda: safety_page(context))
    for code in computed["codes"]:
        emit(["ousiome", "directions", table[code]["slug"], "index.html"], "directions", 3, lambda code=code: direction_page(code, context))
    for axis in context["axes"]:
        emit(["ousiome", "dimensions", axis["slug"], "index.html"], "dimensions", 3, lambda axis=axis: dimension_page(axis, context))
    for index in range(computed["count"]):
        emit(["ousiome", "words", data["slugs"][index], "index.html"], "words", 3, lambda index=index: word_page(index, context))

    site_shell.main_page(out, template, read_text("templates", "assets", "telegnomics.css"), offline, version_line, {"archetypome": framework["archetypome_address"]})
    if not quiet:
        if data["removed"]:
            # the count only: the words themselves are in config/ousiome_words_removed.json
            print("left out", len(data["removed"]), "word(s) listed in config/ousiome_words_removed.json")
        if data["removed_missing"]:
            print(len(data["removed_missing"]), "word(s) in config/ousiome_words_removed.json are not in the data, so there was nothing to leave out")
        print("wrote", written, "Ousiome pages and the Telegnomics main page to", out)
    return written


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True, help="folder with ousiometry_GPADS.txt")
    parser.add_argument("--out", required=True)
    parser.add_argument("--offline", action="store_true", help="links end in index.html, for browsing from a folder")
    arguments = parser.parse_args()
    build(arguments.data, arguments.out, arguments.offline)


if __name__ == "__main__":
    main()
