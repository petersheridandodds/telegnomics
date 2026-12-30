"""The 27 rooms of the cube of the first three archetype dimensions (Fool-Hero,
Angel-Demon, Traditionalist-Adventurer), with the characters in each, for the
book.

Every character is projected into the first three dimensions; dimensions 4
and up are ignored. The room follows the site's archetype rule, applied to
those three components alone:

  - the strongest archetype starts the room;
  - the second joins if its component is at least tan(22.5 degrees) = 0.414 of
    the first's (the cone boundary on a plane view);
  - the third joins a pair if its energy is at least half the pair's mean
    energy.

The centre room holds the characters whose three-dimensional size is below
--centre on the site's 0 to 100 scale.

Under each room: the characters from the chosen stories, story by story,
strongest first within a story; then notable characters from other stories
(well-rated ones, strongest first, at most two from a story), with the
characters named in DISCUSSED always listed.

The rooms are listed in one of two orders (--order):

  - axes (the default, from version 011): opposite rooms in pairs. The cube
    has 13 axes through its centre. The four in the middle layer come first,
    then the centre, then the vertical axis, the four edge axes, and the four
    corner axes; each of those nine runs from its lower, Traditionalist end
    to its top, Adventurer end.
  - layers (version 010): middle layer, lower layer, top layer.

Usage:
    python3 analysis/cube_rooms.py --version 011 [--order axes] [--centre 25] [--others 8]

Writes analysis/cube_rooms_<version>.csv (every character) and
analysis/archetype_cubes_characters_<version>.md and .tex.
"""

import argparse
import csv
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "build"))
import archetype_assignment
import build_site

POLES = [("Fool", "Hero"), ("Angel", "Demon"), ("Traditionalist", "Adventurer")]

CHOSEN_STORIES = [
    "The Simpsons",
    "Arrested Development",
    "Pride and Prejudice",
    "Sense and Sensibility",
    "Buffy the Vampire Slayer",
    "The Wire",
    "The Sopranos",
    "Breaking Bad",
    "Game of Thrones",
    "Succession",
    "Harry Potter",
    "Avatar: The Last Airbender",
    "Ted Lasso",
    "Parks and Recreation",
    "The Big Bang Theory",
    "The Wizard of Oz",
    "One Flew Over the Cuckoo's Nest",
    "Gone with the Wind",
]

## Characters from other stories that have come up while working on the
## archetypes; always listed in their rooms.
DISCUSSED = [
    ("Indiana Jones", "Raiders of the Lost Ark"),
    ("Arturo Roman", "Money Heist"),
    ("Annie Reed", "Sleepless in Seattle"),
    ("Charlie Swan", "Twilight"),
    ("Bella Swan", "Twilight"),
    ("Dr. Shaun Murphy", "The Good Doctor"),
    ("Jeff Winger", "Community"),
    ("Troy Barnes", "Community"),
    ("Kenneth Parcell", "30 Rock"),
    ("Gary Walsh", "Veep"),
]

## Rooms in the order the book visits them, as signs on dimensions 1, 2, 3.
## Each section is a list of groups; a group is an axis (two opposite rooms,
## with a title) or a single room (no title).
MIDDLE = [(-1, 0, 0), (1, 0, 0), (0, -1, 0), (0, 1, 0), (-1, -1, 0), (1, 1, 0), (-1, 1, 0), (1, -1, 0), (0, 0, 0)]
LOWER = [(-1, 0, -1), (1, 0, -1), (0, -1, -1), (0, 1, -1), (-1, -1, -1), (1, 1, -1), (-1, 1, -1), (1, -1, -1), (0, 0, -1)]
TOP = [(-1, 0, 1), (1, 0, 1), (0, -1, 1), (0, 1, 1), (-1, -1, 1), (1, 1, 1), (-1, 1, 1), (1, -1, 1), (0, 0, 1)]


def opposite(signs):
    return tuple(-sign for sign in signs)


def axis_from(signs):
    """An axis as a group: the given room, then the room opposite it."""
    return ("axis", [signs, opposite(signs)])


ORDERS = {
    "layers": [
        ("Middle layer", [(None, [signs]) for signs in MIDDLE]),
        ("Lower layer: Traditionalist (structured)", [(None, [signs]) for signs in LOWER]),
        ("Top layer: Adventurer (unstructured)", [(None, [signs]) for signs in TOP]),
    ],
    "axes": [
        ("The middle layer: four axes", [axis_from((-1, 0, 0)), axis_from((0, -1, 0)), axis_from((-1, -1, 0)), axis_from((-1, 1, 0))]),
        ("The centre", [(None, [(0, 0, 0)])]),
        ("The vertical axis: Traditionalist (structured) to Adventurer (unstructured)", [axis_from((0, 0, -1))]),
        ("The four edge axes, each from its lower end to its top end", [axis_from((-1, 0, -1)), axis_from((1, 0, -1)), axis_from((0, -1, -1)), axis_from((0, 1, -1))]),
        ("The four corner axes, each from its lower end to its top end", [axis_from((-1, -1, -1)), axis_from((1, -1, -1)), axis_from((-1, 1, -1)), axis_from((1, 1, -1))]),
    ],
}


