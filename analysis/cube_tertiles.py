"""The 27 cubes of the first three archetype dimensions, cut by tertile bands
scaled to each dimension's spread, and the characters at each cube's door.

Dimensions 4 and up are ignored.

Each dimension d gets a middle band |c_d| <= band_d, with
    band_d = BAND_FACTOR * RMS_d,
where RMS_d is the uncentred root mean square of the 2,000 characters'
components on dimension d (the site's 0 to 100 scale). BAND_FACTOR = 0.482
keeps Angel-Demon at +/-15. A character's cube is its three labels:
-1 below the band, 0 inside it, +1 above it.

Doors: a character in an outer cube is at the door when, on every dimension
where the cube is outer, it lies in the inner half of the outer band,
band_d < |c_d| <= 2 * band_d.

Usage:
    python3 analysis/cube_tertiles.py --cubes analysis/archetype_cubes_characters_004 --doors analysis/archetype_cube_doors_002
writes <cubes>.md, <cubes>.tex, <doors>.md, <doors>.tex, and <doors>.csv.
"""

import argparse
import csv
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build"))
import build_site
from cube_doors import CHOSEN
from cube_doors import LAYERS
from cube_doors import NAMES
from cube_doors import POLES
from cube_doors import SLOTS
from cube_doors import cube_label
from cube_doors import to_tex

BAND_FACTOR = 0.482
OTHERS_PER_CUBE = 8
OTHERS_PER_DOOR = 6


def ordered_cubes():
    """Cube labels in book order: layers, then slots, then the pure pole or the centre."""
    order = []
    for title, prefix in LAYERS:
        cubes = []
        for base in SLOTS + [""]:
            if prefix and base:
                cubes.append(prefix + "-" + base)
            elif prefix:
                cubes.append(prefix)
            else:
                cubes.append(base if base else "Centre")
        order.append((title, cubes))
    return order


