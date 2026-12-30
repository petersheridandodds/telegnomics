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
# Tiered method (the site's archetype method).
#
# Sort a character's six archetype energies from largest to smallest. The
# largest starts the dominant tier. Each next archetype either joins the
# current tier or starts a new one:
#
#   - A second archetype joins a single one if its energy is at least the
#     first's divided by PAIR_FACTOR, that is, if its component is at least
#     tan(22.5 degrees) = 0.414 of the first's. This is the boundary between a
#     pole's cone and a diagonal's cone on a plane view, so a character's
#     archetype always agrees with where it sits on its strongest plane.
#   - A third or later archetype joins if its energy is at least the tier's
#     mean energy so far divided by TIER_FACTOR (half the mean).
#
# A tier is reported only if the energy in its equal-weight direction exceeds
# the character's largest energy outside the six archetype dimensions. A
# character whose dominant tier fails that test is a non-archetype. The second
# tier is the sub-archetype. The archetype ratio is the energy along the
# archetype's direction over the energy along the sub-archetype's.

PAIR_FACTOR = float(1 / np.tan(np.pi / 8) ** 2)
TIER_FACTOR = 2.0
BORDERLINE_LOW = 0.9
BORDERLINE_HIGH = 1.1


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
        factor = np.where(running_count == 1, PAIR_FACTOR, TIER_FACTOR)
        joins = energy >= running_sum / running_count / factor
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


def archetype_ratios(cosines, levels, dominant_codes, dominant_energies, secondary_codes, secondary_energies):
    """Archetype ratio of each character under the tiered method: the energy
    along the archetype's direction over the energy along the sub-archetype's
    direction (each tier's energy is its combined direction's, as in
    tier_codes). With no sub-archetype (none left, or below the floor), the
    denominator is the largest energy outside the six. 0 for a non-archetype."""
    outside = (cosines[:, 6:] ** 2).max(axis=1)
    competing = np.where(secondary_codes > 0, secondary_energies, outside)
    ratio = dominant_energies / np.maximum(competing, 1e-12)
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
                "threshold": PAIR_FACTOR if len(dimensions) == 1 else TIER_FACTOR,
            }
        )
    for position in range(len(tiers) - 1):
        following = max(float(cosine_row[dimension] ** 2) for dimension in tiers[position + 1]["dimensions"])
        tiers[position]["step"] = tiers[position]["mean"] / following
    return tiers, outside


# ---------------------------------------------------------------------------
# Rotated-frame method (method 600, shown in the advanced view).
#
# The triple method of method 500, carried to every combination of one to six
# archetype dimensions. For a combination of k dimensions with given signs,
# the coordinates are rotated inside those k dimensions only: the first new
# axis is the signed equal-weight diagonal, and the other k-1 axes span the
# rest of that subspace, oriented by an SVD of the population's scores
# projected there so that the first of them carries the most population
# energy. All other coordinates are left as they are. For k = 2 this is the
# 45-degree rotation of a plane; for k = 3 it is method 500's triple frame.
#
# In each of the 728 frames (every combination, every sign pattern), a
# character's ratio is the energy along the diagonal over the largest energy
# on any other axis of that frame. The character's class is the frame where
# that ratio is largest; a best ratio below 1 means non-archetype.

ROTATED_LARGEST = 6


def rotated_frames(scores, largest=ROTATED_LARGEST):
    """Leftover axes (k by k-1) for every combination of up to `largest`
    archetype dimensions and every sign pattern, from population scores.
    Keyed by (dimensions, pattern code), where bit b of the pattern code is
    set when dimension number b of the combination is at its positive pole."""
    six = scores[:, :6]
    frames = {}
    for size in range(1, largest + 1):
        for dimensions in itertools.combinations(range(6), size):
            members = list(dimensions)
            for pattern in range(2 ** size):
                if size == 1:
                    frames[(dimensions, pattern)] = np.zeros((1, 0))
                    continue
                signs = np.array([1.0 if (pattern >> bit) & 1 else -1.0 for bit in range(size)])
                direction = signs / np.sqrt(size)
                projector = np.eye(size) - np.outer(direction, direction)
                basis = np.linalg.svd(projector)[0][:, : size - 1]
                projected = six[:, members] @ basis
                rotation = np.linalg.svd(projected, full_matrices=False)[2].T
                frames[(dimensions, pattern)] = basis @ rotation
    return frames


