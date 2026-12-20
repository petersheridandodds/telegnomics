"""Build the Mappings pages: frameworks mapped into the Ousiome and the Archetypome.

Usage, for the Mappings alone (with the Telegnomics main page):
    python3 build/build_mappings.py --out site
    python3 build/build_mappings.py --out site-offline --offline

build/build_site.py calls build() here, so one command builds the whole site.
The Mappings need no data folder: the numbers they show are small and are kept
in config/mappings/ (see build/import_dnd_results.py).

    mappings/                                       main page: one card per mapping
    mappings/dungeons-and-dragons/                  the opener: the cube of meaning turns into the
                                                    alignment chart (an animation, mappings-cube.js);
                                                    old ?step= links go on to analysis/
    mappings/dungeons-and-dragons/analysis/         the analysis, told by scrolling: three LLM
                                                    judges place the alignment poles in archetype
                                                    space; ?step=3
    mappings/dungeons-and-dragons/war-games/        from Prussian wargames to Chainmail and D&D
    mappings/dungeons-and-dragons/alignment-chart/  a scrolling story: the chart from 1953 to the
                                                    present, morphing edition to edition; ?step=5
    mappings/dungeons-and-dragons/sources/          Gygax (1976) and the Player's Handbook (2000)
    mappings/dungeons-and-dragons/gygax-pairs/      Gygax's 13 antonym pairs
    mappings/dungeons-and-dragons/method/           how the judges were asked, and what is computed

The page shell, stylesheet, and script are the Archetypome's (templates/page.html,
site.css, site.js); the Mappings add mappings.css and mappings.js.

"""
import argparse
import datetime
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import build_site as archetypome
import site_shell

MAPPINGS_BUILD_VERSION = "009"
ARCHETYPOME_ADDRESS = "https://storylab.w3.uvm.edu/telegnomics/archetypome/"
OUSIOME_ADDRESS = "https://storylab.w3.uvm.edu/telegnomics/ousiome/"

escape = archetypome.escape
write_text = archetypome.write_text
read_text = archetypome.read_text


# ---------------------------------------------------------------------------
# Links

class Linker:
    """Relative links from a Mappings page at a given depth below the site root."""

    def __init__(self, depth, offline, slug):
        self.prefix = "../" * depth
        self.offline = offline
        self.slug = slug

    def _end(self, path):
        return path + ("index.html" if self.offline else "")

    def home(self):
        return self._end(self.prefix + "mappings/")

    def mapping(self, page=None):
        path = self.prefix + "mappings/" + self.slug + "/"
        if page:
            path += page + "/"
        return self._end(path)

    def root(self):
        if self.offline:
            return self.prefix + "index.html"
        return self.prefix or "./"

    def asset(self, name):
        return self.prefix + "assets/" + name

    def part(self, folder, present, outside, path=""):
        """A page in another part: relative if it was built alongside, else on the web."""
        if present:
            return self._end(self.prefix + folder + "/" + path)
        return outside + path


# ---------------------------------------------------------------------------
# Numbers

def degrees(value):
    return "{:.0f}°".format(value)


def percent(value):
    return "{:.0f}%".format(100 * value) if value >= 0.01 else "{:.1f}%".format(100 * value)


def differential_name(axis, settings):
    """Law-Chaos with Law first, Evil-Good with Evil first, as in the paper."""
    names = settings["differentials"][axis]
    return names["first"] + " ⇔ " + names["second"]


def off_axis(record):
    """Degrees between the differential and its own archetype axis in the
    structure-danger plane: Traditionalist-Adventurer for Law-Chaos (0°),
    Angel-Demon for Evil-Good (90°)."""
    target = 0.0 if record["axis"] == "LAW_CHAOS" else 90.0
    difference = abs(record["plane_angle"] - target) % 180.0
    return min(difference, 180.0 - difference)


def tilt_toward(record):
    """Which way the Law or Good end leans off its axis, in words."""
    hero, demon, adventurer = record["mean"]
    if record["axis"] == "LAW_CHAOS":
        return "Angel" if demon < 0 else "Demon"
    return "Traditionalist" if adventurer < 0 else "Adventurer"


def hero_lean(record):
    hero = record["mean"][0]
    return "Hero" if hero > 0 else "Fool"


# ---------------------------------------------------------------------------
# Pieces

def compass_panel(element_id, title, attributes, note=""):
    attribute_text = " ".join('data-{}="{}"'.format(key, escape(value)) for key, value in attributes.items())
    lines = ['<figure class="dnd-figure">']
    if title:
        lines.append('<figcaption class="dnd-figure-title">{}</figcaption>'.format(title))
    lines.append('<div class="dnd-compass" id="{}" {}><svg aria-hidden="true"></svg></div>'.format(element_id, attribute_text))
    if note:
        lines.append('<p class="sub">{}</p>'.format(note))
    lines.append("</figure>")
    return "\n".join(lines)


def judge_key(settings):
    items = ['<span class="dnd-judge"><svg viewBox="-6 -6 12 12" class="dnd-marker j-{}"><use href="#dnd-{}"/></svg>{}</span>'.format(judge["key"], judge["symbol"], escape(judge["name"])) for judge in settings["judges"]]
    symbols = (
        '<svg class="dnd-symbols" aria-hidden="true"><defs>'
        '<circle id="dnd-circle" r="4"/>'
        '<rect id="dnd-square" x="-3.6" y="-3.6" width="7.2" height="7.2"/>'
        '<polygon id="dnd-triangle" points="0,-5 -4.7,3.6 4.7,3.6"/>'
        "</defs></svg>"
    )
    return symbols + '<div class="dnd-judges"><span class="kindlabel">Judges</span>' + "".join(items) + "</div>"


