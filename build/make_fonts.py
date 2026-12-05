"""Subset Latin Modern Roman to web fonts for the site.

Latin Modern is the typeface of the PDF cards. It is released under the
GUST Font License, which allows redistribution and embedding.

Usage:
    python3 build/make_fonts.py /path/to/latin-modern/opentype
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

FACES = {
    "lmroman10-regular": "lmroman10-regular.woff",
    "lmroman10-bold": "lmroman10-bold.woff",
}
RANGES = [
    (0x0020, 0x007E),
    (0x00A0, 0x017F),
    (0x2010, 0x2026),
    (0x2190, 0x2193),
    (0x2212, 0x2212),
]


def unicodes():
    values = []
    for first, last in RANGES:
        values.extend(range(first, last + 1))
    return values


def main():
    source = sys.argv[1]
    here = os.path.dirname(os.path.abspath(__file__))
    target = os.path.join(here, "..", "templates", "assets", "fonts")
    os.makedirs(target, exist_ok=True)
    for stem, output in FACES.items():
        font = TTFont(os.path.join(source, stem + ".otf"))
        options = subset.Options()
        options.flavor = "woff"
        options.layout_features = ["kern", "liga", "onum", "lnum", "tnum"]
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=unicodes())
        subsetter.subset(font)
        font.flavor = "woff"
        path = os.path.join(target, output)
        font.save(path)
        print(output, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    main()
