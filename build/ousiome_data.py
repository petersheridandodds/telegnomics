"""Load the ousiometric word scores and compute what the Ousiome pages show.

Files read from the data folder:
    ousiometry_GPADS.txt     word, goodness, power, aggression, danger, structure
    VAD_GAS_PDSdata.txt      word, valence, arousal, dominance, ... (optional;
                             only the first four columns are used)

Scores in the files run from about -0.8 to 0.8. On the site they are shown
times 100, so that word profiles read on the same 0 to 100 scale as the
Archetypome's character profiles.

A word's place is its three components: power, danger, and structure. Its
direction is the nearest of the 26 directions of a 3 by 3 by 3 cube around
the centre (largest cosine). Each direction is a combination of poles, coded
as in the Archetypome: one base-3 digit per dimension, 0 for no part, 1 for
the positive pole, 2 for the negative pole.
"""
import csv
import itertools
import json
import os
import re

import numpy as np

SCALE = 100.0
DIMENSION_COUNT = 3
NEIGHBOUR_COUNT = 20
OPPOSITE_COUNT = 12
PAIR_SAMPLE = 2000000
PAIR_SEED = 20261208
CHUNK = 1000


def read_scores(path):
    with open(path, encoding="utf-8", newline="") as handle:
        rows = list(csv.reader(handle, delimiter="\t"))
    header = rows[0]
    return header, rows[1:]


def word_slug(word):
    """Address of a word's page: the word itself, with spaces and slashes as
    hyphens (great surprise, soda/pop). templates/assets/ousiome.js does the same."""
    slug = word.strip().replace(" ", "-").replace("/", "-")
    if not re.fullmatch(r"[a-z0-9-]+", slug):
        raise ValueError("the word {!r} needs a rule for its page address".format(word))
    return slug


def load(data_folder, framework, removed_words):
    header, rows = read_scores(os.path.join(data_folder, "ousiometry_GPADS.txt"))
    column_of = {name: position for position, name in enumerate(header)}
    removed = set(removed_words)
    kept = [row for row in rows if row[0] not in removed]
    missing = sorted(removed - set(row[0] for row in rows))
    words = [row[0] for row in kept]
    columns = [dimension["column"] for dimension in framework["dimensions"]]
    components = np.array([[float(row[column_of[column]]) for column in columns] for row in kept]) * SCALE
    diagonal_columns = [diagonal["column"] for diagonal in framework["diagonals"]]
    diagonals = np.array([[float(row[column_of[column]]) for column in diagonal_columns] for row in kept]) * SCALE

    original = None
    original_path = os.path.join(data_folder, "VAD_GAS_PDSdata.txt")
    if os.path.exists(original_path):
        original_header, original_rows = read_scores(original_path)
        by_word = {row[0]: row for row in original_rows}
        positions = [original_header.index(item["column"]) for item in framework["original"]]
        if all(word in by_word for word in words):
            original = np.array([[float(by_word[word][position]) for position in positions] for word in words])

    slugs = [word_slug(word) for word in words]
    if len(set(slug.lower() for slug in slugs)) != len(slugs):
        raise ValueError("two words share a page address")
    return {
        "words": words,
        "slugs": slugs,
        "components": components,
        "diagonals": diagonals,
        "original": original,
        "removed": sorted(removed - set(missing)),
        "removed_missing": missing,
        "source_count": len(rows),
    }


# ---------------------------------------------------------------------------
# Directions: the 26 directions of the cube