def numbers_table(records, settings, with_status=False):
    judges = settings["judges"]
    head = ["<th>Differential</th>", "<th>Angle</th>", "<th>Off its axis</th>", "<th>Hero share</th>", "<th>Agreement</th>"]
    head += ['<th class="adv">{}</th>'.format(escape(judge["short"])) for judge in judges]
    head += ['<th class="adv">Without {}</th>'.format(escape(judge["short"])) for judge in judges]
    rows = []
    for record in records:
        first, second = (record["law_good"], record["chaos_evil"]) if record["axis"] == "LAW_CHAOS" else (record["chaos_evil"], record["law_good"])
        cells = [
            "<td>{} ⇔ {}</td>".format(escape(first), escape(second)),
            "<td>{}</td>".format(degrees(record["plane_angle"])),
            "<td>{}</td>".format(degrees(off_axis(record))),
            "<td>{}</td>".format(percent(record["hero_share"])),
            "<td>{:.2f}</td>".format(record["min_pairwise_cos"]),
        ]
        cells += ['<td class="adv">{}</td>'.format(degrees(record["judge_angles"][judge["key"]])) for judge in judges]
        cells += ['<td class="adv">{}</td>'.format(degrees(record["without_judge_angles"][judge["key"]])) for judge in judges]
        rows.append("<tr>" + "".join(cells) + "</tr>")
    return (
        '<div class="dnd-table-wrap"><table class="dnd-table"><thead><tr>' + "".join(head) + "</tr></thead><tbody>"
        + "\n".join(rows) + "</tbody></table></div>"
    )


TABLE_NOTE = (
    "Angle: The judges' mean direction in the structure-danger plane, 0° along Traditionalist ⇔ Adventurer "
    "and 90° along Angel ⇔ Demon. Off its axis: Degrees from Traditionalist ⇔ Adventurer for Law ⇔ Chaos, from "
    "Angel ⇔ Demon for Evil ⇔ Good. Hero share: The part of the differential's squared length along Fool ⇔ Hero, "
    "out of the plane. Agreement: The smallest cosine between any two judges' directions (1 is identical)."
)
TABLE_NOTE_ADVANCED = "Each judge's own angle, and the mean angle with each judge left out in turn."


# ---------------------------------------------------------------------------
# Pages

def mappings_home(context):
    linker = context["linker"]
    settings = context["settings"]
    lines = ['<section class="intro"><h1>Mappings</h1><p>Other ways of sorting people and characters, mapped into the Ousiome and the Archetypome. '
             'Each framework is read in its own words, by more than one judge, and placed in the same space as the words and the characters.</p></section>']
    lines.append('<div class="cards main-cards">')
    lines.append('<a href="{}"><b>{}</b><span>The alignment chart, Law ⇔ Chaos across and Evil ⇔ Good up, is the structure-danger plane of the archetypes, turned a quarter.</span></a>'.format(
        escape(linker.mapping()), escape(settings["title"])))
    for item in settings["coming"]:
        lines.append('<div class="card-coming"><b>{}</b><span>{} To come.</span></div>'.format(escape(item["title"]), escape(item["text"])))
    lines.append("</div>")
    return {"title": "Mappings", "description": "Frameworks for people and characters mapped into the Ousiome and the Archetypome: Dungeons & Dragons first.", "content": "\n".join(lines), "home": True}


def citation_html(settings):
    """How to cite the D&D mapping: its Zenodo archive (all versions), shown
    only once config/mappings/dungeons_and_dragons.json has its DOI."""
    archive = settings.get("archive") or {}
    doi = archive.get("concept_doi")
    if not doi:
        return ""
    authors = archive["authors"]
    names = ", ".join("{} {}".format(person["given"], person["family"]) for person in authors)
    year = archive.get("year") or ""
    address = "https://doi.org/" + doi
    text = '{} ({}). <i>{}</i>. Zenodo. <a class="textlink" href="{}">{}</a>'.format(
        escape(names), escape(str(year)), escape(archive["title"]), escape(address), escape(address))
    bibtex_authors = " and ".join("{}, {}".format(person["family"], person["given"]) for person in authors)
    key = "{}{}telegnomics-of-dungeons-and-dragons-alignment-charts".format(authors[0]["family"].lower(), year)
    bibtex = "\n".join([
        "@misc{" + key + ",",
        "  author    = {" + bibtex_authors + "},",
        "  title     = {" + archive["title"].replace("&", "\\&") + "},",
        "  year      = {" + str(year) + "},",
        "  publisher = {Zenodo},",
        "  doi       = {" + doi + "},",
        "  url       = {" + address + "},",
        "}",
    ])
    return ('<section class="cite-block"><h2>How to cite</h2><p>{}</p>'
            '<details><summary>BibTeX</summary><pre>{}</pre></details></section>').format(text, escape(bibtex))


def cube_page(context):
    """The D&D opener: the cube of meaning and archetypes loses its outer
    slices, and the middle slice turns into the alignment chart (mappings-cube.js).
    The wording is a placeholder for Peter's own."""
    linker = context["linker"]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Dungeons &amp; Dragons</span></div>'
             '<h1 class="story-title">The alignment chart is a slice of meaning, turned</h1>'
             '<p class="cube-lede">The middle slice of the cube of meaning and archetypes, the structure-danger plane, '
             'turned face on and a quarter turn clockwise, is a three-by-three chart that corresponds to D&amp;D\'s alignment chart.</p></section>']
    lines.append('<figure class="cube-plate">'
                 '<svg id="cube-stage" data-analysis="{}" role="img" aria-label="Animation: the cube of meaning and archetypes becomes the rotated structure-danger plane, shown beside the D&amp;D alignment chart"></svg>'
                 '<div class="cube-controls"><button id="cube-play" type="button" aria-label="Play">Play</button>'
                 '<button id="cube-replay" type="button">Replay</button>'
                 '<input id="cube-scrub" type="range" min="0" max="1000" value="0" aria-label="Position in the animation"></div>'
                 '<p id="cube-step" aria-live="polite"></p></figure>'.format(escape(linker.mapping("analysis"))))
    entries = [
        ("analysis", "Analysis", "The analysis",
         "Three language models read Gygax\'s (1976) and the Player\'s Handbook\'s (2000) alignment poles and place them in the archetype space of 2,000 characters. Told by scrolling."),
        ("war-games", "History", "From war games to D&amp;D", "Prussian wargames to <i>Chainmail</i>."),
        ("alignment-chart", "History", "How the alignment chart grew", "From <i>Chainmail</i>\'s three boxes to the fifth edition, chart by chart."),
        ("sources", "Analysis", "The two sources side by side", "Gygax (1976) and the Player\'s Handbook (2000)."),
        ("gygax-pairs", "Analysis", "Gygax\'s thirteen antonym pairs", "Each pair placed in archetype space."),
        ("method", "Method", "How it was done", "How the judges were asked, and what is computed."),
    ]
    lines.append('<div class="cards main-cards cube-next">')
    for page, kind, title, text in entries:
        lines.append('<a href="{}"><span class="kindlabel">{}</span><b>{}</b><span>{}</span></a>'.format(escape(linker.mapping(page)), kind, title, text))
    lines.append("</div>")
    lines.append(citation_html(context["settings"]))
    return {
        "title": "Dungeons & Dragons",
        "description": "D&D's alignment chart is the structure-danger plane of the cube of meaning and archetypes, turned a quarter: an animation.",
        "content": "\n".join(lines),
        "scripts": ["mappings-cube.js"],
        "page_class": "storypage dndpage",
    }


