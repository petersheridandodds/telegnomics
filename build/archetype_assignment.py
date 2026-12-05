"""Archetype assignment, version 500 of the current method.

For every combination of one, two, or three of the six archetype
dimensions, the direction is the equal-weight diagonal with the
character's own signs. Its energy is compared with the largest competing
energy: the leftover axes inside the combination's subspace, and every
dimension outside it. The combination with the largest ratio wins; a
ratio below 1 means non-archetype.

For triples, the two leftover axes are found from the population
(the fix made in tabessential_archetypes500.m).
"""
import itertools

import numpy as np

NEGATIVE = ["Fool", "Angel", "Traditionalist", "Lone Wolf", "Outcast", "Brute"]
POSITIVE = ["Hero", "Demon", "Adventurer", "Diva", "Sophisticate", "Geek"]
POWERS = 3 ** np.arange(6)
COMBINATIONS = [
    combination
    for size in (1, 2, 3)
    for combination in itertools.combinations(range(6), size)
]


def triple_axes(scores):
    """Leftover axes for every triple and sign pattern, from population scores."""
    tables = {}
    for dimensions in COMBINATIONS:
        if len(dimensions) != 3:
            continue
        table = np.zeros((8, 3, 2))
        for code in range(8):
            signs = np.array([1.0 if (code >> bit) & 1 else -1.0 for bit in range(3)])
            direction = signs / np.sqrt(3)
            projector = np.eye(3) - np.outer(direction, direction)
            basis = np.linalg.svd(projector)[0][:, :2]
            projected = scores[:, list(dimensions)] @ basis
            rotation = np.linalg.svd(projected.T, full_matrices=False)[0]
            table[code] = basis @ rotation
        tables[dimensions] = table
    return tables


def assign(cosines, tables):
    """Return class code (0 for non-archetype), ratio, and direction energy.

    cosines: characters by dimensions, normalised components.
    The class code holds one base-3 digit per archetype dimension:
    0 absent, 1 positive pole, 2 negative pole.
    """
    six = cosines[:, :6]
    magnitude = np.abs(six)
    squared = six ** 2
    outside = (cosines[:, 6:] ** 2).max(axis=1)
    digit = np.where(six > 0, 1, 2)
    count = len(cosines)
    best_ratio = np.full(count, -1.0)
    best_code = np.zeros(count, dtype=np.int64)
    best_energy = np.zeros(count)
    for dimensions in COMBINATIONS:
        members = list(dimensions)
        size = len(members)
        energy = magnitude[:, members].sum(axis=1) ** 2 / size
        others = [index for index in range(6) if index not in dimensions]
        competing = np.maximum(outside, squared[:, others].max(axis=1))
        if size == 2:
            within = (magnitude[:, members[0]] - magnitude[:, members[1]]) ** 2 / 2
            competing = np.maximum(competing, within)
        if size == 3:
            pattern = (
                (six[:, members[0]] > 0) * 1
                + (six[:, members[1]] > 0) * 2
                + (six[:, members[2]] > 0) * 4
            ).astype(int)
            axes = tables[dimensions][pattern]
            within = (np.einsum("nd,ndk->nk", six[:, members], axes) ** 2).max(axis=1)
            competing = np.maximum(competing, within)
        ratio = energy / competing
        code = (digit[:, members] * POWERS[members]).sum(axis=1)
        better = ratio > best_ratio * (1 + 1e-9)
        best_ratio = np.where(better, ratio, best_ratio)
        best_code = np.where(better, code, best_code)
        best_energy = np.where(better, energy, best_energy)
    best_code = np.where(best_ratio >= 1, best_code, 0)
    return best_code, best_ratio, best_energy


def members_of(code):
    """Dimension index to pole digit for a class code."""
    result = {}
    for dimension in range(6):
        digit = (int(code) // 3 ** dimension) % 3
        if digit:
            result[dimension] = digit
    return result


def pole_name(dimension, digit):
    if digit == 1:
        return POSITIVE[dimension]
    return NEGATIVE[dimension]


def ordered_label(code, cosine_row):
    """Label with the weakest archetype first and the strongest last."""
    if code == 0:
        return "Non-archetype"
    parts = sorted(members_of(code).items(), key=lambda item: cosine_row[item[0]] ** 2)
    return "-".join(pole_name(dimension, digit) for dimension, digit in parts)


def class_label(code):
    """Label in fixed dimension order, highest dimension first (card file names)."""
    if code == 0:
        return "Non-archetype"
    parts = sorted(members_of(code).items(), key=lambda item: -item[0])
    return "-".join(pole_name(dimension, digit) for dimension, digit in parts)
