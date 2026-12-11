"""Build the Mythome's pages: stories, and how they move through the space of meaning.

Usage, for the Mythome alone (with the Telegnomics main page):
    python3 build/build_mythome.py --out site
    python3 build/build_mythome.py --out site-offline --offline

build/build_site.py calls build() here, so one command builds the whole site.
The Mythome needs no data folder: each story is reduced by
build/mythome_series.py to one small file in config/mythome/stories/, which
is kept in the repository.

    mythome/                     main page: one card per story
    mythome/stories/<slug>/      a story's ousiometric time series: its path
                                 through the power-danger plane as it is read,
                                 and its five time series (the paper's Figure 9);
                                 ?t=<token>&window=<tokens>&part=<volume-2>

A story's slug is its Archetypome slug where it has one, and its page links to
the Archetypome's story page (archetypome/stories/<slug>/) for its characters.

The page shell, stylesheet, and script are the site's (templates/page.html,
site.css, site.js); the Mythome adds mythome.css and mythome.js.
"""
import argparse
import datetime
import json
import os
import sys
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import build_site as archetypome
import site_shell

MYTHOME_BUILD_VERSION = "002"
ARCHETYPOME_ADDRESS = "https://storylab.w3.uvm.edu/telegnomics/archetypome/"
OUSIOME_ADDRESS = "https://storylab.w3.uvm.edu/telegnomics/ousiome/"
MAPPINGS_ADDRESS = "https://storylab.w3.uvm.edu/telegnomics/mappings/"
PAPER_ADDRESS = "https://doi.org/10.1126/sciadv.adr4039"
DEFAULT_WINDOW = 10000
WINDOW_CHOICES = [2500, 5000, 10000, 20000, 40000]
EPOCHS = 10
THUMBNAIL_STEP = 1000

escape = archetypome.escape
write_text = archetypome.write_text
read_text = archetypome.read_text

# The power-danger plane's eight directions, starting from Dangerous (up) and
# going clockwise, as in the paper's Figure 9 and the Ousiome's compass. Each
# carries the colours of its poles: weak and powerful the Fool's and the
# Hero's, safe and dangerous the Angel's and the Demon's.
COMPASS = [
    {"name": "Dangerous", "angle": 90, "colours": ["demon"]},
    {"name": "Aggressive", "angle": 45, "colours": ["demon", "hero"]},
    {"name": "Powerful", "angle": 0, "colours": ["hero"]},
    {"name": "Good", "angle": -45, "colours": ["angel", "hero"]},
    {"name": "Safe", "angle": -90, "colours": ["angel"]},
    {"name": "Gentle", "angle": -135, "colours": ["angel", "fool"]},
    {"name": "Weak", "angle": 180, "colours": ["fool"]},
    {"name": "Bad", "angle": 135, "colours": ["demon", "fool"]},
]

# The five time series, in the paper's order of panels.
SERIES = [
    {"key": "goodness", "symbol": "Gd", "negative": "Bad", "positive": "Good", "colours": [["demon", "fool"], ["angel", "hero"]]},
    {"key": "aggression", "symbol": "Ag", "negative": "Gentle", "positive": "Aggressive", "colours": [["angel", "fool"], ["demon", "hero"]]},
    {"key": "power", "symbol": "Pw", "negative": "Weak", "positive": "Powerful", "colours": [["fool"], ["hero"]]},
    {"key": "danger", "symbol": "Dg", "negative": "Safe", "positive": "Dangerous", "colours": [["angel"], ["demon"]]},
    {"key": "structure", "symbol": "St", "negative": "Structured", "positive": "Unstructured", "colours": [["traditionalist"], ["adventurer"]]},
]


# ---------------------------------------------------------------------------
# Links

class Linker:
    """Relative links from a Mythome page at a given depth below the site root."""

    def __init__(self, depth, offline, present):
        self.prefix = "../" * depth
        self.offline = offline
        self.present = present

    def _end(self, path):
        return path + ("index.html" if self.offline else "")

    def home(self):
        return self._end(self.prefix + "mythome/")

    def story(self, slug):
        return self._end(self.prefix + "mythome/stories/" + slug + "/")

    def root(self):
        if self.offline:
            return self.prefix + "index.html"
        return self.prefix or "./"

    def asset(self, name):
        return self.prefix + "assets/" + name

    def part(self, folder, outside, path=""):
        """A page in another part: relative if it was built alongside, else on the web."""
        if self.present.get(folder):
            return self._end(self.prefix + folder + "/" + path)
        return outside + path

    def ousiome_word_base(self):
        """Address of the Ousiome's word pages, to which a word's slug is added."""
        if self.present.get("ousiome"):
            return self.prefix + "ousiome/words/"
        return OUSIOME_ADDRESS + "words/"