def story_page(context):
    """The analysis, told by scrolling: one three-dimensional view stays in place while
    the steps scroll past, and each step turns it (mappings.js)."""
    linker = context["linker"]
    settings = context["settings"]
    results = context["results"]
    gygax = {record["axis"]: record for record in results["sources"]["gygax1976text"]["differentials"]}
    handbook = {record["axis"]: record for record in results["sources"]["phb3e2000"]["differentials"]}
    law, good = gygax["LAW_CHAOS"], gygax["GOOD_EVIL"]
    hb_law, hb_good = handbook["LAW_CHAOS"], handbook["GOOD_EVIL"]

    steps = [
        {
            "view": {"az": 45, "el": 26, "roll": 0}, "source": "gygax1976text", "chart": False,
            "heading": "Three dimensions of character",
            "text": [
                "The first three dimensions of the Archetypome run Fool ⇔ Hero, Angel ⇔ Demon, and Traditionalist ⇔ Adventurer. "
                "They match the Ousiome's power, danger, and structure.",
                "In 1976, Gary Gygax described D&D's four alignment poles, Law, Chaos, Good, and Evil, each with a list of words. "
                "Three language models read each pole as a character and placed it in these three dimensions. "
                "Each line joins a pair of opposite poles: Its two ends are the two poles.",
            ],
        },
        {
            "view": {"az": 90, "el": 0, "roll": 0}, "source": "gygax1976text", "chart": False,
            "heading": "Almost nothing along Fool ⇔ Hero",
            "text": [
                "Turn to look straight along Fool ⇔ Hero, and that dimension points out of the page.",
                "The two lines hardly change: Law ⇔ Chaos has {} of its squared length along Fool ⇔ Hero, and Evil ⇔ Good {}. "
                "Law leans a little toward the {}.".format(percent(law["hero_share"]), percent(good["hero_share"]), hero_lean(law)),
            ],
        },
        {
            "view": {"az": 90, "el": 0, "roll": 0}, "source": "gygax1976text", "chart": False, "plane": True,
            "heading": "The structure-danger plane",
            "text": [
                "What is left is the plane of Traditionalist ⇔ Adventurer and Angel ⇔ Demon, the Ousiome's structure and danger.",
                "Law ⇔ Chaos lies {} off Traditionalist ⇔ Adventurer. Evil ⇔ Good lies {} off Angel ⇔ Demon.".format(degrees(off_axis(law)), degrees(off_axis(good))),
            ],
        },
        {
            "view": {"az": 90, "el": 0, "roll": 90}, "source": "gygax1976text", "chart": True, "plane": True,
            "heading": "Turn it a quarter: The alignment chart",
            "text": [
                "Turn the plane a quarter clockwise. Angel comes to the top and Traditionalist to the left: Good up, Lawful left.",
                "This is the alignment chart. Lawful good is the Saint, chaotic good the Playful Angel, lawful evil the Martinet, and chaotic evil the Chaos Agent.",
            ],
        },
        {
            "view": {"az": 90, "el": 0, "roll": 90}, "source": "phb3e2000", "chart": True, "plane": True,
            "heading": "Twenty-four years later",
            "text": [
                "The third edition's Player's Handbook (2000) describes the four poles in paragraphs, not word lists. The same three judges read them.",
                "Evil ⇔ Good lands {} off Angel ⇔ Demon. Law ⇔ Chaos lands {} off Traditionalist ⇔ Adventurer, its Law end leaning toward the {}.".format(
                    degrees(off_axis(hb_good)), degrees(off_axis(hb_law)), tilt_toward(hb_law)),
            ],
        },
        {
            "view": {"az": 40, "el": 24, "roll": 0}, "source": "phb3e2000", "chart": False,
            "heading": "Back in three dimensions",
            "text": [
                "Turned back, the handbook's lines lie in the plane: Their Hero shares are {} and {}.".format(percent(hb_law["hero_share"]), percent(hb_good["hero_share"])),
                "Across thirty years of rules, D&D's alignments are the structure and danger of the characters they describe.",
            ],
        },
    ]

    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Analysis</span><span class="eyebrow-note">Scroll to turn the space</span></div>'
             '<h1 class="story-title">The alignment chart is in archetype space</h1>'
             '<p class="cube-lede">An analysis: three language models read D&amp;D\'s alignment poles, as Gygax (1976) and the Player\'s Handbook (2000) describe them, '
             'and place each pole among the archetype dimensions of 2,000 fictional characters.</p></section>']
    lines.append('<div class="oo-story dnd-story">')
    lines.append('<div class="oo-story-plot"><div class="dnd-turn" id="dnd-turn">'
                 '<div class="dnd-turn-head"><div class="dnd-source-toggle" role="group" aria-label="Source">'
                 '<button type="button" data-source="gygax1976text" aria-pressed="true">Gygax, 1976</button>'
                 '<button type="button" data-source="phb3e2000" aria-pressed="false">Handbook, 2000</button></div></div>'
                 '<svg id="dnd-turn-svg" aria-label="The three primary archetype dimensions, turning"></svg>'
                 + judge_key(settings) + "</div></div>")
    lines.append('<div class="oo-steps" id="dnd-steps">')
    for position, step in enumerate(steps, start=1):
        paragraphs = "".join("<p>{}</p>".format(escape(text)) for text in step["text"])
        state = {key: step[key] for key in ("view", "source", "chart") if key in step}
        state["plane"] = bool(step.get("plane"))
        lines.append('<section class="oo-step" data-step="{}" id="step-{}" data-state="{}"><span class="kindlabel">{} of {}</span><h2>{}</h2>{}</section>'.format(
            position, position, escape(json.dumps(state)), position, len(steps), escape(step["heading"]), paragraphs))
    lines.append('<section class="oo-step oo-step-end"><p>Where the chart came from: <a class="textlink" href="{}">From war games to D&amp;D</a> '
                 'and <a class="textlink" href="{}">how the alignment chart grew</a>.</p>'.format(
                     escape(linker.mapping("war-games")), escape(linker.mapping("alignment-chart"))))
    lines.append('<p>Next: <a class="textlink" href="{}">The two sources side by side</a>, '
                 '<a class="textlink" href="{}">Gygax\'s thirteen antonym pairs</a>, or <a class="textlink" href="{}">how it was done</a>.</p>'
                 '<p>Every character in the Archetypome can be seen on the alignment chart: Open any story\'s ousiogram, choose the D&amp;D cell, '
                 'and go down to <a class="textlink" href="{}">the Upside Down</a>.</p></section>'.format(
                     escape(linker.mapping("sources")), escape(linker.mapping("gygax-pairs")), escape(linker.mapping("method")),
                     escape(linker.part("archetypome", context["archetypome_present"], ARCHETYPOME_ADDRESS, "stories/"))))
    lines.append("</div></div>")
    lines.append(citation_html(settings))
    return {
        "title": "The analysis · Dungeons & Dragons",
        "description": "An analysis: D&D's alignment chart, Law ⇔ Chaos and Evil ⇔ Good, measured in archetype space, is the structure-danger plane turned a quarter.",
        "content": "\n".join(lines),
        "scripts": ["mappings-dnd-data.js"],
        "page_class": "storypage dndpage",
    }