def heading(cube, count):
    label = NAMES.get(cube, cube)
    if label == cube:
        return "### {} [{}]".format(label, count)
    return "### {} ({}) [{}]".format(label, cube, count)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="data/2000")
    parser.add_argument("--derived", default="derived/2000")
    parser.add_argument("--cubes", required=True)
    parser.add_argument("--doors", required=True)
    arguments = parser.parse_args()
    data = build_site.load(arguments.data, arguments.derived)
    computed = build_site.compute(data)
    people = build_site.character_identities(data["characters"], build_site.suffix_of(data["characters"]))
    components = computed["character_components"][:, :3]
    root_mean_square = np.sqrt(np.mean(components ** 2, axis=0))
    bands = BAND_FACTOR * root_mean_square
    scaled = components / bands
    labels = np.where(scaled > 1, 1, np.where(scaled < -1, -1, 0))

    cube_of = []
    for index in range(len(people)):
        signs = tuple(int(value) for value in labels[index])
        cube_of.append(cube_label(signs) if any(signs) else "Centre")

    def depth(index):
        """How far a character goes on its cube's own outer axes, in band units.
        Leans on the cube's middle axes are not counted. In the centre cube,
        nearest to zero comes first."""
        signs = labels[index]
        if not any(signs):
            return -float(np.sum(np.abs(scaled[index])))
        return sum(abs(scaled[index, d]) for d in range(3) if signs[d] != 0)

    def at_door(index):
        signs = labels[index]
        if not any(signs):
            return False
        return all(abs(scaled[index, d]) <= 2 for d in range(3) if signs[d] != 0)

    def threshold(index):
        """Distance through the door: largest outer coordinate in band units (1 = on the threshold, 2 = back of the door)."""
        signs = labels[index]
        return max(abs(scaled[index, d]) for d in range(3) if signs[d] != 0)

    members = {}
    for index, cube in enumerate(cube_of):
        members.setdefault(cube, []).append(index)

    def entry(index):
        return "- {} ({})".format(people[index]["name"], people[index]["story"])

    band_text = ", ".join("{} ⇔ {} ±{:.1f}".format(POLES[d][0], POLES[d][1], bands[d]) for d in range(3))
    middle_shares = ", ".join("{:.0f}%".format(100 * np.mean(labels[:, d] == 0)) for d in range(3))
    preamble = [
        "Dimensions 1 to 3 only (Fool ⇔ Hero, Angel ⇔ Demon, Traditionalist ⇔ Adventurer); dimensions 4 and up are ignored.",
        "Each dimension is cut in three at a middle band scaled to that dimension's spread: {:.3f} times the uncentred root mean square of the characters' components.".format(BAND_FACTOR),
        "Middle bands (site's 0 to 100 scale): " + band_text + ".",
        "Shares of the 2,000 characters inside each middle band: " + middle_shares + ".",
        "The lower layer is Traditionalist (structured), the top layer Adventurer (unstructured).",
        "Chosen stories: " + ", ".join(CHOSEN[:-1]) + ", and " + CHOSEN[-1] + ".",
    ]

    lines = ["# Characters in the 27 cubes of the first three archetype dimensions (scaled tertile bands)", ""] + preamble + [
        "Under each cube, every character from the chosen stories is listed, furthest out on the cube's own axes first (nearest zero first in the centre); then the furthest-out examples from other stories.",
        "Numbers in brackets: how many of the 2,000 characters are in the cube.", ""]
    for title, cubes in ordered_cubes():
        lines += ["## " + title, ""]
        for cube in cubes:
            inside = sorted(members.get(cube, []), key=lambda index: -depth(index))
            lines += [heading(cube, len(inside)), ""]
            mine = [index for index in inside if people[index]["story"] in CHOSEN]
            others = [index for index in inside if people[index]["story"] not in CHOSEN][:OTHERS_PER_CUBE]
            lines += ["From the chosen stories:", ""]
            lines += [entry(index) for index in mine] if mine else ["- none"]
            lines.append("")
            if others:
                lines += ["From other stories:", ""]
                lines += [entry(index) for index in others]
                lines.append("")
    with open(arguments.cubes + ".md", "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(lines).rstrip() + "\n")
    with open(arguments.cubes + ".tex", "w", encoding="utf-8", newline="\n") as handle:
        handle.write(to_tex(lines))

    rows = []
    lines = ["# Characters at the doors of the 26 outer cubes (scaled tertile bands)", ""] + preamble + [
        "A character is at a cube's door when, on every dimension where the cube is outer, it lies in the inner half of the outer band: past the band edge, but no more than twice the band edge from zero.",
        "Door depths (twice the band edge): " + ", ".join("{} ⇔ {} ±{:.1f}".format(POLES[d][0], POLES[d][1], 2 * bands[d]) for d in range(3)) + ".",
        "Within each door, characters are listed from the threshold inwards.",
        "Numbers in brackets: characters at the door, then characters in the whole cube.", ""]
    for title, cubes in ordered_cubes():
        lines += ["## " + title, ""]
        for cube in cubes:
            if cube == "Centre":
                continue
            inside = members.get(cube, [])
            door = sorted([index for index in inside if at_door(index)], key=threshold)
            label = NAMES.get(cube, cube)
            name = label if label == cube else "{} ({})".format(label, cube)
            lines += ["### {} [{} of {}]".format(name, len(door), len(inside)), ""]
            mine = [index for index in door if people[index]["story"] in CHOSEN]
            others = [index for index in door if people[index]["story"] not in CHOSEN][:OTHERS_PER_DOOR]
            lines += ["At the door, from the chosen stories:", ""]
            lines += [entry(index) for index in mine] if mine else ["- none"]
            lines.append("")
            if others:
                lines += ["At the door, from other stories:", ""]
                lines += [entry(index) for index in others]
                lines.append("")
            for index in door:
                rows.append({"cube": cube, "character": people[index]["name"], "story": people[index]["story"],
                             "chosen_story": int(people[index]["story"] in CHOSEN),
                             "fool_hero": round(float(components[index, 0]), 1),
                             "angel_demon": round(float(components[index, 1]), 1),
                             "traditionalist_adventurer": round(float(components[index, 2]), 1),
                             "threshold_in_bands": round(float(threshold(index)), 2)})
    with open(arguments.doors + ".md", "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(lines).rstrip() + "\n")
    with open(arguments.doors + ".tex", "w", encoding="utf-8", newline="\n") as handle:
        handle.write(to_tex(lines))
    with open(arguments.doors + ".csv", "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)

    print("bands", np.round(bands, 1), "middle shares", middle_shares, file=sys.stderr)
    for title, cubes in ordered_cubes():
        for cube in cubes:
            inside = members.get(cube, [])
            door = [index for index in inside if at_door(index)]
            chosen = sum(1 for index in inside if people[index]["story"] in CHOSEN)
            chosen_door = sum(1 for index in door if people[index]["story"] in CHOSEN)
            print("{:38s} cube {:4d} (chosen {:3d})  door {:4d} (chosen {:3d})".format(cube, len(inside), chosen, len(door), chosen_door), file=sys.stderr)


if __name__ == "__main__":
    main()
