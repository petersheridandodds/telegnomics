"""Place every character in one of the 27 cubes of the first three archetype
dimensions (Fool-Hero, Angel-Demon, Traditionalist-Adventurer), ignoring
dimensions 4 and up.

The 26 outer cubes are directions: a character belongs to the direction its
three-dimensional vector points in most closely (largest cosine with the 26
sign patterns, such as (+1, +1, 0) for Demon-Hero). The middle cube holds the
characters whose three-dimensional size is small (below --centre, on the
site's 0 to 100 scale).

Usage:
    python3 analysis/cube_membership.py --out analysis/cube_membership_001.csv [--centre 25]
"""

import argparse
import csv
import itertools
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build"))
import build_site

POLES = [("Fool", "Hero"), ("Angel", "Demon"), ("Traditionalist", "Adventurer")]


def cube_label(signs):
    names = []
    for dimension in (2, 1, 0):
        if signs[dimension] < 0:
            names.append(POLES[dimension][0])
        elif signs[dimension] > 0:
            names.append(POLES[dimension][1])
    return "-".join(names) if names else "Neutral"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="data/2000")
    parser.add_argument("--derived", default="derived/2000")
    parser.add_argument("--centre", type=float, default=25.0)
    parser.add_argument("--out", required=True)
    arguments = parser.parse_args()
    data = build_site.load(arguments.data, arguments.derived)
    computed = build_site.compute(data)
    suffix = build_site.suffix_of(data["characters"])
    people = build_site.character_identities(data["characters"], suffix)
    components = computed["character_components"][:, :3]
    sizes = np.linalg.norm(components, axis=1)
    patterns = [signs for signs in itertools.product((-1, 0, 1), repeat=3) if any(signs)]
    directions = np.array(patterns, dtype=float)
    directions /= np.linalg.norm(directions, axis=1, keepdims=True)
    cosines = (components / np.maximum(sizes, 1e-12)[:, None]) @ directions.T
    best = np.argmax(cosines, axis=1)
    rows = []
    for index, person in enumerate(people):
        if sizes[index] < arguments.centre:
            signs = (0, 0, 0)
            fit = 0.0
        else:
            signs = patterns[best[index]]
            fit = cosines[index, best[index]]
        rows.append({
            "cube": cube_label(signs),
            "layer": {-1: "lower (Traditionalist)", 0: "middle", 1: "top (Adventurer)"}[signs[2]],
            "character": person["name"],
            "story": person["story"],
            "fool_hero": round(float(components[index, 0]), 1),
            "angel_demon": round(float(components[index, 1]), 1),
            "traditionalist_adventurer": round(float(components[index, 2]), 1),
            "size_3d": round(float(sizes[index]), 1),
            "cosine": round(float(fit), 3),
            "slug": person["slug"],
        })
    rows.sort(key=lambda row: (row["layer"], row["cube"], -row["cosine"] * row["size_3d"]))
    with open(arguments.out, "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    counts = {}
    for row in rows:
        counts[row["cube"]] = counts.get(row["cube"], 0) + 1
    for cube, count in sorted(counts.items(), key=lambda item: -item[1]):
        print("{:40s} {}".format(cube, count), file=sys.stderr)


if __name__ == "__main__":
    main()
