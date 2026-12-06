"""Build the archetypome pages: characters, archetypes, traits, and essential dimensions.

Usage:
    python3 build/build_site.py --data data/2000 --derived derived/2000 --out site
    python3 build/build_site.py --data data/2000 --derived derived/2000 --out site-offline --offline
    python3 build/build_site.py --data data/2000 --derived derived/2000 --out standalone --standalone --only-character Veep-Gary-Walsh

Files read from the data folder:
    data_raw_A.txt                 traits by characters, ratings in [-0.5, 0.5]
    data_raw_Acounts.tsv           number of ratings per cell (optional)
    data_raw_Astds.txt             standard deviation per cell (optional)
    data_characters.tsv            one row per character
    data_traits.tsv                one row per trait
    data_archetype_space_character_alignment_cosines.txt
                                   dimensions by characters (sets the sign of each dimension)

From the derived folder (optional), written by analysis/robustness.py:
    robustness_001.csv

Pages are written to <out>/archetypome/<kind>/<slug>/index.html, with shared
files in <out>/assets. Links between pages are relative. With --offline they
end in index.html, so the site also works opened from a folder (as in a Zenodo
snapshot); without it they end in a slash, for a web server.
"""
import argparse
import csv
import datetime
import html
import json
import os
import re
import unicodedata

import numpy as np

import archetype_assignment as assignment

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CARD_BASE = "https://compstorylab.org/archetypometrics/cards/"
BUILD_VERSION = "010"
TOP_COUNT = 12
ADJACENT_SHARE_SHOWN = 0.10
MAJOR_RATIO = 8.0
MINOR_RATIO = 4.0
DIMENSIONS_SHOWN_ON_PROFILES = 11
KIND_LABELS = {
    "characters": "character",
    "archetypes": "archetype",
    "traits": "trait",
    "dimensions": "dimension",
}


# ---------------------------------------------------------------------------
# Small helpers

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


def css_name(archetype):
    return archetype.lower().replace(" ", "-")


def rank_descending(values):
    order = np.argsort(-values, kind="stable")
    ranks = np.empty(len(values), dtype=int)
    ranks[order] = np.arange(1, len(values) + 1)
    return ranks


