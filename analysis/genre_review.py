"""Compare each story's broad genres from Wikidata, its Wikipedia infobox, and
IMDb, and write a review table: what each source says, which genres only one
source gives, and the final genres the site shows.

Usage:
    python3 analysis/genre_review.py --out analysis/genre_review_001.csv
"""

import argparse
import csv
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build"))
import build_site


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    arguments = parser.parse_args()
    links = build_site.load_story_links()
    rows = []
    agree = 0
    one_source = 0
    both_sources = 0
    for story, record in sorted(links["wikidata"].items(), key=lambda item: item[0].lower()):
        from_wikidata = set(build_site.broad_genres(record.get("genres", [])))
        from_infobox = set(build_site.broad_genres(record.get("infobox_genres", [])))
        from_imdb = build_site.imdb_broad_genres(story, links)
        imdb_raw = links["imdb"].get(story, {}).get("genres", [])
        sources = [group for group in (from_wikidata, from_infobox, from_imdb) if group]
        single = set()
        for group in sources:
            others = set().union(*[other for other in sources if other is not group])
            single |= group - others
        media, final = build_site.story_facets(record, story, links)
        shown = build_site.CORRECTIONS["stories"].get(story, story)
        if record.get("infobox_genres"):
            both_sources += 1
            if from_wikidata == from_infobox:
                agree += 1
        else:
            one_source += 1
        rows.append([
            shown,
            "; ".join(media),
            "; ".join(sorted(final)),
            "; ".join(sorted(from_wikidata & from_infobox)),
            "; ".join(sorted(from_wikidata - from_infobox)) if record.get("infobox_genres") else "",
            "; ".join(sorted(from_infobox - from_wikidata)),
            "; ".join(record.get("genres", [])),
            "; ".join(record.get("infobox_genres", [])),
            "yes" if record.get("infobox_genres") else "no",
            "; ".join(sorted(from_imdb)),
            "; ".join(imdb_raw),
            "; ".join(sorted(single)) if len(sources) > 1 else "",
        ])
    with open(arguments.out, "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["story", "media", "genres_shown", "agreed_by_both", "only_wikidata", "only_infobox", "wikidata_genres_raw", "infobox_genres_raw", "has_infobox_genres", "imdb_broad", "imdb_genres_raw", "only_one_source"])
        writer.writerows(rows)
    print("stories", len(rows), "| with both sources", both_sources, "| same broad genres in both", agree, "| Wikidata only", one_source, file=sys.stderr)
    print("stories with no genre shown:", [row[0] for row in rows if not row[2]], file=sys.stderr)


if __name__ == "__main__":
    main()