def direction_table(framework):
    """One record per direction, keyed by code.

    A direction in the power-danger plane has one of the eight compass names.
    With a structure pole added, the combination has no name of its own: it is
    labelled by its parts, structure first.
    """
    dimensions = framework["dimensions"]
    compass = {}
    for diagonal in framework["diagonals"]:
        for side in ("negative", "positive"):
            compass[frozenset(diagonal[side]["made_of"])] = diagonal[side]["name"]
    colour_of = {}
    for dimension in dimensions:
        for side in ("negative", "positive"):
            colour_of[dimension[side]["name"]] = dimension[side]["colour"]

    table = {}
    for signs in itertools.product((0, 1, -1), repeat=DIMENSION_COUNT):
        if not any(signs):
            continue
        code = 0
        poles = []
        for position, sign in enumerate(signs):
            digit = 0 if sign == 0 else (1 if sign > 0 else 2)
            code += digit * 3 ** position
            if sign != 0:
                poles.append(dimensions[position]["positive" if sign > 0 else "negative"]["name"])
        vector = np.array(signs, dtype=float)
        vector = vector / np.linalg.norm(vector)
        plane_poles = []
        for position in (0, 1):
            if signs[position] != 0:
                plane_poles.append(dimensions[position]["positive" if signs[position] > 0 else "negative"]["name"])
        structure_pole = ""
        if signs[2] != 0:
            structure_pole = dimensions[2]["positive" if signs[2] > 0 else "negative"]["name"]
        plane_name = ""
        if len(plane_poles) == 1:
            plane_name = plane_poles[0]
        elif len(plane_poles) == 2:
            plane_name = compass[frozenset(plane_poles)]
        # segments of the capsule: structure first, then the compass name
        segments = []
        if structure_pole:
            segments.append({"text": structure_pole, "colours": [colour_of[structure_pole]]})
        if plane_name:
            # a diagonal blends its two poles' colours, power's pole first
            segments.append({"text": plane_name, "colours": [colour_of[pole] for pole in plane_poles]})
        label = "-".join(segment["text"] for segment in segments)
        angle = None
        if plane_name:
            angle = float(np.degrees(np.arctan2(signs[1], signs[0])) % 360)
        table[code] = {
            "code": code,
            "signs": signs,
            "vector": vector,
            "poles": poles,
            "plane_poles": plane_poles,
            "plane_name": plane_name,
            "structure_pole": structure_pole,
            "segments": segments,
            "label": label,
            "slug": label,
            "size": len(poles),
            "angle": angle,
            "named": bool(plane_name) and not structure_pole,
        }
    return table


def code_of_signs(signs):
    code = 0
    for position, sign in enumerate(signs):
        digit = 0 if sign == 0 else (1 if sign > 0 else 2)
        code += digit * 3 ** position
    return code


def rank_descending(values):
    order = np.argsort(-values, kind="stable")
    ranks = np.empty(len(values), dtype=int)
    ranks[order] = np.arange(1, len(values) + 1)
    return ranks


def nearest(points, targets, count, skip_self):
    """For each target, the indices of the nearest points and their distances."""
    total = len(targets)
    found = np.zeros((total, count), dtype=np.int32)
    distances = np.zeros((total, count), dtype=np.float32)
    squares = (points ** 2).sum(axis=1)
    for start in range(0, total, CHUNK):
        block = targets[start:start + CHUNK]
        squared = (block ** 2).sum(axis=1)[:, None] - 2.0 * block @ points.T + squares[None, :]
        np.maximum(squared, 0.0, out=squared)
        if skip_self:
            rows = np.arange(len(block))
            squared[rows, start + rows] = np.inf
        part = np.argpartition(squared, count, axis=1)[:, :count]
        part_values = np.take_along_axis(squared, part, axis=1)
        order = np.argsort(part_values, axis=1, kind="stable")
        found[start:start + CHUNK] = np.take_along_axis(part, order, axis=1)
        distances[start:start + CHUNK] = np.sqrt(np.take_along_axis(part_values, order, axis=1))
    return found, distances