def short_title(signs, names):
    """A room's name alone (Goofball), or its pole label where it has no name."""
    label = room_label(signs)
    return names.get(label, label)


def room_label(signs):
    """Pole names, highest dimension first, as in the site's class labels."""
    names = []
    for dimension in (2, 1, 0):
        if signs[dimension] < 0:
            names.append(POLES[dimension][0])
        elif signs[dimension] > 0:
            names.append(POLES[dimension][1])
    return "-".join(names)


def room_title(signs, names):
    if not any(signs):
        return "Neutral (the centre)"
    label = room_label(signs)
    name = names.get(label)
    if name:
        return "{} ({})".format(name, label)
    return label


def room_of(components, centre):
    """Signs of a character's room from its three components."""
    size = float(np.linalg.norm(components))
    if size < centre:
        return (0, 0, 0)
    energy = components ** 2
    order = np.argsort(-energy, kind="stable")
    members = [int(order[0])]
    if energy[order[1]] >= energy[order[0]] / archetype_assignment.PAIR_FACTOR:
        members.append(int(order[1]))
        if energy[order[2]] >= energy[members].mean() / archetype_assignment.TIER_FACTOR:
            members.append(int(order[2]))
    signs = [0, 0, 0]
    for dimension in members:
        signs[dimension] = 1 if components[dimension] > 0 else -1
    return tuple(signs)


def strength_in(components, signs):
    """Component of the three-dimensional vector along the room's direction."""
    if not any(signs):
        return -float(np.linalg.norm(components))
    direction = np.array(signs, dtype=float)
    direction /= np.linalg.norm(direction)
    return float(components @ direction)


ORDER_NOTE = {
    "layers": "The lower layer is Traditionalist (structured), the top layer Adventurer (unstructured).",
    "axes": "Rooms are visited in opposite pairs, along the 13 axes through the centre: the four axes of the middle layer, the centre, the vertical axis, the four edge axes, and the four corner axes. Each of the last nine runs from its lower, Traditionalist (structured) end to its top, Adventurer (unstructured) end.",
}


