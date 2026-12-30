"""Resample each character's ratings and record how often its archetype holds.

Each draw replaces every character-trait mean with a normal draw around it,
using the standard error (standard deviation over the square root of the
number of ratings). The draw is projected onto the fixed SVD dimensions and
assigned by both methods. Errors on different traits are treated as
independent.

Usage:
    python3 analysis/robustness.py --data data/2000 --out derived/2000/robustness_003.csv

Columns (class codes as in build/archetype_assignment.py; 0 is non-archetype
or no tier):
    index                      character number, from 1
    v1_code                    version 1 (500) class of the measured ratings
    v1_agreement               share of draws giving that class
    v1_adjacent_code           most common other class in the draws
    v1_adjacent_share          its share
    dominant_code              tiered method, archetype (dominant tier)
    secondary_code             tiered method, sub-archetype tier
    dominant_agreement         share of draws giving the same archetype
    both_agreement             share giving the same archetype and sub-archetype
    dominant_adjacent_code     most common other archetype in the draws
    dominant_adjacent_share    its share

Version 003 (Dec 2026): the tiered method now lets a second archetype join a
single one at the plane boundary (component ratio 0.414), so the archetype
columns differ from version 001. Version 002 followed method 600.
"""
import argparse
import csv
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build"))
import archetype_assignment

DRAWS = 1000
SEED = 20261205


def runner_up(codes, headline):
    values, counts = np.unique(codes, return_counts=True)
    best_code = 0
    best_share = 0.0
    for value, count in zip(values, counts):
        if value == headline:
            continue
        share = count / len(codes)
        if share > best_share:
            best_code = int(value)
            best_share = share
    return best_code, best_share


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--draws", type=int, default=DRAWS)
    arguments = parser.parse_args()

    ratings = np.loadtxt(os.path.join(arguments.data, "data_raw_A.txt"))
    counts = np.loadtxt(os.path.join(arguments.data, "data_raw_Acounts.tsv"))
    deviations = np.loadtxt(os.path.join(arguments.data, "data_raw_Astds.txt"))
    saved = np.loadtxt(os.path.join(arguments.data, "data_archetype_space_character_alignment_cosines.txt")).T
    errors = deviations / np.sqrt(counts)

    basis = np.linalg.svd(ratings, full_matrices=True)[0]
    scores = ratings.T @ basis
    cosines = scores / np.linalg.norm(scores, axis=1, keepdims=True)
    flips = np.sign((cosines * saved).sum(axis=0))
    flips[flips == 0] = 1.0
    basis = basis * flips
    scores = scores * flips
    cosines = cosines * flips

    tables = archetype_assignment.triple_axes(scores[:, :6])
    v1_codes = archetype_assignment.assign(cosines, tables)[0]
    levels = archetype_assignment.tier_levels(cosines)
    tier = archetype_assignment.tier_codes(cosines, levels)[0]

    generator = np.random.default_rng(SEED)
    os.makedirs(os.path.dirname(os.path.abspath(arguments.out)), exist_ok=True)
    with open(arguments.out, "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(
            [
                "index",
                "v1_code",
                "v1_agreement",
                "v1_adjacent_code",
                "v1_adjacent_share",
                "dominant_code",
                "secondary_code",
                "dominant_agreement",
                "both_agreement",
                "dominant_adjacent_code",
                "dominant_adjacent_share",
            ]
        )
        for character in range(ratings.shape[1]):
            noise = generator.standard_normal((arguments.draws, ratings.shape[0]))
            draws = ratings[:, character] + errors[:, character] * noise
            projected = draws @ basis
            drawn = projected / np.linalg.norm(projected, axis=1, keepdims=True)
            drawn_v1 = archetype_assignment.assign(drawn, tables)[0]
            drawn_levels = archetype_assignment.tier_levels(drawn)
            drawn_tiers = archetype_assignment.tier_codes(drawn, drawn_levels)[0]
            v1_adjacent = runner_up(drawn_v1, v1_codes[character])
            dominant_adjacent = runner_up(drawn_tiers[0], tier[0][character])
            same_dominant = drawn_tiers[0] == tier[0][character]
            same_both = same_dominant & (drawn_tiers[1] == tier[1][character])
            writer.writerow(
                [
                    character + 1,
                    int(v1_codes[character]),
                    round(float((drawn_v1 == v1_codes[character]).mean()), 4),
                    v1_adjacent[0],
                    round(v1_adjacent[1], 4),
                    int(tier[0][character]),
                    int(tier[1][character]),
                    round(float(same_dominant.mean()), 4),
                    round(float(same_both.mean()), 4),
                    dominant_adjacent[0],
                    round(dominant_adjacent[1], 4),
                ]
            )
    print("wrote", arguments.out)


if __name__ == "__main__":
    main()
