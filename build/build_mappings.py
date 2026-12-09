"""Build the Mappings pages: frameworks mapped into the Ousiome and the Archetypome.

Usage, for the Mappings alone (with the Telegnomics main page):
    python3 build/build_mappings.py --out site
    python3 build/build_mappings.py --out site-offline --offline

build/build_site.py calls build() here, so one command builds the whole site.
The Mappings need no data folder: the numbers they show are small and are kept
in config/mappings/ (see build/import_dnd_results.py).

    mappings/                                       main page: one card per mapping
    mappings/dungeons-and-dragons/                  a scrolling story: from the archetype frame
                                                    to the alignment chart; ?step=3
    mappings/dungeons-and-dragons/sources/          Gygax (1976) and the Player's Handbook (2000)
    mappings/dungeons-and-dragons/gygax-pairs/      Gygax's 13 antonym pairs
    mappings/dungeons-and-dragons/method/           how the judges were asked, and what is computed

The page shell, stylesheet, and script are the Archetypome's (templates/page.html,
site.css, site.js); the Mappings add mappings.css and mappings.js.

Work in progress (build 001): the pages build and carry their text and tables,
but mappings.js (the turning view and the compasses) and mappings.css are not
written yet, the Telegnomics main page does not list the Mappings yet, and
build/build_site.py does not call this build yet.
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

MAPPINGS_BUILD_VERSION = "001"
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
    "Angle: the judges' mean direction in the structure-danger plane, 0° along Traditionalist ⇔ Adventurer "
    "and 90° along Angel ⇔ Demon. Off its axis: degrees from Traditionalist ⇔ Adventurer for Law ⇔ Chaos, from "
    "Angel ⇔ Demon for Evil ⇔ Good. Hero share: the part of the differential's squared length along Fool ⇔ Hero, "
    "out of the plane. Agreement: the smallest cosine between any two judges' directions (1 is identical)."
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


def story_page(context):
    """A story told by scrolling: one three-dimensional view stays in place while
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
                "Each line joins a pair of opposite poles: its two ends are the two poles.",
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
            "heading": "Turn it a quarter: the alignment chart",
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
                "Turned back, the handbook's lines lie in the plane: their Hero shares are {} and {}.".format(percent(hb_law["hero_share"]), percent(hb_good["hero_share"])),
                "Across thirty years of rules, D&D's alignments are the structure and danger of the characters they describe.",
            ],
        },
    ]

    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Story</span><span class="eyebrow-note">Scroll to turn the space</span></div>'
             '<h1 class="story-title">The alignment chart is in archetype space</h1></section>']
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
    lines.append('<section class="oo-step oo-step-end"><p>Next: <a class="textlink" href="{}">the two sources side by side</a>, '
                 '<a class="textlink" href="{}">Gygax\'s thirteen antonym pairs</a>, or <a class="textlink" href="{}">how it was done</a>.</p>'
                 '<p>Every character in the Archetypome can be seen on the alignment chart: open any story\'s ousiogram, choose the D&amp;D cell, '
                 'and go down to <a class="textlink" href="{}">the Upside Down</a>.</p></section>'.format(
                     escape(linker.mapping("sources")), escape(linker.mapping("gygax-pairs")), escape(linker.mapping("method")),
                     escape(linker.part("archetypome", context["archetypome_present"], ARCHETYPOME_ADDRESS, "stories/"))))
    lines.append("</div></div>")
    return {
        "title": "Dungeons & Dragons",
        "description": "D&D's alignment chart, Law ⇔ Chaos and Evil ⇔ Good, is the structure-danger plane of archetype space, turned a quarter.",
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
    lines.append('<section class="dnd-prose"><p>From the word lists of his 1976 essay, Gygax\'s clear opposites: eight for Law ⇔ Chaos and five for Evil ⇔ Good. '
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
         "three signed components from -100 to 100, the largest set to ±100. Only the direction is used. For each of Gygax's antonym pairs, the vector from one word's character to the other's."),
        ("Differentials", "A judge's Law ⇔ Chaos is the difference of its unit Law and Chaos vectors, made unit length again; Evil ⇔ Good likewise. "
         "The judges' mean is the mean of their three unit differentials, made unit length. A differential has no direction: both ends are drawn."),
        ("Angles", "A differential's angle is its direction in the structure-danger plane: 0° along Traditionalist ⇔ Adventurer, 90° along Angel ⇔ Demon, taken between 0° and 180°."),
        ("Hero share", "The square of a unit differential's Fool ⇔ Hero component: the part of its squared length out of the structure-danger plane."),
        ("Agreement", "The smallest cosine between any two judges' differentials. Leaving each judge out in turn, the mean angle of the other two shows how much one judge moves the result."),
        ("The chart's orientation", "The alignment chart puts Good at the top and Lawful at the left. In archetype space that is Angel up and Traditionalist left: "
         "looking along Fool ⇔ Hero, then turning the plane a quarter clockwise. It is a turn, not a mirror image."),
    ]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Dungeons &amp; Dragons</span></div>'
             '<h1 class="story-title">How it was done</h1></section>']
    lines.append('<section class="dnd-prose dnd-method">')
    for heading, text in paragraphs:
        lines.append("<h2>{}</h2><p>{}</p>".format(escape(heading), escape(text)))
    lines.append('<p class="sub">The prompts and every judge\'s answers are in the paper\'s supplementary material. Back to <a class="textlink" href="{}">the story</a>.</p>'.format(escape(linker.mapping())))
    lines.append("</section>")
    return {
        "title": "Method · Dungeons & Dragons",
        "description": "How three LLM judges placed D&D's alignment poles in archetype space, and what is computed from their answers.",
        "content": "\n".join(lines),
        "page_class": "dndpage",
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
    nav = site_shell.nav_html([
        ("Mappings", linker.home()),
        ("D&D story", linker.mapping()),
        ("Sources", linker.mapping("sources")),
        ("Gygax's pairs", linker.mapping("gygax-pairs")),
        ("Method", linker.mapping("method")),
    ])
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

    template = read_text("templates", "page.html")
    shell = site_shell.part_shell(template, "mappings")
    version_line = "Telegnomics build {}, Mappings build {}, {}.".format(archetypome.BUILD_VERSION, MAPPINGS_BUILD_VERSION, datetime.date.today().isoformat())
    about = "Frameworks for people and characters, read in their own words by three LLM judges and placed in the archetype space of 2,000 fictional characters."
    context = {
        "settings": settings,
        "results": results,
        "offline": offline,
        "archetypome_present": os.path.exists(os.path.join(out, "archetypome", "index.html")),
        "footer": site_shell.footer_html(about, [("Archetypometrics", "https://compstorylab.org/archetypometrics/"), ("Computational Story Lab", "https://compstorylab.org/")], version_line),
    }

    for name in ("site.css", "site.js", "telegnomics.css", "mappings.css", "mappings.js"):
        write_text(os.path.join(out, "assets", name), read_text("templates", "assets", name))
    write_text(os.path.join(out, "assets", "mappings-dnd-data.js"), data_file(settings, results))

    slug = settings["slug"]
    pages = [
        (["mappings", "index.html"], "", 1, lambda: mappings_home(context)),
        (["mappings", slug, "index.html"], "mapping", 2, lambda: story_page(context)),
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