def assign_rotated(cosines, frames, largest=ROTATED_LARGEST, excluded=None):
    """Method 600. Returns a dict of arrays: class code (0 for
    non-archetype), ratio, energy along the class direction, class size,
    and the best code and ratio for each size (characters by `largest`).

    excluded: optional characters-by-6 boolean array of archetype dimensions
    a character may not use (already taken by its archetype). Excluded
    dimensions neither join a combination nor compete with one."""
    six = cosines[:, :6]
    magnitude = np.abs(six)
    squared = six ** 2
    count = len(cosines)
    if excluded is None:
        excluded = np.zeros((count, 6), dtype=bool)
    available_squared = np.where(excluded, 0.0, squared)
    outside = (cosines[:, 6:] ** 2).max(axis=1)
    digit = np.where(six > 0, 1, 2)
    positive = six > 0
    best_ratio = np.full(count, -1.0)
    best_code = np.zeros(count, dtype=np.int64)
    best_energy = np.zeros(count)
    best_size = np.zeros(count, dtype=int)
    size_codes = np.zeros((count, largest), dtype=np.int64)
    size_ratios = np.full((count, largest), -1.0)
    for size in range(1, largest + 1):
        for dimensions in itertools.combinations(range(6), size):
            members = list(dimensions)
            others = [index for index in range(6) if index not in dimensions]
            energy = magnitude[:, members].sum(axis=1) ** 2 / size
            competing = outside.copy()
            if others:
                competing = np.maximum(competing, available_squared[:, others].max(axis=1))
            if size > 1:
                pattern = np.zeros(count, dtype=int)
                for bit, dimension in enumerate(members):
                    pattern += positive[:, dimension].astype(int) << bit
                within = np.zeros(count)
                for code_value in np.unique(pattern):
                    rows = pattern == code_value
                    axes = frames[(dimensions, int(code_value))]
                    within[rows] = ((six[rows][:, members] @ axes) ** 2).max(axis=1)
                competing = np.maximum(competing, within)
            ratio = energy / competing
            ratio = np.where(excluded[:, members].any(axis=1), -1.0, ratio)
            code = (digit[:, members] * POWERS[members]).sum(axis=1)
            column = size - 1
            better_here = ratio > size_ratios[:, column] * (1 + 1e-9)
            size_ratios[:, column] = np.where(better_here, ratio, size_ratios[:, column])
            size_codes[:, column] = np.where(better_here, code, size_codes[:, column])
            better = ratio > best_ratio * (1 + 1e-9)
            best_ratio = np.where(better, ratio, best_ratio)
            best_code = np.where(better, code, best_code)
            best_energy = np.where(better, energy, best_energy)
            best_size = np.where(better, size, best_size)
    best_code = np.where(best_ratio >= 1, best_code, 0)
    return {
        "codes": best_code,
        "ratios": best_ratio,
        "energies": best_energy,
        "sizes": best_size,
        "size_codes": size_codes,
        "size_ratios": size_ratios,
    }


def members_mask(codes):
    """Characters-by-6 boolean array: which archetype dimensions each class code uses."""
    codes = np.asarray(codes, dtype=np.int64)
    return np.stack([(codes // 3 ** dimension) % 3 > 0 for dimension in range(6)], axis=1)


def assign_rotated_with_sub(cosines, frames, largest=ROTATED_LARGEST):
    """Method 600 archetype, and the sub-archetype: method 600 again on the
    archetype dimensions the archetype leaves unused (a ratio of at least 1
    there, against the remaining dimensions and those beyond the six)."""
    main = assign_rotated(cosines, frames, largest)
    used = members_mask(main["codes"])
    sub = assign_rotated(cosines, frames, largest, excluded=used)
    sub_codes = np.where((main["codes"] > 0) & (sub["ratios"] >= 1), sub["codes"], 0)
    return main, {"codes": sub_codes, "ratios": sub["ratios"], "energies": sub["energies"]}
