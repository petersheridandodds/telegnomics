#!/usr/bin/env python3
"""Count how often each word of the Ousiome's word list is used in a corpus.

The safety-bias page (build_ousiome.py) needs, for each corpus, how many times
each scored word is used. The corpora themselves are large and stay out of the
repository; this script reduces one corpus to two small files that are kept:

    config/ousiome_corpora/<slug>_counts.tsv    word <tab> count, scored words only
    config/ousiome_corpora/<slug>_totals.json   totals for the whole corpus

Every corpus is read by build/telegnomics_parse.py, the parser shared by the
whole site, so the same rules hold for all of them (see the top of that file):

  - Everything is lowercased for counting.
  - Only tokens of the kind "word" are words: punctuation, numbers, marks
    such as [noise], and clitics ('s, 'll, ...) pass by. A clitic is split
    off its word, so "man's" is a use of "man".
  - No stop list. Every word counts.
  - The words in config/ousiome_words_removed.json are put to one side: they
    are counted in the corpus totals but never scored, and never printed.

Two kinds of input:

  --kind text     one or more plain texts (a book, the novels of an author).
                  They are parsed here. Counts are added across files.
  --kind counts   one or more files of entry <tab> count made by someone
                  else's tokeniser, with or without a header line. Each entry
                  is re-read by the parser's rules. Counts are added across
                  files.

Examples (zsh):

    python3 build/ousiome_corpus_counts.py --slug jane-austen --kind text \
        --data data/ousiome \
        ~/corpora/2020-08gutenberg-jane-austen/data/*.txt

    python3 build/ousiome_corpus_counts.py --slug talk-radio --kind counts \
        --data data/ousiome \
        ~/corpora/2021-04radiotalk/data/radiotalk_fulldist_lc.txt
"""

import argparse
import collections
import json
import os
import re
import sys

import telegnomics_parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORD_RULE = "tokens of kind word, build/telegnomics_parse.py"


def count_text(paths):
    """Lowercase 1-gram counts and kinds of plain texts."""
    counts = collections.Counter()
    kinds = {}
    for path in paths:
        with open(path, encoding="utf-8") as handle:
            paragraphs = telegnomics_parse.parse_text(handle.read())
        one_grams, file_kinds = telegnomics_parse.count_ngrams(paragraphs, longest=1)
        counts.update(one_grams[0])
        kinds.update(file_kinds)
    return counts, kinds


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
        raw, kinds = count_text(arguments.inputs)
    else:
        raw, kinds = telegnomics_parse.count_table(arguments.inputs)

    words = {token: count for token, count in raw.items() if kinds.get(token) == "word"}
    scored = {token: count for token, count in words.items() if token in lexicon_set}
    set_aside = {token: count for token, count in words.items() if token in removed}
    totals = {
        "slug": arguments.slug,
        "word_rule": WORD_RULE,
        "input_files": len(arguments.inputs),
        "tokens": int(sum(raw.values())),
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
