#!/usr/bin/env python3
"""Reduce a book's token series to the small file the Mythome's pages read.

The Mythome shows how a story moves through the Ousiome's space of meaning as
it is read: its ousiometric time series (the paper's Figure 9). The books
themselves stay out of the repository. This script reduces one book to one
small file that is kept:

    config/mythome/stories/<slug>.json

Input: the book's narrative time series, one token per line: the
<name>_series.txt that build/telegnomics_parse.py writes.
Narrative reading time is the line number: every token counts, punctuation and
numbers included, as in the paper.

How tokens are scored (the rule of lexical_lens001.py --case propernoun):

  - A token is scored if it is in the word list as written.
  - A capitalised token is scored lowercased only if it starts a sentence and
    is not a proper noun in this book. A form is a proper noun in a book when
    its capitalised form is used mid-sentence more often than its lowercase
    form is used anywhere ("Jean" in Les Misérables is never denim).
  - Words in capitals throughout (CHAPTER, BOOK) are never scored.
  - The words in config/ousiome_words_removed.json are never scored, as on
    every Ousiome page.

What is kept, all on the site's scale (scores times 100):

  - blocks: for each run of BLOCK tokens (1 to 100, 101 to 200, ...), the
    number of scored words and the sums of their goodness, aggression, power,
    danger, and structure. A window of any multiple of BLOCK tokens is then a
    ratio of sums, so the page can smooth at any width the reader chooses.
    Windows start at tokens 1, 101, 201, ..., as in figtelegnomic_timeseries9017.m.
  - headings: where each volume, book, and chapter begins, and its title.
  - words: for each run of SEGMENT tokens, the scored words used most that
    sit furthest from the book's average in power and danger, with their
    counts, and the scores of every word kept. The page uses them to show
    which words pull a stretch of the story where it goes. Counts of a few
    words per stretch, never the text.

Usage (zsh):

    python3 build/mythome_series.py --slug Les-Miserables \\
        --tokens ~/work/stories/2025-06ousiometric-time-series-books/data/narrativetimeseries/les_miserables_narrativetimeseries.txt \\
        --words data/ousiome/ousiometry_GPADS.txt
"""
import argparse
import collections
import hashlib
import json
import os
import re
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCALE = 100.0
BLOCK = 100
SEGMENT = 2500
WORDS_PER_SEGMENT = 40
COLUMNS = ["goodness", "aggression", "power", "danger", "structure"]
# Tokens after which a capitalised word starts a sentence. The shared parser
# (telegnomics_parse.py) writes quotation marks and dashes as in the text;
# textspacify.pl wrote '' and ---, which are kept so older series still read.
SENTENCE_STARTERS = {".", "!", "?", ":", "“", "”", "\"", "‘", "—", "(", "[", "…", "...", "''", "---", "--"}
QUOTE_MARKS = {"“", "”", "\"", "''"}
MID_SENTENCE_PREVIOUS = {","}
ROMAN_PATTERN = re.compile(r"^[IVXLC]+$")
ORDINAL_WORDS = {
    "FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "TENTH",
    "ELEVENTH", "TWELFTH", "THIRTEENTH", "FOURTEENTH", "FIFTEENTH", "SIXTEENTH",
    "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN",
}
# A heading word after one of these is a mention, as in "[THE END OF VOLUME I]"
# or a chapter titled "... IN VOLUME TWO", not a heading.
NOT_BEFORE_HEADING = {"[", "OF", "IN", "THE", "SEE", "“", "\""}
TITLE_STOP = {"—", "“", "”", "\"", "---", "--", "''", "[", "]", "(", ")"}
SMALL_WORDS = {"a", "an", "and", "as", "at", "but", "by", "for", "in", "into", "of", "on", "or", "the", "to", "with", "from"}


# ---------------------------------------------------------------------------
# Reading

def read_word_list(path):
    """Scores by word, in the order of COLUMNS, from any tab file whose header
    names those columns (ousiometry_GPADS.txt or the books project's lens)."""
    with open(path, encoding="utf-8") as handle:
        header = handle.readline().rstrip("\n").split("\t")
        position_of = {}
        for position, name in enumerate(header):
            position_of.setdefault(name, position)
        missing = [name for name in COLUMNS if name not in position_of]
        if missing:
            raise ValueError("{} has no column for {}".format(path, ", ".join(missing)))
        scores = {}
        for line in handle:
            fields = line.rstrip("\n").split("\t")
            scores[fields[0]] = [float(fields[position_of[name]]) for name in COLUMNS]
    return scores


def read_tokens(path):
    with open(path, encoding="utf-8") as handle:
        tokens = handle.read().split("\n")
    while tokens and tokens[-1] == "":
        tokens.pop()
    return tokens


