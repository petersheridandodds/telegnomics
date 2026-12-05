"""Build character pages from one dataset.

Usage:
    python3 build/build_characters.py --data data/2000 --out site
    python3 build/build_characters.py --data data/2000 --out standalone --standalone --only Veep-Gary-Walsh

Files read from the data folder:
    data_raw_A.txt                 traits by characters, ratings in [-0.5, 0.5]
    data_raw_Acounts.tsv           number of ratings per cell (optional)
    data_raw_Astds.txt             standard deviation per cell (optional)
    data_characters.tsv            one row per character
    data_traits.tsv                one row per trait
    data_archetype_space_character_alignment_cosines.txt
                                   dimensions by characters
    robustness_adjacent_002.csv    resampling results (optional)

Without --standalone, pages go to <out>/archetypome/characters/<slug>/index.html
and share <out>/assets. With it, each page is one self-contained file.
"""
import argparse
import base64
import csv
import datetime
import html
import json
import os
import re
import shutil
import unicodedata

import numpy as np

import archetype_assignment

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CARD_BASE = "https://compstorylab.org/archetypometrics/cards/"
BUILD_VERSION = "001"
TOP_COUNT = 12
ADJACENT_SHARE_SHOWN = 0.10
MAJOR_RATIO = 8.0
MINOR_RATIO = 4.0


def read_table(path):
    with open(path, encoding="utf-8", newline="") as handle:
        rows = list(csv.reader(handle, delimiter="\t"))
    return rows[1:]


def slugify(text):
    plain = unicodedata.normalize("NFKD", text)
    plain = "".join(letter for letter in plain if not unicodedata.combining(letter))
    kept = re.sub(r"[^A-Za-z0-9 \-]", "", plain)
    kept = re.sub(r"\s+", "-", kept.strip())
    kept = re.sub(r"-+", "-", kept)
    return kept


def escape(text):
    return html.escape(str(text), quote=True)


def number(value, digits=1):
    return "{:.{digits}f}".format(value, digits=digits)


def load_dataset(folder):
    data = {}
    data["ratings"] = np.loadtxt(os.path.join(folder, "data_raw_A.txt"))
    cosines_path = os.path.join(folder, "data_archetype_space_character_alignment_cosines.txt")
    data["cosines"] = np.loadtxt(cosines_path).T
    data["characters"] = read_table(os.path.join(folder, "data_characters.tsv"))
    data["traits"] = read_table(os.path.join(folder, "data_traits.tsv"))
    counts_path = os.path.join(folder, "data_raw_Acounts.tsv")
    stds_path = os.path.join(folder, "data_raw_Astds.txt")
    data["counts"] = None
    data["stds"] = None
    if os.path.exists(counts_path) and os.path.exists(stds_path):
        data["counts"] = np.loadtxt(counts_path)
        data["stds"] = np.loadtxt(stds_path)
    data["adjacent"] = {}
    adjacent_path = os.path.join(folder, "robustness_adjacent_002.csv")
    if os.path.exists(adjacent_path):
        with open(adjacent_path, encoding="utf-8", newline="") as handle:
            for row in csv.DictReader(handle):
                data["adjacent"][int(row["index"]) - 1] = row
    return data


def suffix_of(characters):
    first = os.path.basename(characters[0][5])
    match = re.search(r"-(\d+-\d+-\d+)\.pdf$", first)
    return match.group(1)


def identities(characters, suffix):
    """Name, story, and slugs for each character, from the card addresses."""
    result = []
    tail = "-" + suffix + ".pdf"
    for row in characters:
        name = row[1]
        story = row[3][len(name) + 1:]
        slug = os.path.basename(row[5])[: -len(tail)]
        name_slug = slugify(name)
        if slug.endswith("-" + name_slug):
            story_slug = slug[: -len(name_slug) - 1]
        else:
            story_slug = slugify(story)
        result.append(
            {
                "name": name,
                "story": story,
                "slug": slug,
                "story_slug": story_slug,
                "card": row[5],
            }
        )
    return result