def sources_page(context):
    settings = context["settings"]
    results = context["results"]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Dungeons &amp; Dragons</span></div>'
             '<h1 class="story-title">Two sources, one plane</h1></section>']
    lines.append('<section class="dnd-prose"><p>Each compass is the structure-danger plane in the alignment chart\'s orientation: Angel up, Traditionalist left. '
                 'Its ring carries the archetypes; outside it, the Ousiome\'s safe, dangerous, structured, and unstructured. '
                 'The heavy lines are the judges\' mean Law ⇔ Chaos and Evil ⇔ Good; the faint lines and markers are each judge.</p></section>')
    lines.append('<div class="dnd-pair-of-compasses">')
    for index, source in enumerate(settings["sources"]):
        lines.append(compass_panel("compass-" + source["key"], '<span class="letter">{}</span>{}'.format("AB"[index], escape(source["title"])), {"source": source["key"]}))
    lines.append("</div>")
    lines.append(judge_key(settings))
    for source in settings["sources"]:
        records = results["sources"][source["key"]]["differentials"]
        lines.append('<section class="panel dnd-source"><h2>{}</h2><p class="sub">{}. The judges read {}.</p>'.format(escape(source["title"]), escape(source["long_title"]), escape(source["what"])))
        lines.append(numbers_table(records, settings))
        if source.get("words"):
            lines.append('<div class="dnd-words">')
            for pole in ("Law", "Chaos", "Good", "Evil"):
                lines.append('<div><b>{}</b><span>{}</span></div>'.format(pole, escape(", ".join(source["words"][pole]))))
            lines.append("</div>")
            lines.append('<p class="sub">Gygax\'s words for each pole, in his order of increasing magnitude. The judges also read his sentences on each pole.</p>')
        lines.append("</section>")
    lines.append('<p class="sub">{}</p><p class="sub adv">{}</p>'.format(escape(TABLE_NOTE), escape(TABLE_NOTE_ADVANCED)))
    return {
        "title": "Gygax and the Player's Handbook · Dungeons & Dragons",
        "description": "Law ⇔ Chaos and Evil ⇔ Good from Gygax (1976) and the Player's Handbook (2000), placed in archetype space by three judges.",
        "content": "\n".join(lines),
        "scripts": ["mappings-dnd-data.js"],
        "page_class": "dndpage",
    }


def pairs_page(context):
    settings = context["settings"]
    results = context["results"]
    pairs = results["gygax_pairs"]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Dungeons &amp; Dragons</span></div>'
             '<h1 class="story-title">Gygax\'s thirteen antonym pairs</h1></section>']
    lines.append('<section class="dnd-prose"><p>From the word lists of his 1976 essay, Gygax\'s clear opposites: Eight for Law ⇔ Chaos and five for Evil ⇔ Good. '
                 'Each pair was read by the same three judges, as two ends of one semantic differential.</p></section>')
    groups = [("LAW_CHAOS", "Law-Chaos mapping onto archetype space"), ("GOOD_EVIL", "Evil-Good mapping onto archetype space")]
    number = 0
    for axis, heading in groups:
        lines.append('<h2 class="dnd-group">{}</h2><div class="dnd-grid">'.format(escape(heading)))
        for index, record in enumerate(pairs):
            if record["axis"] != axis:
                continue
            number += 1
            first, second = (record["law_good"], record["chaos_evil"]) if axis == "LAW_CHAOS" else (record["chaos_evil"], record["law_good"])
            lines.append(compass_panel("pair-{}".format(index), '<span class="letter">{}</span>{} ⇔ {}'.format(number, escape(first), escape(second)),
                                       {"pair": str(index), "size": "small"}))
        lines.append("</div>")
    lines.append(judge_key(settings))
    lines.append('<section class="panel">' + numbers_table(pairs, settings) + "</section>")
    lines.append('<p class="sub">{}</p><p class="sub adv">{}</p>'.format(escape(TABLE_NOTE), escape(TABLE_NOTE_ADVANCED)))
    return {
        "title": "Gygax's antonym pairs · Dungeons & Dragons",
        "description": "Gygax's 13 antonym pairs from 1976, each placed in archetype space by three judges.",
        "content": "\n".join(lines),
        "scripts": ["mappings-dnd-data.js"],
        "page_class": "dndpage",
    }


