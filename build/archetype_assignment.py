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


# ---------------------------------------------------------------------------
# Tiered method (version 2, in development).
#
# Sort a character's six archetype energies from largest to smallest. The
# largest starts the dominant tier. Each next archetype joins the current tier
# if its energy is at least half the tier's mean energy so far; otherwise it
# starts a new tier. A tier is reported only if the energy in its equal-weight
# direction exceeds the character's largest energy outside the six archetype
# dimensions. A character whose dominant tier fails that test is a
# non-archetype. The second tier is the sub-archetype.

TIER_FACTOR = 2.0
BORDERLINE_LOW = 1.8
BORDERLINE_HIGH = 2.2


def tier_levels(cosines):
    """Tier index (0 is dominant) of each of the six archetype dimensions."""
    six = cosines[:, :6]
    squared = six ** 2
    count = len(cosines)
    rows = np.arange(count)
    order = np.argsort(-squared, axis=1, kind="stable")
    levels = np.zeros((count, 6), dtype=int)
    running_sum = squared[rows, order[:, 0]].copy()
    running_count = np.ones(count)
    current = np.zeros(count, dtype=int)
    for position in range(1, 6):
        energy = squared[rows, order[:, position]]
        joins = energy >= running_sum / running_count / TIER_FACTOR
        current = np.where(joins, current, current + 1)
        running_sum = np.where(joins, running_sum + energy, energy)
        running_count = np.where(joins, running_count + 1, 1.0)
        levels[rows, order[:, position]] = current
    return levels


def tier_codes(cosines, levels, depth=2):
    """Class codes of the first tiers (0 where absent or below the floor), and their energies."""
    six = cosines[:, :6]
    magnitude = np.abs(six)
    outside = (cosines[:, 6:] ** 2).max(axis=1)
    digit = np.where(six > 0, 1, 2)
    codes = []
    energies = []
    for level in range(depth):
        member = levels == level
        size = member.sum(axis=1)
        energy = np.where(size > 0, (magnitude * member).sum(axis=1) ** 2 / np.maximum(size, 1), 0.0)
        code = (digit * member * POWERS).sum(axis=1)
        code = np.where(energy > outside, code, 0)
        codes.append(code)
        energies.append(energy)
    return codes, energies


def archetype_ratios(cosines, levels, dominant_codes):
    """Archetype ratio of each character under the tiered method: the average
    energy of the dimensions in the dominant tier, over the largest energy on
    any other dimension (the rest of the six, and dimensions 7 and up).
    0 for a non-archetype."""
    squared = cosines ** 2
    six = squared[:, :6]
    dominant = levels == 0
    count = dominant.sum(axis=1)
    mean = (six * dominant).sum(axis=1) / np.maximum(count, 1)
    others_in_six = np.where(dominant, 0.0, six).max(axis=1)
    outside = squared[:, 6:].max(axis=1)
    competing = np.maximum(others_in_six, outside)
    ratio = mean / np.maximum(competing, 1e-12)
    return np.where(dominant_codes > 0, ratio, 0.0)


def describe_tiers(cosine_row, level_row):
    """Every tier of one character, with energies, step ratios, and the floor test."""
    outside = float((cosine_row[6:] ** 2).max())
    tiers = []
    for level in range(6):
        dimensions = [dimension for dimension in range(6) if level_row[dimension] == level]
        if not dimensions:
            break
        energies = [float(cosine_row[dimension] ** 2) for dimension in dimensions]
        magnitude = sum(abs(float(cosine_row[dimension])) for dimension in dimensions)
        digits = {dimension: (1 if cosine_row[dimension] > 0 else 2) for dimension in dimensions}
        tiers.append(
            {
                "dimensions": dimensions,
                "code": int(sum(digits[dimension] * POWERS[dimension] for dimension in dimensions)),
                "energy": magnitude ** 2 / len(dimensions),
                "mean": sum(energies) / len(energies),
                "above_floor": magnitude ** 2 / len(dimensions) > outside,
                "step": None,
            }
        )
    for position in range(len(tiers) - 1):
        following = max(float(cosine_row[dimension] ** 2) for dimension in tiers[position + 1]["dimensions"])
        tiers[position]["step"] = tiers[position]["mean"] / following
    return tiers, outside