def compute(data):
    """Every per-character quantity the pages show."""
    ratings = data["ratings"]
    cosines = data["cosines"]
    count = ratings.shape[1]
    sizes = np.linalg.norm(ratings, axis=0)
    relative_size = sizes / sizes.max()
    components = 100 * cosines * relative_size[:, None]
    energies = 100 * cosines ** 2
    scores = cosines * sizes[:, None]
    tables = archetype_assignment.triple_axes(scores)
    codes, ratios, direction_energy = archetype_assignment.assign(cosines, tables)
    squared = (ratings ** 2).sum(axis=0)
    distance_squared = squared[:, None] + squared[None, :] - 2 * ratings.T @ ratings
    np.fill_diagonal(distance_squared, 0)
    distances = np.sqrt(np.clip(distance_squared, 0, None))
    upper = np.triu_indices(count, 1)
    all_pairs = np.sort(distances[upper])
    result = {
        "count": count,
        "relative_size": relative_size,
        "size_rank": rank_descending(relative_size),
        "components": components,
        "energies": energies,
        "codes": codes,
        "ratios": ratios,
        "ratio_rank": rank_descending(np.where(codes > 0, ratios, 0.0)),
        "direction_energy": 100 * direction_energy,
        "direction_component": 100 * relative_size * np.sqrt(direction_energy),
        "distances": distances,
        "all_pairs": all_pairs,
    }
    return result


def rank_descending(values):
    order = np.argsort(-values, kind="stable")
    ranks = np.empty(len(values), dtype=int)
    ranks[order] = np.arange(1, len(values) + 1)
    return ranks


def archetype_card(label, suffix):
    return CARD_BASE + "Archetype-" + label.replace(" ", "-") + "-component-size-" + suffix + ".pdf"


def dimension_card(index, side, suffix):
    return CARD_BASE + "Essential-Trait-{:03d}-{}-component-size-{}.pdf".format(index, side, suffix)


def archetype_block(index, data, computed, suffix):
    code = computed["codes"][index]
    cosine_row = data["cosines"][index]
    ratio = computed["ratios"][index]
    total = computed["count"]
    lines = []
    if code == 0:
        lines.append('<div class="archetype"><b>Non-archetype</b></div>')
    else:
        label = archetype_assignment.ordered_label(code, cosine_row)
        address = archetype_card(archetype_assignment.class_label(code), suffix)
        kind = "Archetype"
        if ratio >= MAJOR_RATIO:
            kind = "Major archetype"
        elif ratio >= MINOR_RATIO:
            kind = "Minor archetype"
        lines.append('<a class="archetype" href="{}">'.format(escape(address)))
        lines.append('  <span class="kind basic-only">Archetype</span>')
        lines.append('  <span class="kind adv">{}</span>'.format(kind))
        lines.append("  <b>{}</b>".format(escape(label)))
        lines.append("</a>")
    adjacent = data["adjacent"].get(index)
    agreement = None
    if adjacent is not None:
        agreement = float(adjacent["share_headline"])
        share = float(adjacent["share_adjacent"])
        if share >= ADJACENT_SHARE_SHOWN and adjacent["adjacent_class"]:
            near = adjacent["adjacent_class"]
            if near == "none":
                near = "Non-archetype"
            lines.append('<div class="near">Also close to <b>{}</b>'.format(escape(near)))
            lines.append('  <span class="adv">({}% of resamples)</span>'.format(number(100 * share, 0)))
            lines.append("</div>")
    measures = []
    if code != 0:
        measures.append("Component {}".format(number(computed["direction_component"][index])))
        measures.append("Energy {}%".format(number(computed["direction_energy"][index])))
        measures.append(
            "Archetype ratio {}, rank {} of {}".format(number(ratio), computed["ratio_rank"][index], total)
        )
    measures.append(
        "Relative size {}%, rank {} of {}".format(
            number(100 * computed["relative_size"][index], 0), computed["size_rank"][index], total
        )
    )
    if agreement is not None:
        measures.append("Agreement {}%".format(number(100 * agreement, 0)))
    lines.append('<div class="measures adv">')
    for measure in measures:
        lines.append("  <span>{}</span>".format(escape(measure)))
    lines.append("</div>")
    return "\n    ".join(lines)