def method_page(context):
    settings = context["settings"]
    linker = context["linker"]
    judges = ", ".join(judge["name"] for judge in settings["judges"])
    paragraphs = [
        ("The judges", "{}, all run on {}. Each judge was asked once per prompt.".format(judges, settings["run_date"])),
        ("What they were given", "The three primary archetype dimensions, each as a semantic differential between two archetypes with its descriptor words, a one-line gloss, and the traits most aligned with it, "
         "and the instruction that the three are orthogonal, so a vector has one component along each."),
        ("What they were asked", "For each pole (Law, Chaos, Good, Evil), to imagine the character described and give the vector from an average character to that character: "
         "Three signed components from -100 to 100, the largest set to ±100. Only the direction is used. For each of Gygax's antonym pairs, the vector from one word's character to the other's."),
        ("Differentials", "A judge's Law ⇔ Chaos is the difference of its unit Law and Chaos vectors, made unit length again; Evil ⇔ Good likewise. "
         "The judges' mean is the mean of their three unit differentials, made unit length. A differential has no direction: Both ends are drawn."),
        ("Angles", "A differential's angle is its direction in the structure-danger plane: 0° along Traditionalist ⇔ Adventurer, 90° along Angel ⇔ Demon, taken between 0° and 180°."),
        ("Hero share", "The square of a unit differential's Fool ⇔ Hero component: The part of its squared length out of the structure-danger plane."),
        ("Agreement", "The smallest cosine between any two judges' differentials. Leaving each judge out in turn, the mean angle of the other two shows how much one judge moves the result."),
        ("The chart's orientation", "The alignment chart puts Good at the top and Lawful at the left. In archetype space that is Angel up and Traditionalist left: "
         "Looking along Fool ⇔ Hero, then turning the plane a quarter clockwise. It is a turn, not a mirror image."),
    ]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Dungeons &amp; Dragons</span></div>'
             '<h1 class="story-title">How it was done</h1></section>']
    lines.append('<section class="dnd-prose dnd-method">')
    for heading, text in paragraphs:
        lines.append("<h2>{}</h2><p>{}</p>".format(escape(heading), escape(text)))
    lines.append('<p class="sub">The prompts and every judge\'s answers are in the paper\'s supplementary material. Back to <a class="textlink" href="{}">the analysis</a>.</p>'.format(escape(linker.mapping("analysis"))))
    lines.append("</section>")
    return {
        "title": "Method · Dungeons & Dragons",
        "description": "How three LLM judges placed D&D's alignment poles in archetype space, and what is computed from their answers.",
        "content": "\n".join(lines),
        "page_class": "dndpage",
    }


def rich(text):
    """Escape text, then turn *words* into italics (book and game titles)."""
    escaped = escape(text)
    parts = escaped.split("*")
    out = []
    for index, part in enumerate(parts):
        out.append("<i>{}</i>".format(part) if index % 2 == 1 else part)
    return "".join(out)


def war_games_page(context):
    """From war games to D&D: the paper's history of wargaming, as dated entries."""
    linker = context["linker"]
    entries = [
        ("c. 1780", "Prussia: Chess grows into a wargame", [
            "Chess served in part as the basis for modern tabletop wargames.",
            "Originating in Prussia around 1780, wargames were designed to help instruct students in military strategy, but were also successfully marketed to the public.",
            "The first wargame boards were square-tiled like chess, but much larger and coded for terrain (rivers, mountains). "
            "Pieces were groups instead of individuals—coarse-grained—(infantry instead of a pawn), and movements were more realistic.",
            "Over the next hundred years, Prussian wargames would become sophisticated and increasingly of value in real war.",
        ], None),
        ("1870–1871", "The Franco-Prussian War", [
            "After Prussia's victory in the Franco-Prussian War, the practice of wargaming spread around the world.",
        ], None),
        ("1881", "Robert Louis Stevenson's attic", [
            "Two famous authors would advance wargames outside of the military.",
            "Robert Louis Stevenson is credited with introducing physical toy soldiers in 1881 with his friend Lloyd Osbourne.",
            "With an attic as a board, attacks were now physical (popguns), troop morale was a variable, and Stevenson even created in-world newspapers "
            "with blistering critiques of Generals Stevenson and Osbourne to form game narratives.",
            "Toy soldiers still represented more than one in-game soldier but could be viewed as a partial move back to the individual characters of chess.",
        ], None),
        ("1913", "H. G. Wells, *Little Wars*", [
            "H. G. Wells would later make each toy soldier an individual, codifying his own rules for miniature wargaming in *Little Wars*, which would become widely adopted.",
            "The full title was “Little Wars: a game for boys from twelve years of age to one hundred and fifty and for that more intelligent sort of girl who likes boys' games and books.”",
            "From there, miniature wargames would develop in modern and historic settings.",
        ], None),
        ("1950s–1960s", "Fantasy at the edges", [
            "In the late 1950s and 1960s, notions and rule sets for fantasy based wargames with maps of, for example, ‘Tolkia’ and ‘Hyboria’ started to emerge, though much was unpublished.",
        ], None),
        ("1966", "*Middle Earth II*", [
            "In the US, fantasy variants of *Diplomacy* were developed, and at least one was commercially realized: ‘Middle Earth II’ in 1966.",
        ], None),
        ("1970", "Leonard Patt's ‘Rules for Middle-earth’", [
            "And in 1970, Leonard Patt wrote up ‘Rules for Middle-earth’ based on a highly successful Tolkien-based miniature wargame played at the New England Wargamer's Association's annual event.",
        ], None),
        ("1971", "Gygax and Perren, *Chainmail*", [
            "All of these explorations presaged and influenced the 1971 miniature wargame *Chainmail* by Gary Gygax and Jeff Perren.",
            "*Chainmail* was still primarily a medieval wargame with the rules optionally extended by “The fantasy supplement,” "
            "with which a player could “refight the epic struggles related by J.R.R. Tolkien, Robert E. Howard, and other fantasy writers.”",
            "While the creatures and mechanics described in *Chainmail* could be attributed to many authors and folklore traditions, four authors were explicitly invoked: "
            "J. R. R. Tolkien, Robert E. Howard, Poul Anderson, and Michael Moorcock.",
            "But it would be the stories of Anderson and Moorcock from which the concept of alignment would first arrive in a game. "
            "Under the heading “GENERAL LINE UP,” Gygax and Perren grouped creatures into three categories:",
        ], "lineup"),
        ("1974", "*Dungeons & Dragons*", [
            "Three years after *Chainmail*, Gygax and Arneson would publish *Dungeons & Dragons* (D&D).",
            "Apart from the fantasy setting, D&D also departed from armies-at-war as a role-playing game oriented around a small group of players taking on heroic quests, "
            "combining strategy and, famously, chance through many-sided dice.",
            "This secondariness of fantasy had tracked with a general antipathy and derision directed by the traditional wargame community towards fantasy-based wargames. "
            "D&D would show that with well constructed rules, non-reality wargames could and would thrive.",
        ], "dnd"),
    ]
    asides = {
        "lineup": [
            '<div class="wg-lineup"><div class="law"><b>LAW</b>Hobbits, Dwarves, Gnomes, …</div>'
            '<div class="neutral"><b>NEUTRAL</b>Sprites, Pixies, Elves, …</div>'
            '<div class="chaos"><b>CHAOS</b>Goblins, Kobolds, Orcs, …</div></div>',
            '<p>In the game, alignment governs general behavior and mostly holds at the level of species. '
            'A few characters and creatures appear in two categories: Wizards fall under LAW and CHAOS, and giants under NEUTRAL and CHAOS.</p>',
            '<p class="wg-aside">In any group that endures for sufficiently long enough and formalizes its own rules and culture, an aversion to change will be entailed. '
            'Even ones where grown people play miniature wargames with toy soldiers.</p>',
        ],
        "dnd": [
            '<p class="wg-aside">In 1975, the third edition of <i>Chainmail</i>\'s fantasy supplement pointed to the by-then published D&amp;D: '
            '<span class="wg-quote">“The dedicated fantasy enthusiast should consult the TSR publication.”</span> '
            'The back page: <span class="wg-quote">“DUNGEONS &amp; DRAGONS … 3 booklets, boxed $10.00.”</span></p>',
        ],
    }
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Dungeons &amp; Dragons</span><span class="eyebrow-note">History</span></div>'
             '<h1 class="story-title">From war games to Dungeons &amp; Dragons</h1></section>']
    lines.append('<section class="wg-intro"><p>Go and chess, two of the world\'s most popular games, are highly abstracted wargames. '
                 'For physicists, these games can be viewed as toy models of war. '
                 'One of the powers of toy models is to lay bare how system dynamics might emerge from simple rules of interaction.</p>'
                 '<p class="wg-aside">Arguably, all competitive games are distilled versions of war. Players must defeat each other even if by being first to achieve a condition '
                 'or simply outlasting their competitors. Mahjong, Monopoly, and Hungry Hippos.</p></section>')
    lines.append('<div class="wg-timeline">')
    for year, heading, paragraphs, aside in entries:
        body = "".join("<p>{}</p>".format(rich(text)) for text in paragraphs)
        if aside:
            body += "".join(asides[aside])
        lines.append('<div class="wg-entry"><div class="wg-year">{}</div><div class="wg-text"><h2>{}</h2>{}</div></div>'.format(escape(year), rich(heading), body))
    lines.append("</div>")
    lines.append('<section class="wg-intro"><p>Next: <a class="textlink" href="{}">How the alignment chart grew from <i>Chainmail</i>\'s three boxes</a>, '
                 'and <a class="textlink" href="{}">where it sits in archetype space</a>.</p></section>'.format(
                     escape(linker.mapping("alignment-chart")), escape(linker.mapping("analysis"))))
    sources = [
        "J. C. L. Hellwig, the first Prussian wargame, 1780.",
        "R. L. Stevenson, on the attic wargames with Lloyd Osbourne, published 1898.",
        "H. G. Wells, <i>Little Wars</i>, 1913.",
        "G. Gygax and J. Perren, <i>Chainmail</i>, 1971; third edition 1975.",
        "G. Gygax and D. Arneson, <i>Dungeons &amp; Dragons</i>, 1974.",
        "N. Freeman, <i>The Complete Book of Wargames</i>, 1980.",
        "J. Peterson's histories of wargaming and the origins of D&amp;D.",
    ]
    lines.append('<section class="wg-sources"><b>Sources</b><ul>' + "".join("<li>{}</li>".format(item) for item in sources) + "</ul>"
                 "<p>Text from the paper's history of wargames.</p></section>")
    return {
        "title": "From war games to D&D · Dungeons & Dragons",
        "description": "From Prussian wargames and H. G. Wells's Little Wars to Chainmail and Dungeons & Dragons: where alignment came from.",
        "content": "\n".join(lines),
        "page_class": "dndpage",
    }