def listed(entries, prefix):
    """One line per entry, or a single "(none)" line."""
    if not entries:
        return [prefix + "(none)"]
    return [prefix + entry for entry in entries]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="data/2000")
    parser.add_argument("--derived", default="derived/2000")
    parser.add_argument("--centre", type=float, default=25.0)
    parser.add_argument("--others", type=int, default=8)
    parser.add_argument("--order", choices=sorted(ORDERS), default="axes")
    parser.add_argument("--version", required=True)
    arguments = parser.parse_args()

    data = build_site.load(arguments.data, arguments.derived)
    computed = build_site.compute(data)
    people = build_site.character_identities(data["characters"], build_site.suffix_of(data["characters"]))
    names = json.load(open(os.path.join(HERE, "..", "config", "archetype_names.json"), encoding="utf-8"))["names"]
    components = computed["character_components"][:, :3]
    ratings = data["counts"].mean(axis=0)
    well_rated = ratings >= np.median(ratings)
    discussed = set(DISCUSSED)

    rooms = {}
    rows = []
    for index, person in enumerate(people):
        signs = room_of(components[index], arguments.centre)
        strength = strength_in(components[index], signs)
        rooms.setdefault(signs, []).append(index)
        rows.append({
            "room": room_title(signs, names),
            "layer": {-1: "lower (Traditionalist)", 0: "middle", 1: "top (Adventurer)"}[signs[2]],
            "character": person["name"],
            "story": person["story"],
            "fool_hero": round(float(components[index, 0]), 1),
            "angel_demon": round(float(components[index, 1]), 1),
            "traditionalist_adventurer": round(float(components[index, 2]), 1),
            "size_3d": round(float(np.linalg.norm(components[index])), 1),
            "strength_in_room": round(abs(strength), 1),
            "mean_ratings_per_trait": round(float(ratings[index]), 1),
            "slug": person["slug"],
        })
    strengths = np.array([strength_in(components[index], room_of(components[index], arguments.centre)) for index in range(len(people))])

    csv_path = os.path.join(HERE, "cube_rooms_{}.csv".format(arguments.version))
    with open(csv_path, "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(rows, key=lambda row: (row["layer"], row["room"], -row["strength_in_room"])))

    centre_count = len(rooms.get((0, 0, 0), []))
    intro = [
        "Dimensions 1 to 3 only (Fool ⇔ Hero, Angel ⇔ Demon, Traditionalist ⇔ Adventurer); every character is projected into them, and dimensions 4 and up are ignored.",
        "A character's room follows the site's archetype rule on those three components: the strongest archetype starts the room; the second joins if its component is at least 0.414 of the first's (the cone boundary on a plane view); the third joins a pair if its energy is at least half the pair's mean energy.",
        "The centre room holds characters whose three-dimensional size is under {:g} (on the site's 0 to 100 scale; {} characters).".format(arguments.centre, centre_count),
        ORDER_NOTE[arguments.order],
        "Chosen stories: {}, and {}.".format(", ".join(CHOSEN_STORIES[:-1]), CHOSEN_STORIES[-1]),
        "Under each room, the characters from the chosen stories come first, story by story in that order, strongest in the room's direction first within a story.",
        "Then notable characters from other stories: up to {} with at least the median number of ratings, strongest first, at most two from a story; characters discussed while working on the archetypes are always listed.".format(arguments.others),
        "Numbers in brackets: how many of the {:,} characters are in the room.".format(len(people)),
    ]

    def room_block(signs):
        members = rooms.get(signs, [])
        ordered = sorted(members, key=lambda index: -strengths[index])
        chosen = []
        for story in CHOSEN_STORIES:
            chosen.extend(index for index in ordered if people[index]["story"] == story)
        others = []
        per_story = {}
        for index in ordered:
            person = people[index]
            if person["story"] in CHOSEN_STORIES:
                continue
            key = (person["name"], person["story"])
            if key in discussed:
                others.append(index)
                continue
            if not well_rated[index]:
                continue
            if per_story.get(person["story"], 0) >= 2:
                continue
            if sum(1 for other in others if (people[other]["name"], people[other]["story"]) not in discussed) >= arguments.others:
                continue
            per_story[person["story"]] = per_story.get(person["story"], 0) + 1
            others.append(index)
        if len(others) < min(4, len(members) - len(chosen)):
            for index in ordered:
                if people[index]["story"] not in CHOSEN_STORIES and index not in others:
                    others.append(index)
                if len(others) >= 4:
                    break
        others.sort(key=lambda index: -strengths[index])
        block = {
            "title": "{} [{}]".format(room_title(signs, names), len(members)),
            "chosen": ["{} ({})".format(people[index]["name"], people[index]["story"]) for index in chosen],
            "others": ["{} ({})".format(people[index]["name"], people[index]["story"]) for index in others],
        }
        return block

    sections = []
    for section_title, groups in ORDERS[arguments.order]:
        built = []
        for kind, group_rooms in groups:
            group_title = None
            if kind == "axis":
                group_title = "Axis: {} ⇔ {}".format(short_title(group_rooms[0], names), short_title(group_rooms[1], names))
            built.append((group_title, [room_block(signs) for signs in group_rooms]))
        sections.append((section_title, built))

    title = "Characters in the 27 rooms of the cube of the first three archetype dimensions"
    lines = ["# " + title, ""]
    lines.extend([intro[0], ""])
    lines.extend(intro[1:4])
    lines.append("")
    lines.extend(intro[4:])
    lines.append("")
    for section_title, groups in sections:
        lines.extend(["## " + section_title, ""])
        for group_title, blocks in groups:
            room_mark = "### "
            if group_title:
                lines.extend(["### " + group_title, ""])
                room_mark = "#### "
            for block in blocks:
                lines.extend([room_mark + block["title"], ""])
                lines.extend(["From the chosen stories:", ""])
                lines.extend(listed(block["chosen"], "- "))
                lines.extend(["", "From other stories:", ""])
                lines.extend(listed(block["others"], "- "))
                lines.append("")
    markdown_path = os.path.join(HERE, "archetype_cubes_characters_{}.md".format(arguments.version))
    with open(markdown_path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(lines).rstrip() + "\n")

    rule = "%" * 48
    tex = [rule, "%% " + title, rule, ""]
    tex.extend("%% " + line for line in intro)
    tex.append("")
    for section_title, groups in sections:
        tex.extend([rule, rule, "%% " + section_title, rule, rule, ""])
        for group_title, blocks in groups:
            if group_title:
                tex.extend([rule, "%% " + group_title, rule, ""])
            for block in blocks:
                tex.extend([rule, "%% " + block["title"], rule, ""])
                tex.extend(["%% From the chosen stories:", "%%"])
                tex.extend(listed(block["chosen"], "%% - "))
                tex.extend(["", "%% From other stories:", "%%"])
                tex.extend(listed(block["others"], "%% - "))
                tex.append("")
    tex_path = os.path.join(HERE, "archetype_cubes_characters_{}.tex".format(arguments.version))
    with open(tex_path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(tex).rstrip() + "\n")

    for section_title, groups in sections:
        print(section_title)
        for group_title, blocks in groups:
            if group_title:
                print("  " + group_title)
            for block in blocks:
                print("    {:55s} chosen {:3d}  others {:2d}".format(block["title"], len(block["chosen"]), len(block["others"])))
    print("wrote", csv_path)
    print("wrote", markdown_path)
    print("wrote", tex_path)


if __name__ == "__main__":
    main()
