"""Copy the D&D alignment paper's judge results into the site's config.

The paper's collector (analysis/differential-matching-gygax/direct_route_collect.py
in the paper's folder) writes two tables. This script turns the rows the site
shows into config/mappings/dungeons_and_dragons_results.json, which is small and
committed, so the site builds without the paper's folder.

Usage:
    python3 build/import_dnd_results.py \
        --pairs ~/work/stories/2026-09gygax-dimensions-to-traits/analysis/differential-matching-gygax/direct_route_pairs.csv \
        --poles ~/work/stories/2026-09gygax-dimensions-to-traits/analysis/differential-matching-gygax/direct_route_poles.csv

Each vector is (hero, demon, adventurer): its components along archetype
dimensions 1 to 3, positive toward Hero, Demon, and Adventurer. A differential
points from its Chaos or Evil end to its Law or Good end.
"""
import argparse
import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "config", "mappings", "dungeons_and_dragons_results.json")
JUDGES = ["chatgpt", "claude", "gemini"]
SOURCES = ["gygax1976text", "phb3e2000"]


def vector(row, prefix):
    return [float(row[prefix + "hero"]), float(row[prefix + "demon"]), float(row[prefix + "adventurer"])]


def differential(row):
    terms = row["item"].split(" / ")
    record = {
        "axis": row["axis"],
        "law_good": terms[0],
        "chaos_evil": terms[1],
        "mean": vector(row, "mean_"),
        "judges": {judge: vector(row, judge + "_") for judge in JUDGES},
        "plane_angle": float(row["plane_angle_deg"]),
        "hero_share": float(row["hero_share"]),
        "min_pairwise_cos": float(row["min_pairwise_cos"]),
        "judge_angles": {judge: float(row[judge + "_angle"]) for judge in JUDGES},
        "without_judge_angles": {judge: float(row["without_" + judge + "_angle"]) for judge in JUDGES},
    }
    if row.get("status"):
        record["status"] = row["status"]
    return record


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pairs", required=True, help="direct_route_pairs.csv from the paper's collector")
    parser.add_argument("--poles", required=True, help="direct_route_poles.csv from the paper's collector")
    arguments = parser.parse_args()

    with open(arguments.pairs, encoding="utf-8") as handle:
        pairs = list(csv.DictReader(handle))
    with open(arguments.poles, encoding="utf-8") as handle:
        poles = list(csv.DictReader(handle))

    results = {"sources": {}, "gygax_pairs": []}
    for source in SOURCES:
        results["sources"][source] = {
            "differentials": [differential(row) for row in pairs if row["source"] == source],
            "poles": [
                {
                    "name": row["item"],
                    "axis": row["axis"],
                    "mean": vector(row, "mean_"),
                    "judges": {judge: vector(row, judge + "_") for judge in JUDGES},
                }
                for row in poles
                if row["source"] == source
            ],
        }
        if len(results["sources"][source]["differentials"]) != 2 or len(results["sources"][source]["poles"]) != 4:
            raise SystemExit("expected 2 differentials and 4 poles for {} in the tables".format(source))
    results["gygax_pairs"] = [differential(row) for row in pairs if row["source"] == "gygax1976"]
    if len(results["gygax_pairs"]) != 13:
        raise SystemExit("expected Gygax's 13 antonym pairs, found {}".format(len(results["gygax_pairs"])))

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(results, handle, indent=1)
        handle.write("\n")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
