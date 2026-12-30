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
    robustness_003.csv

Pages are written to <out>/archetypome/<kind>/<slug>/index.html, with shared
files in <out>/assets. Links between pages are relative. With --offline they
end in index.html, so the site also works opened from a folder (as in a Zenodo
snapshot); without it they end in a slash, for a web server.
"""
import math
import argparse
import base64
import csv
import datetime
import html
import json
import os
import re
import sys
import unicodedata

import build_people
import site_shell
import build_compare
import urllib.parse

import numpy as np

import archetype_assignment as assignment

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CARD_BASE = "https://compstorylab.org/archetypometrics/cards/"
BUILD_VERSION = "102"

FLIP_ICON = '<svg class="flip-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h11M10 2l3 3-3 3M14 11H3M6 8l-3 3 3 3"></path></svg>'
TOP_COUNT = 12
# Character pages list more: 30 traits and 30 similar characters on wide screens,
# the first PHONE_LIST_COUNT on phones with a button for the rest.
CHARACTER_LIST_COUNT = 30
PHONE_LIST_COUNT = 12
ADJACENT_SHARE_SHOWN = 0.10
MAJOR_RATIO = 8.0
MINOR_RATIO = 4.0
DIMENSIONS_SHOWN_ON_PROFILES = 11
KIND_LABELS = {
    "characters": "character",
    "archetypes": "archetype",
    "traits": "trait",
    "dimensions": "dimension",
    "stories": "story",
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


def or_words(words):
    """Descriptor words of one pole, joined with slashes (any of them, not all).

    A word break opportunity follows each slash so long lists wrap on phones.
    """
    return "/<wbr>".join(escape(word) for word in words)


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
        path = os.path.join(derived_folder, "robustness_003.csv")
        if os.path.exists(path):
            with open(path, encoding="utf-8", newline="") as handle:
                for row in csv.DictReader(handle):
                    data["robustness"][int(row["index"]) - 1] = row
    return data


def limits_of(components):
    """Largest observed component toward each end of each dimension, as (left, right) magnitudes."""
    return np.maximum(-components.min(axis=0), 0), np.maximum(components.max(axis=0), 0)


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
    archetype_ratio = assignment.archetype_ratios(cosines, levels, tier_codes[0], tier_energies[0], tier_codes[1], tier_energies[1])
    rotated = assignment.assign_rotated(cosines, assignment.rotated_frames(scores))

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
    trait_levels = assignment.tier_levels(trait_cosines)
    trait_tiers = assignment.tier_codes(trait_cosines, trait_levels, depth=1)[0]
    return {
        "character_count": character_count,
        "trait_count": trait_count,
        "singular": singular,
        "variance": variance,
        "cosines": cosines,
        "basis": basis,
        "character_relative": character_relative,
        "character_components": 100 * cosines * character_relative[:, None],
        "character_limits": limits_of(100 * cosines * character_relative[:, None]),
        "trait_limits": limits_of(100 * trait_cosines * trait_relative[:, None]),
        "character_energies": 100 * cosines ** 2,
        "size_rank": rank_descending(character_relative),
        "trait_cosines": trait_cosines,
        "trait_relative": trait_relative,
        "trait_components": 100 * trait_cosines * trait_relative[:, None],
        "trait_energies": 100 * trait_cosines ** 2,
        "trait_size_rank": rank_descending(trait_relative),
        "trait_dominant": trait_tiers[0],
        "v1_codes": v1_codes,
        "v1_ratios": v1_ratios,
        "v1_energy": 100 * v1_energy,
        "v1_component": 100 * character_relative * np.sqrt(v1_energy),
        "v1_rank": rank_descending(np.where(v1_codes > 0, v1_ratios, 0.0)),
        "m600_codes": rotated["codes"],
        "m600_ratios": rotated["ratios"],
        "m600_energy": 100 * rotated["energies"],
        "m600_component": 100 * character_relative * np.sqrt(rotated["energies"]),
        "m600_size_codes": rotated["size_codes"],
        "m600_size_ratios": rotated["size_ratios"],
        "m600_rank": rank_descending(np.where(rotated["codes"] > 0, rotated["ratios"], 0.0)),
        "levels": levels,
        "dominant": tier_codes[0],
        "secondary": tier_codes[1],
        "dominant_energy": 100 * tier_energies[0],
        "dominant_component": 100 * character_relative * np.sqrt(tier_energies[0]),
        "archetype_ratio": archetype_ratio,
        "archetype_ratio_rank": rank_descending(archetype_ratio),
        "character_distances": character_distances,
        "character_pairs": character_pairs,
        "trait_distances": trait_distances,
        "trait_flipped": trait_flipped,
        "trait_pairs": trait_pairs,
    }



M600_NAME = "Method 600 (rotated frames, up to six-way)"


def method600_block(index, computed, cosine_row, linker, total, context):
    """Advanced-view lines for the rotated-frame method: the class, its ratio
    and rank, and the best class and ratio at each size from one to six."""
    code = int(computed["m600_codes"][index])
    lines = ["<span>{}:</span>".format(M600_NAME)]
    if code:
        ratio = computed["m600_ratios"][index]
        lines.append("<span>{}, ratio <b>{}</b>, rank {} of {}{}</span>".format(inline_label(code, cosine_row, linker), number(ratio), computed["m600_rank"][index], total, context["steppers"]["m600"][index]))
        lines.append("<span>Component {}, energy {}%</span>".format(number(computed["m600_component"][index]), number(computed["m600_energy"][index])))
    else:
        lines.append("<span>{}</span>".format(inline_label(0)))
    sizes = computed["m600_size_codes"].shape[1]
    best = int(np.argmax(computed["m600_size_ratios"][index])) if code else -1
    for column in range(sizes):
        size_code = int(computed["m600_size_codes"][index, column])
        size_ratio = computed["m600_size_ratios"][index, column]
        mark = " ◂" if column == best else ""
        lines.append('<span class="m600-size">Best {}-way: {}, ratio {}{}</span>'.format(column + 1, inline_label(size_code, cosine_row, linker), number(size_ratio), mark))
    return '<div class="v1 m600">' + "".join(lines) + "</div>"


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


CORRECTIONS = json.loads(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "config", "corrections.json"), encoding="utf-8").read())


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
        shown_story = CORRECTIONS["stories"].get(story, story)
        old_slug = None
        if shown_story != story:
            corrected_story_slug = corrected_slug(story_slug, slugify(shown_story.replace("&", "and")))
            if corrected_story_slug != story_slug:
                old_slug = slug
                slug = corrected_story_slug + slug[len(story_slug):]
                story_slug = corrected_story_slug
        result.append({"name": name, "story": shown_story, "story_source": story, "slug": slug, "story_slug": story_slug, "old_slug": old_slug, "card": row[5]})
    return result


def corrected_slug(old, new):
    """The corrected address, unless it differs from the old one only in letter case:
    a site built on a case-insensitive disk cannot hold both, so the old one stays."""
    if old.lower() == new.lower():
        return old
    return new


def trait_identities(traits, suffix):
    result = []
    tail = "-" + suffix + ".pdf"
    for row in traits:
        slug = os.path.basename(row[5])[: -len(tail)]
        left = CORRECTIONS["traits"].get(row[3], row[3])
        right = CORRECTIONS["traits"].get(row[4], row[4])
        old_slug = None
        if (left, right) != (row[3], row[4]):
            new_slug = corrected_slug(slug, slugify(left).lower() + "--" + slugify(right).lower())
            if new_slug != slug:
                old_slug = slug
                slug = new_slug
        first, second = slug.split("--")
        # A trait pair has no primary direction: it has a page each way round,
        # left--right and right--left.
        result.append({"left": left, "right": right, "slug": slug, "reverse_slug": second + "--" + first, "old_slug": old_slug, "card": row[5]})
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

    def root(self):
        """The Telegnomics main page, at the site root."""
        if self.offline:
            return self.prefix + "index.html"
        return self.prefix or "./"

    def home(self):
        path = self.prefix + "archetypome/"
        if self.offline:
            path += "index.html"
        return path

    def asset(self, name):
        # The build number on the end makes browsers fetch a script or
        # stylesheet afresh after each deploy instead of reusing an old copy.
        # (Not in the offline copy, opened from disk, where it is not needed.)
        if self.offline:
            return self.prefix + "assets/" + name
        return self.prefix + "assets/" + name + "?v=" + BUILD_VERSION


# ---------------------------------------------------------------------------
# Shared page parts

def archetype_parts(code, cosine_row, linker, extra_class=""):
    """Coloured pills for a class, weakest first, linked to the class page."""
    members = code_members(code)
    ordered = sorted(members.items(), key=lambda item: cosine_row[item[0]] ** 2)
    names = [assignment.pole_name(dimension, digit) for dimension, digit in ordered]
    return '<a class="parts{}" href="{}">{}</a>'.format(extra_class, escape(linker.page("archetypes", archetype_slug(code))), joined_pills(names))


def archetype_name(code, cosine_row, names):
    """The name of a class, from the named duals and triples of the three
    primary dimensions, and the code of the named part (for its page).

    A class that is exactly a named combination takes its name ("Goofball").
    One that adds archetypes from the secondary dimensions takes them as
    modifiers, weakest first as on the capsule ("Brute-Outcast Saint"); with
    three of them the name comes first ("Saint, with A, B, and C"). A class
    with fewer than two primary archetypes has no name: (None, 0)."""
    if not code:
        return None, 0
    members = code_members(code)
    primary = {dimension: digit for dimension, digit in members.items() if dimension < 3}
    if len(primary) < 2:
        return None, 0
    primary_code = sum(digit * 3 ** dimension for dimension, digit in primary.items())
    base = names.get(fixed_label(primary_code))
    if not base:
        return None, 0
    extras = sorted(((dimension, digit) for dimension, digit in members.items() if dimension >= 3), key=lambda item: cosine_row[item[0]] ** 2)
    extra_names = [assignment.pole_name(dimension, digit) for dimension, digit in extras]
    if not extra_names:
        return base, primary_code
    if len(extra_names) <= 2:
        return "-".join(extra_names) + " " + base, primary_code
    return "{}, with {}, and {}".format(base, ", ".join(extra_names[:-1]), extra_names[-1]), primary_code


def archetype_name_html(code, cosine_row, names, linker, css_class="archetype-name"):
    """The class's name as a link to the page of its named part, or ""."""
    name, primary_code = archetype_name(code, cosine_row, names)
    if not name:
        return ""
    return '<a class="{}" href="{}">{}</a>'.format(css_class, escape(linker.page("archetypes", archetype_slug(primary_code))), escape(name))


def joined_pills(names):
    """Segments of one archetype capsule; each but the last carries the next colour for the blend."""
    pieces = []
    for position, name in enumerate(names):
        blend = ' style="--next: var(--{})"'.format(css_name(names[position + 1])) if position + 1 < len(names) else ""
        pieces.append('<span class="part a-{}"{}>{}</span>'.format(css_name(name), blend, escape(name)))
    return "".join(pieces)


def inline_label(code, cosine_row=None, linker=None):
    """A small capsule that sits in a line of text, linked to the archetype's
    page when a linker is given. Code 0 is the non-archetype."""
    if not code:
        return '<span class="parts inline"><span class="part none">Non-archetype</span></span>'
    members = code_members(code)
    if cosine_row is not None:
        ordered = sorted(members.items(), key=lambda item: cosine_row[item[0]] ** 2)
    else:
        ordered = sorted(members.items(), key=lambda item: -item[0])
    pills = joined_pills([assignment.pole_name(dimension, digit) for dimension, digit in ordered])
    if linker is None:
        return '<span class="parts inline">' + pills + "</span>"
    return '<a class="parts inline" href="{}">{}</a>'.format(escape(linker.page("archetypes", archetype_slug(code))), pills)


# Every profile is grouped the same way: three primary archetype dimensions,
# three secondary ones, then complex semantic differentials, which are not
# archetypes and carry no names.
DIMENSION_GROUPS = {
    1: ("Primary archetypes", "Dimensions 1 to 3", ""),
    4: ("Secondary archetypes", "Dimensions 4 to 6", ""),
    7: ("Complex semantic differentials", "Dimensions 7 to 11", "Not archetypes and not named: each is defined only by its two sets of words."),
}


def group_heading(index, advanced_only=False):
    if index not in DIMENSION_GROUPS:
        return ""
    title, span, note = DIMENSION_GROUPS[index]
    note_html = '<span class="group-note">{}</span>'.format(note) if note else ""
    return '<div class="dimension-group{}"><h3>{}</h3><span class="group-span">{}</span>{}</div>'.format(" adv" if advanced_only else "", title, span, note_html)


