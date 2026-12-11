"""Characters near the doors of the 26 outer cubes of the first three archetype
dimensions (dimensions 4 and up ignored).

Every character is given the nearest of the 26 directions (largest cosine with
the sign patterns), including the characters in the middle cube. Within each
direction, characters are split into tertiles by three-dimensional size: the
first tertile sits at the door, where the cube meets the centre; the second is
just inside. The third tertile, the far side of each cube, is left out.

Usage:
    python3 analysis/cube_doors.py --stem analysis/archetype_cube_doors_001
writes <stem>.md, <stem>.tex, and <stem>.csv.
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
CHOSEN = ["The Simpsons", "Arrested Development", "Pride and Prejudice", "Sense and Sensibility", "Buffy the Vampire Slayer", "The Wire", "The Sopranos", "Breaking Bad",
          "Harry Potter", "Avatar: The Last Airbender", "Ted Lasso", "Parks and Recreation", "Succession", "The Wizard of Oz", "One Flew Over the Cuckoo's Nest", "Gone with the Wind", "The Big Bang Theory"]
NAMES = {"Angel-Fool": "Innocent", "Demon-Hero": "Dominator", "Demon-Fool": "Wretch", "Angel-Hero": "Paragon",
         "Adventurer-Hero": "Rogue Hero", "Traditionalist-Hero": "Commander", "Traditionalist-Fool": "Conformist Fool", "Adventurer-Fool": "Goofball",
         "Adventurer-Angel": "Playful Angel", "Adventurer-Demon": "Chaos Agent", "Traditionalist-Demon": "Martinet", "Traditionalist-Angel": "Saint",
         "Adventurer-Demon-Hero": "Charismatic Destroyer"}
SLOTS = ["Fool", "Hero", "Angel", "Demon", "Angel-Fool", "Demon-Hero", "Demon-Fool", "Angel-Hero"]
LAYERS = [("Middle layer", ""), ("Lower layer: Traditionalist (structured)", "Traditionalist"), ("Top layer: Adventurer (unstructured)", "Adventurer")]
OTHERS_PER_TERTILE = 6


def cube_label(signs):
    names = []
    for dimension in (2, 1, 0):
        if signs[dimension] < 0:
            names.append(POLES[dimension][0])
        elif signs[dimension] > 0:
            names.append(POLES[dimension][1])
    return "-".join(names)


def to_tex(markdown_lines):
    rule = "%" * 48
    out = []
    for line in markdown_lines:
        if line.startswith("#"):
            if out and out[-1] != "":
                out.append("")
            out += [rule, "%% " + line.lstrip("#").strip(), rule, ""]
        elif line.strip() == "":
            if out and out[-1].startswith("%% ") and out[-1].endswith(":"):
                out.append("%% ")
            elif out and out[-1] != "":
                out.append("")
        else:
            out.append("%% " + line)
    text = "\n".join(out)
    while "\n\n\n" in text:
        text = text.replace("\n\n\n", "\n\n")
    return text.rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="data/2000")
    parser.add_argument("--derived", default="derived/2000")
    parser.add_argument("--stem", required=True)
    parser.add_argument("--centre", type=float, default=0.0, help="Leave out characters whose 3-D size is under this (the centre cube); 0 keeps everyone, as in door list 001. Use 25 to match cube list 002.")
    arguments = parser.parse_args()
    data = build_site.load(arguments.data, arguments.derived)
    computed = build_site.compute(data)
    people = build_site.character_identities(data["characters"], build_site.suffix_of(data["characters"]))
    components = computed["character_components"][:, :3]
    sizes = np.linalg.norm(components, axis=1)
    patterns = [signs for signs in itertools.product((-1, 0, 1), repeat=3) if any(signs)]
    directions = np.array(patterns, dtype=float)
    directions /= np.linalg.norm(directions, axis=1, keepdims=True)
    cosines = (components / np.maximum(sizes, 1e-12)[:, None]) @ directions.T
    best = np.argmax(cosines, axis=1)
    groups = {}
    for index in range(len(people)):
        if sizes[index] < arguments.centre:
            continue
        groups.setdefault(cube_label(patterns[best[index]]), []).append(index)
    rows = []
    tertiles = {}
    for cube, members in groups.items():
        members = sorted(members, key=lambda index: sizes[index])
        count = len(members)
        first = members[: int(np.ceil(count / 3))]
        second = members[int(np.ceil(count / 3)): int(np.ceil(2 * count / 3))]
        tertiles[cube] = (first, second, count)
        for tertile, chunk in ((1, first), (2, second)):
            for index in chunk:
                rows.append({"cube": cube, "tertile": tertile, "character": people[index]["name"], "story": people[index]["story"],
                             "fool_hero": round(float(components[index, 0]), 1), "angel_demon": round(float(components[index, 1]), 1),
                             "traditionalist_adventurer": round(float(components[index, 2]), 1), "size_3d": round(float(sizes[index]), 1),
                             "cosine": round(float(cosines[index, best[index]]), 3)})
    with open(arguments.stem + ".csv", "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)

    def entry(index):
        return "- {} ({})".format(people[index]["name"], people[index]["story"])

    lines = ["# Characters at the doors of the 26 outer cubes", "",
             "Dimensions 1 to 3 only (Fool ⇔ Hero, Angel ⇔ Demon, Traditionalist ⇔ Adventurer); dimensions 4 and up are ignored.",
             ("Every character is given the nearest of the 26 directions (largest cosine with the sign patterns), the middle cube's characters included." if arguments.centre <= 0 else
              "Rooms as in cube list 002: every character outside the centre (three-dimensional size {:g} and over) goes to the nearest of the 26 directions (largest cosine with the sign patterns); the centre's characters are left out.".format(arguments.centre)),
             "Within each direction, characters are split into tertiles by three-dimensional size: the first tertile is at the door, where the cube meets the centre; the second is just inside. The far third is left out.",
             "Within each tertile, characters are listed from the centre outwards (smallest size first).",
             "Chosen stories: " + ", ".join(CHOSEN[:-1]) + ", and " + CHOSEN[-1] + ".",
             "Numbers in brackets: how many characters point in the cube's direction.", ""]
    for title, prefix in LAYERS:
        lines += ["## " + title, ""]
        for base in SLOTS + ([""] if prefix else []):
            if prefix and base:
                cube = prefix + "-" + base
            elif prefix:
                cube = prefix
            else:
                cube = base
            first, second, count = tertiles.get(cube, ([], [], 0))
            label = NAMES.get(cube, cube)
            heading = label if label == cube else "{} ({})".format(label, cube)
            lines += ["### {} [{}]".format(heading, count), ""]
            for name, chunk in (("At the door (first tertile)", first), ("Just inside (second tertile)", second)):
                mine = [index for index in chunk if people[index]["story"] in CHOSEN]
                others = [index for index in chunk if people[index]["story"] not in CHOSEN]
                others = sorted(others, key=lambda index: -cosines[index, best[index]])[:OTHERS_PER_TERTILE]
                others = sorted(others, key=lambda index: sizes[index])
                lines += [name + ", from the chosen stories:", ""]
                lines += [entry(index) for index in mine] if mine else ["- none"]
                lines.append("")
                if others:
                    lines += [name + ", from other stories:", ""]
                    lines += [entry(index) for index in others]
                    lines.append("")
    with open(arguments.stem + ".md", "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(lines).rstrip() + "\n")
    with open(arguments.stem + ".tex", "w", encoding="utf-8", newline="\n") as handle:
        handle.write(to_tex(lines))
    for cube in sorted(tertiles, key=lambda c: tertiles[c][2]):
        first, second, count = tertiles[cube]
        print("{:36s} {:4d}  door {:3d}  inside {:3d}  chosen {}".format(cube, count, len(first), len(second), sum(1 for i in first + second if people[i]["story"] in CHOSEN)), file=sys.stderr)


if __name__ == "__main__":
    main()