def alignment_chart_page(context):
    """The alignment chart, 1953 to the present: a scrolling story whose chart
    morphs from edition to edition (evolution.js), ending with all nine."""
    linker = context["linker"]
    evolution = context["evolution"]
    texts = [
        [
            "Before D&D, two fantasy writers set Law against Chaos.",
            "Poul Anderson, whose *Three Hearts and Three Lions* coupled a parallel universe fantasy with the Second World War, cast Law as ordered civilization "
            "against Chaos, those who would want an individuated existence with no hierarchies of authority.",
            "Michael Moorcock built a complex multiverse fantasy around Law and Chaos with a third mixed state: Cosmic Balance.",
            "Taking inspiration from Anderson and Moorcock, and though they did not yet use the word, Gygax and Perren instantiated Law ⇔ Chaos alignment into *Chainmail*'s fantasy supplement: "
            "Every creature is LAW, NEUTRAL, or CHAOS.",
        ],
        [
            "Three years after *Chainmail*, Gygax and Arneson published *Dungeons & Dragons*.",
            "Now using the term alignment, the first edition of D&D required players to choose from three ‘stances’ in building their characters: “Law, Netrality [sic], or Chaos.”",
            "Like *Chainmail*, creatures and monsters were given fixed alignments, with a few spanning two categories.",
        ],
        [
            "Two years later, Gygax published a short essay in *The Strategic Review* where he first laid out the two dimensional plane of alignment, Law ⇔ Chaos across and Evil ⇔ Good up.",
            "He observes a widespread conflation of ‘lawful’ with ‘good’ and ‘chaotic’ with ‘evil’, one he himself had shared. Law and Chaos, he writes, are “neither good nor evil in their definitions.”",
            "But even though Gygax locates creatures throughout the 2-d alignment space, he sees only 5 alignments: Lawful-good, chaotic-good, neutral, lawful-evil, and chaotic-evil. "
            "Gygax did not register the axes themselves as alignments.",
        ],
        [
            "In 1977, the D&D rules were revised for the first time, and the game split into basic and advanced.",
            "John Eric Holmes, a speculative fiction author and associate professor of Neurology at the University of Southern California, edited the basic rule set, "
            "and directly incorporated Gygax's 1976 5-category alignment.",
            "The minor adjustment of the neutral square to a circle pushes away somewhat from being anchored by the axes.",
        ],
        [
            "Gygax wrote the rules for Advanced D&D spread across three books, appearing over two years: *Monster Manual* (1977), *Players Handbook* (1978), and *Dungeon Masters Guide* (1979).",
            "An initial taxonomy of alignments appears in the *Monster Manual* via its stat blocks.",
            "In the introduction, Gygax leaves out lawful-neutral and chaotic-neutral as possible alignments. "
            "Lawful or chaotic, crossed with good or evil, gives four alignments; neutral, standing alone or modified by good or evil, gives three more.",
        ],
        [
            "The 1977 *Monster Manual* has 362 types and subtypes of all kinds of creatures. Most are neutral, and there are no lawful-neutral or chaotic-neutral creatures.",
            "Yes, well done, good question in the back about the Su-monster: It *was* listed as chaotic in MM1977, but was later corrected to chaotic-evil in D&D 2e.",
            "In the new editions of *Monster Manuals* that followed, the evolving bestiary of D&D creatures generally became more and more aligned with evil. You know, monsters.",
            "NOTE:Disc area is linear in count. Tabulated with Claude and cross-checked with ChatGPT.",
        ],
        [
            "In 1981, the Basic D&D rules were updated with the alignment space reverting to that of original D&D: Lawful, neutral, and chaotic.",
            "But rather than leave the good ⇔ evil dimension aside, the rules reverted to the conflations that Gygax had argued against, lawful with good and chaotic with evil.",
            "So while the alignments were listed as lawful, neutral, and chaotic, they were effectively lawful-good, neutral, and chaotic-evil: A diagonal on Gygax's 2-d framework. "
            "This conceptual collapse would remain in the basic rules over the next two decades.",
        ],
        [
            "In 2000, the levels of basic and advanced rules were replaced by a single rule system.",
            "It is at this stage that Gygax's 1976 alignment framework is finally realized in the modern 3 × 3 chart.",
            "The nine alignments are given full descriptions with shorthand names such as “crusader” for lawful-good, “free spirit” for chaotic-neutral, and “malefactor” for neutral-evil.",
        ],
        [
            "It would seem that D&D's alignment framework had been resolved and settled after 26 years. But the fourth edition introduced a strange new alignment framework, "
            "tracing a disordered path through the background 2-d framework:",
            "LIST",
            "Distinguished among the D&D alignment charts, the 4e is one that could be identified as chaotic-evil. There can be no Leeroy Jenkins in a world without chaotic-good.",
        ],
        [
            "After the excursion of the fourth edition into a peculiar place in the space of alignment charts, D&D returned once again, and seemingly finally, "
            "to the full realization of Gygax's proposed 1976 framework,",
            "the one which Gygax himself did not entirely comprehend.",
        ],
    ]
    fourth = ["Good: Freedom and kindness.", "Lawful good: Civilization and order.", "Evil: Tyranny and hatred.",
              "Chaotic evil: Entropy and destruction.", "Unaligned: Having no alignment; not taking a stand."]

    charts = evolution["charts"]
    first = charts[0]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Story</span><span class="eyebrow-note">Scroll through seventy years</span></div>'
             '<h1 class="story-title">How the alignment chart grew</h1></section>']
    lines.append('<div class="oo-story evo-story">')
    lines.append('<div class="oo-story-plot"><div class="evo-panel">'
                 '<div class="evo-head"><span class="letter" id="evo-letter">{}</span><span id="evo-title">{}</span></div>'
                 '<svg id="evo-time" aria-hidden="true"></svg>'
                 '<svg id="evo-chart" role="img" aria-label="The D&amp;D alignment chart, changing from edition to edition"></svg>'
                 "</div></div>".format(escape(first["letter"]), escape(first["title"])))
    lines.append('<div class="oo-steps" id="evo-steps">')
    for position, (chart, paragraphs) in enumerate(zip(charts, texts), start=1):
        body = []
        for text in paragraphs:
            if text.startswith("NOTE:"):
                body.append('<p class="evo-note">{}</p>'.format(rich(text[len("NOTE:"):])))
                continue
            if text == "LIST":
                body.append('<ul class="evo-list">' + "".join("<li>{}</li>".format(escape(item)) for item in fourth) + "</ul>")
            else:
                body.append("<p>{}</p>".format(rich(text)))
        step_class = "oo-step evo-step-counted" if chart.get("counts") else "oo-step"
        lines.append('<section class="{}" data-step="{}" id="step-{}"><span class="kindlabel">{} of {}</span><h2>{}</h2>{}</section>'.format(
            step_class, position, position, position, len(charts), escape(chart.get("step_title", chart["title"])), "".join(body)))
    lines.append("</div></div>")

    lines.append('<section class="evo-composite-wrap"><h2>Nine charts, 1953 to the present</h2>'
                 '<p class="sub">Shaded boxes are the alignments an edition has; on the full grid, grey names are the ones it lacks. Choose a chart to go back to its step.</p>'
                 '<div class="evo-composite" id="evo-composite">')
    for index, chart in enumerate(charts):
        if chart.get("composite") is False:
            continue
        lines.append('<a class="evo-cell" data-index="{}" href="?step={}" aria-label="{}">'
                     '<div class="evo-cell-title"><span class="letter">{}</span><span>{}</span></div>'
                     '<svg aria-hidden="true"></svg>'
                     '<div class="evo-cell-short">{}<br>{}</div></a>'.format(
                         index, index + 1, escape(chart["title"]), escape(chart["letter"]), escape(chart["title"]),
                         escape(str(chart["years"][0])), escape(chart["short"])))
    lines.append("</div></section>")
    lines.append('<section class="dnd-prose"><p>Next: <a class="textlink" href="{}">Where the chart sits in archetype space</a>, '
                 'or back to <a class="textlink" href="{}">the war games it came from</a>.</p>'
                 '<p class="sub">Text from the paper\'s history of alignment; the charts are its Figure, panels A to I.</p></section>'.format(
                     escape(linker.mapping("analysis")), escape(linker.mapping("war-games"))))
    return {
        "title": "How the alignment chart grew · Dungeons & Dragons",
        "description": "The D&D alignment chart from Anderson, Moorcock, and Chainmail to the fifth edition: nine charts, morphing from one to the next.",
        "content": "\n".join(lines),
        "scripts": ["mappings-evolution-data.js", "evolution.js"],
        "page_class": "storypage dndpage",
    }