def profile_panel(components, energies, dimensions, linker, limits, population, legend=True, note=""):
    """The six-pair profile, plus essential dimensions 7 onward in the advanced view.

    limits gives, for each dimension, the largest component observed toward each
    end in the population; the grey track only reaches that far.
    """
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
    lines.append('<p class="limits-note">Grey tracks reach the largest values among the {}.</p>'.format(population))
    if legend:
        lines.append('<div class="legend adv"><span><i></i>Component, compared across the population</span><span><i class="faded"></i>Energy, share of this one\'s total</span></div>')
    lines.append('<div class="pairs">')
    for dimension in dimensions:
        index = dimension["index"]
        lines.append(group_heading(index, advanced_only=index > 6))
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
        left_limit = min(float(limits[0][index - 1]), 100.0)
        right_limit = min(float(limits[1][index - 1]), 100.0)
        lines.append('<div class="{}" data-side="{}" style="--v:{};--e:{};--lo:{:.1f};--hi:{:.1f}">'.format(classes, side, number(min(abs(component), 100)), number(energy), left_limit, right_limit))
        if named:
            lines.append('<div class="poles"><a class="pole left{}" href="{}">{}</a><a class="pole right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), escape(negative["name"]), on_right, escape(address_positive), escape(positive["name"])))
        else:
            lines.append('<a class="pairtitle" href="{}">Essential dimension {}</a>'.format(escape(address_negative), index))
            lines.append('<div class="poles complex"><a class="pole left{}" href="{}">{}</a><a class="pole right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), or_words(negative["words"]), on_right, escape(address_positive), or_words(positive["words"])))
        lines.append('<div class="track"><span class="bar"></span><span class="value">{}</span></div>'.format(number(abs(component))))
        lines.append('<div class="track energy adv"><span class="bar"></span><span class="value">{}%</span></div>'.format(number(energy)))
        if named:
            lines.append('<div class="words"><a class="left{}" href="{}">{}</a><a class="right{}" href="{}">{}</a></div>'.format(on_left, escape(address_negative), or_words(negative["words"]), on_right, escape(address_positive), or_words(positive["words"])))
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
# The shared card layout
#
# Every card page, whatever it describes, has the same parts in the same
# places: an eyebrow line (what kind of card, and where it sits), a title, an
# archetype line, plain facts, an advanced block, one main panel under the
# title, and a column of ranked lists (beside it on a wide screen, below it on
# a phone).

PEOPLE_MARK = " people-list"


def card_layout(card):
    lines = ['<div class="column-main">', '<section class="identity">']
    lines.append('<div class="eyebrow">' + card["eyebrow"] + "</div>")
    lines.append('<h1 class="name{}">{}</h1>'.format(card.get("title_class", ""), card["title_html"]))
    if card.get("archetype_html"):
        lines.append('<div class="archetype">' + card["archetype_html"] + "</div>")
    if card.get("facts"):
        lines.append('<div class="facts">' + "".join("<span>{}</span>".format(item) for item in card["facts"]) + "</div>")
    if card.get("advanced"):
        lines.append('<div class="advanced-block adv">' + card["advanced"] + "</div>")
    if card.get("outside"):
        lines.append(card["outside"])
    lines.append("</section>")
    if card.get("under_identity"):
        lines.append(card["under_identity"])
    lines.append(card["panel"])
    lines.append("</div>")
    people = [section for section in card["lists"] if PEOPLE_MARK in section]
    others = [section for section in card["lists"] if PEOPLE_MARK not in section]
    if people and others:
        groups = [("list-group people-lists", people), ("list-group other-lists", others)]
        if card["lists"].index(people[0]) > card["lists"].index(others[0]):
            groups.reverse()
        lines.append('<div class="column-side split">')
        for css_class, sections in groups:
            lines.append('<div class="{}">'.format(css_class))
            lines.extend(sections)
            lines.append("</div>")
        lines.append("</div>")
    else:
        lines.append('<div class="column-side">')
        lines.extend(card["lists"])
        lines.append("</div>")
    return "\n".join(lines)


def list_section(heading, rows, note="", advanced_note="", css_class="", more_rows=None, more_label="", people=False, show_all=0):
    """A ranked list panel. rows is a list, or a dict of component and alignment lists."""
    classes = "panel listpanel" + (" " + css_class if css_class else "") + (PEOPLE_MARK if people else "")
    parts = ['<section class="{}">'.format(classes)]
    if isinstance(rows, dict):
        parts.append('<div class="panelhead"><h2>{}</h2>{}</div>'.format(heading, order_toggle()))
    else:
        parts.append("<h2>{}</h2>".format(heading))
    if note:
        parts.append('<p class="sub">{}</p>'.format(note))
    if advanced_note:
        parts.append('<p class="sub adv">{}</p>'.format(advanced_note))
    if isinstance(rows, dict):
        parts.append('<div class="by-component">{}</div><div class="by-alignment">{}</div>'.format(ranked_list(rows["component"]), ranked_list(rows["alignment"])))
    elif rows:
        parts.append(ranked_list(rows))
    if more_rows:
        parts.append('<details class="more"><summary>{}</summary>{}</details>'.format(more_label, ranked_list(more_rows)))
    if show_all > PHONE_LIST_COUNT:
        parts.append('<button type="button" class="smallbutton show-all-rows" data-show-all>Show all {}</button>'.format(show_all))
    parts.append("</section>")
    return "".join(parts)


def flip_code(code):
    flipped = 0
    for dimension, digit in code_members(code).items():
        flipped += (3 - digit) * 3 ** dimension
    return flipped


def character_rows(order, values, people, linker, start=1, display=None):
    rows = []
    for position, character in enumerate(order, start=start):
        shown = values[character] if display is None else display[character]
        rows.append(character_row(people[character], values[character], number(shown), linker, position))
    return rows


# ---------------------------------------------------------------------------
# Character card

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

    eyebrow = '<span class="kindlabel">Character</span><a class="story" href="{}">{}</a>'.format(escape(linker.page("stories", person["story_slug"])), escape(person["story"]))
    eyebrow += '<a class="eyebrow-action" href="{}?from={}">Build from this character</a>'.format(escape(linker.page("build-a-character")), escape(person["slug"]))
    eyebrow += '<a class="eyebrow-action" href="{}?a={}">Compare</a>'.format(escape(linker.page("compare")), escape(person["slug"]))

    archetype = ['<span class="kind">Archetype</span>']
    if dominant == 0:
        archetype.append('<span class="parts"><span class="part none">Non-archetype</span></span>')
    else:
        names = context["archetype_names"]
        archetype.append(archetype_name_html(dominant, cosine_row, names, linker))
        archetype.append('<div class="tier">' + archetype_parts(dominant, cosine_row, linker) + "</div>")
        if secondary:
            archetype.append('<div class="tier secondary"><span class="with">with the sub-archetype</span><span class="sub-line">' + archetype_parts(secondary, cosine_row, linker) + archetype_name_html(secondary, cosine_row, names, linker, "archetype-name small") + "</span></div>")
        archetype.append('<div class="ratio-line" title="Energy along the archetype over energy along the sub-archetype">Archetype ratio <b>{}</b><span class="adv">, rank {} of {}{}</span></div>'.format(
            number(computed["archetype_ratio"][index], 1), computed["archetype_ratio_rank"][index], total, context["steppers"]["archetype_ratio"][index]))
    if robustness is not None:
        near = int(robustness["dominant_adjacent_code"])
        share = float(robustness["dominant_adjacent_share"])
        if share >= ADJACENT_SHARE_SHOWN:
            archetype.append('<div class="near adv">Also close to {} ({}% of resamples)</div>'.format(inline_label(near, cosine_row, linker), number(100 * share, 0)))

    measures = []
    if dominant:
        measures.append("Archetype energy <b>{}%</b>".format(number(computed["dominant_energy"][index])))
        measures.append("component <b>{}</b>".format(number(computed["dominant_component"][index])))
    measures.append("Relative size <b>{}%</b>, rank {} of {}{}".format(number(100 * computed["character_relative"][index], 0), computed["size_rank"][index], total, context["steppers"]["size"][index]))
    if robustness is not None:
        measures.append("Agreement <b>{}%</b> (archetype), {}% (with sub-archetype)".format(number(100 * float(robustness["dominant_agreement"]), 0), number(100 * float(robustness["both_agreement"]), 0)))
    advanced = ['<div class="measures">' + "".join("<span>{}</span>".format(item) for item in measures) + "</div>"]
    tier_lines = []
    for position, tier in enumerate(tiers):
        step = ""
        if tier["step"] is not None:
            borderline = assignment.BORDERLINE_LOW * tier["threshold"] <= tier["step"] <= assignment.BORDERLINE_HIGH * tier["threshold"]
            step = ", step to next {}{}".format(number(tier["step"], 2), " (borderline)" if borderline else "")
        floor = "" if tier["above_floor"] else ", below the floor"
        tier_lines.append("<span>Tier {}: {} energy <b>{}%</b>{}{}</span>".format(position + 1, inline_label(tier["code"], cosine_row, linker), number(100 * tier["energy"]), step, floor))
    tier_lines.append("<span>Floor (largest energy outside the six): {}%</span>".format(number(100 * outside)))
    advanced.append('<div class="tierlist">' + "".join(tier_lines) + "</div>")
    v1 = int(computed["v1_codes"][index])
    v1_lines = ["<span>Version 1 class (method 500):</span>"]
    if v1:
        ratio = computed["v1_ratios"][index]
        strength = "major" if ratio >= MAJOR_RATIO else ("minor" if ratio >= MINOR_RATIO else "weak")
        v1_lines.append('<span>{}, {}, ratio <b>{}</b>, rank {} of {}{}</span>'.format(inline_label(v1, cosine_row, linker), strength, number(ratio), computed["v1_rank"][index], total, context["steppers"]["ratio"][index]))
        v1_lines.append("<span>Component {}, energy {}%</span>".format(number(computed["v1_component"][index]), number(computed["v1_energy"][index])))
    else:
        v1_lines.append("<span>{}</span>".format(inline_label(0)))
    if robustness is not None:
        v1_lines.append("<span>Agreement {}%</span>".format(number(100 * float(robustness["v1_agreement"]), 0)))
        near = int(robustness["v1_adjacent_code"])
        share = float(robustness["v1_adjacent_share"])
        if share >= ADJACENT_SHARE_SHOWN:
            v1_lines.append("<span>Also close to {} ({}%)</span>".format(inline_label(near, cosine_row, linker), number(100 * share, 0)))
    advanced.append('<div class="v1">' + "".join(v1_lines) + "</div>")
    advanced.append(method600_block(index, computed, cosine_row, linker, total, context))

    trait_rows = []
    ratings = data["ratings"][:, index]
    for position, trait in enumerate(np.argsort(-np.abs(ratings), kind="stable")[:CHARACTER_LIST_COUNT], start=1):
        value = ratings[trait]
        balance = 200 * abs(value)
        extra = ""
        if data["counts"] is not None:
            count = data["counts"][trait, index]
            error = 200 * data["stds"][trait, index] / np.sqrt(count)
            extra = '<span class="extra adv"> ±{} · n {}</span>'.format(number(error), int(count))
        trait_rows.append(trait_row_oriented(traits[trait], value > 0, linker, balance, number(balance), position, extra))
    distances = computed["character_distances"][index]
    similar = [other for other in np.argsort(distances, kind="stable") if other != index][:CHARACTER_LIST_COUNT]
    similar_rows = []
    for position, other in enumerate(similar, start=1):
        percentile = percentile_farther(computed["character_pairs"], distances[other])
        similar_rows.append(character_row(people[other], percentile, number(percentile) + "%", linker, position))

    label = assignment.ordered_label(dominant, cosine_row) if dominant else "Non-archetype"
    if secondary:
        label += " with " + assignment.ordered_label(secondary, cosine_row)
    card = {
        "outside": outside_links_html(character_outside_links(person["name"], person["story_source"], context["story_links"]), "Look up"),
        "eyebrow": eyebrow,
        "title_html": escape(person["name"]),
        "archetype_html": "".join(archetype),
        "advanced": "".join(advanced),
        "panel": profile_panel(computed["character_components"][index], computed["character_energies"][index], context["dimensions"][:DIMENSIONS_SHOWN_ON_PROFILES], linker, computed["character_limits"], "{:,} characters".format(computed["character_components"].shape[0])),
        "lists": [
            list_section("Defining traits", trait_rows, advanced_note="Balance of each trait pair from 0 to 100, with its standard error and number of ratings.", css_class="long-list", show_all=len(trait_rows)),
            list_section("Most similar characters", similar_rows, advanced_note="Similarity percentile: the share of all character pairs that are farther apart.", people=True, css_class="long-list", show_all=len(similar_rows)),
        ],
    }
    return {
        "title": "{} ({})".format(person["name"], person["story"]),
        "description": "{} from {}: {}. Archetype profile, defining traits, and most similar characters.".format(person["name"], person["story"], label),
        "content": card_layout(card),
        "footer_links": [("PDF card", person["card"])],
    }


# ---------------------------------------------------------------------------
# Trait card

def trait_page(trait_index, context, reverse=False):
    """A trait pair's page, either way round. A pair has no primary direction,
    so right--left is as much the pair's page as left--right: every bar,
    list, and differential is written from the side shown on the left."""
    data = context["data"]
    computed = context["computed"]
    people = context["people"]
    traits = context["trait_people"]
    linker = context["linker"]
    trait = traits[trait_index]
    total = computed["trait_count"]
    sign = -1.0 if reverse else 1.0
    left, right = (trait["right"], trait["left"]) if reverse else (trait["left"], trait["right"])
    this_slug, other_slug = (trait["reverse_slug"], trait["slug"]) if reverse else (trait["slug"], trait["reverse_slug"])
    cosine_row = sign * computed["trait_cosines"][trait_index]
    code = int(computed["trait_dominant"][trait_index])
    if code and reverse:
        code = flip_code(code)

    eyebrow = '<span class="kindlabel">Trait</span><span class="eyebrow-note">{} of {}</span>'.format(trait_index + 1, total)
    # Under the title, the archetype differential: the archetype at each end,
    # with the ⇔ centred over the zero of the profile, like the title's.
    if code:
        archetype = ['<div class="diff archetype-diff"><span class="l">{}</span><span class="vs">⇔</span><span class="r">{}</span></div>'.format(archetype_parts(flip_code(code), -cosine_row, linker), archetype_parts(code, cosine_row, linker))]
    else:
        archetype = ['<div class="diff archetype-diff none-diff"><span class="parts"><span class="part none">No clear archetype</span></span></div>']
    archetype.append('<div class="flip-row"><a class="smallbutton" id="trait-flip" href="{}" title="{} ⇔ {}: the same pair the other way round">{}Flip</a></div>'.format(escape(linker.page("traits", other_slug)), escape(right), escape(left), FLIP_ICON))
    advanced = '<div class="measures"><span>Relative trait size <b>{}%</b>, rank {} of {}{}</span><span>Energy in the six archetype dimensions <b>{}%</b></span></div>'.format(
        number(100 * computed["trait_relative"][trait_index], 0), computed["trait_size_rank"][trait_index], total, context["steppers"]["trait_size"][trait_index], number(100 * float((cosine_row[:6] ** 2).sum()))
    )
    note = "How this trait pair lines up with each archetype dimension. Each bar points to the archetype that goes with <b>{}</b>.".format(escape(right))

    pole_lists = []
    lists = []
    ratings = sign * data["ratings"][trait_index]
    for pole_name, pole_sign in ((left, -1.0), (right, 1.0)):
        rows = []
        for position, character in enumerate(np.argsort(-pole_sign * ratings, kind="stable")[:TOP_COUNT], start=1):
            balance = 200 * abs(ratings[character])
            extra = ""
            if data["counts"] is not None:
                count = data["counts"][trait_index, character]
                error = 200 * data["stds"][trait_index, character] / np.sqrt(count)
                extra = '<span class="extra adv"> ±{} · n {}</span>'.format(number(error), int(count))
            rows.append(character_row(people[character], balance, number(balance), linker, position, extra))
        pole_lists.append(list_section("Most {} characters".format(escape(pole_name)), rows, advanced_note="Balance from 0 to 100, with its standard error and number of ratings.", css_class="pole-list"))
    distances = computed["trait_distances"][trait_index]
    similar = [other for other in np.argsort(distances, kind="stable") if other != trait_index][:TOP_COUNT]
    rows = []
    for position, other in enumerate(similar, start=1):
        percentile = percentile_farther(computed["trait_pairs"], distances[other])
        other_trait = traits[other]
        # each similar pair is written, and linked, the way round that matches this page
        if bool(computed["trait_flipped"][trait_index, other]) != reverse:
            first, second, other_page = other_trait["right"], other_trait["left"], other_trait["reverse_slug"]
        else:
            first, second, other_page = other_trait["left"], other_trait["right"], other_trait["slug"]
        label = "<b>{}</b> ⇔ {}".format(escape(first), escape(second))
        rows.append(ranked_row(linker.page("traits", other_page), percentile, label, number(percentile) + "%", "", position))
    lists.append(list_section("Most similar traits", rows, advanced_note="Similarity percentile among all trait pairs, either way round."))

    card = {
        "eyebrow": eyebrow,
        "title_html": '<span class="l">{}</span><span class="vs">⇔</span><span class="r">{}</span>'.format(escape(left), escape(right)),
        "title_class": " title-poles diff",
        "archetype_html": "".join(archetype),
        "advanced": advanced,
        "under_identity": '<div class="pole-lists">' + "".join(pole_lists) + "</div>",
        "panel": profile_panel(sign * computed["trait_components"][trait_index], computed["trait_energies"][trait_index], context["dimensions"][:DIMENSIONS_SHOWN_ON_PROFILES], linker, computed["trait_limits"], "{} trait pairs".format(computed["trait_components"].shape[0]), note=note),
        "lists": lists,
    }
    return {
        "title": "{} ⇔ {}".format(left, right),
        "description": "The trait pair {} ⇔ {}: how it lines up with the archetypes, the characters at each end, and similar traits.".format(left, right),
        "content": card_layout(card),
        "footer_links": [("PDF card", trait["card"])],
    }


# ---------------------------------------------------------------------------
# Archetype card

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
    ordered = sorted(members.items(), key=lambda item: -item[0])
    names = [assignment.pole_name(dimension, digit) for dimension, digit in ordered]

    character_alignment = direction_alignment(computed["cosines"], code)
    character_component = 100 * character_alignment * computed["character_relative"]
    trait_alignment = direction_alignment(computed["trait_cosines"], code)
    dominant_members = np.where(computed["dominant"] == code)[0]
    secondary_members = np.where(computed["secondary"] == code)[0]
    v1_members = np.where(computed["v1_codes"] == code)[0]
    m600_members = np.where(computed["m600_codes"] == code)[0]

    eyebrow = '<span class="kindlabel">{}</span>'.format(kind_of_archetype(size))
    if alias:
        eyebrow += '<span class="eyebrow-note">the {}</span>'.format(escape(alias))
    archetype = ['<span class="kind">Made of</span>']
    pills = joined_pills(names)
    archetype.append('<div class="tier"><span class="parts">' + pills + "</span></div>")
    word_lines = []
    for (dimension, digit), name in zip(ordered, names):
        words = context["dimensions"][dimension]["positive" if digit == 1 else "negative"]["words"]
        single = '<a class="parts inline" href="{}"><span class="part a-{}">{}</span></a>'.format(escape(linker.page("archetypes", name.replace(" ", "-"))), css_name(name), escape(name))
        word_lines.append("<span>{}: {}</span>".format(single, or_words(words)))
    archetype.append('<div class="tierlist">' + "".join(word_lines) + "</div>")
    if len(dominant_members) == 1:
        facts = ["<b>1</b> character has this archetype"]
    else:
        facts = ["<b>{}</b> characters have this archetype".format(len(dominant_members))]
    if len(secondary_members):
        facts.append("<b>{}</b> more as their sub-archetype".format(len(secondary_members)))
    if size <= 3:
        advanced = '<div class="v1"><span>Version 1 (method 500): <b>{}</b> characters in this class</span></div>'.format(len(v1_members))
    else:
        advanced = '<div class="v1"><span>Version 1 stops at three archetypes, so it has no class of this size.</span></div>'
    advanced += '<div class="v1 m600"><span>{}: <b>{}</b> characters in this class</span></div>'.format(M600_NAME, len(m600_members))

    # The pure archetype: overall magnitude 100, shared equally by its parts,
    # so each part has component 100/sqrt(k) and k-th of the energy.
    dimension_total = computed["character_components"].shape[1]
    ideal_components = np.zeros(dimension_total)
    ideal_energies = np.zeros(dimension_total)
    for dimension, digit in ordered:
        ideal_components[dimension] = (100.0 if digit == 1 else -100.0) / math.sqrt(size)
        ideal_energies[dimension] = 100.0 / size
    if size == 1:
        note = "The pure archetype: overall magnitude 100, all of it {} (100% of the energy).".format(escape(names[0]))
    else:
        note = "The pure archetype: overall magnitude 100, shared equally by its {} parts, each {} ({}% of the energy).".format(size, number(100.0 / math.sqrt(size)), number(100.0 / size))
    lists = []
    if len(dominant_members):
        ranked = dominant_members[np.argsort(-computed["dominant_component"][dominant_members], kind="stable")]
        values = computed["dominant_component"]
        more = character_rows(ranked[TOP_COUNT:], values, people, linker, start=TOP_COUNT + 1) if len(ranked) > TOP_COUNT else None
        lists.append(list_section("Characters with Primary Archetype", character_rows(ranked[:TOP_COUNT], values, people, linker), advanced_note="Ranked by the component of their archetype tier.", more_rows=more, more_label="All {} characters".format(len(ranked)), people=True))
    trait_order = np.argsort(-np.abs(trait_alignment), kind="stable")[:TOP_COUNT]
    top = max(1e-9, abs(trait_alignment[trait_order[0]]))
    rows = [trait_row_oriented(traits[trait], trait_alignment[trait] > 0, linker, 100 * abs(trait_alignment[trait]) / top, number(100 * abs(trait_alignment[trait])), position) for position, trait in enumerate(trait_order, start=1)]
    lists.append(list_section("Defining traits", rows, advanced_note="Alignment of each trait pair with this direction, times 100."))
    closest = {
        "component": character_rows(np.argsort(-character_component, kind="stable")[:TOP_COUNT], character_component, people, linker),
        "alignment": character_rows(np.argsort(-character_alignment, kind="stable")[:TOP_COUNT], 100 * character_alignment, people, linker),
    }
    # Not marked as a people list, so it sits under Defining traits in the traits column.
    lists.append(list_section("Characters adjacent", closest, note='<span class="by-component">Component size: how far each character goes in this direction.</span><span class="by-alignment">Alignment: how closely each character points in this direction, whatever their size.</span>', people=False))
    if len(secondary_members):
        ranked = secondary_members[np.argsort(-character_component[secondary_members], kind="stable")]
        more = character_rows(ranked[TOP_COUNT:], character_component, people, linker, start=TOP_COUNT + 1) if len(ranked) > TOP_COUNT else None
        lists.append(list_section("Characters with Secondary Archetype", character_rows(ranked[:TOP_COUNT], character_component, people, linker), more_rows=more, more_label="All {} characters".format(len(ranked)), people=True))
    if size <= 3 and len(v1_members):
        ranked = v1_members[np.argsort(-computed["v1_ratios"][v1_members], kind="stable")]
        bars = 100 * np.minimum(computed["v1_ratios"], 50) / 50
        lists.append(list_section("Version 1 class members", [], note="Ranked by archetype ratio (method 500).", css_class="adv", more_rows=character_rows(ranked, bars, people, linker, display=computed["v1_ratios"]), more_label="All {} characters".format(len(ranked)), people=True))
    if len(m600_members):
        ranked = m600_members[np.argsort(-computed["m600_ratios"][m600_members], kind="stable")]
        bars = 100 * np.minimum(computed["m600_ratios"], 50) / 50
        lists.append(list_section("Method 600 class members", [], note="Ranked by ratio in the rotated frame (method 600, up to six-way).", css_class="adv", more_rows=character_rows(ranked, bars, people, linker, display=computed["m600_ratios"]), more_label="All {} characters".format(len(ranked)), people=True))

    card = {
        "eyebrow": eyebrow,
        "title_html": escape("-".join(names)),
        "archetype_html": "".join(archetype),
        "facts": facts,
        "advanced": advanced,
        "panel": profile_panel(ideal_components, ideal_energies, context["dimensions"][:DIMENSIONS_SHOWN_ON_PROFILES], linker, computed["character_limits"], "{:,} characters".format(computed["character_components"].shape[0]), note=note),
        "lists": lists,
    }
    footer = []
    if size <= 3:
        footer.append(("PDF card", CARD_BASE + "Archetype-" + slug + "-component-size-" + context["suffix"] + ".pdf"))
    title = "-".join(names)
    return {
        "title": title + (" (the {})".format(alias) if alias else ""),
        "description": "The {} {}: its characters, its profile, and the traits that define it.".format(kind_of_archetype(size).lower(), title),
        "content": card_layout(card),
        "footer_links": footer,
    }


# ---------------------------------------------------------------------------
# Essential dimension card

def strength_panel(index, context):
    """Share of variance across all dimensions, with this one marked, and ways to jump."""
    computed = context["computed"]
    linker = context["linker"]
    total = context["dimension_count"]
    shares = 100 * computed["variance"][:total]
    width = 400
    height = 210
    left = 58
    right = 16
    top = 14
    bottom = 40
    low = -3.0
    high = np.log10(max(shares.max(), 1.0)) + 0.15

    def x_of(dimension):
        return left + (dimension - 1) / max(total - 1, 1) * (width - left - right)

    def y_of(share):
        value = np.log10(max(share, 10 ** low))
        return top + (high - value) / (high - low) * (height - top - bottom)

    parts = ['<svg class="strength-chart" viewBox="0 0 {} {}" role="img" aria-label="Share of variance by dimension, on a log scale, with dimension {} marked">'.format(width, height, index)]
    for exponent in range(int(low), int(np.floor(high)) + 1):
        share = 10.0 ** exponent
        y = y_of(share)
        label = "{:g}%".format(share)
        parts.append('<line class="grid" x1="{:.1f}" x2="{:.1f}" y1="{:.1f}" y2="{:.1f}"/>'.format(left, width - right, y, y))
        parts.append('<text class="tick" x="{:.1f}" y="{:.1f}" text-anchor="end">{}</text>'.format(left - 6, y + 4, label))
    for tick in [1] + list(range(100, total + 1, 100)) + ([total] if total % 100 else []):
        parts.append('<text class="tick" x="{:.1f}" y="{:.1f}" text-anchor="middle">{}</text>'.format(x_of(tick), height - bottom + 20, tick))
    points = " ".join("{:.1f},{:.1f}".format(x_of(dimension), y_of(shares[dimension - 1])) for dimension in range(1, total + 1))
    parts.append('<polyline class="curve" points="{}"/>'.format(points))
    for dimension in range(1, min(6, total) + 1):
        parts.append('<circle class="six" cx="{:.1f}" cy="{:.1f}" r="2.6"/>'.format(x_of(dimension), y_of(shares[dimension - 1])))
    hx = x_of(index)
    hy = y_of(shares[index - 1])
    parts.append('<line class="marker" x1="{:.1f}" x2="{:.1f}" y1="{:.1f}" y2="{:.1f}"/>'.format(hx, hx, top, height - bottom))
    parts.append('<circle class="here" cx="{:.1f}" cy="{:.1f}" r="4.5"/>'.format(hx, hy))
    anchor = "start" if index < total * 0.6 else "end"
    offset = 8 if anchor == "start" else -8
    parts.append('<text class="herelabel" x="{:.1f}" y="{:.1f}" text-anchor="{}">{}: {}%</text>'.format(hx + offset, max(top + 12, hy - 8), anchor, index, "{:.3g}".format(shares[index - 1])))
    parts.append('<text class="axislabel" x="{:.1f}" y="{:.1f}" text-anchor="middle">Dimension</text>'.format((left + width - right) / 2, height - 2))
    parts.append("</svg>")

    jumps = []
    for step in (-100, -10, -1, 1, 10, 100):
        target = index + step
        if 1 <= target <= total:
            text = "← {}".format(-step) if step < 0 else "{} →".format(step)
            jumps.append('<a href="{}" title="Dimension {}">{}</a>'.format(escape(linker.page("dimensions", "{:03d}".format(target))), target, text))
    form = '<form class="jumpform" data-jump-total="{}"><label for="jump-input">Go to dimension</label><input id="jump-input" type="number" inputmode="numeric" min="1" max="{}" value="{}"><button type="submit">Go</button></form>'.format(total, total, index)
    note = "How much of the variation in all {} ratings each dimension carries, on a log scale. The first six are the archetype dimensions.".format("{:,}".format(computed["trait_count"] * computed["character_count"]))
    return '<section class="panel profile strength"><p class="note">{}</p>{}<nav class="jumps" aria-label="Jump to another dimension">{}</nav>{}</section>'.format(note, "".join(parts), "".join(jumps), form)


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
    total = context["dimension_count"]
    share = 100 * computed["variance"][column]
    cumulative = 100 * computed["variance"][: index].sum()

    eyebrow = '<span class="kindlabel">Essential dimension</span><span class="eyebrow-note">{} of {}{}</span>'.format(index, total, " · archetype dimension" if named else "")
    if named:
        title_html = '{}<span class="vs">⇔</span>{}'.format(escape(negative["name"]), escape(positive["name"]))
    else:
        title_html = "Dimension {}".format(index)
    archetype = ['<span class="kind">Ends</span>']
    for pole, side in ((negative, "Negative"), (positive, "Positive")):
        if named:
            pill = '<span class="part a-{}">{}</span>'.format(css_name(pole["name"]), escape(pole["name"]))
        else:
            pill = '<span class="part dx">{}</span>'.format(side)
        archetype.append('<div class="tier endline"><span class="parts">{}</span><span class="words-inline">{}</span></div>'.format(pill, or_words(pole["words"])))
    if dimension.get("automatic"):
        archetype.append('<div class="near">Words taken from its strongest trait pairs.</div>')
    facts = ["Share of variance <b>{}%</b>".format("{:.3g}".format(share)), "Dimensions 1 to {} together <b>{}%</b>".format(index, number(cumulative))]
    ratio = computed["variance"][0] / max(computed["variance"][column], 1e-12)
    advanced = '<div class="measures"><span>Singular value <b>{}</b></span><span>Dimension 1 carries <b>{}</b> times as much</span></div>'.format(number(computed["singular"][column], 2), "{:,.0f}".format(ratio) if ratio >= 10 else number(ratio, 2))

    lists = []
    for pole, sign, side in ((negative, -1.0, "negative"), (positive, 1.0, "positive")):
        components = sign * computed["character_components"][:, column]
        alignments = sign * 100 * computed["cosines"][:, column]
        rows = {
            "component": character_rows(np.argsort(-components, kind="stable")[:TOP_COUNT], components, people, linker),
            "alignment": character_rows(np.argsort(-alignments, kind="stable")[:TOP_COUNT], alignments, people, linker),
        }
        heading = "Characters toward {}".format(escape(pole["name"])) if named else "Characters at the {} end".format(side)
        lists.append(list_section(heading, rows, people=True))
    values = computed["trait_components"][:, column]
    order = np.argsort(-np.abs(values), kind="stable")[:TOP_COUNT]
    top = max(1e-9, abs(values[order[0]]))
    rows = []
    for position, trait in enumerate(order, start=1):
        if values[trait] > 0:
            toward_negative, toward_positive = traits[trait]["left"], traits[trait]["right"]
        else:
            toward_negative, toward_positive = traits[trait]["right"], traits[trait]["left"]
        label = "<b>{}</b> ⇔ <b>{}</b>".format(escape(toward_negative), escape(toward_positive))
        rows.append(ranked_row(linker.page("traits", traits[trait]["slug"]), 100 * abs(values[trait]) / top, label, number(abs(values[trait])), "", position))
    end_names = (negative["name"], positive["name"]) if named else ("negative", "positive")
    lists.append(list_section("Defining traits", rows, note="Each pair is written with its {} end first and its {} end second.".format(escape(end_names[0]), escape(end_names[1])), advanced_note="Trait component on this dimension, compared across traits."))

    card = {
        "eyebrow": eyebrow,
        "title_html": title_html,
        "title_class": " title-poles",
        "archetype_html": "".join(archetype),
        "facts": facts,
        "advanced": advanced,
        "panel": strength_panel(index, context),
        "lists": lists,
    }
    title = "Essential dimension {}".format(index)
    if named:
        title += ": {} ⇔ {}".format(negative["name"], positive["name"])
    footer = [
        ("PDF card, negative side", CARD_BASE + "Essential-Trait-{:03d}-negative-component-size-{}.pdf".format(index, context["suffix"])),
        ("PDF card, positive side", CARD_BASE + "Essential-Trait-{:03d}-positive-component-size-{}.pdf".format(index, context["suffix"])),
    ]
    return {
        "title": title,
        "description": "{}: the characters and traits at each end, and how much it matters.".format(title),
        "content": card_layout(card),
        "footer_links": footer,
    }


# ---------------------------------------------------------------------------
# Build-a-character page

def builder_data(context):
    """Everything the builder needs in the browser, as one script."""
    computed = context["computed"]
    data = context["data"]
    basis = computed["basis"].astype(np.float32)
    scaled = np.round(data["ratings"].T * 1000).astype(np.int16)
    quantiles = np.quantile(computed["character_pairs"], np.linspace(0, 1, 1001))
    payload = {
        "dimensions": int(basis.shape[1]),
        "maximumSize": float(np.linalg.norm(data["ratings"], axis=0).max()),
        "base": "{} characters, {} traits".format(data["ratings"].shape[1], data["ratings"].shape[0]),
        "build": BUILD_VERSION,
        "names": context["archetype_names"],
        "pairFactor": assignment.PAIR_FACTOR,
        "tierFactor": assignment.TIER_FACTOR,
        "controls": BUILDER_CONTROLS,
        "softBound": BUILDER_SOFT_BOUND,
        "sizeCap": BUILDER_SIZE_CAP,
        "poles": [[assignment.NEGATIVE[index], assignment.POSITIVE[index]] for index in range(6)],
        "traits": [{"left": trait["left"], "right": trait["right"], "slug": trait["slug"], "reverseSlug": trait["reverse_slug"]} for trait in context["trait_people"]],
        "characters": [{"name": person["name"], "story": person["story"], "slug": person["slug"]} for person in context["people"]],
        "oldSlugs": {person["old_slug"]: index for index, person in enumerate(context["people"]) if person["old_slug"]},
        "pairQuantiles": [round(float(value), 5) for value in quantiles],
        "basis": base64.b64encode(np.ascontiguousarray(basis).tobytes()).decode("ascii"),
        "characterRatings": base64.b64encode(np.ascontiguousarray(scaled).tobytes()).decode("ascii"),
    }
    return "window.BUILDER_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n"


# Archetype dimensions 1 to 6 plus essential dimensions 7 to 11 (complex
# character traits, not archetypes) are builder controls.
BUILDER_CONTROLS = 11

# Traits move inside a soft bound: rating = BUILDER_SOFT_BOUND * tanh(z), so a
# trait near the end of its range is harder to push further. 0.6 was chosen so
# that characters rebuilt from their first ten components have as many traits
# at balance 95 or more as real characters do (0.056% against 0.058%).
BUILDER_SOFT_BOUND = 0.6

# A built character's overall size (norm of its ratings) may go up to this
# percentage of the largest base character's (Joffrey Baratheon's).
BUILDER_SIZE_CAP = 120

LOCK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"></rect><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"></path></svg>'


def typical_band(context, index):
    """The observed range of the base characters on a dimension, drawn under its slider."""
    values = context["computed"]["character_components"][:, index]
    left = 50 + max(-100.0, float(values.min())) / 2
    right = 50 - min(100.0, float(values.max())) / 2
    return '<div class="typical" title="The {:,} characters lie in this range"><span style="left:{:.1f}%;right:{:.1f}%"></span></div>'.format(len(values), left, right)


def builder_page(context):
    dimensions = context["dimensions"]
    pairs = []
    for index in range(BUILDER_CONTROLS):
        negative = dimensions[index]["negative"]
        positive = dimensions[index]["positive"]
        minor = index >= 6
        pairs.append(group_heading(index + 1))
        if minor:
            left_name = None
            right_name = None
            title = '<a class="builder-pair-title" href="{}">Essential dimension {}</a>'.format(escape(Linker(2, context["offline"]).page("dimensions", "{:03d}".format(index + 1))), index + 1)
            colours = "--negative:var(--dx);--positive:var(--dx)"
            label = "essential dimension {}".format(index + 1)
        else:
            left_name = negative["name"]
            right_name = positive["name"]
            title = ""
            colours = "--negative:var(--{});--positive:var(--{})".format(css_name(left_name), css_name(right_name))
            label = "{} to {}".format(left_name, right_name)
        pairs.append(
            '<div class="pair builder-pair{minor}" id="archetype-pair-{i}" data-side="neutral" style="{colours}">'
            "{title}"
            '<div class="poles{complex}"><span class="pole left">{left}</span>'
            '<button type="button" class="lock" data-lock-archetype="{i}" aria-pressed="false" aria-label="Lock {label}">{lock}</button>'
            '<span class="pole right">{right}</span></div>'
            '<div class="slider-wrap"><input type="range" class="slider archetype-slider thumb-slider" id="archetype-{i}" min="-100" max="100" step="0.5" value="0" aria-label="{label}">'
            '<output class="thumb-value" id="archetype-value-{i}" aria-hidden="true"></output></div>{band}'
            "{words}"
            "</div>".format(
                complex=" complex" if minor else "",
                words="" if minor else '<div class="words"><span class="left">{}</span><span class="right">{}</span></div>'.format(or_words(negative["words"]), or_words(positive["words"])),
                minor=" minor" if minor else "",
                i=index,
                colours=colours,
                title=title,
                left=or_words(negative["words"]) if minor else escape(left_name),
                right=or_words(positive["words"]) if minor else escape(right_name),
                label=escape(label),
                lock=LOCK_ICON,
                band=typical_band(context, index),
            )
        )
    panel = (
        '<section class="panel profile builder-panel">'
        '<p class="note">Rough in the character: slide each archetype dimension. The traits move as little as they can to follow, and a trait near the end of its range resists going further. The band under each slider spans the 2,000 characters, and overall size can go to 120% of the largest of them, Joffrey Baratheon. Lock an archetype to hold it while you adjust traits.</p>'
        '<div class="pairs">' + "".join(pairs) + "</div></section>"
    )
    trait_options = "".join('<option value="{} ⇔ {}">'.format(escape(trait["left"]), escape(trait["right"])) for trait in context["trait_people"])
    traits_section = (
        '<section class="panel listpanel builder-traits-panel">'
        '<div class="panelhead"><h2>Traits</h2><button type="button" class="smallbutton" id="builder-strongest">Show strongest</button></div>'
        '<p class="sub">Slide any trait. Lock a trait to keep it where it is when you move the archetypes. Flip a trait to read it the other way round, and ↗ opens its page. Click either end of a trait to make it a key trait, kept at the top.</p>'
        '<div class="filterbar"><input type="search" id="builder-trait-search" list="builder-trait-options" placeholder="Add a trait, e.g. playful" aria-label="Add a trait" autocomplete="off"></div>'
        '<datalist id="builder-trait-options">' + trait_options + "</datalist>"
        '<ul class="trait-controls" id="builder-traits"></ul></section>'
    )
    closest_section = '<section class="panel listpanel people-list"><h2>Closest characters</h2><p class="sub adv">Similarity percentile: the share of all character pairs that are farther apart.</p><ol class="rows" id="builder-closest"></ol></section>'
    eyebrow = '<span class="kindlabel">Build a character</span><span class="eyebrow-note">prototype</span>'
    title = '<input type="text" id="builder-name" class="name-input" placeholder="Your character" aria-label="Character name" autocomplete="off">'
    tools = (
        '<div class="builder-tools">'
        '<div class="start-search"><input type="search" id="builder-start" placeholder="Start from a character" aria-label="Start from a character or story" aria-controls="builder-start-results" autocomplete="off">'
        '<ul class="search-results" id="builder-start-results" role="listbox" hidden></ul></div>'
        '<button type="button" class="smallbutton" id="builder-clear">Start again</button>'
        '<button type="button" class="smallbutton" id="builder-copy">Copy link</button>'
        "</div>"
        '<div class="builder-tools builder-keep">'
        '<button type="button" class="smallbutton" id="builder-save">Save</button>'
        '<button type="button" class="smallbutton" id="builder-csv">Download CSV</button>'
        '<button type="button" class="smallbutton" id="builder-json">Download JSON</button>'
        '<label class="smallbutton file-button">Open JSON<input type="file" id="builder-open" accept=".json,application/json" hidden></label>'
        '<span class="keep-status" id="builder-status" role="status"></span>'
        "</div>"
        '<details class="saved-characters" id="builder-saved-box"><summary>Saved characters <span id="builder-saved-count"></span></summary>'
        '<p class="sub">Saved in this browser only. Download a JSON file to keep a character elsewhere or move it to another device.</p>'
        '<ul class="saved-list" id="builder-saved"></ul></details>'
    )
    card = {
        "eyebrow": eyebrow,
        "title_html": title,
        "title_class": " builder-title",
        "archetype_html": '<div id="builder-archetype"><span class="kind">Archetype</span><span class="parts"><span class="part none">Not set yet</span></span></div>',
        "facts": ['<span id="builder-facts" class="facts-inline"></span>'],
        "advanced": '<div id="builder-advanced"></div>',
        "panel": tools + panel,
        "lists": [traits_section, closest_section],
    }
    return {
        "title": "Build a character",
        "description": "Rough in a fictional character with archetype sliders, then adjust its traits, and see where it lands among 2,000 characters.",
        "content": card_layout(card),
        "footer_links": [],
        "scripts": ["builder-data.js", "builder.js"],
    }


# ---------------------------------------------------------------------------
# Index pages

def filter_bar(placeholder):
    return '<div class="filterbar"><input type="search" id="filter" placeholder="{}" aria-label="{}" autocomplete="off"><span id="filter-count"></span></div>'.format(escape(placeholder), escape(placeholder))


def characters_index(context):
    """All characters in one list, "Name (Story)", sortable in the browser."""
    computed = context["computed"]
    people = context["people"]
    linker = context["linker"]
    story_count = len(set(person["story"] for person in people))
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Individual Characters</h1><p>{} characters from {} stories. Each is placed in a six-dimensional space of archetypes from how thousands of people rated them on {} trait pairs.</p></section>'.format(len(people), story_count, computed["trait_count"])]
    lines.append(
        '<div class="filterbar sortbar">'
        '<input type="search" id="filter" placeholder="Find a character, story, or archetype" aria-label="Find a character, story, or archetype" autocomplete="off">'
        '<label class="sort-label">Order <select id="character-sort">'
        '<option value="size">Overall strength</option>'
        '<option value="archetype">Archetype strength</option>'
        '<option value="ratio">Archetype ratio</option>'
        '<option value="name">Alphabetical</option>'
        '<option value="story">By story</option>'
        "</select></label>"
        '<button type="button" class="smallbutton" id="character-reverse" aria-pressed="false">Reverse</button>'
        '<span id="filter-count"></span></div>'
    )
    lines.append('<p class="sub sort-note" id="sort-note"></p>')
    lines.append('<ol class="character-list" id="character-list">')
    order = np.argsort(-computed["character_relative"], kind="stable")
    for index in order:
        person = people[index]
        dominant = int(computed["dominant"][index])
        label_text = assignment.ordered_label(dominant, computed["cosines"][index]) if dominant else "Non-archetype"
        if dominant:
            members = code_members(dominant)
            ordered = sorted(members.items(), key=lambda item: computed["cosines"][index][item[0]] ** 2)
            label_html = '<span class="parts small">' + joined_pills([assignment.pole_name(dimension, digit) for dimension, digit in ordered]) + "</span>"
        else:
            label_html = '<span class="parts small"><span class="part none">Non-archetype</span></span>'
        size = 100 * computed["character_relative"][index]
        archetype_strength = computed["dominant_component"][index] if dominant else 0.0
        alias = archetype_name(dominant, computed["cosines"][index], context["archetype_names"])[0]
        if alias:
            label_html += ' <span class="alias">{}</span>'.format(escape(alias))
        search = " ".join([person["name"], person["story"], label_text, alias or ""]).lower()
        lines.append(
            '<li data-search="{search}" data-name="{name_key}" data-story="{story_key}" data-size="{size:.3f}" data-archetype="{archetype:.3f}" data-ratio="{ratio:.4f}">'
            '<a href="{href}"><span class="rank"></span><span class="who">{name} <span class="from">({story})</span></span>'
            '<span class="meta">{label}</span><span class="strength"></span></a></li>'.format(
                search=escape(search),
                name_key=escape(person["name"].lower()),
                story_key=escape(person["story"].lower()),
                size=size,
                archetype=archetype_strength,
                ratio=float(computed["archetype_ratio"][index]),
                href=escape(linker.page("characters", person["slug"])),
                name=escape(person["name"]),
                story=escape(person["story"]),
                label=label_html,
            )
        )
    lines.append("</ol>")
    return {"title": "Individual Characters", "description": "All characters in the archetypome.", "content": "\n".join(lines), "footer_links": []}

def traits_index(context):
    """All trait pairs in one list, sortable in the browser: by magnitude
    (default, largest first) or alphabetically, either way round."""
    traits = context["trait_people"]
    computed = context["computed"]
    linker = context["linker"]
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Individual Traits</h1><p>{} trait pairs. Every character was rated on where they sit between the two ends of each pair.</p></section>'.format(len(traits))]
    lines.append(
        '<div class="filterbar sortbar">'
        '<input type="search" id="filter" placeholder="Find a trait" aria-label="Find a trait" autocomplete="off">'
        '<label class="sort-label">Order <select id="trait-sort">'
        '<option value="size">Magnitude</option>'
        '<option value="name">Alphabetical</option>'
        "</select></label>"
        '<button type="button" class="smallbutton" id="trait-reverse" aria-pressed="false">Reverse</button>'
        '<span id="filter-count"></span></div>'
    )
    lines.append('<p class="sub sort-note" id="sort-note"></p>')
    lines.append('<ol class="character-list trait-list" id="trait-list">')
    order = np.argsort(-computed["trait_relative"], kind="stable")
    for index in order:
        trait = traits[index]
        search = (trait["left"] + " " + trait["right"]).lower()
        lines.append(
            '<li data-search="{search}" data-name="{name_key}" data-size="{size:.3f}">'
            '<a href="{href}"><span class="rank"></span><span class="who">{left} ⇔ {right}</span><span class="strength"></span></a></li>'.format(
                search=escape(search),
                name_key=escape((trait["left"] + " " + trait["right"]).lower()),
                size=100 * computed["trait_relative"][index],
                href=escape(linker.page("traits", trait["slug"])),
                left=escape(trait["left"]),
                right=escape(trait["right"]),
            )
        )
    lines.append("</ol>")
    return {"title": "Individual Traits", "description": "All trait pairs in the archetypome.", "content": "\n".join(lines), "footer_links": []}


def card_order(code):
    """The PDF index card's order, which favours the primary archetypes:
    dimensions in order (Fool-Hero first), the positive end before the
    negative (Hero before Fool), combinations by their dimensions in order,
    and within a combination the signs run as on the card (for a dual, the
    higher dimension's sign changes slowest; for a triple, the middle
    dimension's, then the highest's)."""
    members = code_members(code)
    dimensions = sorted(members)
    rank = {dimension: 0 if members[dimension] == 1 else 1 for dimension in dimensions}
    if len(dimensions) == 1:
        signs = (rank[dimensions[0]],)
    elif len(dimensions) == 2:
        signs = (rank[dimensions[1]], rank[dimensions[0]])
    else:
        signs = (rank[dimensions[1]], rank[dimensions[2]], rank[dimensions[0]])
    return (tuple(dimensions), signs)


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
    m600_counts = {}
    for code in computed["m600_codes"]:
        m600_counts[int(code)] = m600_counts.get(int(code), 0) + 1
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Archetypes</h1><p>Six dimensions, twelve archetypes, and their combinations. Each character has a main archetype, made of its strongest archetypes of similar strength, and often a sub-archetype, made the same way from what is left. The number beside each is how many characters have it as their main archetype.</p></section>']
    lines.append(filter_bar("Find an archetype"))
    lines.append('<div class="groups archetype-groups">')
    # Grouped as on the PDF index card: by size, then by how many parts are
    # primary (dimensions 1 to 3, "major") and how many secondary ("minor").
    def majors(code):
        return sum(1 for dimension in code_members(code) if dimension < 3)

    sections = [
        ("Primary archetypes", "", [code for code in codes if code_size(code) == 1 and majors(code) == 1]),
        ("Secondary archetypes", "", [code for code in codes if code_size(code) == 1 and majors(code) == 0]),
        ("Dual archetypes", "both major", [code for code in codes if code_size(code) == 2 and majors(code) == 2]),
        ("Dual archetypes", "one major, one minor", [code for code in codes if code_size(code) == 2 and majors(code) == 1]),
        ("Dual archetypes", "both minor", [code for code in codes if code_size(code) == 2 and majors(code) == 0]),
        ("Triple archetypes", "all major", [code for code in codes if code_size(code) == 3 and majors(code) == 3]),
        ("Triple archetypes", "two major, one minor", [code for code in codes if code_size(code) == 3 and majors(code) == 2]),
        ("Triple archetypes", "one major, two minor", [code for code in codes if code_size(code) == 3 and majors(code) == 1]),
        ("Triple archetypes", "all minor", [code for code in codes if code_size(code) == 3 and majors(code) == 0]),
        ("Four-way and larger", "", [code for code in codes if code_size(code) >= 4]),
    ]
    for heading, subheading, group in sections:
        if not group:
            continue
        if code_size(group[0]) <= 3:
            group = sorted(group, key=card_order)
        else:
            group = sorted(group, key=lambda code: (-dominant_counts.get(code, 0), fixed_label(code)))
        sub_html = '<span class="group-sub">{}</span>'.format(escape(subheading)) if subheading else ""
        lines.append('<section class="group" data-group><h2>{}<span class="count">{}</span>{}</h2><ul class="entries archetype-entries">'.format(heading, len(group), sub_html))
        for code in group:
            label = fixed_label(code)
            alias = context["archetype_names"].get(label, "")
            search = (label.replace("-", " ") + " " + alias).lower()
            meta = "{}".format(dominant_counts.get(code, 0))
            if code_size(code) <= 3:
                meta += '<span class="adv"> · v1 {}</span>'.format(v1_counts.get(code, 0))
            meta += '<span class="adv"> · m600 {}</span>'.format(m600_counts.get(code, 0))
            alias_html = ' <span class="from">({})</span>'.format(escape(alias)) if alias else ""
            names = [assignment.pole_name(dimension, digit) for dimension, digit in sorted(code_members(code).items(), key=lambda item: -item[0])]
            pills = '<span class="parts small">' + joined_pills(names) + "</span>"
            lines.append('<li data-search="{}"><a href="{}"><span>{}{}</span><span class="meta">{}</span></a></li>'.format(escape(search), escape(linker.page("archetypes", archetype_slug(code))), pills, alias_html, meta))
        lines.append("</ul></section>")
    lines.append("</div>")
    return {"title": "Archetypes", "description": "All archetypes and archetype combinations in the archetypome.", "content": "\n".join(lines), "footer_links": [("PDF index card", CARD_BASE + "archetypes-" + context["suffix"] + ".pdf")]}


DIMENSION_INDEX_SECTIONS = [
    ("Primary Archetypes", 1, 3, "The three strongest dimensions; each end is a named archetype."),
    ("Secondary Archetypes", 4, 6, "Each end is a named archetype."),
    ("Essential Dimensions with Complex Semantic Differentials", 7, 11, "Not archetypes and not named: each end is given by the three traits most aligned with it, read as or."),
    ("Unimportant and Increasingly Irrelevant Essential Dimensions", 12, None, "Each end lists only the three traits most aligned with it. Past 11, each dimension carries at most {top}% of the variance, and their words say less and less about any character."),
]


def dimensions_index(context):
    computed = context["computed"]
    linker = context["linker"]
    total = context["dimension_count"]
    variance = computed["variance"]
    components = computed["character_components"]
    # a character's lead dimension: the one where its component is largest in size
    lead = np.argmax(components ** 2, axis=1) + 1
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Essential dimensions</h1><p>All {} dimensions of the singular value decomposition of the character-trait ratings, strongest first, in four groups. The number beside each dimension is its share of the variance. A character’s lead dimension is the one on which its component is largest.</p></section>'.format(total)]
    lines.append(filter_bar("Find a dimension by number or word"))
    lines.append('<div class="groups">')
    for title, first, last, note in DIMENSION_INDEX_SECTIONS:
        last = total if last is None else min(last, total)
        share = 100 * variance[first - 1:last].sum()
        leaders = int(np.sum((lead >= first) & (lead <= last)))
        span = "Dimensions {} to {}".format(first, last)
        facts = "{}. Variance explained: {}% in total. Lead dimension for {:,} of {:,} characters.".format(span, number(share), leaders, len(lead))
        note = note.format(top="{:.2g}".format(100 * variance[first - 1]))
        lines.append('<section class="group" data-group><h2>{}<span class="count">{}</span></h2><p class="sub group-note">{} {}</p><ul class="entries">'.format(escape(title), last - first + 1, facts, escape(note)))
        for index in range(first, last + 1):
            dimension = context["dimensions"][index - 1]
            if index <= 6:
                text = "{} ⇔ {}".format(dimension["negative"]["name"], dimension["positive"]["name"])
            else:
                text = "{} ⇔ {}".format("/".join(dimension["negative"]["words"]), "/".join(dimension["positive"]["words"]))
            search = "{} {}".format(index, text).lower()
            lines.append('<li data-search="{}"><a href="{}"><span><b>{}.</b> {}</span><span class="meta">{}%</span></a></li>'.format(escape(search), escape(linker.page("dimensions", "{:03d}".format(index))), index, escape(text), "{:.3g}".format(100 * variance[index - 1])))
        lines.append("</ul></section>")
    lines.append("</div>")
    return {"title": "Essential dimensions", "description": "All essential dimensions of character space.", "content": "\n".join(lines), "footer_links": []}


# ---------------------------------------------------------------------------
# Stories

OUSIOGRAM_SCALE = 10


def ousiogram_data(context):
    """All characters' first six components, shared by every story page's ousiogram."""
    components = context["computed"]["character_components"][:, :6]
    packed = np.round(components * OUSIOGRAM_SCALE).astype("<i2")
    payload = {
        "scale": OUSIOGRAM_SCALE,
        "count": int(components.shape[0]),
        "dimensions": 6,
        "components": base64.b64encode(packed.tobytes()).decode("ascii"),
        "poles": [[dimension["negative"]["name"], dimension["positive"]["name"]] for dimension in context["dimensions"][:6]],
        "cubeNames": {label: plural_name(name) for label, name in context["archetype_names"].items()},
    }
    return "window.OUSIOGRAM_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n"


# ---------------------------------------------------------------------------
# Outside links: IMDb, Wikipedia, Fandom, TV Tropes

def quote_query(text):
    return urllib.parse.quote_plus(text)


def story_query(story, links):
    return links["search"].get(story, CORRECTIONS["stories"].get(story, story))


def story_outside_links(story, links):
    """Links for a story: exact addresses from Wikidata (or the exact list) where known, otherwise searches."""
    exact = dict(links.get("wikidata", {}).get(story, {}))
    exact.update(links["exact"].get(story, {}))
    query = story_query(story, links)
    result = []
    if story not in links["not_screen"]:
        if exact.get("imdb"):
            result.append(("IMDb", "https://www.imdb.com/title/{}/".format(exact["imdb"])))
        else:
            result.append(("IMDb", "https://www.imdb.com/find/?q={}&s=tt".format(quote_query(query))))
    if exact.get("wikipedia"):
        result.append(("Wikipedia", "https://en.wikipedia.org/wiki/{}".format(urllib.parse.quote(exact["wikipedia"].replace(" ", "_"), safe="_()'!,:-"))))
    else:
        article = links["wikipedia"].get(story, query)
        result.append(("Wikipedia", "https://en.wikipedia.org/wiki/Special:Search?search={}&go=Go".format(quote_query(article))))
    if exact.get("fandom"):
        result.append(("Fandom", exact["fandom"]))
    else:
        result.append(("Fandom", "https://community.fandom.com/wiki/Special:Search?scope=cross-wiki&query={}".format(quote_query(query))))
    if exact.get("tvtropes"):
        result.append(("TV Tropes", "https://tvtropes.org/pmwiki/pmwiki.php/{}".format(exact["tvtropes"])))
    else:
        result.append(("TV Tropes", "https://tvtropes.org/pmwiki/search_result.php?q={}".format(quote_query(query))))
    return result


def character_outside_links(name, story, links):
    """Searches for a character, each with the story to narrow it."""
    query = story_query(story, links)
    both = '"{}" {}'.format(name, query)
    result = [
        ("Fandom", "https://community.fandom.com/wiki/Special:Search?scope=cross-wiki&query={}".format(quote_query(name + " " + query))),
        ("Wikipedia", "https://en.wikipedia.org/w/index.php?search={}&fulltext=1".format(quote_query(both))),
        ("TV Tropes", "https://tvtropes.org/pmwiki/search_result.php?q={}".format(quote_query(name + " " + query))),
    ]
    for label, address in story_outside_links(story, links):
        if label == "IMDb":
            result.append(("IMDb", address))
    return result


# Broad genres for filtering, from Wikidata's genres (P136) by keyword. A story
# can have several. Order here is the order of the filter menu.
GENRE_GROUPS = [
    ("Drama", ("drama", "melodrama", "tragedy")),
    ("Comedy", ("comedy", "sitcom", "satire", "parody", "comedic", "humor", "humour")),
    ("Action and adventure", ("action", "adventure", "martial arts", "swashbuckler", "spy", "war ", "war film", "heist", "disaster")),
    ("Science fiction", ("science fiction", "sci-fi", "cyberpunk", "space opera", "dystopia", "post-apocalyptic", "speculative")),
    ("Fantasy", ("fantasy", "fairy tale", "supernatural", "vampire", "sword and sorcery", "mythology", "mythological")),
    ("Crime and mystery", ("crime", "police", "detective", "mystery", "legal", "gangster", "noir", "courtroom")),
    ("Thriller", ("thriller", "suspense")),
    ("Horror", ("horror", "slasher", "zombie", "splatter")),
    ("Romance", ("romance", "romantic", "love")),
    ("Musical", ("musical", "music", "dance")),
    ("Teen and coming of age", ("teen", "coming-of-age", "coming of age", "youth", "high school", "children's")),
    ("Superhero", ("superhero",)),
    ("History and period", ("historical", "history", "period", "biographical", "costume")),
    ("Western", ("western",)),
]

MEDIUM_GROUPS = [
    ("Animation", ("animated", "anime", "animation")),
    ("Film", ("film",)),
    ("TV", ("television", "sitcom", "miniseries", "web series", "series of")),
    ("Book", ("literary", "novel", "book", "poem", "epic", "trilogy", "heptalogy")),
    ("Stage", ("dramatic work", "dramatico-musical", "play", "musical work", "opera")),
    ("Comics", ("comic", "manga", "webcomic", "strip")),
    ("Franchise", ("franchise", "shared universe", "film series")),
]


IMDB_GENRE_MAP = {
    "Action": "Action and adventure",
    "Adventure": "Action and adventure",
    "War": "Action and adventure",
    "Biography": "History and period",
    "History": "History and period",
    "Comedy": "Comedy",
    "Crime": "Crime and mystery",
    "Mystery": "Crime and mystery",
    "Film-Noir": "Crime and mystery",
    "Drama": "Drama",
    "Fantasy": "Fantasy",
    "Horror": "Horror",
    "Music": "Musical",
    "Musical": "Musical",
    "Romance": "Romance",
    "Sci-Fi": "Science fiction",
    "Thriller": "Thriller",
    "Western": "Western",
}


def imdb_broad_genres(story, links):
    """IMDb's genres mapped to the site's groups. IMDb's Family, Animation,
    Sport, Documentary, Reality-TV and the like have no group: Animation is a
    medium here, and Family says who watches, not what it is."""
    if links is None or story in links.get("not_screen", []):
        return set()
    record = links.get("imdb", {}).get(story, {})
    return {IMDB_GENRE_MAP[label] for label in record.get("genres", []) if label in IMDB_GENRE_MAP}


def broad_genres(labels):
    text = " | ".join(labels).lower()
    return [name for name, words in GENRE_GROUPS if any(word in text for word in words)]


def story_facets(record, story=None, links=None):
    """Broad media and genres for a story: the genres from Wikidata, the
    Wikipedia infobox, and IMDb together, then any hand corrections from
    story_links.json."""
    types = " | ".join(record.get("types", [])).lower()
    media = [name for name, words in MEDIUM_GROUPS if any(word in types for word in words)]
    if "TV" in media and "Animation" in media and "Film" in media:
        media.remove("Film")
    found = set(broad_genres(record.get("genres", []))) | set(broad_genres(record.get("infobox_genres", [])))
    if links is not None and story is not None:
        found |= imdb_broad_genres(story, links)
        found |= set(links.get("genres_add", {}).get(story, []))
        found -= set(links.get("genres_remove", {}).get(story, []))
    broad = [name for name, _ in GENRE_GROUPS if name in found]
    return media, broad


def outside_links_html(items, heading="Elsewhere"):
    pieces = ['<a href="{}" rel="noopener">{}<span class="ne" aria-hidden="true">↗</span></a>'.format(escape(address), escape(label)) for label, address in items]
    return '<div class="outside-links"><span class="outside-head">{}</span>{}</div>'.format(heading, "".join(pieces))


def plural_name(name):
    """Plural of a cube name, lower case, for ousiogram labels: Paragon to paragons, Rogue Hero to rogue heroes."""
    words = name.lower().split(" ")
    last = words[-1]
    if last.endswith(("o", "ch", "sh", "s", "x")):
        words[-1] = last + "es"
    else:
        words[-1] = last + "s"
    return " ".join(words)


def story_page(story_slug, context):
    computed = context["computed"]
    people = context["people"]
    linker = context["linker"]
    story = context["stories"][story_slug]
    members = sorted(story["members"], key=lambda index: -computed["character_relative"][index])
    count = len(members)

    eyebrow = '<span class="kindlabel">Story</span><span class="eyebrow-note">{} character{}</span><a class="eyebrow-action" href="{}">All stories</a>'.format(count, "" if count == 1 else "s", escape(linker.page("stories")))
    media, genres = story_facets(context["story_links"]["wikidata"].get(story["source"], {}), story["source"], context["story_links"])
    facets = ""
    if media or genres:
        facets = '<div class="story-facets">' + "".join('<span class="facet medium">{}</span>'.format(escape(name)) for name in media) + "".join('<span class="facet">{}</span>'.format(escape(name)) for name in genres) + "</div>"
    lines = ['<section class="story-head"><div class="eyebrow">{}</div><h1 class="story-title">{}</h1>{}{}</section>'.format(eyebrow, escape(story["name"]), facets, outside_links_html(story_outside_links(story["source"], context["story_links"])))]
    lines.append('<div class="story-layout">')

    # With two or more characters, tick two and compare them (site.js).
    comparing = count >= 2
    compare_head = ""
    if comparing:
        all_slugs = ",".join(people[index]["slug"] for index in members)
        compare_head = (
            '<div class="cast-compare">'
            '<button type="button" class="smallbutton" id="cast-compare" aria-disabled="true" data-address="{compare}">Compare two</button>'
            '<button type="button" class="smallbutton" id="cast-ensemble" aria-disabled="true" data-address="{ensemble}">Ensemble</button>'
            '<a class="smallbutton" href="{ensemble}?c={everyone}">Whole cast</a>'
            '<span class="cast-compare-hint" id="cast-compare-hint" role="status" hidden></span></div>'
        ).format(compare=escape(linker.page("compare")), ensemble=escape(linker.page("ensemble")), everyone=escape(all_slugs))
    lines.append('<section class="panel story-cast{}"><div class="cast-head"><h2>Characters</h2>{}</div><p class="sub">Ranked by relative size, how far each character sits from the centre of character space, where 100 is the largest of the {:,}.</p><ol class="cast">'.format(" comparing" if comparing else "", compare_head, computed["character_count"]))
    script_members = []
    for position, index in enumerate(members):
        person = people[index]
        dominant = int(computed["dominant"][index])
        relative = 100 * computed["character_relative"][index]
        archetype_html = archetype_parts(dominant, computed["cosines"][index], linker, " small") if dominant else '<span class="parts small"><span class="part none">Non-archetype</span></span>'
        alias = archetype_name(dominant, computed["cosines"][index], context["archetype_names"])[0]
        if alias:
            archetype_html += ' <span class="alias">{}</span>'.format(escape(alias))
        lines.append(
            '<li data-member="{k}">{tick}<span class="cast-rank">{rank}</span>'
            '<a class="cast-name" href="{href}">{name}</a><span class="cast-size">{size}</span>'
            '<div class="cast-archetype">{archetype}</div></li>'.format(
                k=position,
                tick='<input type="checkbox" class="cast-tick" data-slug="{}" aria-label="Compare {}">'.format(escape(person["slug"]), escape(person["name"])) if comparing else "",
                rank=position + 1,
                href=escape(linker.page("characters", person["slug"])),
                name=escape(person["name"]),
                size=number(relative, 0),
                archetype=archetype_html,
            )
        )
        script_members.append({
            "index": int(index),
            "name": person["name"],
            "href": linker.page("characters", person["slug"]),
        })
    lines.append("</ol></section>")

    lines.append(
        '<section class="panel story-ousiogram">'
        '<div class="og-head"><h2 id="og-title">Ousiogram: Dimensions 1 vs 2</h2>'
        '<div class="plane-chooser">'
        '<button type="button" class="smallbutton plane-button" id="plane-button" aria-expanded="false" aria-controls="plane-popup">Change plane</button>'
        '<button type="button" class="smallbutton" id="story-random">Random story</button>'
        '<div class="plane-popup" id="plane-popup" hidden><span class="plane-title">Planes: across–up</span><div class="plane-selector" id="plane-selector" role="group" aria-label="Choose a plane"></div></div>'
        '</div></div>'
        '<div class="ousiogram" id="ousiogram"><div class="og-plot"><svg id="og-svg" role="img" aria-label="Ousiogram"></svg></div></div>'
        '<p class="sub og-caption" id="og-caption"></p>'
        '<div class="og-easter" id="og-easter" hidden>{d20}<p>D&amp;D’s alignment chart is in the Upside Down of the Archetypome</p></div>'
        "</section>".format(d20=D20_ICON)
    )
    lines.append("</div>")

    story_data = {
        "members": script_members,
        "archetypePrefix": linker.prefix + "archetypome/archetypes/",
        "pageSuffix": "index.html" if context["offline"] else "",
    }
    lines.append("<script>window.STORY = " + json.dumps(story_data, separators=(",", ":")).replace("</", "<\\/") + ";</script>")
    return {
        "title": story["name"],
        "description": "The {} characters of {} in the archetypome, with their ousiogram.".format(count, story["name"]),
        "content": "\n".join(lines),
        "footer_links": [],
        "scripts": ["ousiogram-data.js", "ousiogram.js"],
    }


# ---------------------------------------------------------------------------
# All characters and all traits: one ousiogram to explore

def ordered_archetype(code, cosine_row):
    """Names of an archetype's parts, weakest first as on the cards, and its slug."""
    if not code:
        return [], ""
    members = code_members(code)
    ordered = sorted(members.items(), key=lambda item: cosine_row[item[0]] ** 2)
    return [assignment.pole_name(dimension, digit) for dimension, digit in ordered], archetype_slug(code)


def all_characters_data(context):
    """What the all-characters ousiogram shows for each point, in the same
    order as the points of ousiogram-data.js. Addresses are relative to the
    All Characters page, two folders down."""
    computed = context["computed"]
    linker = Linker(2, context["offline"])
    story_of = {}
    for story_slug, story in context["stories"].items():
        for index in story["members"]:
            story_of[int(index)] = (story["name"], story_slug)
    items = []
    for index, person in enumerate(context["people"]):
        names, slug = ordered_archetype(int(computed["dominant"][index]), computed["cosines"][index])
        story_name, story_slug = story_of.get(index, ("", ""))
        items.append({
            "n": person["name"],
            "k": person["slug"],
            "s": story_name,
            "ss": story_slug,
            "a": names,
            "as": slug,
            "an": archetype_name(int(computed["dominant"][index]), computed["cosines"][index], context["archetype_names"])[0] or "",
            "z": int(round(100 * computed["character_relative"][index])),
        })
    # addresses are made in the browser from the slugs: prefix + kind + "/" + slug + "/" + suffix
    payload = {"kind": "characters", "noun": "characters", "prefix": linker.prefix + "archetypome/", "suffix": "index.html" if context["offline"] else "", "items": items}
    return "window.EXPLORE_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"


def all_traits_points(context):
    """Both ends of every trait pair as points: the right-hand end at the
    pair's components, the left-hand end opposite it, so a pair is an axis
    through the centre and its direction carries no meaning."""
    components = context["computed"]["trait_components"][:, :6]
    points = np.empty((2 * components.shape[0], 6))
    points[0::2] = -components
    points[1::2] = components
    packed = np.round(points * OUSIOGRAM_SCALE).astype("<i2")
    payload = {
        "scale": OUSIOGRAM_SCALE,
        "count": int(points.shape[0]),
        "dimensions": 6,
        "noun": "trait ends",
        "components": base64.b64encode(packed.tobytes()).decode("ascii"),
        "poles": [[dimension["negative"]["name"], dimension["positive"]["name"]] for dimension in context["dimensions"][:6]],
        "cubeNames": {label: plural_name(name) for label, name in context["archetype_names"].items()},
    }
    return "window.OUSIOGRAM_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n"


def all_traits_data(context):
    """Addresses are relative to the All Traits page, two folders down."""
    computed = context["computed"]
    linker = Linker(2, context["offline"])
    items = []
    for index, trait in enumerate(context["trait_people"]):
        code = int(computed["trait_dominant"][index])
        cosine_row = computed["trait_cosines"][index]
        right_names, right_slug = ordered_archetype(code, cosine_row)
        left_names, left_slug = ordered_archetype(flip_code(code) if code else 0, -cosine_row)
        common = {
            "t": trait["slug"],
            "l": trait["left"],
            "r": trait["right"],
            "z": int(round(100 * computed["trait_relative"][index])),
        }
        items.append(dict(common, n=trait["left"], k=trait["slug"] + "~left", e="left", a=left_names, **{"as": left_slug}))
        items.append(dict(common, t=trait["reverse_slug"], n=trait["right"], k=trait["slug"] + "~right", e="right", a=right_names, **{"as": right_slug}))
    payload = {"kind": "traits", "noun": "trait ends", "prefix": linker.prefix + "archetypome/", "suffix": "index.html" if context["offline"] else "", "items": items}
    return "window.EXPLORE_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"


def explore_page(context, kind):
    """One ousiogram with every character (or every end of every trait pair)
    as a point: hover over or click a point, or search by name, and its
    details appear on the left."""
    computed = context["computed"]
    linker = context["linker"]
    if kind == "characters":
        title = "All Characters"
        intro = "All {:,} characters on one ousiogram. Hover over or click a point, or find a character by name, and their details appear here.".format(computed["character_count"])
        search_label = "Find a character"
        individual = ("characters", "Individual Characters")
        scripts = ["ousiogram-data.js", "all-characters-data.js", "ousiogram.js"]
    else:
        title = "All Traits"
        intro = "Both ends of all {:,} trait pairs on one ousiogram: each pair is a line through the centre, one end on each side. Hover over or click a point, or find a trait by name, and its details appear here.".format(computed["trait_count"])
        search_label = "Find a trait"
        individual = ("traits", "Individual Traits")
        scripts = ["all-traits-points.js", "all-traits-data.js", "ousiogram.js"]
    lines = ['<section class="story-head"><div class="eyebrow"><span class="kindlabel">Explore</span><a class="eyebrow-action" href="{}">{}</a></div><h1 class="story-title">{}</h1></section>'.format(escape(linker.page(individual[0])), escape(individual[1]), escape(title))]
    lines.append('<div class="story-layout">')
    lines.append(
        '<section class="panel explore-panel">'
        '<label class="explore-search-label" for="explore-search">{label}</label>'
        '<div class="explore-search"><input type="search" id="explore-search" placeholder="{label}" autocomplete="off" aria-controls="explore-results">'
        '<ul class="explore-results" id="explore-results" role="listbox" hidden></ul></div>'
        '<div class="explore-info" id="explore-info" aria-live="polite"><p class="sub">{intro}</p></div>'
        "</section>".format(label=escape(search_label), intro=escape(intro))
    )
    lines.append(
        '<section class="panel story-ousiogram">'
        '<div class="og-head"><h2 id="og-title">Ousiogram: Dimensions 1 vs 2</h2>'
        '<div class="plane-chooser">'
        '<button type="button" class="smallbutton plane-button" id="plane-button" aria-expanded="false" aria-controls="plane-popup">Change plane</button>'
        '<div class="plane-popup" id="plane-popup" hidden><span class="plane-title">Planes: across–up</span><div class="plane-selector" id="plane-selector" role="group" aria-label="Choose a plane"></div></div>'
        '</div></div>'
        '<div class="ousiogram explore" id="ousiogram"><div class="og-plot"><svg id="og-svg" role="img" aria-label="Ousiogram"></svg></div></div>'
        '<p class="sub og-caption" id="og-caption"></p>'
        '<div class="og-easter" id="og-easter" hidden>{d20}<p>D&amp;D’s alignment chart is in the Upside Down of the Archetypome</p></div>'
        "</section>".format(d20=D20_ICON)
    )
    lines.append("</div>")
    story_data = {
        "members": [],
        "explore": kind,
        "archetypePrefix": linker.prefix + "archetypome/archetypes/",
        "pageSuffix": "index.html" if context["offline"] else "",
    }
    lines.append("<script>window.STORY = " + json.dumps(story_data, separators=(",", ":")).replace("</", "<\\/") + ";</script>")
    return {
        "title": title,
        "description": "Every {} in the archetypome on one ousiogram.".format("character" if kind == "characters" else "trait"),
        "content": "\n".join(lines),
        "footer_links": [],
        "scripts": scripts,
        # laid out like a story page: one column, the panels side by side inside it
        "page_class": "storiespage explorepage",
    }


D20_ICON = (
    '<svg class="d20" viewBox="0 0 100 100" aria-hidden="true">'
    '<polygon points="50,4 90,27 90,73 50,96 10,73 10,27" class="d20-face"></polygon>'
    '<polygon points="50,24 78,70 22,70" class="d20-front"></polygon>'
    '<path d="M50,4 L50,24 M22,70 L10,73 M78,70 L90,73" class="d20-edge"></path>'
    '<line x1="10" y1="27" x2="50" y2="24" class="d20-edge"></line><line x1="90" y1="27" x2="50" y2="24" class="d20-edge"></line>'
    '<line x1="10" y1="27" x2="22" y2="70" class="d20-edge"></line><line x1="90" y1="27" x2="78" y2="70" class="d20-edge"></line>'
    '<line x1="22" y1="70" x2="50" y2="96" class="d20-edge"></line><line x1="78" y1="70" x2="50" y2="96" class="d20-edge"></line>'
    "</svg>"
)


def stories_index(context):
    """All stories, as a grid of cells in a checkerboard, sortable in the browser."""
    computed = context["computed"]
    linker = context["linker"]
    stories = context["stories"]
    lines = ['<section class="intro"><span class="kindlabel">Index</span><h1>Individual Stories</h1><p>{} stories. Each has a page with its characters ranked and placed on an ousiogram.</p></section>'.format(len(stories))]
    lines.append(
        '<div class="filterbar sortbar">'
        '<input type="search" id="filter" placeholder="Find a story" aria-label="Find a story" autocomplete="off">'
        '<label class="sort-label">Order <select id="story-sort">'
        '<option value="title">Alphabetical</option>'
        '<option value="cast">Cast size</option>'
        '<option value="lead">Strongest character</option>'
        '<option value="mean">Average strength</option>'
        "</select></label>"
        '<button type="button" class="smallbutton" id="story-reverse" aria-pressed="false">Reverse</button>'
        '<span id="filter-count"></span></div>'
    )
    facet_counts = {"medium": {}, "genre": {}}
    story_facet_map = {}
    for story_slug, story in stories.items():
        media, genres = story_facets(context["story_links"]["wikidata"].get(story["source"], {}), story["source"], context["story_links"])
        story_facet_map[story_slug] = (media, genres)
        for name in media:
            facet_counts["medium"][name] = facet_counts["medium"].get(name, 0) + 1
        for name in genres:
            facet_counts["genre"][name] = facet_counts["genre"].get(name, 0) + 1
    medium_options = "".join('<option value="{0}">{0} ({1})</option>'.format(escape(name), facet_counts["medium"][name]) for name, _ in MEDIUM_GROUPS if name in facet_counts["medium"])
    genre_options = "".join('<option value="{0}">{0} ({1})</option>'.format(escape(name), facet_counts["genre"][name]) for name, _ in GENRE_GROUPS if name in facet_counts["genre"])
    lines.append(
        '<div class="filterbar sortbar facetbar">'
        '<label class="sort-label">Medium <select id="story-medium"><option value="">All</option>' + medium_options + "</select></label>"
        '<label class="sort-label">Genre <select id="story-genre"><option value="">All</option>' + genre_options + "</select></label>"
        '<span class="facet-note">Media and genres from Wikidata, grouped broadly.</span></div>'
    )
    lines.append('<p class="sub sort-note" id="sort-note"></p>')
    lines.append('<ul class="story-grid" id="story-grid">')
    for story_slug in sorted(stories, key=lambda slug: title_key(stories[slug]["name"])):
        story = stories[story_slug]
        sizes = [100 * computed["character_relative"][index] for index in story["members"]]
        lines.append(
            '<li data-search="{search}" data-title="{title_key}" data-cast="{cast}" data-lead="{lead:.3f}" data-mean="{mean:.3f}" data-medium="{media}" data-genre="{genres}">'
            '<a href="{href}"><span class="sheet-title">{name}</span><span class="count">{cast}</span></a></li>'.format(
                search=escape(story["name"].lower()),
                title_key=escape(title_key(story["name"])),
                cast=len(sizes),
                lead=max(sizes),
                mean=sum(sizes) / len(sizes),
                href=escape(linker.page("stories", story_slug)),
                name=escape(story["name"]),
                media=escape("|".join(story_facet_map[story_slug][0])),
                genres=escape("|".join(story_facet_map[story_slug][1])),
            )
        )
    lines.append("</ul>")
    return {"title": "Individual Stories", "description": "All stories in the archetypome.", "content": "\n".join(lines), "footer_links": []}


def title_key(title):
    """Sort key for a title, ignoring a leading article, as a library would."""
    lowered = title.lower()
    for article in ("the ", "a ", "an "):
        if lowered.startswith(article):
            return lowered[len(article):]
    return lowered

def home_page(context):
    linker = context["linker"]
    computed = context["computed"]
    lines = ['<section class="intro"><h1>The Archetypome</h1><p>Where {} fictional characters sit in a space of archetypes, measured from how volunteers rated them on {} trait pairs. Six dimensions emerge: Fool ⇔ Hero, Angel ⇔ Demon, and Traditionalist ⇔ Adventurer, then Lone Wolf ⇔ Diva, Outcast ⇔ Sophisticate, and Brute ⇔ Geek.</p></section>'.format(computed["character_count"], computed["trait_count"])]
    cards = [
        ("all-characters", "All Characters", "All {} characters on one ousiogram, to explore and search.".format(computed["character_count"])),
        ("characters", "Individual Characters", "{} characters, each with an archetype profile.".format(computed["character_count"])),
        ("compare", "Compare Characters", "Any two characters side by side: what they share and where they part."),
        ("ensemble", "Compare an Ensemble", "A group of characters on the archetype dimensions, with the similarity of every pair."),
        ("stories", "Individual Stories", "{} stories, each with its characters on an ousiogram.".format(context["story_count"])),
        ("archetypes", "Archetypes", "The twelve archetypes and their combinations."),
        ("all-traits", "All Traits", "Both ends of all {} trait pairs on one ousiogram, to explore and search.".format(computed["trait_count"])),
        ("traits", "Individual Traits", "{} trait pairs and the characters at each end.".format(computed["trait_count"])),
        ("dimensions", "Dimensions", "The essential dimensions of character space."),
        ("build-a-character", "Build a character", "Rough in a character with archetype sliders, then tune its traits."),
    ]
    # Real people, when a release of the people dataset was given (build/build_people.py).
    if context.get("people_release"):
        cards.append(build_people.card(context["people_release"], context))
    lines.append('<div class="cards">')
    for kind, title, text in cards:
        lines.append('<a href="{}"><b>{}</b><span>{}</span></a>'.format(escape(linker.page(kind)), title, text))
    lines.append("</div>")
    return {"title": "The Archetypome", "description": "Fictional characters in a six-dimensional space of archetypes.", "content": "\n".join(lines), "footer_links": [], "home": True}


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
        for name in built.get("styles", []):
            head_assets += '\n<link rel="stylesheet" href="{}">'.format(linker.asset(name))
        body_assets = '<script src="{}"></script>\n<script src="{}"></script>'.format(linker.asset("catalog.js"), linker.asset("site.js"))
        for name in built.get("scripts", []):
            body_assets += '\n<script src="{}"></script>'.format(linker.asset(name))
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
        "page_class": built.get("page_class") or (kind + "page" if kind else "indexpage"),
        "url_home": linker.home(),
        # No menu of sections: inner pages lead back to the Archetypome's
        # main page, which links to everything.
        "nav_back": "" if built.get("home") else '<a href="{}">← The Archetypome</a>'.format(escape(linker.home())),
        # Top left: "Telegnomics" on the Archetypome's main page; elsewhere
        # "Telegnomics:" stacked over "The Archetypome".
        "brand": site_shell.brand_html(linker.root()) if built.get("home") else site_shell.brand_html(linker.root(), "The Archetypome", linker.home()),
        "brand_class": "brand" if built.get("home") else "brand stacked",
        "url_characters": linker.page("characters"),
        "url_stories": linker.page("stories"),
        "url_archetypes": linker.page("archetypes"),
        "url_traits": linker.page("traits"),
        "url_dimensions": linker.page("dimensions"),
        "url_builder": linker.page("build-a-character"),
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


def all_dimensions(configured, computed, trait_people, word_count=3):
    """Configured dimensions first; for the rest, words from the strongest trait pairs."""
    result = list(configured)
    for index in range(len(configured) + 1, computed["trait_count"] + 1):
        values = computed["trait_components"][:, index - 1]
        order = np.argsort(-np.abs(values), kind="stable")[:word_count]
        negative_words = []
        positive_words = []
        for trait in order:
            if values[trait] > 0:
                negative_words.append(trait_people[trait]["left"])
                positive_words.append(trait_people[trait]["right"])
            else:
                negative_words.append(trait_people[trait]["right"])
                positive_words.append(trait_people[trait]["left"])
        result.append({"index": index, "automatic": True, "negative": {"name": "", "words": negative_words}, "positive": {"name": "", "words": positive_words}})
    return result


def slugify_story_source(person):
    """The story's old address: the character's old address without its name part."""
    return person["old_slug"][: len(person["old_slug"]) - (len(person["slug"]) - len(person["story_slug"]))]


def load_story_links():
    links = json.loads(read_text("config", "story_links.json"))
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "config", "story_links_wikidata.json")
    links["wikidata"] = json.load(open(path, encoding="utf-8"))["stories"] if os.path.exists(path) else {}
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "config", "story_genres_imdb.json")
    links["imdb"] = json.load(open(path, encoding="utf-8"))["stories"] if os.path.exists(path) else {}
    return links