# ---------------------------------------------------------------------------
# Loading

def load_stories(root):
    with open(os.path.join(root, "config", "mythome", "stories.json"), encoding="utf-8") as handle:
        listed = json.load(handle)["stories"]
    stories = []
    for item in listed:
        story = dict(item)
        path = os.path.join(root, "config", "mythome", "stories", item["slug"] + ".json")
        story["series"] = None
        if os.path.exists(path):
            with open(path, encoding="utf-8") as handle:
                story["series"] = json.load(handle)
        stories.append(story)
    return stories


def story_links(root):
    """The Archetypome's outside-link records (Wikidata), keyed by story title."""
    path = os.path.join(root, "config", "story_links_wikidata.json")
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)["stories"]


# ---------------------------------------------------------------------------
# Numbers

def windowed(series, window):
    """The paper's smoothing: windows of `window` tokens, starting at tokens
    1, 1 + BLOCK, 1 + 2 BLOCK, ...; each value the mean score of the scored
    words in the window. The same sums as mythome.js."""
    block = series["block"]
    width = window // block
    counts = series["blocks"]["count"]
    scale = series["blocks"]["sum_scale"]
    sums = series["blocks"]["sums"]
    names = list(sums)
    total_blocks = series["tokens"] // block
    result = []
    running_count = sum(counts[:width])
    running = {name: sum(sums[name][:width]) for name in names}
    for start in range(0, total_blocks - width + 1):
        if start > 0:
            running_count += counts[start + width - 1] - counts[start - 1]
            for name in names:
                running[name] += sums[name][start + width - 1] - sums[name][start - 1]
        values = {name: running[name] / scale / running_count for name in names}
        values["time"] = start * block + window / 2 + 0.5
        result.append(values)
    return result