# ---------------------------------------------------------------------------
# Scoring: the case rule of lexical_lens001.py --case propernoun

def is_capitalised(token):
    return token[:1].isupper() and token[1:] == token[1:].lower()


def is_all_capitals(token):
    letters = [character for character in token if character.isalpha()]
    return len(letters) >= 2 and all(character.isupper() for character in letters)


def proper_nouns(tokens):
    lowercase_uses = collections.Counter(token for token in tokens if token[:1].islower())
    mid_sentence_capitalised = collections.Counter()
    for index in range(1, len(tokens)):
        token = tokens[index]
        previous = tokens[index - 1]
        if not is_capitalised(token):
            continue
        if previous in MID_SENTENCE_PREVIOUS or previous[:1].islower():
            mid_sentence_capitalised[token.lower()] += 1
    return {form for form, count in mid_sentence_capitalised.items() if count > lowercase_uses[form]}


def scored_forms(tokens, scores):
    """For each token, the word of the list it is scored as, or None."""
    proper = proper_nouns(tokens)
    forms = []
    for index, token in enumerate(tokens):
        if token in scores:
            forms.append(token)
            continue
        if is_all_capitals(token) or not is_capitalised(token):
            forms.append(None)
            continue
        lowered = token.lower()
        starts = index == 0 or tokens[index - 1] in SENTENCE_STARTERS or tokens[index - 1].startswith("[")
        if lowered in scores and lowered not in proper and starts:
            forms.append(lowered)
        else:
            forms.append(None)
    return forms, proper


# ---------------------------------------------------------------------------
# Headings

def is_numeral(token):
    return ROMAN_PATTERN.match(token) is not None or token in ORDINAL_WORDS or token.isdigit()


def title_case(words):
    result = []
    for position, word in enumerate(words):
        lowered = word.lower()
        if position > 0 and lowered in SMALL_WORDS:
            result.append(lowered)
            continue
        parts = lowered.split("-")
        result.append("-".join(part[:1].upper() + part[1:] for part in parts))
    text = " ".join(result)
    text = re.sub(r" ([,.;:!?])", r"\1", text)
    text = re.sub(r" ('(?:s|re|ve|ll|d|m))\b", r"\1", text)
    return text


def find_headings(tokens, settings):
    """Every heading: a heading word in capitals, then a numeral, then the
    title in capitals up to the next heading word. A heading word inside
    quotation marks or brackets (as in a list of illustrations) is not one."""
    levels = {item["word"]: item for item in settings["headings"]}
    found = []
    index = 0
    while index < len(tokens) - 1:
        token = tokens[index]
        quoted = index + 2 < len(tokens) and tokens[index + 2] in QUOTE_MARKS
        mentioned = index > 0 and tokens[index - 1] in NOT_BEFORE_HEADING
        if token in levels and is_numeral(tokens[index + 1]) and not quoted and not mentioned:
            title_words = []
            cursor = index + 2
            while cursor < len(tokens) and len(title_words) < 30:
                word = tokens[cursor]
                if word in levels and cursor + 1 < len(tokens) and is_numeral(tokens[cursor + 1]):
                    break
                if word in TITLE_STOP:
                    cursor += 1
                    continue
                letters = [character for character in word if character.isalpha()]
                in_capitals = bool(letters) and all(character.isupper() for character in letters)
                if not (in_capitals or word in {",", ".", ";", "!", "?"} or word.isdigit()):
                    break
                title_words.append(word)
                cursor += 1
            level = levels[token]["level"]
            found.append({"level": level, "time": index + 1, "numeral": tokens[index + 1], "title": title_case(title_words).strip(" .,;")})
            index = cursor
            continue
        index += 1
    names = settings.get("names", {})
    counters = collections.Counter()
    for heading in found:
        level = heading["level"]
        counters[level] += 1
        listed = names.get(level)
        if listed:
            if counters[level] > len(listed):
                raise ValueError("more {} headings found than names given".format(level))
            heading["title"] = listed[counters[level] - 1]
    for level, listed in names.items():
        if counters[level] != len(listed):
            raise ValueError("found {} {} headings, but {} names are given".format(counters[level], level, len(listed)))
    return found


# ---------------------------------------------------------------------------
# Reduction