def stories_of(people):
    """Stories keyed by slug, with their member characters in data order."""
    stories = {}
    for index, person in enumerate(people):
        entry = stories.setdefault(person["story_slug"], {"name": person["story"], "source": person["story_source"], "members": []})
        if entry["name"] != person["story"]:
            raise ValueError("story slug {} is shared by {} and {}".format(person["story_slug"], entry["name"], person["story"]))
        entry["members"].append(index)
    return stories


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True)
    parser.add_argument("--derived", default=None)
    parser.add_argument("--out", required=True)
    parser.add_argument("--offline", action="store_true", help="links end in index.html, for browsing from a folder")
    parser.add_argument("--standalone", action="store_true", help="single self-contained character pages only")
    parser.add_argument("--only-character", action="append", default=[])
    parser.add_argument("--dimensions", type=int, default=None, help="number of essential dimension pages (default: all)")
    parser.add_argument("--ousiome-data", default=None, help="folder with the Ousiome's word scores; builds the Ousiome too (build/build_ousiome.py)")
    parser.add_argument("--people-data", default=None, help="folder with a release of the archetypes-of-people dataset; adds Archetypometrics of People (build/build_people.py)")
    arguments = parser.parse_args()

    data = load(arguments.data, arguments.derived)
    computed = compute(data)
    suffix = suffix_of(data["characters"])
    people = character_identities(data["characters"], suffix)
    trait_people = trait_identities(data["traits"], suffix)
    configured = json.loads(read_text("config", "archetype_dimensions.json"))["dimensions"]
    dimensions = all_dimensions(configured, computed, trait_people)
    dimension_count = len(dimensions) if arguments.dimensions is None else min(arguments.dimensions, len(dimensions))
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
    codes.update(int(code) for code in computed["m600_codes"] if code)
    codes.update(int(code) for code in computed["trait_dominant"] if code)
    codes.update(flip_code(int(code)) for code in computed["trait_dominant"] if code)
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
        "stories": sorted(set(person["story_slug"] for person in people)),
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
        "stories": stories_of(people),
        "story_links": load_story_links(),
        "offline": arguments.offline,
        "standalone": arguments.standalone,
        "version_line": "Telegnomics build {}, {}. Archetypes by the tiered method (pairs join at the plane boundary); version 1 (method 500) and method 600 (rotated frames) shown for comparison.".format(BUILD_VERSION, datetime.date.today().isoformat()),
    }
    context["people_release"] = None
    if arguments.people_data and not arguments.standalone:
        context["people_release"] = build_people.load_release(arguments.people_data)
    page_linker = Linker(3, arguments.offline)
    character_slugs = [person["slug"] for person in people]
    trait_slugs = [trait["slug"] for trait in trait_people]
    context["steppers"] = {
        "size": steppers(computed["size_rank"], character_slugs, "characters", page_linker),
        "ratio": steppers(computed["v1_rank"], character_slugs, "characters", page_linker),
        "archetype_ratio": steppers(computed["archetype_ratio_rank"], character_slugs, "characters", page_linker),
        "m600": steppers(computed["m600_rank"], character_slugs, "characters", page_linker),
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
    write_text(os.path.join(out, "assets", "builder-data.js"), builder_data(context))
    write_text(os.path.join(out, "assets", "builder.js"), read_text("templates", "assets", "builder.js"))
    write_text(os.path.join(out, "assets", "ousiogram-data.js"), ousiogram_data(context))
    write_text(os.path.join(out, "assets", "all-characters-data.js"), all_characters_data(context))
    write_text(os.path.join(out, "assets", "all-traits-points.js"), all_traits_points(context))
    write_text(os.path.join(out, "assets", "all-traits-data.js"), all_traits_data(context))
    write_text(os.path.join(out, "assets", "ousiogram.js"), read_text("templates", "assets", "ousiogram.js"))
    # Character comparisons: the drawing code (shared with build/compare_figure.js), the page's own script and styles, and the data.
    write_text(os.path.join(out, "assets", "comparison.js"), read_text("templates", "assets", "comparison.js"))
    write_text(os.path.join(out, "assets", "compare.js"), read_text("templates", "assets", "compare.js"))
    write_text(os.path.join(out, "assets", "ensemble.js"), read_text("templates", "assets", "ensemble.js"))
    write_text(os.path.join(out, "assets", "compare.css"), read_text("templates", "assets", "compare.css"))
    compared = build_compare.write_data(context, out, sys.modules[__name__], write_text)
    print("wrote comparison data for", compared, "characters")

    def emit(path_parts, kind, depth, page):
        nonlocal written
        text = render(page, kind, depth, context, shell, stylesheet, script, catalog)
        write_text(os.path.join(out, *path_parts), text)
        written += 1

    emit(["archetypome", "index.html"], "", 1, lambda: home_page(context))
    emit(["archetypome", "characters", "index.html"], "characters", 2, lambda: characters_index(context))
    emit(["archetypome", "all-characters", "index.html"], "characters", 2, lambda: explore_page(context, "characters"))
    emit(["archetypome", "all-traits", "index.html"], "traits", 2, lambda: explore_page(context, "traits"))
    emit(["archetypome", "compare", "index.html"], "characters", 2, lambda: build_compare.compare_page(context))
    emit(["archetypome", "ensemble", "index.html"], "characters", 2, lambda: build_compare.ensemble_page(context))
    emit(["archetypome", "traits", "index.html"], "traits", 2, lambda: traits_index(context))
    emit(["archetypome", "archetypes", "index.html"], "archetypes", 2, lambda: archetypes_index(context))
    emit(["archetypome", "dimensions", "index.html"], "dimensions", 2, lambda: dimensions_index(context))
    emit(["archetypome", "build-a-character", "index.html"], "builder", 2, lambda: builder_page(context))
    emit(["archetypome", "stories", "index.html"], "stories", 2, lambda: stories_index(context))
    if context["people_release"]:
        release = context["people_release"]
        write_text(os.path.join(out, "assets", "people-data.js"), build_people.data_file(release, context))
        write_text(os.path.join(out, "assets", "people.css"), read_text("templates", "assets", "people.css"))
        write_text(os.path.join(out, "assets", "people.js"), read_text("templates", "assets", "people.js"))
        emit(["archetypome", "people", "index.html"], "people", 2, lambda: build_people.people_page(release, context))
        print("wrote Archetypometrics of People, build {}, from {:,} respondents".format(build_people.PEOPLE_BUILD_VERSION, release["manifest"]["n_respondents"]))
    for story_slug in context["stories"]:
        emit(["archetypome", "stories", story_slug, "index.html"], "stories", 3, lambda story_slug=story_slug: story_page(story_slug, context))
    for index, person in enumerate(people):
        emit(["archetypome", "characters", person["slug"], "index.html"], "characters", 3, lambda index=index: character_page(index, context))
    for index, trait in enumerate(trait_people):
        emit(["archetypome", "traits", trait["slug"], "index.html"], "traits", 3, lambda index=index: trait_page(index, context))
        emit(["archetypome", "traits", trait["reverse_slug"], "index.html"], "traits", 3, lambda index=index: trait_page(index, context, reverse=True))
    for code in archetype_codes:
        emit(["archetypome", "archetypes", archetype_slug(code), "index.html"], "archetypes", 3, lambda code=code: archetype_page(code, context))
    for index in range(1, dimension_count + 1):
        emit(["archetypome", "dimensions", "{:03d}".format(index), "index.html"], "dimensions", 3, lambda index=index: dimension_page(index, context))
    def forward(old_parts, new_kind, new_slug):
        target = "../../" + new_kind + "/" + new_slug + "/" + ("index.html" if arguments.offline else "")
        page = (
            '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
            '<meta http-equiv="refresh" content="0; url={0}"><link rel="canonical" href="{0}">'
            '<title>Moved</title></head><body><p>This page has moved to <a href="{0}">{0}</a>.</p></body></html>\n'
        ).format(escape(target))
        write_text(os.path.join(out, *old_parts), page)

    forwarded = 0
    for person in people:
        if person["old_slug"]:
            forward(["archetypome", "characters", person["old_slug"], "index.html"], "characters", person["slug"])
            forwarded += 1
    old_story_slugs = {}
    for person in people:
        if person["old_slug"]:
            old_story_slugs[slugify_story_source(person)] = person["story_slug"]
    for old_story_slug, new_story_slug in old_story_slugs.items():
        forward(["archetypome", "stories", old_story_slug, "index.html"], "stories", new_story_slug)
        forwarded += 1
    for trait in trait_people:
        if trait["old_slug"]:
            forward(["archetypome", "traits", trait["old_slug"], "index.html"], "traits", trait["slug"])
            forwarded += 1
    print("wrote", forwarded, "forwarding pages for corrected addresses")
    print("wrote", written, "pages to", out)
    # The site root is the Telegnomics main page, linking to each part that
    # was built (build/site_shell.py). With --ousiome-data, the Ousiome is
    # built here too, and writes the main page itself.
    if arguments.ousiome_data:
        import build_ousiome
        build_ousiome.build(arguments.ousiome_data, out, arguments.offline)
    # The Mythome needs no data folder either (each story is reduced to a file
    # in config/mythome/stories/ by build/mythome_series.py).
    import build_mythome
    build_mythome.build(out, arguments.offline)
    # The Mappings need no data folder (their numbers are in config/mappings/),
    # so they are always built. They go last and write the main page, which
    # then lists every part that is in the folder.
    import build_mappings
    build_mappings.build(out, arguments.offline)


if __name__ == "__main__":
    main()
