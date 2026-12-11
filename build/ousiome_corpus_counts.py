#!/usr/bin/env python3
"""Count how often each word of the Ousiome's word list is used in a corpus.

The safety-bias page (build_ousiome.py) needs, for each corpus, how many times
each scored word is used. The corpora themselves are large and stay out of the
repository; this script reduces one corpus to two small files that are kept:

    config/ousiome_corpora/<slug>_counts.tsv    word <tab> count, scored words only
    config/ousiome_corpora/<slug>_totals.json   totals for the whole corpus

How a corpus is read (the same rule for every corpus):

  - Everything is lowercased.
  - In text files, "mr." and "mrs." become "mr" and "mrs" (textspacify.pl
    keeps the full stop on these two; ngrammify-latin-lowercase.pl takes
    it off).
  - A word is a string that starts with a letter a-z and continues with
    letters, hyphens, and apostrophes: ^[a-z][a-z'-]*$. This is the rule of
    ngrammify-latin-lowercase.pl. Punctuation, numbers, and transcript marks
    such as [noise] are not words and are left out of every total.
  - No stop list. Every word counts.
  - The words in config/ousiome_words_removed.json are put to one side: they
    are counted in the corpus totals but never scored, and never printed.

Two kinds of input:

  --kind text     one or more text files already split so that words are
                  separated by white space (the "spacified" files made by
                  textspacify.pl). Counts are added across files.
  --kind counts   one or more files of word <tab> count, with or without a
                  header line. Counts are added across files.

Examples (zsh):

    python3 build/ousiome_corpus_counts.py --slug jane-austen --kind counts \
        --data data/ousiome \
        ~/corpora/2020-08gutenberg-jane-austen/ngrams-latin-lowercase/*_1grams.txt

    python3 build/ousiome_corpus_counts.py --slug talk-radio --kind counts \
        --data data/ousiome \
        ~/corpora/2021-04radiotalk/data/radiotalk_fulldist_lc.txt
"""

import argparse
import collections
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORD_PATTERN = re.compile(r"^[a-z][a-z'\-]*$")
WORD_RULE = "^[a-z][a-z'-]*$"
HONORIFIC_PATTERN = re.compile(r"^(mr|mrs)\.$")


def is_word(token):
    return WORD_PATTERN.match(token) is not None


def count_text(paths):
    """Counts of every white-space-separated string, lowercased."""
    counts = collections.Counter()
    for path in paths:
        with open(path, encoding="utf-8") as handle:
            text = handle.read().lower()
        tokens = [HONORIFIC_PATTERN.sub(r"\1", token) for token in text.split()]
        counts.update(tokens)
    return counts


def count_table(paths):
    """Counts from files of word <tab> count, lowercased and added together."""
    counts = collections.Counter()
    for path in paths:
        with open(path, encoding="utf-8", newline="") as handle:
            first_line = handle.readline()
            handle.seek(0)
            first_fields = first_line.rstrip("\n").split("\t")
            has_header = len(first_fields) < 2 or not re.fullmatch(r"[0-9.]+", first_fields[1])
            if has_header:
                # a file with a header is a quoted table (a quotation mark is written as four)
                reader = csv.reader(handle, delimiter="\t")
                next(reader)
                rows = ((row[0], row[1]) for row in reader if len(row) >= 2)
            else:
                rows = ((fields[0], fields[1]) for fields in (line.rstrip("\n").split("\t") for line in handle) if len(fields) >= 2)
            for token, count in rows:
                counts[token.lower()] += int(float(count))
    return counts


def read_lexicon(data_folder):
    path = os.path.join(data_folder, "ousiometry_GPADS.txt")
    with open(path, encoding="utf-8") as handle:
        lines = handle.read().split("\n")
    return [line.split("\t")[0] for line in lines[1:] if line]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--slug", required=True, help="the corpus's name in addresses and file names, such as jane-austen")
    parser.add_argument("--kind", required=True, choices=["text", "counts"])
    parser.add_argument("--data", required=True, help="folder with ousiometry_GPADS.txt")
    parser.add_argument("--out", default=os.path.join(ROOT, "config", "ousiome_corpora"))
    parser.add_argument("inputs", nargs="+")
    arguments = parser.parse_args()

    if not re.fullmatch(r"[a-z0-9-]+", arguments.slug):
        sys.exit("the slug may hold only lowercase letters, digits, and hyphens")
    with open(os.path.join(ROOT, "config", "ousiome_words_removed.json"), encoding="utf-8") as handle:
        removed = set(json.load(handle)["removed"])
    lexicon = [word for word in read_lexicon(arguments.data) if word not in removed]
    lexicon_set = set(lexicon)

    if arguments.kind == "text":
        raw = count_text(arguments.inputs)
    else:
        raw = count_table(arguments.inputs)

    words = {token: count for token, count in raw.items() if is_word(token)}
    scored = {token: count for token, count in words.items() if token in lexicon_set}
    set_aside = {token: count for token, count in words.items() if token in removed}
    totals = {
        "slug": arguments.slug,
        "word_rule": WORD_RULE,
        "input_files": len(arguments.inputs),
        "strings": int(sum(raw.values())),
        "word_tokens": int(sum(words.values())),
        "word_types": len(words),
        "scored_tokens": int(sum(scored.values())),
        "scored_types": len(scored),
        "set_aside_tokens": int(sum(set_aside.values())),
        "set_aside_types": len(set_aside),
        "lexicon_words": len(lexicon),
    }

    os.makedirs(arguments.out, exist_ok=True)
    counts_path = os.path.join(arguments.out, arguments.slug + "_counts.tsv")
    with open(counts_path, "w", encoding="utf-8", newline="\n") as handle:
        for token in sorted(scored, key=lambda token: (-scored[token], token)):
            handle.write("{}\t{}\n".format(token, scored[token]))
    totals_path = os.path.join(arguments.out, arguments.slug + "_totals.json")
    with open(totals_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(totals, handle, indent=2)
        handle.write("\n")

    print("{}: {:,} words, {:,} of them scored ({:.1f}%), {:,} different scored words".format(
        arguments.slug,
        totals["word_tokens"],
        totals["scored_tokens"],
        100.0 * totals["scored_tokens"] / max(1, totals["word_tokens"]),
        totals["scored_types"],
    ))
    # the count only: the words themselves are in config/ousiome_words_removed.json
    print("put to one side: {:,} uses of {} word(s) listed in config/ousiome_words_removed.json".format(totals["set_aside_tokens"], totals["set_aside_types"]))
    print("wrote", counts_path)
    print("wrote", totals_path)


if __name__ == "__main__":
    main()