# ---------------------------------------------------------------------------
# Rendering

def render(page, kind, depth, context, shell):
    linker = Linker(depth, context["offline"], context["settings"]["slug"])
    context["linker"] = linker
    built = page()
    home = bool(built.get("home"))
    head_assets = '<link rel="stylesheet" href="{}">\n<link rel="stylesheet" href="{}">\n<link rel="stylesheet" href="{}">'.format(
        linker.asset("site.css"), linker.asset("telegnomics.css"), linker.asset("mappings.css"))
    names = ["site.js"] + built.get("scripts", []) + ["mappings.js"]
    body_assets = "\n".join('<script src="{}"></script>'.format(linker.asset(name)) for name in names)
    # The D&D pages' section links belong to the D&D pages; the Mappings main
    # page, a list of mappings, has none.
    links = [] if home else [
        ("Mappings", linker.home()),
        ("D&D", linker.mapping()),
        ("Analysis", linker.mapping("analysis")),
        ("War games", linker.mapping("war-games")),
        ("Alignment chart", linker.mapping("alignment-chart")),
        ("Sources", linker.mapping("sources")),
        ("Gygax's pairs", linker.mapping("gygax-pairs")),
        ("Method", linker.mapping("method")),
    ]
    nav = site_shell.nav_html(links)
    values = {
        "title": escape(built["title"] + ("" if home else " · Mappings")),
        "description": escape(built["description"]),
        "head_assets": head_assets,
        "body_assets": body_assets,
        "kind": kind,
        "root": "../" * depth,
        "offline": "true" if context["offline"] else "false",
        "address_mode": "query",
        "page_class": built.get("page_class", "indexpage"),
        "url_home": linker.root() if home else linker.home(),
        "brand": site_shell.brand_html(linker.root()) if home else site_shell.brand_html(linker.root(), "Mappings", linker.home()),
        "brand_class": "brand" if home else "brand stacked",
        "nav": nav,
        "content": built["content"],
        "footer": context["footer"],
    }
    return site_shell.fill(shell, values)