def compute(data, framework):
    components = data["components"]
    count = components.shape[0]
    table = direction_table(framework)
    codes = sorted(table)
    vectors = np.array([table[code]["vector"] for code in codes])

    size = np.linalg.norm(components, axis=1)
    safe_size = np.maximum(size, 1e-12)
    energies = 100.0 * components ** 2 / (safe_size ** 2)[:, None]
    cosines = (components @ vectors.T) / safe_size[:, None]
    best = cosines.argmax(axis=1)
    direction = np.array([codes[position] for position in best])
    direction_cosine = cosines[np.arange(count), best]
    direction_component = direction_cosine * size

    plane_radius = np.linalg.norm(components[:, :2], axis=1)
    plane_angle = np.degrees(np.arctan2(components[:, 1], components[:, 0])) % 360

    neighbours, neighbour_distances = nearest(components, components, NEIGHBOUR_COUNT, True)
    opposites, opposite_distances = nearest(components, -components, OPPOSITE_COUNT, False)

    generator = np.random.default_rng(PAIR_SEED)
    first = generator.integers(0, count, PAIR_SAMPLE)
    second = generator.integers(0, count, PAIR_SAMPLE)
    different = first != second
    pair_distances = np.sort(np.linalg.norm(components[first[different]] - components[second[different]], axis=1))

    total_energy = float((components ** 2).sum())
    axes = np.hstack([components, data["diagonals"]])
    axis_stats = []
    for position in range(axes.shape[1]):
        values = axes[:, position]
        stats = {
            "variance": float((values ** 2).sum() / total_energy),
            "median": float(np.median(values)),
            "mean": float(values.mean()),
            "share_positive": float((values > 0).mean()),
            "maximum": float(values.max()),
            "minimum": float(values.min()),
        }
        if data["original"] is not None:
            # how the axis is made from the original scores (least squares; exact for a rotation)
            solution = np.linalg.lstsq(data["original"] * SCALE, values, rcond=None)[0]
            stats["loadings"] = [float(value) for value in solution]
        axis_stats.append(stats)
    singular = np.linalg.svd(components / SCALE, compute_uv=False)
    original_stats = None
    if data["original"] is not None:
        original = data["original"]
        # power, danger, and structure are the original scores turned: components = original times rotation, transposed
        rotation = np.linalg.lstsq(original * SCALE, components, rcond=None)[0].T
        original_stats = {
            "variance": [float(value) for value in (original ** 2).sum(axis=0) / (original ** 2).sum()],
            "correlation": np.corrcoef(original.T),
            "rotation": rotation,
        }

    return {
        "count": count,
        "table": table,
        "codes": codes,
        "size": size,
        "size_rank": rank_descending(size),
        "largest": float(size.max()),
        "energies": energies,
        "cosines": cosines,
        "direction": direction,
        "direction_cosine": direction_cosine,
        "direction_component": direction_component,
        "plane_radius": plane_radius,
        "plane_angle": plane_angle,
        "neighbours": neighbours,
        "neighbour_distances": neighbour_distances,
        "opposites": opposites,
        "opposite_distances": opposite_distances,
        "pair_distances": pair_distances,
        "axes": axes,
        "axis_stats": axis_stats,
        "axis_ranks": [rank_descending(axes[:, position]) for position in range(axes.shape[1])],
        "limits": (
            np.abs(components.min(axis=0)),
            components.max(axis=0),
        ),
        "diagonal_limits": (
            np.abs(data["diagonals"].min(axis=0)),
            data["diagonals"].max(axis=0),
        ),
        "correlation_power_danger": float(np.corrcoef(components[:, 0], components[:, 1])[0, 1]),
        "singular": [float(value) for value in singular],
        "original_stats": original_stats,
    }


def percentile_farther(sorted_distances, distance):
    """Share of sampled word pairs that are farther apart than this distance."""
    position = np.searchsorted(sorted_distances, distance, side="right")
    return 100.0 * (len(sorted_distances) - position) / len(sorted_distances)


def load_framework(root):
    with open(os.path.join(root, "config", "ousiome_framework.json"), encoding="utf-8") as handle:
        framework = json.load(handle)
    with open(os.path.join(root, "config", "ousiome_words_removed.json"), encoding="utf-8") as handle:
        removed = json.load(handle)["removed"]
    return framework, removed


def load_corpora(root, words):
    """The corpora of the safety-bias page (config/ousiome_corpora.json).

    Each corpus that has its two files in config/ousiome_corpora/ gets
    "counts": how often each word of the word list is used, in the order of
    words, and "totals": the totals for the whole corpus. A corpus without
    its files is listed with "counts" set to None: it is still to come."""
    path = os.path.join(root, "config", "ousiome_corpora.json")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as handle:
        listed = json.load(handle)["corpora"]
    index_of = {word: index for index, word in enumerate(words)}
    corpora = []
    for item in listed:
        corpus = dict(item)
        counts_path = os.path.join(root, "config", "ousiome_corpora", item["slug"] + "_counts.tsv")
        totals_path = os.path.join(root, "config", "ousiome_corpora", item["slug"] + "_totals.json")
        corpus["counts"] = None
        corpus["totals"] = None
        if os.path.exists(counts_path) and os.path.exists(totals_path):
            counts = np.zeros(len(words))
            with open(counts_path, encoding="utf-8") as handle:
                for line in handle:
                    fields = line.rstrip("\n").split("\t")
                    if len(fields) == 2 and fields[0] in index_of:
                        counts[index_of[fields[0]]] = float(fields[1])
            with open(totals_path, encoding="utf-8") as handle:
                corpus["totals"] = json.load(handle)
            corpus["counts"] = counts
        corpora.append(corpus)
    return corpora


def weighted_median(values, weights):
    """The value at which half of the total weight lies below."""
    order = np.argsort(values)
    cumulative = np.cumsum(weights[order])
    position = np.searchsorted(cumulative, 0.5 * cumulative[-1])
    return float(values[order][position])
