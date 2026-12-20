"""Write the Dungeons & Dragons mapping as a standalone archive, for its own
repository (petersheridandodds/telegnomics-of-dungeons-and-dragons-alignment-charts) and its Zenodo record.

Usage:
    python3 build/export_dnd_archive.py --out ../telegnomics-of-dungeons-and-dragons-alignment-charts

Zenodo's GitHub connection archives a whole repository at each release, so the
D&D part, which needs its own DOI, lives in its own repository. This script
refills that repository from this one; nothing in the archive is edited by hand.

    site/      the D&D pages, built for browsing from a folder (open site/index.html)
    data/      the settings, judge results, and alignment-chart history the pages show
    source/    the scripts and assets that built them, as of this build
    README.md, CITATION.cff, .zenodo.json, LICENSE.md

The archive's version is the Mappings build number. Its citation metadata come
from the "archive" block of config/mappings/dungeons_and_dragons.json.

"""
import argparse
import datetime
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import build_mappings

ROOT = os.path.dirname(HERE)

SOURCE_FILES = [
    ("build", "build_mappings.py"),
    ("build", "import_dnd_results.py"),
    ("templates", "assets", "mappings.css"),
    ("templates", "assets", "mappings.js"),
    ("templates", "assets", "mappings-cube.js"),
    ("templates", "assets", "evolution.js"),
]
DATA_FILES = [
    "dungeons_and_dragons.json",
    "dungeons_and_dragons_results.json",
    "alignment_evolution.json",
]


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def clear(folder):
    """Empty a folder of the archive's own subfolders, keeping .git and the rest."""
    if os.path.isdir(folder):
        shutil.rmtree(folder)


def readme(archive, version):
    lines = [
        "# " + archive["title"],
        "",
        archive["description"],
        "",
        "Version: Mappings build {} ({}).".format(version, datetime.date.today().isoformat()),
        "",
        "Live site: " + archive["site"],
        "",
        "## Contents",
        "",
        "    site/      the pages, built for browsing from a folder: open site/index.html",
        "    data/      the settings, judge results, and alignment-chart history the pages show",
        "    source/    the scripts and assets that built them",
        "",
        "The pages are generated from the Telegnomics site repository",
        "(https://github.com/petersheridandodds/telegnomics) by",
        "`build/export_dnd_archive.py`; nothing here is edited by hand.",
        "",
        "## Citation",
        "",
        "See CITATION.cff, or the Zenodo record for this release.",
        "",
        "## Licence",
        "",
        "See LICENSE.md.",
        "",
    ]
    return "\n".join(lines)


def citation_cff(archive, version):
    lines = [
        "cff-version: 1.2.0",
        "message: If you use these pages or data, please cite them as below.",
        "type: dataset",
        'title: "{}"'.format(archive["title"]),
        'version: "{}"'.format(version),
        "date-released: {}".format(datetime.date.today().isoformat()),
        'license: "{}"'.format(archive["license"]),
        'url: "{}"'.format(archive["site"]),
        'repository-code: "https://github.com/petersheridandodds/telegnomics-of-dungeons-and-dragons-alignment-charts"',
        "authors:",
    ]
    for person in archive["authors"]:
        lines.append('  - family-names: "{}"'.format(person["family"]))
        lines.append('    given-names: "{}"'.format(person["given"]))
        if person.get("orcid"):
            lines.append('    orcid: "https://orcid.org/{}"'.format(person["orcid"]))
        if person.get("affiliation"):
            lines.append('    affiliation: "{}"'.format(person["affiliation"]))
    if archive.get("concept_doi"):
        lines.append('doi: "{}"'.format(archive["concept_doi"]))
    lines.append("keywords:")
    for keyword in archive["keywords"]:
        lines.append('  - "{}"'.format(keyword))
    return "\n".join(lines) + "\n"


def zenodo_json(archive, version):
    creators = []
    for person in archive["authors"]:
        creator = {"name": "{}, {}".format(person["family"], person["given"])}
        if person.get("affiliation"):
            creator["affiliation"] = person["affiliation"]
        if person.get("orcid"):
            creator["orcid"] = person["orcid"]
        creators.append(creator)
    record = {
        "title": archive["title"],
        "description": archive["description"],
        "upload_type": "dataset",
        "version": "Mappings build " + version,
        "creators": creators,
        "license": archive["license"].lower(),
        "keywords": archive["keywords"],
        "related_identifiers": [
            {"identifier": archive["site"], "relation": "isSupplementTo", "resource_type": "other"},
            {"identifier": "https://github.com/petersheridandodds/telegnomics", "relation": "isDerivedFrom", "resource_type": "software"},
        ],
    }
    return json.dumps(record, indent=2, ensure_ascii=False) + "\n"


def licence(archive):
    return "\n".join([
        "# Licence",
        "",
        "The pages, text, figures, and data in this archive are released under the",
        "Creative Commons Attribution 4.0 International licence ({}):".format(archive["license"]),
        "https://creativecommons.org/licenses/by/4.0/",
        "",
    ])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, help="the telegnomics-of-dungeons-and-dragons-alignment-charts clone")
    arguments = parser.parse_args()
    out = os.path.abspath(arguments.out)

    with open(os.path.join(ROOT, "config", "mappings", "dungeons_and_dragons.json"), encoding="utf-8") as handle:
        archive = json.load(handle)["archive"]
    version = build_mappings.MAPPINGS_BUILD_VERSION

    for folder in ("site", "data", "source"):
        clear(os.path.join(out, folder))
    build_mappings.build(os.path.join(out, "site"), offline=True, quiet=True)
    os.makedirs(os.path.join(out, "data"), exist_ok=True)
    for name in DATA_FILES:
        shutil.copyfile(os.path.join(ROOT, "config", "mappings", name), os.path.join(out, "data", name))
    for parts in SOURCE_FILES:
        target = os.path.join(out, "source", *parts)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copyfile(os.path.join(ROOT, *parts), target)

    write(os.path.join(out, "README.md"), readme(archive, version))
    write(os.path.join(out, "CITATION.cff"), citation_cff(archive, version))
    write(os.path.join(out, ".zenodo.json"), zenodo_json(archive, version))
    write(os.path.join(out, "LICENSE.md"), licence(archive))
    print("wrote the D&D archive, Mappings build", version, "to", out)


if __name__ == "__main__":
    main()