def pair_rows(index, computed, dimensions, suffix):
    lines = []
    for dimension in dimensions:
        number_index = dimension["index"]
        component = computed["components"][index][number_index - 1]
        energy = computed["energies"][index][number_index - 1]
        side = "right" if component > 0 else "left"
        named = number_index <= 6
        classes = "pair" if named else "pair minor adv"
        negative = dimension["negative"]
        positive = dimension["positive"]
        if named:
            address_negative = archetype_card(negative["name"], suffix)
            address_positive = archetype_card(positive["name"], suffix)
        else:
            address_negative = dimension_card(number_index, "negative", suffix)
            address_positive = dimension_card(number_index, "positive", suffix)
        on_left = " on" if side == "left" else ""
        on_right = " on" if side == "right" else ""
        lines.append(
            '<div class="{}" data-side="{}" style="--v:{}">'.format(classes, side, number(abs(component)))
        )
        if named:
            lines.append('  <div class="poles">')
            lines.append(
                '    <a class="pole left{}" href="{}">{}</a>'.format(
                    on_left, escape(address_negative), escape(negative["name"])
                )
            )
            lines.append(
                '    <a class="pole right{}" href="{}">{}</a>'.format(
                    on_right, escape(address_positive), escape(positive["name"])
                )
            )
            lines.append("  </div>")
        else:
            lines.append('  <div class="pairtitle">Essential trait {}</div>'.format(number_index))
        lines.append('  <div class="track">')
        lines.append('    <span class="bar"></span>')
        lines.append(
            '    <span class="value">{}<span class="adv"> · {}%</span></span>'.format(
                number(abs(component)), number(energy)
            )
        )
        lines.append("  </div>")
        lines.append('  <div class="words">')
        lines.append(
            '    <a class="left{}" href="{}">{}</a>'.format(
                on_left, escape(address_negative), escape(" · ".join(negative["words"]))
            )
        )
        lines.append(
            '    <a class="right{}" href="{}">{}</a>'.format(
                on_right, escape(address_positive), escape(" · ".join(positive["words"]))
            )
        )
        lines.append("  </div>")
        lines.append("</div>")
    return "\n".join("      " + line for line in lines)


def trait_rows(index, data):
    ratings = data["ratings"][:, index]
    order = np.argsort(-np.abs(ratings), kind="stable")[:TOP_COUNT]
    lines = []
    for position, trait in enumerate(order, start=1):
        row = data["traits"][trait]
        value = ratings[trait]
        balance = 200 * abs(value)
        if value > 0:
            away = row[3]
            toward = row[4]
        else:
            away = row[4]
            toward = row[3]
        extra = ""
        if data["counts"] is not None:
            ratings_count = data["counts"][trait, index]
            error = 200 * data["stds"][trait, index] / np.sqrt(ratings_count)
            extra = '<span class="extra adv"> ±{} · n {}</span>'.format(number(error), int(ratings_count))
        lines.append('<li><a class="row trait" href="{}" style="--v:{}">'.format(escape(row[5]), number(balance)))
        lines.append('  <span class="fill"></span>')
        lines.append(
            '  <span class="label"><span class="rank">{}.</span> <span class="from">{} →</span> <b>{}</b></span>'.format(
                position, escape(away), escape(toward)
            )
        )
        lines.append('  <span class="num">{}{}</span>'.format(number(balance), extra))
        lines.append("</a></li>")
    return "\n".join("      " + line for line in lines)


def similar_rows(index, computed, people, link_mode):
    distances = computed["distances"][index]
    order = [other for other in np.argsort(distances, kind="stable") if other != index][:TOP_COUNT]
    pairs = len(computed["all_pairs"])
    lines = []
    for position, other in enumerate(order, start=1):
        closer = np.searchsorted(computed["all_pairs"], distances[other])
        percentile = 100 * (1 - closer / pairs)
        person = people[other]
        if link_mode == "site":
            address = "../" + person["slug"] + "/"
        else:
            address = person["card"]
        lines.append(
            '<li><a class="row character" href="{}" style="--v:{}">'.format(escape(address), number(percentile))
        )
        lines.append('  <span class="fill"></span>')
        lines.append(
            '  <span class="label"><span class="rank">{}.</span> <b>{}</b> <span class="from">{}</span></span>'.format(
                position, escape(person["name"]), escape(person["story"])
            )
        )
        lines.append('  <span class="num">{}%</span>'.format(number(percentile)))
        lines.append("</a></li>")
    return "\n".join("      " + line for line in lines)