def reduce_book(tokens, scores, removed, settings):
    usable = {word: values for word, values in scores.items() if word not in removed}
    forms, proper = scored_forms(tokens, usable)
    total = len(tokens)
    block_count = (total + BLOCK - 1) // BLOCK
    counts = np.zeros(block_count, dtype=int)
    sums = np.zeros((block_count, len(COLUMNS)))
    used = collections.Counter()
    for index, form in enumerate(forms):
        if form is None:
            continue
        block = index // BLOCK
        counts[block] += 1
        sums[block] += np.array(usable[form]) * SCALE
        used[form] += 1

    scored_total = int(counts.sum())
    mean = sums.sum(axis=0) / scored_total
    power = COLUMNS.index("power")
    danger = COLUMNS.index("danger")

    lexicon = sorted(used, key=lambda word: (-used[word], word))
    index_of = {word: position for position, word in enumerate(lexicon)}
    segment_count = (total + SEGMENT - 1) // SEGMENT
    segment_counts = [collections.Counter() for _ in range(segment_count)]
    for index, form in enumerate(forms):
        if form is not None:
            segment_counts[index // SEGMENT][form] += 1
    segments = []
    kept = set()
    for counter in segment_counts:
        def pull(word):
            values = np.array(usable[word]) * SCALE
            offset = np.hypot(values[power] - mean[power], values[danger] - mean[danger])
            return counter[word] * offset
        top = sorted(counter, key=lambda word: (-pull(word), word))[:WORDS_PER_SEGMENT]
        kept.update(top)
        segments.append([[index_of[word], counter[word]] for word in sorted(top, key=lambda word: index_of[word])])
    # Renumber to the kept words only.
    kept_lexicon = [word for word in lexicon if word in kept]
    renumber = {index_of[word]: position for position, word in enumerate(kept_lexicon)}
    segments = [[[renumber[old], count] for old, count in segment] for segment in segments]

    return {
        "tokens": total,
        "scored": scored_total,
        "mean": [round(float(value), 3) for value in mean],
        "block": BLOCK,
        "blocks": {
            "count": counts.tolist(),
            "sums": {name: [int(round(value * 100)) for value in sums[:, position]] for position, name in enumerate(COLUMNS)},
            "sum_scale": 100,
        },
        "headings": find_headings(tokens, settings),
        "segment": SEGMENT,
        "words": {
            "list": [[word] + [round(value * SCALE, 1) for value in usable[word]] for word in kept_lexicon],
            "segments": segments,
        },
        "proper_nouns_in_word_list": sorted(form for form in proper if form in usable),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--slug", required=True, help="the story's slug in config/mythome/stories.json")
    parser.add_argument("--tokens", required=True, help="the book's narrative time series, one token per line")
    parser.add_argument("--words", required=True, help="word scores: data/ousiome/ousiometry_GPADS.txt")
    arguments = parser.parse_args()

    with open(os.path.join(ROOT, "config", "mythome", "stories.json"), encoding="utf-8") as handle:
        listed = {story["slug"]: story for story in json.load(handle)["stories"]}
    if arguments.slug not in listed:
        sys.exit("{} is not in config/mythome/stories.json".format(arguments.slug))
    settings = listed[arguments.slug]
    with open(os.path.join(ROOT, "config", "ousiome_words_removed.json"), encoding="utf-8") as handle:
        removed = set(json.load(handle)["removed"])

    scores = read_word_list(arguments.words)
    tokens = read_tokens(arguments.tokens)
    reduced = reduce_book(tokens, scores, removed, settings)
    with open(arguments.words, "rb") as handle:
        word_list_digest = hashlib.sha256(handle.read()).hexdigest()[:16]
    with open(arguments.tokens, "rb") as handle:
        token_digest = hashlib.sha256(handle.read()).hexdigest()[:16]
    record = {
        "note": "Made by build/mythome_series.py; do not edit by hand. Scores times 100; block sums times sum_scale.",
        "slug": arguments.slug,
        "source": {
            "tokens_file": os.path.basename(arguments.tokens),
            "tokens_sha256": token_digest,
            "word_list_file": os.path.basename(arguments.words),
            "word_list_sha256": word_list_digest,
            "word_list_size": len(scores),
            "words_removed": len(removed & set(scores)),
            "case_rule": "propernoun",
        },
    }
    record.update(reduced)
    out_folder = os.path.join(ROOT, "config", "mythome", "stories")
    os.makedirs(out_folder, exist_ok=True)
    out_path = os.path.join(out_folder, arguments.slug + ".json")
    with open(out_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(record, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")
    levels = collections.Counter(heading["level"] for heading in reduced["headings"])
    print("wrote {}: {:,} tokens, {:,} scored, headings {}, {:,} words kept, {:,} bytes".format(
        out_path, reduced["tokens"], reduced["scored"], dict(levels), len(reduced["words"]["list"]), os.path.getsize(out_path)))


if __name__ == "__main__":
    main()