def read_text(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


def write_text(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def code_members(code):
    return assignment.members_of(code)


def code_size(code):
    return len(code_members(code))


def archetype_slug(code):
    return assignment.class_label(code).replace(" ", "-")


def fixed_label(code):
    return assignment.class_label(code)


def kind_of_archetype(size):
    return {
        1: "Archetype",
        2: "Dual archetype",
        3: "Triple archetype",
        4: "Four-way archetype",
        5: "Five-way archetype",
        6: "Six-way archetype",
    }[size]


# ---------------------------------------------------------------------------
# Loading and computing

def load(data_folder, derived_folder):
    data = {}
    data["ratings"] = np.loadtxt(os.path.join(data_folder, "data_raw_A.txt"))
    saved_path = os.path.join(data_folder, "data_archetype_space_character_alignment_cosines.txt")
    data["saved_cosines"] = np.loadtxt(saved_path).T
    data["characters"] = read_table(os.path.join(data_folder, "data_characters.tsv"))
    data["traits"] = read_table(os.path.join(data_folder, "data_traits.tsv"))
    data["counts"] = None
    data["stds"] = None
    counts_path = os.path.join(data_folder, "data_raw_Acounts.tsv")
    stds_path = os.path.join(data_folder, "data_raw_Astds.txt")
    if os.path.exists(counts_path) and os.path.exists(stds_path):
        data["counts"] = np.loadtxt(counts_path)
        data["stds"] = np.loadtxt(stds_path)
    data["robustness"] = {}
    if derived_folder:
        path = os.path.join(derived_folder, "robustness_001.csv")
        if os.path.exists(path):
            with open(path, encoding="utf-8", newline="") as handle:
                for row in csv.DictReader(handle):
                    data["robustness"][int(row["index"]) - 1] = row
    return data


def compute(data):
    ratings = data["ratings"]
    trait_count, character_count = ratings.shape
    basis, singular, _ = np.linalg.svd(ratings, full_matrices=True)
    singular = np.concatenate([singular, np.zeros(trait_count - len(singular))])
    scores = ratings.T @ basis
    cosines = scores / np.linalg.norm(scores, axis=1, keepdims=True)
    flips = np.sign((cosines * data["saved_cosines"]).sum(axis=0))
    flips[flips == 0] = 1.0
    basis = basis * flips
    scores = scores * flips
    cosines = cosines * flips

    character_sizes = np.linalg.norm(ratings, axis=0)
    character_relative = character_sizes / character_sizes.max()
    trait_sizes = np.linalg.norm(ratings, axis=1)
    trait_relative = trait_sizes / trait_sizes.max()
    trait_loadings = basis * singular
    trait_cosines = trait_loadings / trait_sizes[:, None]

    tables = assignment.triple_axes(scores[:, :6])
    v1_codes, v1_ratios, v1_energy = assignment.assign(cosines, tables)
    levels = assignment.tier_levels(cosines)
    tier_codes, tier_energies = assignment.tier_codes(cosines, levels)

    squared = (ratings ** 2).sum(axis=0)
    distance_squared = squared[:, None] + squared[None, :] - 2 * ratings.T @ ratings
    np.fill_diagonal(distance_squared, 0)
    character_distances = np.sqrt(np.clip(distance_squared, 0, None))
    upper = np.triu_indices(character_count, 1)
    character_pairs = np.sort(character_distances[upper])

    trait_squared = (ratings ** 2).sum(axis=1)
    cross = ratings @ ratings.T
    same = np.sqrt(np.clip(trait_squared[:, None] + trait_squared[None, :] - 2 * cross, 0, None))
    flipped = np.sqrt(np.clip(trait_squared[:, None] + trait_squared[None, :] + 2 * cross, 0, None))
    trait_distances = np.minimum(same, flipped)
    trait_flipped = flipped < same
    np.fill_diagonal(trait_distances, 0)
    trait_upper = np.triu_indices(trait_count, 1)
    trait_pairs = np.sort(trait_distances[trait_upper])

    variance = singular ** 2 / (singular ** 2).sum()
    return {
        "character_count": character_count,
        "trait_count": trait_count,
        "singular": singular,
        "variance": variance,
        "cosines": cosines,
        "character_relative": character_relative,
        "character_components": 100 * cosines * character_relative[:, None],
        "character_energies": 100 * cosines ** 2,
        "size_rank": rank_descending(character_relative),
        "trait_cosines": trait_cosines,
        "trait_relative": trait_relative,
        "trait_components": 100 * trait_cosines * trait_relative[:, None],
        "trait_energies": 100 * trait_cosines ** 2,
        "trait_size_rank": rank_descending(trait_relative),
        "v1_codes": v1_codes,
        "v1_ratios": v1_ratios,
        "v1_energy": 100 * v1_energy,
        "v1_component": 100 * character_relative * np.sqrt(v1_energy),
        "v1_rank": rank_descending(np.where(v1_codes > 0, v1_ratios, 0.0)),
        "levels": levels,
        "dominant": tier_codes[0],
        "secondary": tier_codes[1],
        "dominant_energy": 100 * tier_energies[0],
        "dominant_component": 100 * character_relative * np.sqrt(tier_energies[0]),
        "character_distances": character_distances,
        "character_pairs": character_pairs,
        "trait_distances": trait_distances,
        "trait_flipped": trait_flipped,
        "trait_pairs": trait_pairs,
    }


def direction_alignment(cosines, code):
    """Cosine of each row with the equal-weight direction of an archetype class."""
    members = code_members(code)
    total = np.zeros(len(cosines))
    for dimension, digit in members.items():
        sign = 1.0 if digit == 1 else -1.0
        total = total + sign * cosines[:, dimension]
    return total / np.sqrt(len(members))


def percentile_farther(sorted_pairs, distance):
    closer = np.searchsorted(sorted_pairs, distance)
    return 100 * (1 - closer / len(sorted_pairs))


# ---------------------------------------------------------------------------
# Identities and links

def suffix_of(characters):
    first = os.path.basename(characters[0][5])
    match = re.search(r"-(\d+-\d+-\d+)\.pdf$", first)
    return match.group(1)


def character_identities(characters, suffix):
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
        result.append({"name": name, "story": story, "slug": slug, "story_slug": story_slug, "card": row[5]})
    return result


def trait_identities(traits, suffix):
    result = []
    tail = "-" + suffix + ".pdf"
    for row in traits:
        slug = os.path.basename(row[5])[: -len(tail)]
        result.append({"left": row[3], "right": row[4], "slug": slug, "card": row[5]})
    return result


class Linker:
    """Relative links from a page at a given depth below the site root."""

    def __init__(self, depth, offline):
        self.prefix = "../" * depth
        self.offline = offline

    def page(self, kind, slug=None):
        path = self.prefix + "archetypome/" + kind + "/"
        if slug is not None:
            path += slug + "/"
        if self.offline:
            path += "index.html"
        return path

    def home(self):
        path = self.prefix + "archetypome/"
        if self.offline:
            path += "index.html"
        return path

    def asset(self, name):
        return self.prefix + "assets/" + name


# ---------------------------------------------------------------------------
# Shared page parts

def archetype_parts(code, cosine_row, linker, extra_class=""):
    """Coloured pills for a class, weakest first, linked to the class page."""
    members = code_members(code)
    ordered = sorted(members.items(), key=lambda item: cosine_row[item[0]] ** 2)
    lines = ['<a class="parts{}" href="{}">'.format(extra_class, escape(linker.page("archetypes", archetype_slug(code))))]
    for dimension, digit in ordered:
        name = assignment.pole_name(dimension, digit)
        lines.append('<span class="part a-{}">{}</span>'.format(css_name(name), escape(name)))
    lines.append("</a>")
    return "".join(lines)


def inline_label(code, cosine_row=None):
    """Plain label with colour dots, for lists."""
    members = code_members(code)
    if cosine_row is not None:
        ordered = sorted(members.items(), key=lambda item: cosine_row[item[0]] ** 2)
    else:
        ordered = sorted(members.items(), key=lambda item: -item[0])
    pieces = []
    for dimension, digit in ordered:
        name = assignment.pole_name(dimension, digit)
        pieces.append('<span class="a-{}"><span class="swatch"></span>{}</span>'.format(css_name(name), escape(name)))
    return '<span class="inline-parts">' + " ".join(pieces) + "</span>"


def profile_panel(components, energies, dimensions, linker, legend=True, note=""):
    """The six-pair profile, plus essential dimensions 7 onward in the advanced view."""
    lines = ['<section class="panel profile" aria-label="Archetype profile">']
    if note:
        lines.append('<p class="note">{}</p>'.format(note))
    lines.append('<div class="axis" aria-hidden="true">')
    marks = [("end-left", "", "100"), ("quarter", "left:12.5%", "75"), ("", "left:25%", "50"), ("quarter", "left:37.5%", "25"), ("", "left:50%", "0"), ("quarter", "left:62.5%", "25"), ("", "left:75%", "50"), ("quarter", "left:87.5%", "75"), ("end-right", "", "100")]
    for css_class, style, text in marks:
        style_text = ' style="{}"'.format(style) if style else ""
        class_text = ' class="{}"'.format(css_class) if css_class else ""
        lines.append("<span{}{}>{}</span>".format(class_text, style_text, text))
    lines.append("</div>")
    if legend:
        lines.append('<div class="legend adv"><span><i></i>Component, compared across the population</span><span><i class="faded"></i>Energy, share of this one\'s total</span></div>')
    lines.append('<div class="pairs">')
    for dimension in dimensions:
        index = dimension["index"]
        component = components[index - 1]
        energy = energies[index - 1]
        side = "right" if component > 0 else "left"
        named = index <= 6
        negative = dimension["negative"]
        positive = dimension["positive"]
        if named:
            pole = positive["name"] if component > 0 else negative["name"]
            classes = "pair a-{}".format(css_name(pole))
            address_negative = linker.page("archetypes", negative["name"].replace(" ", "-"))
            address_positive = linker.page("archetypes", positive["name"].replace(" ", "-"))
        else:
            classes = "pair minor adv dx"
            address_negative = linker.page("dimensions", "{:03d}".format(index))
            address_positive = address_negative
        on_left = " on" if side == "left" else ""
        on_right = " on" if side == "right" else ""
        lines.append('<div class="{}" data-side="{}" style="--v:{};--e:{}">'.format(classes, side, number(min(abs(component), 100)), number(energy)))
        if named:
            lines.append('<div class="poles"><a class="pole left{}" href="{}">{}</a><a class="pole right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), escape(negative["name"]), on_right, escape(address_positive), escape(positive["name"])))
        else:
            lines.append('<a class="pairtitle" href="{}">Essential dimension {}</a>'.format(escape(address_negative), index))
        lines.append('<div class="track"><span class="bar"></span><span class="value">{}</span></div>'.format(number(abs(component))))
        lines.append('<div class="track energy adv"><span class="bar"></span><span class="value">{}%</span></div>'.format(number(energy)))
        lines.append('<div class="words"><a class="left{}" href="{}">{}</a><a class="right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), escape(" · ".join(negative["words"])), on_right, escape(address_positive), escape(" · ".join(positive["words"]))))
        lines.append("</div>")
    lines.append("</div>")
    lines.append("</section>")
    return "\n".join(lines)


def ranked_row(address, value_percent, label_html, value_text, extra_html="", position=None):
    rank = '<span class="rank">{}.</span> '.format(position) if position is not None else ""
    return '<li><a class="row" href="{}" style="--v:{}"><span class="fill"></span><span class="label">{}{}</span><span class="num">{}{}</span></a></li>'.format(
        escape(address), number(max(0.0, min(value_percent, 100.0))), rank, label_html, value_text, extra_html
    )


def ranked_list(rows):
    return '<ol class="rows">\n' + "\n".join(rows) + "\n</ol>"


def character_row(person, value_percent, value_text, linker, position, extra_html=""):
    label = "<b>{}</b> <span class=\"from\">{}</span>".format(escape(person["name"]), escape(person["story"]))
    return ranked_row(linker.page("characters", person["slug"]), value_percent, label, value_text, extra_html, position)


def trait_row_oriented(trait, toward_right, linker, value_percent, value_text, position, extra_html=""):
    if toward_right:
        away = trait["left"]
        toward = trait["right"]
    else:
        away = trait["right"]
        toward = trait["left"]
    label = '<span class="from">{} →</span> <b>{}</b>'.format(escape(away), escape(toward))
    return ranked_row(linker.page("traits", trait["slug"]), value_percent, label, value_text, extra_html, position)


def order_toggle():
    return '<div class="ordertoggle" role="group" aria-label="Order"><button type="button" data-set-order="component" aria-pressed="true">Component size</button><button type="button" data-set-order="alignment" aria-pressed="false">Alignment</button></div>'


# ---------------------------------------------------------------------------
# Character page

def character_page(index, context):
    data = context["data"]
    computed = context["computed"]
    people = context["people"]
    traits = context["trait_people"]
    linker = context["linker"]
    person = people[index]
    cosine_row = computed["cosines"][index]
    total = computed["character_count"]
    robustness = data["robustness"].get(index)

    tiers, outside = assignment.describe_tiers(cosine_row, computed["levels"][index])
    dominant = int(computed["dominant"][index])
    secondary = int(computed["secondary"][index])

    lines = ['<div class="column-main">', '<section class="identity">']
    lines.append('<a class="story" href="{}">{}</a>'.format(escape(CARD_BASE + person["story_slug"] + "-" + context["suffix"] + ".pdf"), escape(person["story"])))
    lines.append('<h1 class="name">{}</h1>'.format(escape(person["name"])))
    lines.append('<div class="archetype">')
    if dominant == 0:
        lines.append('<span class="kind">Archetype</span><span class="parts"><span class="part none">Non-archetype</span></span>')
    else:
        lines.append('<span class="kind">Archetype</span>')
        lines.append('<div class="tier">' + archetype_parts(dominant, cosine_row, linker) + "</div>")
        if secondary:
            lines.append('<div class="tier secondary"><span class="with">with the sub-archetype</span>' + archetype_parts(secondary, cosine_row, linker) + "</div>")
    lines.append("</div>")
    if robustness is not None:
        near = int(robustness["dominant_adjacent_code"])
        share = float(robustness["dominant_adjacent_share"])
        if share >= ADJACENT_SHARE_SHOWN:
            near_text = inline_label(near, cosine_row) if near else "non-archetype"
            lines.append('<div class="near">Also close to <b>{}</b> <span class="adv">({}% of resamples)</span></div>'.format(near_text, number(100 * share, 0)))

    measures = []
    if dominant:
        measures.append("Archetype energy <b>{}%</b>".format(number(computed["dominant_energy"][index])))
        measures.append("component <b>{}</b>".format(number(computed["dominant_component"][index])))
    measures.append("Relative size <b>{}%</b>, rank {} of {}{}".format(number(100 * computed["character_relative"][index], 0), computed["size_rank"][index], total, context["steppers"]["size"][index]))
    if robustness is not None:
        measures.append("Agreement <b>{}%</b> (dominant), {}% (with sub-archetype)".format(number(100 * float(robustness["dominant_agreement"]), 0), number(100 * float(robustness["both_agreement"]), 0)))
    lines.append('<div class="measures adv">' + "".join("<span>{}</span>".format(item) for item in measures) + "</div>")

    tier_lines = []
    for position, tier in enumerate(tiers):
        label = inline_label(tier["code"], cosine_row)
        step = ""
        if tier["step"] is not None:
            borderline = assignment.BORDERLINE_LOW <= tier["step"] <= assignment.BORDERLINE_HIGH
            step = ", step to next {}{}".format(number(tier["step"], 2), " (borderline)" if borderline else "")
        floor = "" if tier["above_floor"] else ", below the floor"
        tier_lines.append("<span>Tier {}: {} energy <b>{}%</b>{}{}</span>".format(position + 1, label, number(100 * tier["energy"]), step, floor))
    tier_lines.append("<span>Floor (largest energy outside the six): {}%</span>".format(number(100 * outside)))
    lines.append('<div class="tierlist adv">' + "".join(tier_lines) + "</div>")

    v1 = int(computed["v1_codes"][index])
    v1_lines = ["<span>Version 1 class (method 500):</span>"]
    if v1:
        ratio = computed["v1_ratios"][index]
        kind = "major" if ratio >= MAJOR_RATIO else ("minor" if ratio >= MINOR_RATIO else "weak")
        v1_lines.append('<span><a href="{}">{}</a>, {}, ratio <b>{}</b>, rank {} of {}{}</span>'.format(escape(linker.page("archetypes", archetype_slug(v1))), escape(assignment.ordered_label(v1, cosine_row)), kind, number(ratio), computed["v1_rank"][index], total, context["steppers"]["ratio"][index]))
        v1_lines.append("<span>Component {}, energy {}%</span>".format(number(computed["v1_component"][index]), number(computed["v1_energy"][index])))
    else:
        v1_lines.append("<span>Non-archetype</span>")
    if robustness is not None:
        v1_lines.append("<span>Agreement {}%</span>".format(number(100 * float(robustness["v1_agreement"]), 0)))
        near = int(robustness["v1_adjacent_code"])
        share = float(robustness["v1_adjacent_share"])
        if share >= ADJACENT_SHARE_SHOWN:
            near_text = escape(assignment.ordered_label(near, cosine_row)) if near else "non-archetype"
            v1_lines.append("<span>Also close to {} ({}%)</span>".format(near_text, number(100 * share, 0)))
    lines.append('<div class="v1 adv">' + "".join(v1_lines) + "</div>")
    lines.append("</section>")
    lines.append(profile_panel(computed["character_components"][index], computed["character_energies"][index], context["dimensions"][:DIMENSIONS_SHOWN_ON_PROFILES], linker))
    lines.append("</div>")

    lines.append('<div class="column-side">')
    trait_rows = []
    ratings = data["ratings"][:, index]
    for position, trait in enumerate(np.argsort(-np.abs(ratings), kind="stable")[:TOP_COUNT], start=1):
        value = ratings[trait]
        balance = 200 * abs(value)
        extra = ""
        if data["counts"] is not None:
            count = data["counts"][trait, index]
            error = 200 * data["stds"][trait, index] / np.sqrt(count)
            extra = '<span class="extra adv"> ±{} · n {}</span>'.format(number(error), int(count))
        trait_rows.append(trait_row_oriented(traits[trait], value > 0, linker, balance, number(balance), position, extra))
    lines.append('<section class="panel"><h2>Defining traits</h2><p class="sub adv">Balance of each trait pair from 0 to 100, with its standard error and number of ratings.</p>' + ranked_list(trait_rows) + "</section>")

    distances = computed["character_distances"][index]
    similar = [other for other in np.argsort(distances, kind="stable") if other != index][:TOP_COUNT]
    similar_rows = []
    for position, other in enumerate(similar, start=1):
        percentile = percentile_farther(computed["character_pairs"], distances[other])
        similar_rows.append(character_row(people[other], percentile, number(percentile) + "%", linker, position))
    lines.append('<section class="panel"><h2>Most similar characters</h2><p class="sub adv">Similarity percentile: the share of all character pairs that are farther apart.</p>' + ranked_list(similar_rows) + "</section>")
    lines.append("</div>")

    label = assignment.ordered_label(dominant, cosine_row) if dominant else "Non-archetype"
    if secondary:
        label += " with " + assignment.ordered_label(secondary, cosine_row)
    return {
        "title": "{} ({})".format(person["name"], person["story"]),
        "description": "{} from {}: {}. Archetype profile, defining traits, and most similar characters.".format(person["name"], person["story"], label),
        "content": "\n".join(lines),
        "footer_links": [("PDF card", person["card"]), ("Character ratings", "https://openpsychometrics.org/tests/characters/stats/")],
    }


# ---------------------------------------------------------------------------
# Trait page

def trait_page(trait_index, context):
    data = context["data"]
    computed = context["computed"]
    people = context["people"]
    traits = context["trait_people"]
    linker = context["linker"]
    trait = traits[trait_index]
    total = computed["trait_count"]

    lines = ['<div class="column-main">', '<section class="identity">']
    lines.append('<span class="kindlabel">Trait</span>')
    lines.append('<h1 class="name title-poles">{}<span class="vs">⇔</span>{}</h1>'.format(escape(trait["left"]), escape(trait["right"])))
    stepper = context["steppers"]["trait_size"][trait_index]
    lines.append('<div class="measures adv"><span>Relative trait size <b>{}%</b>, rank {} of {}{}</span></div>'.format(number(100 * computed["trait_relative"][trait_index], 0), computed["trait_size_rank"][trait_index], total, stepper))
    lines.append("</section>")
    note = "How this trait pair lines up with each archetype dimension. The bar points to the archetype that goes with <b>{}</b>.".format(escape(trait["right"]))
    lines.append(profile_panel(computed["trait_components"][trait_index], computed["trait_energies"][trait_index], context["dimensions"][:DIMENSIONS_SHOWN_ON_PROFILES], linker, note=note))
    lines.append("</div>")

    lines.append('<div class="column-side">')
    ratings = data["ratings"][trait_index]
    for pole_name, sign in ((trait["left"], -1.0), (trait["right"], 1.0)):
        order = np.argsort(-sign * ratings, kind="stable")[:TOP_COUNT]
        rows = []
        for position, character in enumerate(order, start=1):
            value = ratings[character]
            balance = 200 * abs(value)
            extra = ""
            if data["counts"] is not None:
                count = data["counts"][trait_index, character]
                error = 200 * data["stds"][trait_index, character] / np.sqrt(count)
                extra = '<span class="extra adv"> ±{} · n {}</span>'.format(number(error), int(count))
            rows.append(character_row(people[character], balance, number(balance), linker, position, extra))
        lines.append('<section class="panel"><h2>Most {} characters</h2>'.format(escape(pole_name)) + ranked_list(rows) + "</section>")

    distances = computed["trait_distances"][trait_index]
    similar = [other for other in np.argsort(distances, kind="stable") if other != trait_index][:TOP_COUNT]
    rows = []
    for position, other in enumerate(similar, start=1):
        percentile = percentile_farther(computed["trait_pairs"], distances[other])
        flipped = computed["trait_flipped"][trait_index, other]
        other_trait = traits[other]
        if flipped:
            label = "<b>{}</b> ⇔ {}".format(escape(other_trait["right"]), escape(other_trait["left"]))
        else:
            label = "<b>{}</b> ⇔ {}".format(escape(other_trait["left"]), escape(other_trait["right"]))
        rows.append(ranked_row(linker.page("traits", other_trait["slug"]), percentile, label, number(percentile) + "%", "", position))
    lines.append('<section class="panel"><h2>Most similar traits</h2><p class="sub">Shown in the orientation that matches <b>{}</b> ⇔ {}.</p><p class="sub adv">Similarity percentile among all trait pairs, either way round.</p>'.format(escape(trait["left"]), escape(trait["right"])) + ranked_list(rows) + "</section>")
    lines.append("</div>")
    return {
        "title": "{} ⇔ {}".format(trait["left"], trait["right"]),
        "description": "The trait pair {} ⇔ {}: how it lines up with the archetypes, the characters at each end, and similar traits.".format(trait["left"], trait["right"]),
        "content": "\n".join(lines),
        "footer_links": [("PDF card", trait["card"])],
    }


# ---------------------------------------------------------------------------
# Archetype page

def archetype_page(code, context):
    computed = context["computed"]
    people = context["people"]
    traits = context["trait_people"]
    linker = context["linker"]
    members = code_members(code)
    size = len(members)
    label = fixed_label(code)
    slug = archetype_slug(code)
    alias = context["archetype_names"].get(label, "")

    character_alignment = direction_alignment(computed["cosines"], code)
    character_component = 100 * character_alignment * computed["character_relative"]
    trait_alignment = direction_alignment(computed["trait_cosines"], code)

    dominant_members = np.where(computed["dominant"] == code)[0]
    secondary_members = np.where(computed["secondary"] == code)[0]
    v1_members = np.where(computed["v1_codes"] == code)[0]

    lines = ['<div class="column-main">', '<section class="identity">']
    lines.append('<span class="kindlabel">{}</span>'.format(kind_of_archetype(size)))
    pills = []
    for dimension, digit in sorted(members.items(), key=lambda item: -item[0]):
        name = assignment.pole_name(dimension, digit)
        pills.append('<span class="part a-{}">{}</span>'.format(css_name(name), escape(name)))
    lines.append('<h1 class="name"><span class="parts">' + "".join(pills) + "</span></h1>")
    if alias:
        lines.append('<div class="alias">The {}</div>'.format(escape(alias)))
    word_lines = []
    for dimension, digit in sorted(members.items(), key=lambda item: -item[0]):
        side = "positive" if digit == 1 else "negative"
        words = context["dimensions"][dimension][side]["words"]
        name = assignment.pole_name(dimension, digit)
        word_lines.append('<span class="a-{}"><span class="swatch"></span><b>{}</b>: {}</span>'.format(css_name(name), escape(name), escape(" · ".join(words))))
    lines.append('<div class="tierlist">' + "".join(word_lines) + "</div>")
    facts = ['<span><b>{}</b> characters have it as their archetype</span>'.format(len(dominant_members))]
    if len(secondary_members):
        facts.append('<span><b>{}</b> more as their sub-archetype</span>'.format(len(secondary_members)))
    lines.append('<div class="facts">' + "".join(facts) + "</div>")
    if size <= 3:
        lines.append('<div class="v1 adv"><span>Version 1 (method 500): <b>{}</b> characters in this class</span></div>'.format(len(v1_members)))
    else:
        lines.append('<div class="v1 adv"><span>Version 1 stops at three archetypes, so this class exists only in the tiered method.</span></div>')
    lines.append("</section>")

    if len(dominant_members):
        group = dominant_members
        note = "Average profile of the {} characters with this archetype.".format(len(dominant_members))
    else:
        group = np.argsort(-character_component, kind="stable")[:TOP_COUNT]
        note = "No character has this as their archetype. Average profile of the {} characters most aligned with it.".format(len(group))
    lines.append(profile_panel(computed["character_components"][group].mean(axis=0), computed["character_energies"][group].mean(axis=0), context["dimensions"][:DIMENSIONS_SHOWN_ON_PROFILES], linker, note=note))
    lines.append("</div>")

    lines.append('<div class="column-side">')
    if len(dominant_members):
        ranked = dominant_members[np.argsort(-computed["dominant_component"][dominant_members], kind="stable")]
        rows = [character_row(people[character], computed["dominant_component"][character], number(computed["dominant_component"][character]), linker, position) for position, character in enumerate(ranked[:TOP_COUNT], start=1)]
        block = '<section class="panel"><h2>Its characters</h2><p class="sub adv">Ranked by the component of their archetype tier.</p>' + ranked_list(rows)
        if len(ranked) > TOP_COUNT:
            more = [character_row(people[character], computed["dominant_component"][character], number(computed["dominant_component"][character]), linker, position) for position, character in enumerate(ranked[TOP_COUNT:], start=TOP_COUNT + 1)]
            block += '<details class="more"><summary>All {} characters</summary>{}</details>'.format(len(ranked), ranked_list(more))
        lines.append(block + "</section>")

    order_component = np.argsort(-character_component, kind="stable")[:TOP_COUNT]
    order_alignment = np.argsort(-character_alignment, kind="stable")[:TOP_COUNT]
    rows_component = [character_row(people[character], character_component[character], number(character_component[character]), linker, position) for position, character in enumerate(order_component, start=1)]
    rows_alignment = [character_row(people[character], 100 * character_alignment[character], number(100 * character_alignment[character]), linker, position) for position, character in enumerate(order_alignment, start=1)]
    lines.append('<section class="panel"><div class="panelhead"><h2>Closest characters</h2>{}</div><p class="sub by-component">Component size: how far each character goes in this direction.</p><p class="sub by-alignment">Alignment: how closely each character points in this direction, whatever their size.</p><div class="by-component">{}</div><div class="by-alignment">{}</div></section>'.format(order_toggle(), ranked_list(rows_component), ranked_list(rows_alignment)))

    if len(secondary_members):
        ranked = secondary_members[np.argsort(-character_component[secondary_members], kind="stable")]
        rows = [character_row(people[character], character_component[character], number(character_component[character]), linker, position) for position, character in enumerate(ranked[:TOP_COUNT], start=1)]
        block = '<section class="panel"><h2>As a sub-archetype</h2>' + ranked_list(rows)
        if len(ranked) > TOP_COUNT:
            more = [character_row(people[character], character_component[character], number(character_component[character]), linker, position) for position, character in enumerate(ranked[TOP_COUNT:], start=TOP_COUNT + 1)]
            block += '<details class="more"><summary>All {} characters</summary>{}</details>'.format(len(ranked), ranked_list(more))
        lines.append(block + "</section>")

    trait_order = np.argsort(-np.abs(trait_alignment), kind="stable")[:TOP_COUNT]
    rows = [trait_row_oriented(traits[trait], trait_alignment[trait] > 0, linker, 100 * abs(trait_alignment[trait]) / max(1e-9, abs(trait_alignment[trait_order[0]])), number(100 * abs(trait_alignment[trait])), position) for position, trait in enumerate(trait_order, start=1)]
    lines.append('<section class="panel"><h2>Defining traits</h2><p class="sub adv">Alignment of each trait pair with this direction, times 100.</p>' + ranked_list(rows) + "</section>")

    if size <= 3 and len(v1_members):
        ranked = v1_members[np.argsort(-computed["v1_ratios"][v1_members], kind="stable")]
        rows = [character_row(people[character], 100 * min(computed["v1_ratios"][character], 50) / 50, number(computed["v1_ratios"][character]), linker, position) for position, character in enumerate(ranked, start=1)]
        lines.append('<section class="panel adv"><h2>Version 1 class members</h2><p class="sub">Ranked by archetype ratio (method 500).</p><details class="more"><summary>All {} characters</summary>{}</details></section>'.format(len(ranked), ranked_list(rows)))
    lines.append("</div>")

    footer = []
    if size <= 3:
        footer.append(("PDF card", CARD_BASE + "Archetype-" + slug + "-component-size-" + context["suffix"] + ".pdf"))
    title = "-".join(assignment.pole_name(dimension, digit) for dimension, digit in sorted(members.items(), key=lambda item: -item[0]))
    return {
        "title": title + (" (the {})".format(alias) if alias else ""),
        "description": "The {} archetype {}: its characters, its profile, and the traits that define it.".format(kind_of_archetype(size).lower(), title),
        "content": "\n".join(lines),
        "footer_links": footer,
    }


# ---------------------------------------------------------------------------
# Essential dimension page

def dimension_page(index, context):
    computed = context["computed"]
    people = context["people"]
    traits = context["trait_people"]
    linker = context["linker"]
    dimension = context["dimensions"][index - 1]
    negative = dimension["negative"]
    positive = dimension["positive"]
    column = index - 1
    named = index <= 6

    lines = ['<div class="column-main">', '<section class="identity">']
    lines.append('<span class="kindlabel">Essential dimension {}{}</span>'.format(index, " · archetype dimension" if named else ""))
    if named:
        lines.append('<h1 class="name title-poles"><span class="a-{}"><span class="swatch"></span>{}</span><span class="vs">⇔</span><span class="a-{}"><span class="swatch"></span>{}</span></h1>'.format(css_name(negative["name"]), escape(negative["name"]), css_name(positive["name"]), escape(positive["name"])))
    else:
        lines.append('<h1 class="name title-poles">Dimension {}</h1>'.format(index))
    lines.append('<div class="tierlist"><span><b>{}</b>: {}</span><span><b>{}</b>: {}</span></div>'.format(escape(negative["name"] or "Negative pole"), escape(" · ".join(negative["words"])), escape(positive["name"] or "Positive pole"), escape(" · ".join(positive["words"]))))
    previous_link = '<a href="{}">← {}</a>'.format(escape(linker.page("dimensions", "{:03d}".format(index - 1))), index - 1) if index > 1 else ""
    next_link = '<a href="{}">{} →</a>'.format(escape(linker.page("dimensions", "{:03d}".format(index + 1))), index + 1) if index < context["dimension_count"] else ""
    lines.append('<div class="measures adv"><span>Share of variance <b>{}%</b></span><span>Singular value <b>{}</b></span></div>'.format(number(100 * computed["variance"][column], 2), number(computed["singular"][column], 2)))
    lines.append('<div class="facts stepper">{} {}</div>'.format(previous_link, next_link))
    lines.append("</section>")

    for pole, sign in ((negative, -1.0), (positive, 1.0)):
        values = sign * computed["trait_components"][:, column]
        order = np.argsort(-values, kind="stable")[:TOP_COUNT]
        top = max(1e-9, values[order[0]])
        rows = []
        for position, trait in enumerate(order, start=1):
            toward_right = (computed["trait_components"][trait, column] > 0) == (sign > 0)
            rows.append(trait_row_oriented(traits[trait], toward_right, linker, 100 * values[trait] / top, number(values[trait]), position))
        heading = "Traits toward {}".format(escape(pole["name"])) if pole["name"] else "Traits toward the {} pole".format("negative" if sign < 0 else "positive")
        lines.append('<section class="panel"><h2>{}</h2><p class="sub adv">Trait component on this dimension, compared across traits.</p>{}</section>'.format(heading, ranked_list(rows)))
    lines.append("</div>")

    lines.append('<div class="column-side">')
    for pole, sign in ((negative, -1.0), (positive, 1.0)):
        components = sign * computed["character_components"][:, column]
        alignments = sign * 100 * computed["cosines"][:, column]
        rows_component = [character_row(people[character], components[character], number(components[character]), linker, position) for position, character in enumerate(np.argsort(-components, kind="stable")[:TOP_COUNT], start=1)]
        rows_alignment = [character_row(people[character], alignments[character], number(alignments[character]), linker, position) for position, character in enumerate(np.argsort(-alignments, kind="stable")[:TOP_COUNT], start=1)]
        heading = "Characters toward {}".format(escape(pole["name"])) if pole["name"] else "Characters toward the {} pole".format("negative" if sign < 0 else "positive")
        lines.append('<section class="panel"><div class="panelhead"><h2>{}</h2>{}</div><div class="by-component">{}</div><div class="by-alignment">{}</div></section>'.format(heading, order_toggle(), ranked_list(rows_component), ranked_list(rows_alignment)))
    lines.append("</div>")

    title = "Essential dimension {}".format(index)
    if named:
        title += ": {} ⇔ {}".format(negative["name"], positive["name"])
    footer = [
        ("PDF card, negative side", CARD_BASE + "Essential-Trait-{:03d}-negative-component-size-{}.pdf".format(index, context["suffix"])),
        ("PDF card, positive side", CARD_BASE + "Essential-Trait-{:03d}-positive-component-size-{}.pdf".format(index, context["suffix"])),
    ]
    return {
        "title": title,
        "description": "{}: the traits and characters at each end.".format(title),
        "content": "\n".join(lines),
        "footer_links": footer,
    }


# ---------------------------------------------------------------------------
# Index pages

def filter_bar(placeholder):
    return '<div class="filterbar"><input type="search" id="filter" placeholder="{}" aria-label="{}" autocomplete="off"><span id="filter-count"></span></div>'.format(escape(placeholder), escape(placeholder))


def characters_index(context):
    computed = context["computed"]
    people = context["people"]
    linker = context["linker"]
    by_story = {}
    for index, person in enumerate(people):
        by_story.setdefault(person["story"], []).append(index)
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Characters</h1><p>{} characters from {} stories. Each is placed in a six-dimensional space of archetypes from how thousands of people rated them on {} trait pairs.</p></section>'.format(len(people), len(by_story), computed["trait_count"])]
    lines.append(filter_bar("Find a character, story, or archetype"))
    lines.append('<div class="groups">')
    for story in sorted(by_story, key=lambda text: text.lower()):
        lines.append('<section class="group" data-group><h2>{}<span class="count">{}</span></h2><ul class="entries">'.format(escape(story), len(by_story[story])))
        for index in sorted(by_story[story], key=lambda position: people[position]["name"].lower()):
            person = people[index]
            dominant = int(computed["dominant"][index])
            label_text = assignment.ordered_label(dominant, computed["cosines"][index]) if dominant else "Non-archetype"
            label_html = inline_label(dominant, computed["cosines"][index]) if dominant else "Non-archetype"
            search = " ".join([person["name"], story, label_text]).lower()
            lines.append('<li data-search="{}"><a href="{}"><span>{}</span><span class="meta">{}</span></a></li>'.format(escape(search), escape(linker.page("characters", person["slug"])), escape(person["name"]), label_html))
        lines.append("</ul></section>")
    lines.append("</div>")
    return {"title": "Characters", "description": "All characters in the archetypome, by story.", "content": "\n".join(lines), "footer_links": []}


def traits_index(context):
    traits = context["trait_people"]
    linker = context["linker"]
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Traits</h1><p>{} trait pairs. Every character was rated on where they sit between the two ends of each pair.</p></section>'.format(len(traits))]
    lines.append(filter_bar("Find a trait"))
    lines.append('<div class="groups"><section class="group" data-group><ul class="entries">')
    for trait in sorted(traits, key=lambda item: item["left"].lower()):
        search = (trait["left"] + " " + trait["right"]).lower()
        lines.append('<li data-search="{}"><a href="{}"><span>{} ⇔ {}</span></a></li>'.format(escape(search), escape(linker.page("traits", trait["slug"])), escape(trait["left"]), escape(trait["right"])))
    lines.append("</ul></section></div>")
    return {"title": "Traits", "description": "All trait pairs in the archetypome.", "content": "\n".join(lines), "footer_links": []}


def archetypes_index(context):
    computed = context["computed"]
    linker = context["linker"]
    codes = context["archetype_codes"]
    dominant_counts = {}
    for code in computed["dominant"]:
        dominant_counts[int(code)] = dominant_counts.get(int(code), 0) + 1
    v1_counts = {}
    for code in computed["v1_codes"]:
        v1_counts[int(code)] = v1_counts.get(int(code), 0) + 1
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Archetypes</h1><p>Six dimensions, twelve archetypes, and their combinations. Each character has a main archetype, made of one or more archetypes of similar strength, and often a sub-archetype. The number beside each is how many characters have it as their main archetype.</p></section>']
    lines.append(filter_bar("Find an archetype"))
    lines.append('<div class="groups">')
    sections = [
        ("Primary archetypes", [code for code in codes if code_size(code) == 1 and list(code_members(code))[0] < 3]),
        ("Secondary archetypes", [code for code in codes if code_size(code) == 1 and list(code_members(code))[0] >= 3]),
        ("Dual archetypes", [code for code in codes if code_size(code) == 2]),
        ("Triple archetypes", [code for code in codes if code_size(code) == 3]),
        ("Four-way and larger", [code for code in codes if code_size(code) >= 4]),
    ]
    for heading, group in sections:
        group = sorted(group, key=lambda code: (-dominant_counts.get(code, 0), fixed_label(code)))
        lines.append('<section class="group" data-group><h2>{}<span class="count">{}</span></h2><ul class="entries">'.format(heading, len(group)))
        for code in group:
            label = fixed_label(code)
            alias = context["archetype_names"].get(label, "")
            search = (label.replace("-", " ") + " " + alias).lower()
            meta = "{}".format(dominant_counts.get(code, 0))
            if code_size(code) <= 3:
                meta += '<span class="adv"> · v1 {}</span>'.format(v1_counts.get(code, 0))
            alias_html = ' <span class="from">({})</span>'.format(escape(alias)) if alias else ""
            lines.append('<li data-search="{}"><a href="{}"><span>{}{}</span><span class="meta">{}</span></a></li>'.format(escape(search), escape(linker.page("archetypes", archetype_slug(code))), inline_label(code), alias_html, meta))
        lines.append("</ul></section>")
    lines.append("</div>")
    return {"title": "Archetypes", "description": "All archetypes and archetype combinations in the archetypome.", "content": "\n".join(lines), "footer_links": [("PDF index card", CARD_BASE + "archetypes-" + context["suffix"] + ".pdf")]}


def dimensions_index(context):
    computed = context["computed"]
    linker = context["linker"]
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Essential dimensions</h1><p>The dimensions of the singular value decomposition of the character-trait ratings, in order of strength. The first six are the archetype dimensions.</p></section>']
    lines.append('<div class="groups"><section class="group"><ul class="entries">')
    for index in range(1, context["dimension_count"] + 1):
        dimension = context["dimensions"][index - 1]
        if index <= 6:
            text = "{} ⇔ {}".format(dimension["negative"]["name"], dimension["positive"]["name"])
        else:
            text = "{} ⇔ {}".format(" · ".join(dimension["negative"]["words"]), " · ".join(dimension["positive"]["words"]))
        lines.append('<li><a href="{}"><span><b>{}.</b> {}</span><span class="meta">{}%</span></a></li>'.format(escape(linker.page("dimensions", "{:03d}".format(index))), index, escape(text), number(100 * computed["variance"][index - 1], 1)))
    lines.append("</ul></section></div>")
    return {"title": "Essential dimensions", "description": "The essential dimensions of character space.", "content": "\n".join(lines), "footer_links": []}


def home_page(context):
    linker = context["linker"]
    computed = context["computed"]
    lines = ['<section class="intro"><h1>The Archetypome</h1><p>Where {} fictional characters sit in a space of archetypes, measured from how volunteers rated them on {} trait pairs. Six dimensions emerge: Fool ⇔ Hero, Angel ⇔ Demon, and Traditionalist ⇔ Adventurer, then Lone Wolf ⇔ Diva, Outcast ⇔ Sophisticate, and Brute ⇔ Geek.</p></section>'.format(computed["character_count"], computed["trait_count"])]
    cards = [
        ("characters", "Characters", "{} characters, each with an archetype profile.".format(computed["character_count"])),
        ("archetypes", "Archetypes", "The twelve archetypes and their combinations."),
        ("traits", "Traits", "{} trait pairs and the characters at each end.".format(computed["trait_count"])),
        ("dimensions", "Dimensions", "The essential dimensions of character space."),
    ]
    lines.append('<div class="cards">')
    for kind, title, text in cards:
        lines.append('<a href="{}"><b>{}</b><span>{}</span></a>'.format(escape(linker.page(kind)), title, text))
    lines.append("</div>")
    return {"title": "The Archetypome", "description": "Fictional characters in a six-dimensional space of archetypes.", "content": "\n".join(lines), "footer_links": []}


# ---------------------------------------------------------------------------
# Steppers: previous and next by rank

def steppers(ranks, slugs, kind, linker_for_page):
    order = np.argsort(ranks)
    result = []
    for index in range(len(ranks)):
        position = ranks[index] - 1
        links = []
        if position > 0:
            links.append('<a href="{}" title="Previous by rank">↑</a>'.format(escape(linker_for_page.page(kind, slugs[order[position - 1]]))))
        if position < len(ranks) - 1:
            links.append('<a href="{}" title="Next by rank">↓</a>'.format(escape(linker_for_page.page(kind, slugs[order[position + 1]]))))
        result.append(' <span class="stepper">' + "".join(links) + "</span>")
    return result


# ---------------------------------------------------------------------------
# Writing

def render(page, kind, depth, context, shell, stylesheet, script, catalog):
    linker = Linker(depth, context["offline"])
    context["linker"] = linker
    built = page()
    if context["standalone"]:
        head_assets = "<style>\n" + stylesheet + "</style>"
        body_assets = "<script>\n" + catalog + "</script>\n<script>\n" + script + "</script>"
        address_mode = "hash"
    else:
        head_assets = '<link rel="stylesheet" href="{}">'.format(linker.asset("site.css"))
        body_assets = '<script src="{}"></script>\n<script src="{}"></script>'.format(linker.asset("catalog.js"), linker.asset("site.js"))
        address_mode = "query"
    footer_links = "\n".join('    <a href="{}">{}</a>'.format(escape(address), escape(text)) for text, address in built["footer_links"])
    values = {
        "title": escape(built["title"]),
        "description": escape(built["description"]),
        "head_assets": head_assets,
        "body_assets": body_assets,
        "kind": kind,
        "root": "../" * depth,
        "offline": "true" if context["offline"] else "false",
        "address_mode": address_mode,
        "page_class": kind + "page" if kind else "indexpage",
        "url_home": linker.home(),
        "url_characters": linker.page("characters"),
        "url_archetypes": linker.page("archetypes"),
        "url_traits": linker.page("traits"),
        "url_dimensions": linker.page("dimensions"),
        "content": built["content"],
        "footer_links": footer_links,
        "n_characters": str(context["computed"]["character_count"]),
        "n_traits": str(context["computed"]["trait_count"]),
        "n_stories": str(context["story_count"]),
        "version_line": context["version_line"],
    }
    text = shell
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", value)
    return text


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True)
    parser.add_argument("--derived", default=None)
    parser.add_argument("--out", required=True)
    parser.add_argument("--offline", action="store_true", help="links end in index.html, for browsing from a folder")
    parser.add_argument("--standalone", action="store_true", help="single self-contained character pages only")
    parser.add_argument("--only-character", action="append", default=[])
    parser.add_argument("--dimensions", type=int, default=DIMENSIONS_SHOWN_ON_PROFILES, help="number of essential dimension pages")
    arguments = parser.parse_args()

    data = load(arguments.data, arguments.derived)
    computed = compute(data)
    suffix = suffix_of(data["characters"])
    people = character_identities(data["characters"], suffix)
    trait_people = trait_identities(data["traits"], suffix)
    dimensions = json.loads(read_text("config", "archetype_dimensions.json"))["dimensions"]
    dimension_count = min(arguments.dimensions, len(dimensions))
    archetype_names = json.loads(read_text("config", "archetype_names.json"))["names"]

    codes = set()
    for combination in assignment.COMBINATIONS:
        for signs in range(2 ** len(combination)):
            code = 0
            for bit, dimension in enumerate(combination):
                digit = 1 if (signs >> bit) & 1 else 2
                code += digit * 3 ** dimension
            codes.add(code)
    codes.update(int(code) for code in computed["dominant"] if code)
    codes.update(int(code) for code in computed["secondary"] if code)
    archetype_codes = sorted(codes)

    shell = read_text("templates", "page.html")
    stylesheet = read_text("templates", "assets", "site.css")
    script = read_text("templates", "assets", "site.js")
    catalog_data = {
        "labels": KIND_LABELS,
        "characters": [person["slug"] for person in people],
        "traits": [trait["slug"] for trait in trait_people],
        "archetypes": [archetype_slug(code) for code in archetype_codes],
        "dimensions": ["{:03d}".format(index) for index in range(1, dimension_count + 1)],
    }
    catalog = "window.TELEGNOMICS_CATALOG = " + json.dumps(catalog_data, separators=(",", ":")) + ";\n"

    context = {
        "data": data,
        "computed": computed,
        "suffix": suffix,
        "people": people,
        "trait_people": trait_people,
        "dimensions": dimensions,
        "dimension_count": dimension_count,
        "archetype_names": archetype_names,
        "archetype_codes": archetype_codes,
        "story_count": len(set(person["story"] for person in people)),
        "offline": arguments.offline,
        "standalone": arguments.standalone,
        "version_line": "Telegnomics build {}, {}. Archetypes by the tiered method (in development); version 1 by method 500.".format(BUILD_VERSION, datetime.date.today().isoformat()),
    }
    page_linker = Linker(3, arguments.offline)
    character_slugs = [person["slug"] for person in people]
    trait_slugs = [trait["slug"] for trait in trait_people]
    context["steppers"] = {
        "size": steppers(computed["size_rank"], character_slugs, "characters", page_linker),
        "ratio": steppers(computed["v1_rank"], character_slugs, "characters", page_linker),
        "trait_size": steppers(computed["trait_size_rank"], trait_slugs, "traits", page_linker),
    }

    out = arguments.out
    written = 0
    if arguments.standalone:
        for index, person in enumerate(people):
            if arguments.only_character and person["slug"] not in arguments.only_character:
                continue
            text = render(lambda: character_page(index, context), "characters", 0, context, shell, stylesheet, script, catalog)
            write_text(os.path.join(out, person["slug"] + ".html"), text)
            written += 1
        print("wrote", written, "standalone pages to", out)
        return

    write_text(os.path.join(out, "assets", "site.css"), stylesheet)
    write_text(os.path.join(out, "assets", "site.js"), script)
    write_text(os.path.join(out, "assets", "catalog.js"), catalog)

    def emit(path_parts, kind, depth, page):
        nonlocal written
        text = render(page, kind, depth, context, shell, stylesheet, script, catalog)
        write_text(os.path.join(out, *path_parts), text)
        written += 1

    emit(["archetypome", "index.html"], "", 1, lambda: home_page(context))
    emit(["archetypome", "characters", "index.html"], "characters", 2, lambda: characters_index(context))
    emit(["archetypome", "traits", "index.html"], "traits", 2, lambda: traits_index(context))
    emit(["archetypome", "archetypes", "index.html"], "archetypes", 2, lambda: archetypes_index(context))
    emit(["archetypome", "dimensions", "index.html"], "dimensions", 2, lambda: dimensions_index(context))
    for index, person in enumerate(people):
        emit(["archetypome", "characters", person["slug"], "index.html"], "characters", 3, lambda index=index: character_page(index, context))
    for index, trait in enumerate(trait_people):
        emit(["archetypome", "traits", trait["slug"], "index.html"], "traits", 3, lambda index=index: trait_page(index, context))
    for code in archetype_codes:
        emit(["archetypome", "archetypes", archetype_slug(code), "index.html"], "archetypes", 3, lambda code=code: archetype_page(code, context))
    for index in range(1, dimension_count + 1):
        emit(["archetypome", "dimensions", "{:03d}".format(index), "index.html"], "dimensions", 3, lambda index=index: dimension_page(index, context))
    redirect = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=archetypome/{0}"><title>Telegnomics</title></head><body><a href="archetypome/{0}">The Archetypome</a></body></html>\n'.format("index.html" if arguments.offline else "")
    write_text(os.path.join(out, "index.html"), redirect)
    print("wrote", written, "pages to", out)


if __name__ == "__main__":
    main()