def font_face(standalone):
    faces = [("lmroman10-regular.woff", 400), ("lmroman10-bold.woff", 700)]
    blocks = []
    for filename, weight in faces:
        path = os.path.join(ROOT, "templates", "assets", "fonts", filename)
        if standalone:
            with open(path, "rb") as handle:
                encoded = base64.b64encode(handle.read()).decode("ascii")
            source = "url(data:font/woff;base64,{})".format(encoded)
        else:
            source = 'url("fonts/{}")'.format(filename)
        blocks.append(
            '@font-face {{ font-family: "Latin Modern Roman"; font-weight: {}; font-style: normal; '
            "font-display: swap; src: {} format(\"woff\"); }}".format(weight, source)
        )
    return "\n".join(blocks)


def read_text(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


def write_text(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--only", action="append", default=[])
    parser.add_argument("--standalone", action="store_true")
    parser.add_argument("--links", choices=["cards", "site"], default="cards")
    arguments = parser.parse_args()

    data = load_dataset(arguments.data)
    computed = compute(data)
    suffix = suffix_of(data["characters"])
    people = identities(data["characters"], suffix)
    stories = sorted(set(person["story"] for person in people))
    dimensions = json.loads(read_text("config", "archetype_dimensions.json"))["dimensions"]
    template = read_text("templates", "character.html")
    stylesheet = read_text("templates", "assets", "site.css")
    script = read_text("templates", "assets", "site.js")
    today = datetime.date.today().isoformat()

    if arguments.standalone:
        head_assets = "<style>\n" + font_face(True) + "\n" + stylesheet + "</style>"
        body_assets = "<script>\n" + script + "</script>"
        address_mode = "hash"
    else:
        head_assets = '<link rel="stylesheet" href="../../../assets/site.css">'
        body_assets = '<script src="../../../assets/site.js"></script>'
        address_mode = "query"
        assets = os.path.join(arguments.out, "assets")
        os.makedirs(os.path.join(assets, "fonts"), exist_ok=True)
        write_text(os.path.join(assets, "site.css"), font_face(False) + "\n" + stylesheet)
        write_text(os.path.join(assets, "site.js"), script)
        fonts = os.path.join(ROOT, "templates", "assets", "fonts")
        for filename in os.listdir(fonts):
            shutil.copy(os.path.join(fonts, filename), os.path.join(assets, "fonts", filename))

    built = 0
    for index, person in enumerate(people):
        if arguments.only and person["slug"] not in arguments.only:
            continue
        code = computed["codes"][index]
        label = archetype_assignment.ordered_label(code, data["cosines"][index])
        values = {
            "title": "{} ({})".format(person["name"], person["story"]),
            "description": "{} from {}: {}. Archetype profile, defining traits, and most similar characters.".format(
                person["name"], person["story"], label
            ),
            "head_assets": head_assets,
            "body_assets": body_assets,
            "address_mode": address_mode,
            "url_all_stories": CARD_BASE + "stories-" + suffix + ".pdf",
            "url_all_traits": CARD_BASE + "traits-" + suffix + ".pdf",
            "url_all_archetypes": CARD_BASE + "archetypes-" + suffix + ".pdf",
            "name": escape(person["name"]),
            "story": escape(person["story"]),
            "url_story": CARD_BASE + person["story_slug"] + "-" + suffix + ".pdf",
            "url_card": person["card"],
            "archetype_block": archetype_block(index, data, computed, suffix),
            "pairs": pair_rows(index, computed, dimensions, suffix),
            "trait_rows": trait_rows(index, data),
            "similar_rows": similar_rows(index, computed, people, arguments.links),
            "n_characters": str(computed["count"]),
            "n_traits": str(data["ratings"].shape[0]),
            "n_stories": str(len(stories)),
            "version_line": "Telegnomics build {}, {}. Archetype method 500.".format(BUILD_VERSION, today),
        }
        page = template
        for key, value in values.items():
            if key in ("title", "description"):
                value = escape(value)
            page = page.replace("{{" + key + "}}", value)
        if arguments.standalone:
            path = os.path.join(arguments.out, person["slug"] + ".html")
        else:
            path = os.path.join(arguments.out, "archetypome", "characters", person["slug"], "index.html")
        write_text(path, page)
        built += 1
    print("built", built, "pages in", arguments.out)


if __name__ == "__main__":
    main()