def data_file(settings, results):
    payload = {
        "judges": settings["judges"],
        "differentials": settings["differentials"],
        "sources": {source["key"]: dict(results["sources"][source["key"]], title=source["title"]) for source in settings["sources"]},
        "pairs": results["gygax_pairs"],
        "archetypes": {
            "poles": [["Fool", "Hero"], ["Angel", "Demon"], ["Traditionalist", "Adventurer"]],
            "corners": {"Traditionalist-Angel": "Saint", "Adventurer-Angel": "Playful Angel", "Adventurer-Demon": "Chaos Agent", "Traditionalist-Demon": "Martinet"},
        },
        "ousiome": {"poles": [["weak", "powerful"], ["safe", "dangerous"], ["structured", "unstructured"]]},
    }
    return "window.DND_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n"


def build(out, offline, root=None, quiet=False):
    """Write the Mappings pages and the Telegnomics main page into out."""
    root = root or archetypome.ROOT
    with open(os.path.join(root, "config", "mappings", "dungeons_and_dragons.json"), encoding="utf-8") as handle:
        settings = json.load(handle)
    with open(os.path.join(root, "config", "mappings", "dungeons_and_dragons_results.json"), encoding="utf-8") as handle:
        results = json.load(handle)
    with open(os.path.join(root, "config", "mappings", "alignment_evolution.json"), encoding="utf-8") as handle:
        evolution = json.load(handle)

    template = read_text("templates", "page.html")
    shell = site_shell.part_shell(template, "mappings")
    version_line = "Telegnomics build {}, Mappings build {}, {}.".format(archetypome.BUILD_VERSION, MAPPINGS_BUILD_VERSION, datetime.date.today().isoformat())
    about = "Frameworks for people and characters, read in their own words by three LLM judges and placed in the archetype space of 2,000 fictional characters."
    context = {
        "settings": settings,
        "results": results,
        "evolution": evolution,
        "offline": offline,
        "archetypome_present": os.path.exists(os.path.join(out, "archetypome", "index.html")),
        "footer": site_shell.footer_html(about, [("Archetypometrics", "https://compstorylab.org/archetypometrics/"), ("Computational Story Lab", "https://compstorylab.org/")], version_line),
    }

    for name in ("site.css", "site.js", "telegnomics.css", "mappings.css", "mappings.js", "evolution.js", "mappings-cube.js"):
        write_text(os.path.join(out, "assets", name), read_text("templates", "assets", name))
    write_text(os.path.join(out, "assets", "mappings-dnd-data.js"), data_file(settings, results))
    write_text(os.path.join(out, "assets", "mappings-evolution-data.js"),
               "window.EVOLUTION_DATA = " + json.dumps({key: evolution[key] for key in ("time_axis", "names", "charts")}, ensure_ascii=False, separators=(",", ":")) + ";\n")

    slug = settings["slug"]
    pages = [
        (["mappings", "index.html"], "", 1, lambda: mappings_home(context)),
        (["mappings", slug, "index.html"], "mapping", 2, lambda: cube_page(context)),
        (["mappings", slug, "analysis", "index.html"], "mapping", 3, lambda: story_page(context)),
        (["mappings", slug, "war-games", "index.html"], "mapping", 3, lambda: war_games_page(context)),
        (["mappings", slug, "alignment-chart", "index.html"], "mapping", 3, lambda: alignment_chart_page(context)),
        (["mappings", slug, "sources", "index.html"], "mapping", 3, lambda: sources_page(context)),
        (["mappings", slug, "gygax-pairs", "index.html"], "mapping", 3, lambda: pairs_page(context)),
        (["mappings", slug, "method", "index.html"], "mapping", 3, lambda: method_page(context)),
    ]
    for path_parts, kind, depth, page in pages:
        write_text(os.path.join(out, *path_parts), render(page, kind, depth, context, shell))

    site_shell.main_page(out, template, read_text("templates", "assets", "telegnomics.css"), offline, version_line,
                         {"archetypome": ARCHETYPOME_ADDRESS, "ousiome": OUSIOME_ADDRESS})
    if not quiet:
        print("wrote", len(pages), "Mappings pages and the Telegnomics main page to", out)
    return len(pages)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--offline", action="store_true", help="links end in index.html, for browsing from a folder")
    arguments = parser.parse_args()
    build(arguments.out, arguments.offline)


if __name__ == "__main__":
    main()