def thumbnail(series):
    """A small picture of the story's path in the power-danger plane, coloured
    by epoch, for its card on the main page."""
    points = windowed(series, DEFAULT_WINDOW)[:: THUMBNAIL_STEP // series["block"]]
    xs = [point["power"] for point in points]
    ys = [point["danger"] for point in points]
    span = max(max(xs) - min(xs), max(ys) - min(ys)) * 1.12
    centre_x = (max(xs) + min(xs)) / 2
    centre_y = (max(ys) + min(ys)) / 2
    size = 120

    def place(x, y):
        return (size / 2 + (x - centre_x) / span * size, size / 2 - (y - centre_y) / span * size)

    pieces = ['<svg class="m-thumb" viewBox="0 0 {0} {0}" aria-hidden="true">'.format(size)]
    count = len(points)
    for epoch in range(EPOCHS):
        first = epoch * (count - 1) // EPOCHS
        last = (epoch + 1) * (count - 1) // EPOCHS
        coordinates = " ".join("{:.1f},{:.1f}".format(*place(xs[index], ys[index])) for index in range(first, last + 1))
        pieces.append('<polyline class="m-epoch-{}" points="{}"></polyline>'.format(epoch, coordinates))
    pieces.append("</svg>")
    return "".join(pieces)


def number(value):
    return "{:,}".format(value)


# ---------------------------------------------------------------------------
# Pieces

def pill(name, colours, css_class=""):
    """A pole's or a direction's name as a capsule in its pole colours."""
    if len(colours) == 1:
        return '<span class="parts {}"><span class="part a-{}">{}</span></span>'.format(css_class, colours[0], escape(name))
    return '<span class="parts {}"><span class="part m-blend a-{}" style="--mate: var(--{})">{}</span></span>'.format(css_class, colours[0], colours[1], escape(name))


def outside_links(story, links):
    record = links.get(story["title"], {})
    items = []
    if record.get("wikipedia"):
        items.append(("Wikipedia", "https://en.wikipedia.org/wiki/{}".format(urllib.parse.quote(record["wikipedia"].replace(" ", "_"), safe="_()'!,:-"))))
    if record.get("wikidata"):
        items.append(("Wikidata", "https://www.wikidata.org/wiki/{}".format(record["wikidata"])))
    if story.get("public_domain"):
        items.append(("Project Gutenberg", "https://www.gutenberg.org/ebooks/search/?query={}".format(urllib.parse.quote_plus(story["title"] + " " + story["author"]))))
    return archetypome.outside_links_html(items) if items else ""


def series_panel(item):
    """One of the five time series: an SVG that mythome.js draws into."""
    top = pill(item["positive"], item["colours"][1], "small")
    bottom = pill(item["negative"], item["colours"][0], "small")
    return (
        '<figure class="m-series" data-series="{key}" style="grid-area: {key}">'
        '<figcaption><span class="m-symbol">{symbol}</span><span class="m-series-name">{negative} ⇔ {positive}</span>'
        '<span class="m-value adv" data-value="{key}"></span></figcaption>'
        '<div class="m-series-plot"><span class="m-pole m-pole-top">↑ {top}</span><svg role="img" aria-label="{negative} to {positive} over the story"></svg>'
        '<span class="m-pole m-pole-bottom">↓ {bottom}</span></div>'
        "</figure>"
    ).format(key=item["key"], symbol=item["symbol"], negative=escape(item["negative"]), positive=escape(item["positive"]), top=top, bottom=bottom)


# ---------------------------------------------------------------------------
# Pages

def mythome_home(context):
    linker = context["linker"]
    lines = ['<section class="intro"><h1>The Mythome</h1><p>Stories. How a story moves through the space of meaning as it is read: '
             'the average power, danger, and structure of its words, window by window, from first page to last. '
             'Each story\'s characters are in <a class="textlink" href="{}">the Archetypome</a>; the words and their scores are in '
             '<a class="textlink" href="{}">the Ousiome</a>.</p></section>'.format(
                 escape(linker.part("archetypome", ARCHETYPOME_ADDRESS, "stories/")), escape(linker.part("ousiome", OUSIOME_ADDRESS)))]
    lines.append('<div class="cards main-cards m-cards">')
    for story in context["stories"]:
        if story["series"] is None:
            lines.append('<div class="card-coming"><b>{}</b><span>{}. To come.</span></div>'.format(escape(story["title"]), escape(story["author"])))
            continue
        lines.append('<a href="{}" class="m-card">{}<b>{}</b><span>{}, {}. {} tokens read, {} words scored.</span></a>'.format(
            escape(linker.story(story["slug"])), thumbnail(story["series"]), escape(story["title"]), escape(story["author"]), story["year"],
            number(story["series"]["tokens"]), number(story["series"]["scored"])))
    lines.append("</div>")
    return {
        "title": "The Mythome",
        "description": "Stories in the space of meaning: how a story moves through power, danger, and structure as it is read.",
        "content": "\n".join(lines),
        "home": True,
        "page_class": "indexpage",
    }


def story_page(story, context, neighbours):
    linker = context["linker"]
    series = story["series"]
    previous_story, next_story = neighbours

    steps = []
    if previous_story:
        steps.append('<a href="{}" title="Previous story: {}">←</a>'.format(escape(linker.story(previous_story["slug"])), escape(previous_story["title"])))
    if next_story:
        steps.append('<a href="{}" title="Next story: {}">→</a>'.format(escape(linker.story(next_story["slug"])), escape(next_story["title"])))
    eyebrow = '<span class="kindlabel">Story</span><span class="eyebrow-note">{}, {}</span>{}<a class="eyebrow-action" href="{}">All stories</a>'.format(
        escape(story["author"]), story["year"], '<span class="stepper">' + "".join(steps) + "</span>" if steps else "", escape(linker.home()))
    lines = ['<section class="story-head"><div class="eyebrow">{}</div><h1 class="story-title">{}</h1>'.format(eyebrow, escape(story["title"]))]
    facts = ['<span><b>{}</b> tokens read</span>'.format(number(series["tokens"])), '<span><b>{}</b> words scored</span>'.format(number(series["scored"]))]
    volumes = [heading for heading in series["headings"] if heading["level"] == story["headings"][0]["level"]]
    if volumes:
        facts.append('<span><b>{}</b> {}s</span>'.format(len(volumes), escape(story["headings"][0]["label"].lower())))
    lines.append('<div class="facts">{}</div>'.format("".join(facts)))
    if story.get("archetypome_story"):
        lines.append('<p class="m-cross"><a class="textlink" href="{}">Its characters in the Archetypome</a></p>'.format(
            escape(linker.part("archetypome", ARCHETYPOME_ADDRESS, "stories/" + story["archetypome_story"] + "/"))))
    lines.append(outside_links(story, context["links"]))
    lines.append("</section>")

    # The figure: the path in the power-danger plane, five time series, the timeline.
    lines.append('<section class="panel m-figure" id="m-figure">')
    lines.append('<div class="panelhead"><h2>Through the space of meaning</h2>'
                 '<div class="m-controls">'
                 '<button type="button" class="smallbutton" id="m-play" aria-pressed="false">Play</button>'
                 '<div class="ordertoggle m-layout" role="group" aria-label="Layout"><button type="button" data-layout="radial" aria-pressed="true">Projections</button><button type="button" data-layout="paper" aria-pressed="false">As in the paper</button></div>'
                 '<label class="sort-label adv">Colour for time <select id="m-colour"><option value="continuous">Continuous</option><option value="parts">Ten parts, as in the paper</option><option value="volumes">By {outer_label}</option></select></label>'
                 '<label class="sort-label adv">Centre <select id="m-centre"><option value="story">The story</option><option value="origin">The centre of meaning</option></select></label>'
                 '<label class="sort-label adv">Window <select id="m-window">{}</select></label>'
                 "</div></div>".replace("{outer_label}", escape(story["headings"][0]["label"].lower())).format("".join('<option value="{0}"{1}>{2} tokens</option>'.format(value, " selected" if value == DEFAULT_WINDOW else "", number(value)) for value in WINDOW_CHOICES)))
    lines.append('<p class="sub">Each point is the average meaning of the words in a stretch of {} tokens, moved along {} tokens at a time. '
                 'Colour marks narrative time, as on the strip under the figure. '
                 '<span class="m-radial-only">Around the plane, each time series is the path projected onto one direction of meaning, with time running outward (in hundreds of thousands of tokens). </span>'
                 'Drag the timeline or any time series to move through the story; press Play to watch it.</p>'.format(
                     '<span data-window-text>{}</span>'.format(number(DEFAULT_WINDOW)), series["block"]))
    lines.append('<div class="m-radial" id="m-radial"><canvas id="m-radial-canvas"></canvas>'
                 '<svg id="m-radial-svg" role="img" aria-label="The story\'s path through the power-danger plane, with each time series projected outward"></svg>'
                 '<div class="m-tip" id="m-radial-tip" hidden></div></div>')
    lines.append('<div class="m-grid">')
    lines.append('<figure class="m-plane" style="grid-area: plane"><div class="m-plane-plot"><svg id="m-plane" role="img" aria-label="The story\'s path through the power-danger plane"></svg>'
                 '<div class="m-tip" id="m-tip" hidden></div></div></figure>')
    for item in SERIES:
        lines.append(series_panel(item))
    lines.append('<div class="m-timebox" style="grid-area: timeline">')
    lines.append('<div class="m-timeline">'
                 '<svg id="m-parts" aria-hidden="true"></svg>'
                 '<input type="range" id="m-time" min="0" max="1" step="1" value="0" aria-label="Narrative time">'
                 '<div class="m-readout" id="m-readout" aria-live="polite"></div>'
                 "</div>")
    lines.append('<div class="m-stretch" role="group" aria-label="Show a stretch of the story"><span class="kindlabel">Show</span>'
                 '<button type="button" class="smallbutton" data-part="" aria-pressed="true">Whole story</button>')
    for position, volume in enumerate(volumes, start=1):
        lines.append('<button type="button" class="smallbutton" data-part="{0}-{1}" aria-pressed="false">{2} {3}: {4}</button>'.format(
            escape(volume["level"]), position, escape(story["headings"][0]["label"]), escape(volume["numeral"]), escape(volume["title"])))
    lines.append("</div>")
    lines.append("</div>")
    lines.append("</div>")
    lines.append("</section>")

    # What pulls the current stretch where it is.
    lines.append('<section class="panel m-words"><h2>Words pulling this stretch</h2>'
                 '<p class="sub" id="m-lean"></p>'
                 '<ol class="m-word-list" id="m-words-toward"></ol>'
                 '<div class="adv"><h3 class="m-subhead">Pulling the other way</h3><ol class="m-word-list" id="m-words-against"></ol></div>'
                 '<p class="note">Words in the stretch, ranked by how far each pulls it from the whole story\'s average in the direction it leans: '
                 'times used, times the word\'s distance along that direction. Counted in parts of {} tokens.</p></section>'.format(number(series["segment"])))

    lines.append(method_section(story, context))

    data = {
        "slug": story["slug"],
        "title": story["title"],
        "window": DEFAULT_WINDOW,
        "windows": WINDOW_CHOICES,
        "epochs": EPOCHS,
        "compass": COMPASS,
        "series": SERIES,
        "levels": story["headings"],
        "wordBase": linker.ousiome_word_base(),
        "pageSuffix": "index.html" if context["offline"] else "",
    }
    lines.append("<script>window.MYTHOME_PAGE = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + ";</script>")
    return {
        "title": story["title"],
        "description": "How {} by {} moves through power, danger, and structure as it is read.".format(story["title"], story["author"]),
        "content": "\n".join(lines),
        "scripts": ["mythome-" + story["slug"] + ".js"],
        "page_class": "storypage mythomepage",
    }


def method_section(story, context):
    series = story["series"]
    source = series["source"]
    return (
        '<section class="panel m-method"><h2>Technical details</h2>'
        "<p>Text: {edition}. It is split into tokens: words, numbers, and marks of punctuation, each counted once, in reading order. "
        "Narrative time is a token's place in that order; the story has {tokens} tokens.</p>"
        "<p>Words are scored with the Ousiome's {words} words, each with a goodness, aggression, power, danger, and structure. "
        "A word is scored as written; a capitalised word is scored as its lowercase form only at the start of a sentence, and never when the story uses it as a name. "
        "Words written in capitals throughout, as in headings, are not scored. {scored} of the tokens are scored words.</p>"
        "<p>Each point averages the scored words in one window of narrative time. Windows start every {block} tokens. "
        "Goodness and aggression are the power-danger plane turned by 45°: good is safe and powerful, aggressive is dangerous and powerful. "
        "Scores are shown times 100, as everywhere on the site.</p>"
        '<p>From the ousiometer of <a class="textlink" href="{paper}">Dodds et al., Science Advances (2026)</a>, Figure 9. '
        'The word scores are <a class="textlink" href="https://doi.org/10.5281/zenodo.15784610">on Zenodo</a>.</p>'
        '<p class="note adv">Case rule: {rule}. Word list: {word_file}, {word_size} words, {removed} left out as on every Ousiome page. '
        "Tokens file: {tokens_file}. Book average (times 100): goodness {mean_g}, aggression {mean_a}, power {mean_p}, danger {mean_d}, structure {mean_s}. "
        "Mythome build {build}.</p></section>"
    ).format(
        edition=escape(story["edition"]),
        tokens=number(series["tokens"]),
        words=number(source["word_list_size"] - source["words_removed"]),
        scored=number(series["scored"]),
        block=series["block"],
        paper=PAPER_ADDRESS,
        rule=escape(source["case_rule"]),
        word_file=escape(source["word_list_file"]),
        word_size=number(source["word_list_size"]),
        removed=source["words_removed"],
        tokens_file=escape(source["tokens_file"]),
        mean_g="{:.1f}".format(series["mean"][0]),
        mean_a="{:.1f}".format(series["mean"][1]),
        mean_p="{:.1f}".format(series["mean"][2]),
        mean_d="{:.1f}".format(series["mean"][3]),
        mean_s="{:.1f}".format(series["mean"][4]),
        build=MYTHOME_BUILD_VERSION,
    )


def data_file(story):
    """The story's reduced series, for mythome.js. A script file, so the page
    also works opened from a folder."""
    series = story["series"]
    payload = {
        "tokens": series["tokens"],
        "scored": series["scored"],
        "mean": series["mean"],
        "block": series["block"],
        "blocks": series["blocks"],
        "headings": series["headings"],
        "segment": series["segment"],
        "words": series["words"],
    }
    return "window.MYTHOME_STORY = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"


# ---------------------------------------------------------------------------
# Rendering

def render(page, kind, depth, context, shell):
    linker = Linker(depth, context["offline"], context["present"])
    context["linker"] = linker
    built = page()
    home = bool(built.get("home"))
    head_assets = '<link rel="stylesheet" href="{}">\n<link rel="stylesheet" href="{}">\n<link rel="stylesheet" href="{}">'.format(
        linker.asset("site.css"), linker.asset("telegnomics.css"), linker.asset("mythome.css"))
    names = ["site.js"] + built.get("scripts", []) + ["mythome.js"]
    body_assets = "\n".join('<script src="{}"></script>'.format(linker.asset(name)) for name in names)
    links = [("Stories", linker.home())]
    links.append(("Ousiome", linker.part("ousiome", OUSIOME_ADDRESS)))
    links.append(("Archetypome", linker.part("archetypome", ARCHETYPOME_ADDRESS)))
    extra = ""
    if len(context["ready"]) > 1:
        catalog = [linker.story(story["slug"]) for story in context["ready"]]
        extra = '<button type="button" class="linkbutton" id="m-random" data-stories="{}">Random story</button>'.format(escape(json.dumps(catalog)))
    nav = site_shell.nav_html(links, extra)
    values = {
        "title": escape(built["title"] + ("" if home else " · The Mythome")),
        "description": escape(built["description"]),
        "head_assets": head_assets,
        "body_assets": body_assets,
        "kind": kind,
        "root": "../" * depth,
        "offline": "true" if context["offline"] else "false",
        "address_mode": "query",
        "page_class": built.get("page_class", "indexpage"),
        "url_home": linker.root() if home else linker.home(),
        "brand": site_shell.brand_html(linker.root()) if home else site_shell.brand_html(linker.root(), "The Mythome", linker.home()),
        "brand_class": "brand" if home else "brand stacked",
        "nav": nav,
        "content": built["content"],
        "footer": context["footer"],
    }
    return site_shell.fill(shell, values)


def build(out, offline, root=None, quiet=False):
    """Write the Mythome's pages into out. The Telegnomics main page is left to
    the Mappings, which build last (build_site.py), unless this is run alone."""
    root = root or archetypome.ROOT
    stories = load_stories(root)
    ready = sorted([story for story in stories if story["series"] is not None], key=lambda story: archetypome.title_key(story["title"]))
    template = read_text("templates", "page.html")
    shell = site_shell.part_shell(template, "mythome")
    version_line = "Telegnomics build {}, Mythome build {}, {}.".format(archetypome.BUILD_VERSION, MYTHOME_BUILD_VERSION, datetime.date.today().isoformat())
    about = "Stories read through the Ousiome's power-danger-structure framework, word by word, from first page to last."
    present = {folder: os.path.exists(os.path.join(out, folder, "index.html")) for folder in ("archetypome", "ousiome", "mappings")}
    context = {
        "stories": stories,
        "ready": ready,
        "links": story_links(root),
        "offline": offline,
        "present": present,
        "footer": site_shell.footer_html(about, [("Ousiometrics paper", PAPER_ADDRESS), ("Computational Story Lab", "https://compstorylab.org/")], version_line),
    }

    for name in ("site.css", "site.js", "telegnomics.css", "mythome.css", "mythome.js"):
        write_text(os.path.join(out, "assets", name), read_text("templates", "assets", name))
    for story in ready:
        write_text(os.path.join(out, "assets", "mythome-" + story["slug"] + ".js"), data_file(story))

    pages = [(["mythome", "index.html"], "", 1, lambda: mythome_home(context))]
    for position, story in enumerate(ready):
        neighbours = (ready[position - 1] if position > 0 else None, ready[position + 1] if position + 1 < len(ready) else None)
        pages.append((["mythome", "stories", story["slug"], "index.html"], "mythome", 3,
                      lambda story=story, neighbours=neighbours: story_page(story, context, neighbours)))
    for path_parts, kind, depth, page in pages:
        write_text(os.path.join(out, *path_parts), render(page, kind, depth, context, shell))
    if not quiet:
        print("wrote Mythome build {}: {} pages, {} stories".format(MYTHOME_BUILD_VERSION, len(pages), len(ready)))
    return version_line


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--offline", action="store_true", help="links end in index.html, for browsing from a folder")
    arguments = parser.parse_args()
    version_line = build(arguments.out, arguments.offline)
    template = read_text("templates", "page.html")
    site_shell.main_page(arguments.out, template, read_text("templates", "assets", "telegnomics.css"), arguments.offline, version_line,
                         {"archetypome": ARCHETYPOME_ADDRESS, "ousiome": OUSIOME_ADDRESS, "mappings": MAPPINGS_ADDRESS})


if __name__ == "__main__":
    main()
