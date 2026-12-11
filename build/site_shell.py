"""The page shell for parts of the site beside the Archetypome, and the Telegnomics main page.

Every page of the site comes from templates/page.html. That template carries
the Archetypome's section links and footer. For another part (the Ousiome),
and for the main page, the same template is used with those two blocks
replaced, so the head, the top bar, the Basic/Advanced toggle, and the theme
button stay identical everywhere. If the template changes shape so that the
blocks cannot be found, the build stops here instead of writing odd pages.
"""
import html
import os
import re

NAV_PATTERN = re.compile(r'<nav class="chips"[^>]*>.*?</nav>', re.DOTALL)
FOOTER_PATTERN = re.compile(r'<footer class="foot">.*?</footer>', re.DOTALL)
PLACEHOLDER_PATTERN = re.compile(r"\{\{[a-z_]+\}\}")


def escape(text):
    return html.escape(str(text), quote=True)


def part_shell(template, part):
    """The template with its section links and footer open for another part."""
    shell, nav_count = NAV_PATTERN.subn("{{nav}}", template)
    shell, footer_count = FOOTER_PATTERN.subn("{{footer}}", shell)
    if nav_count != 1 or footer_count != 1:
        raise ValueError("templates/page.html no longer has one section-links block and one footer; build/site_shell.py needs updating")
    if "<body " not in shell:
        raise ValueError("templates/page.html has no body tag with attributes")
    return shell.replace("<body ", '<body data-part="{}" '.format(part), 1)


def nav_html(links, extra=""):
    pieces = ['<nav class="chips" aria-label="Sections">']
    for text, address in links:
        pieces.append('    <a href="{}">{}</a>'.format(escape(address), escape(text)))
    if extra:
        pieces.append("    " + extra)
    pieces.append("  </nav>")
    return "\n".join(pieces)


def footer_html(about, links, version_line):
    pieces = ['<footer class="foot">']
    pieces.append("  <div>{}</div>".format(about))
    pieces.append('  <div class="links">')
    for text, address in links:
        pieces.append('    <a href="{}">{}</a>'.format(escape(address), escape(text)))
    pieces.append("  </div>")
    pieces.append("  <div>{}</div>".format(escape(version_line)))
    pieces.append("</footer>")
    return "\n".join(pieces)


def fill(shell, values):
    """Fill the shell. The content goes in last, so braces inside it are left alone."""
    text = shell
    for key, value in values.items():
        if key != "content":
            text = text.replace("{{" + key + "}}", value)
    left = [name for name in PLACEHOLDER_PATTERN.findall(text) if name != "{{content}}"]
    if left:
        raise ValueError("templates/page.html has placeholders build/site_shell.py does not fill: " + ", ".join(sorted(set(left))))
    return text.replace("{{content}}", values["content"])


def brand_html(root_href, part_title=None, part_href=None):
    """Top-left title. "Telegnomics" always leads to the Telegnomics main page.
    On a part's inner pages it is stacked, as "Telegnomics:", over the part's
    name, which leads to that part's main page."""
    if part_title is None:
        return '<a class="brand-main" href="{}">Telegnomics</a>'.format(escape(root_href))
    return '<a class="brand-over" href="{}">Telegnomics:</a><a class="brand-main" href="{}">{}</a>'.format(escape(root_href), escape(part_href), escape(part_title))


# ---------------------------------------------------------------------------
# The Telegnomics main page

# The big three (meaning, characters, stories) go across the top; Mappings,
# which connect other frameworks to them, sit below a divider. A part with no
# folder is still to come and shows as a dashed card.
PARTS = [
    {
        "folder": "ousiome",
        "title": "The Ousiome",
        "chip": "Ousiome",
        "text": "Meaning. Where words sit in a space of essential meaning with three dimensions: power, danger, and structure.",
        "group": "main",
    },
    {
        "folder": "archetypome",
        "title": "The Archetypome",
        "chip": "Archetypome",
        "text": "Characters. Where fictional characters sit in a space of archetypes with six dimensions.",
        "group": "main",
    },
    {
        "folder": "mythome",
        "title": "The Mythome",
        "chip": "Mythome",
        "text": "Stories. How a story moves through the space of meaning as it is read, Les Misérables first.",
        "group": "main",
    },
    {
        "folder": "mappings",
        "title": "Mappings",
        "chip": "Mappings",
        "text": "Frameworks. Other ways of sorting people and characters, mapped into the Ousiome and the Archetypome, Dungeons & Dragons first.",
        "group": "mappings",
    },
]


def main_page(out, template, main_stylesheet, offline, version_line, outside_addresses):
    """Write <out>/index.html, linking to each part.

    A part that is in the output folder is linked by a relative address. A
    part that is not (a build of one part alone) is linked to its address on
    the web, given in outside_addresses by folder name.
    """
    suffix = "index.html" if offline else ""
    cards = {"main": [], "mappings": []}
    chips = []
    for part in PARTS:
        if part["folder"] is None:
            cards[part["group"]].append('<div class="card-coming"><b>{}</b><span>{}</span></div>'.format(escape(part["title"]), escape(part["text"])))
            continue
        present = os.path.exists(os.path.join(out, part["folder"], "index.html"))
        if present:
            address = part["folder"] + "/" + suffix
        elif part["folder"] in outside_addresses:
            address = outside_addresses[part["folder"]]
        else:
            continue
        cards[part["group"]].append('<a href="{}"><b>{}</b><span>{}</span></a>'.format(escape(address), escape(part["title"]), escape(part["text"])))
        chips.append((part["chip"], address))
    lines = [
        '<section class="intro"><h1>Telegnomics</h1><p>Knowing at a distance: measuring meaning, characters, and stories from afar and at scale.</p></section>',
        '<div class="cards main-cards big-three">',
        "\n".join(cards["main"]),
        "</div>",
    ]
    if cards["mappings"]:
        lines.extend([
            '<div class="cards-divider" role="separator"><span>Mappings</span></div>',
            '<div class="cards main-cards mapping-cards">',
            "\n".join(cards["mappings"]),
            "</div>",
        ])
    content = "\n".join(lines)
    shell = part_shell(template, "telegnomics")
    values = {
        "title": "Telegnomics",
        "description": "Telegnomics: the Ousiome (meaning), the Archetypome (characters), and the Mythome (stories).",
        "head_assets": '<link rel="stylesheet" href="assets/site.css">\n<link rel="stylesheet" href="assets/telegnomics.css">',
        "body_assets": '<script src="assets/site.js"></script>',
        "kind": "",
        "root": "",
        "offline": "true" if offline else "false",
        "address_mode": "query",
        "page_class": "indexpage mainpage",
        "url_home": "index.html" if offline else "./",
        "brand": brand_html("index.html" if offline else "./"),
        "brand_class": "brand",
        "nav": nav_html(chips),
        "content": content,
        "footer": footer_html("From the Computational Story Lab.", [("Computational Story Lab", "https://compstorylab.org/")], version_line),
    }
    os.makedirs(os.path.join(out, "assets"), exist_ok=True)
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(fill(shell, values))
    with open(os.path.join(out, "assets", "telegnomics.css"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(main_stylesheet)
