#!/usr/bin/env python3
"""Parse texts into the exact sequence of their symbols, and count n-grams.

One parser for every part of the telegnomics site: the Ousiome's corpora and
the Mythome's books. It replaces textspacify.pl and ngrammify-latin-lowercase.pl.

The record of a text is its exact sequence of symbols, with spaces added to
separate them. Nothing is thrown away: words, punctuation, numbers, and marks
all stay, in order, with their case. The n-gram counts are made over the whole
record, punctuation included. A measure that wants only words, such as the
ousiometer, lets everything else pass by.

Tokens, and the kind each one is given:

  word         letters, with hyphens and apostrophes inside: ill-disposed,
               o'clock, ma'am, tête-à-tête, don't, can't, won't.
               Letters with accents are letters.
               Also: a few elisions that start with an apostrophe ('tis,
               'twas, 'em, 'cause), abbreviations that keep their full stop
               (Mr., Mrs., Dr., St., M. for Monsieur), acronyms (U.S., e.g.),
               and &c.
  clitic       's, 're, 've, 'll, 'd, 'm, split off the word before them:
               it's -> it 's, man's -> man 's, I'm -> I 'm, we'll -> we 'll.
               A clitic is not counted as a word, so "man's" adds one use of
               "man". Negatives stay whole (don't, can't, won't): splitting
               them would turn "don't" into a use of "do".
  number       digits, with any letters after them: 1811, 3rd, 221b, 6d.
  punctuation  every other symbol, one by one: . , ; : ! ? " “ ” ‘ ’ ' ( ) [ ].
               A run of two or more hyphens, or a dash, is one em dash: —.
               A run of full stops is kept as written: "...".
  mark         a bracketed tag such as [noise], [laughter], or [Illustration].

What is changed before tokenising, and nothing else:

  - The Project Gutenberg header and licence, if present, are removed.
  - Numbered markers such as [5] are removed (footnote and illustration
    anchors in some Gutenberg editions).
  - Underscores used for emphasis are removed.
  - A curly apostrophe inside a word is written as a straight one, so
    it’s and it's are the same word. Quote marks outside words are kept as
    written.

The record keeps paragraphs: one paragraph per line. N-grams do not run from
one paragraph into the next. Texts come in two layouts, told apart by their
lines: hard-wrapped (lines of about 70 characters, paragraphs between blank
lines, as Gutenberg sends them) or unwrapped (each line a paragraph). A text
is unwrapped when more than a fifth of its lines are over 100 characters. The series (one token per line) is the same
record, read straight through, as the Mythome's pages read it.

Counts are lowercase. Sorted by count, then alphabetically.

Usage (zsh):

    python3 build/telegnomics_parse.py --out ~/corpora/parsed/jane-austen \\
        --corpus jane-austen ~/corpora/2020-08gutenberg-jane-austen/data/*.txt

For each input file, writes into --out:

    <name>_record.txt    one paragraph per line, tokens separated by spaces
    <name>_series.txt    one token per line
    <name>_1grams.tsv    n-gram <tab> count, lowercase
    <name>_2grams.tsv
    <name>_3grams.tsv
    <name>_totals.json   tokens of each kind, paragraphs, word types

With --corpus, also the same counts and totals for all files together.
"""

import argparse
import collections
import csv
import json
import os
import re
import sys
import unicodedata

LETTER = r"[^\W\d_]"
APOSTROPHES = "'’‘"
CLITICS = ("'s", "'re", "'ve", "'ll", "'d", "'m")
ELISIONS = ("tis", "twas", "twere", "twould", "twill", "em", "cause", "til", "till", "bout", "neath", "gainst", "twixt")
ABBREVIATIONS = {
    "mr", "mrs", "ms", "messrs", "mme", "mlle", "mm", "dr", "st", "rev",
    "col", "capt", "gen", "lt", "sgt", "prof", "jr", "sr", "esq", "vs",
    "etc", "viz", "cf",
}
# a single capital followed by a full stop and then another capital is an
# initial or an abbreviation (M. Madeleine, J. K. Rowling), but never "I"
INITIAL_EXCLUDED = {"I"}

TOKEN_PATTERN = re.compile(
    r"(?P<mark>\[{letter}[^\]\n]{{0,40}}\])"
    r"|(?P<acronym>{letter}(?:\.{letter})+\.?)"
    r"|(?P<number>\d+(?:[.,:]\d+)*{letter}*)"
    r"|(?P<word>(?:[{apostrophes}](?=(?i:{elisions})(?!{letter})))?{letter}+(?:[{apostrophes}\-]{letter}+)*)"
    r"|(?P<andc>&c(?!{letter}))"
    r"|(?P<dash>-{{2,}}|[—―])"
    r"|(?P<dots>\.{{2,}}|…)"
    r"|(?P<symbol>\S)".format(
        letter=LETTER,
        apostrophes=APOSTROPHES,
        elisions="|".join(ELISIONS),
    )
)
CLITIC_PATTERN = re.compile(r"^(.*{letter})('(?:s|re|ve|ll|d|m))$".format(letter=LETTER), re.IGNORECASE)
NUMBERED_MARKER_PATTERN = re.compile(r"\[\d+\]")
PARAGRAPH_BREAK_PATTERN = re.compile(r"\n[ \t\r\f\v]*\n")
GUTENBERG_START_PATTERN = re.compile(r"^\*\*\* ?START OF (?:THE|THIS) PROJECT GUTENBERG.*$", re.MULTILINE | re.IGNORECASE)
GUTENBERG_END_PATTERN = re.compile(r"^\*\*\* ?END OF (?:THE|THIS) PROJECT GUTENBERG.*$", re.MULTILINE | re.IGNORECASE)
TRANSCRIPT_MARK_PATTERN = re.compile(r"^\[{letter}[^\]]*\]$".format(letter=LETTER))

KINDS = ("word", "clitic", "number", "punctuation", "mark")


# ---------------------------------------------------------------------------
# Cleaning

def clean(text):
    """The few changes made before tokenising (see the top of this file)."""
    text = unicodedata.normalize("NFC", text)
    text = text.replace("﻿", "")
    text = text.replace("\r\n", "\n")
    text = text.replace("\r", "\n")
    text = text.replace(" ", " ")
    start = GUTENBERG_START_PATTERN.search(text)
    if start:
        text = text[start.end():]
    end = GUTENBERG_END_PATTERN.search(text)
    if end:
        text = text[:end.start()]
    text = NUMBERED_MARKER_PATTERN.sub("", text)
    text = text.replace("_", "")
    return text


# ---------------------------------------------------------------------------
# Tokenising

def split_clitics(word):
    """it's -> it, 's ; she'd've -> she, 'd, 've. Negatives stay whole."""
    pieces = []
    remaining = word
    while True:
        match = CLITIC_PATTERN.match(remaining)
        if match is None:
            break
        pieces.insert(0, (match.group(2), "clitic"))
        remaining = match.group(1)
    pieces.insert(0, (remaining, "word"))
    return pieces


def tokenise_paragraph(paragraph):
    """A list of (token, kind) for one paragraph, in order, case kept."""
    tokens = []
    position = 0
    length = len(paragraph)
    while True:
        match = TOKEN_PATTERN.search(paragraph, position)
        if match is None:
            break
        kind = match.lastgroup
        token = match.group(0)
        position = match.end()
        if kind == "word":
            for character in "’‘":
                token = token.replace(character, "'")
            follows = paragraph[position:position + 3]
            if follows[:1] == "." and token.lower() in ABBREVIATIONS:
                token += "."
                position += 1
            elif follows[:1] == "." and len(token) == 1 and token.isupper() and token not in INITIAL_EXCLUDED and re.match(r"\.\s+[A-ZÀ-Þ]", follows):
                token += "."
                position += 1
            tokens.extend(split_clitics(token))
        elif kind == "acronym" or kind == "andc":
            tokens.append((token, "word"))
        elif kind == "number":
            tokens.append((token, "number"))
        elif kind == "mark":
            tokens.append((token, "mark"))
        elif kind == "dash":
            tokens.append(("—", "punctuation"))
        else:
            tokens.append((token, "punctuation"))
        if position >= length:
            break
    return tokens


UNWRAPPED_LINE_LENGTH = 100
UNWRAPPED_SHARE = 0.2


def paragraph_blocks(text):
    """Paragraphs of a cleaned text, by its layout (see the top of this file)."""
    lines = [line for line in text.split("\n") if line.strip()]
    long_lines = sum(1 for line in lines if len(line) > UNWRAPPED_LINE_LENGTH)
    if lines and long_lines > UNWRAPPED_SHARE * len(lines):
        return lines
    return PARAGRAPH_BREAK_PATTERN.split(text)


def parse_text(text):
    """The record of a text: a list of paragraphs, each a list of (token, kind)."""
    paragraphs = []
    for block in paragraph_blocks(clean(text)):
        tokens = tokenise_paragraph(" ".join(block.split()))
        if tokens:
            paragraphs.append(tokens)
    return paragraphs


def tokenise_entry(entry):
    """Tokens of one entry of someone else's count table, by the same rules.

    A table made by another tokeniser holds strings like "it's", "'s",
    "[noise]", "u.s", and "w.". Each is read as this parser would read it in
    running text, with two allowances for its having no context: a bracketed
    tag is one mark, and a lone clitic is a clitic."""
    lowered = entry.strip()
    if not lowered:
        return []
    if TRANSCRIPT_MARK_PATTERN.match(lowered):
        return [(lowered, "mark")]
    if lowered.lower() in CLITICS:
        return [(lowered, "clitic")]
    if re.fullmatch(r"{letter}\.".format(letter=LETTER), lowered):
        return [(lowered, "word")]
    return tokenise_paragraph(lowered)


# ---------------------------------------------------------------------------
# Counting

def count_ngrams(paragraphs, longest=3):
    """Lowercase n-gram counts over the whole record, punctuation included.
    N-grams stay inside a paragraph."""
    counts = [collections.Counter() for _ in range(longest)]
    kinds = {}
    for tokens in paragraphs:
        lowered = [token.lower() for token, kind in tokens]
        for (token, kind), lower in zip(tokens, lowered):
            kinds[lower] = kind
        for size in range(1, longest + 1):
            for start in range(len(lowered) - size + 1):
                counts[size - 1][" ".join(lowered[start:start + size])] += 1
    return counts, kinds


def totals_of(one_grams, kinds, paragraph_count=None):
    totals = {"tokens": int(sum(one_grams.values()))}
    for kind in KINDS:
        totals[kind + "_tokens"] = int(sum(count for token, count in one_grams.items() if kinds.get(token) == kind))
    totals["word_types"] = sum(1 for token in one_grams if kinds.get(token) == "word")
    if paragraph_count is not None:
        totals["paragraphs"] = paragraph_count
    return totals


def count_table(paths):
    """1-gram counts and kinds from files of entry <tab> count (other people's
    tokenisers), re-read by this parser's rules and lowercased. A first line
    whose second field is not a number is a header."""
    counts = collections.Counter()
    kinds = {}
    for path in paths:
        with open(path, encoding="utf-8", newline="") as handle:
            first_line = handle.readline()
            handle.seek(0)
            first_fields = first_line.rstrip("\n").split("\t")
            has_header = len(first_fields) < 2 or not re.fullmatch(r"[0-9.]+", first_fields[1])
            if has_header:
                reader = csv.reader(handle, delimiter="\t")
                next(reader)
                rows = ((row[0], row[1]) for row in reader if len(row) >= 2)
            else:
                rows = ((fields[0], fields[1]) for fields in (line.rstrip("\n").split("\t") for line in handle) if len(fields) >= 2)
            for entry, count in rows:
                number = int(float(count))
                for token, kind in tokenise_entry(entry):
                    lower = token.lower()
                    counts[lower] += number
                    kinds[lower] = kind
    return counts, kinds


# ---------------------------------------------------------------------------
# Writing

def write_counts(path, counts):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        for ngram in sorted(counts, key=lambda ngram: (-counts[ngram], ngram)):
            handle.write("{}\t{}\n".format(ngram, counts[ngram]))


def write_outputs(out, name, paragraphs, counts, kinds):
    os.makedirs(out, exist_ok=True)
    if paragraphs is not None:
        with open(os.path.join(out, name + "_record.txt"), "w", encoding="utf-8", newline="\n") as handle:
            for tokens in paragraphs:
                handle.write(" ".join(token for token, kind in tokens) + "\n")
        with open(os.path.join(out, name + "_series.txt"), "w", encoding="utf-8", newline="\n") as handle:
            for tokens in paragraphs:
                for token, kind in tokens:
                    handle.write(token + "\n")
    for size, table in enumerate(counts, start=1):
        write_counts(os.path.join(out, "{}_{}grams.tsv".format(name, size)), table)
    totals = totals_of(counts[0], kinds, None if paragraphs is None else len(paragraphs))
    with open(os.path.join(out, name + "_totals.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(totals, handle, indent=2)
        handle.write("\n")
    return totals


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", required=True)
    parser.add_argument("--corpus", help="also write counts for all files together, under this name")
    parser.add_argument("--longest", type=int, default=3, help="longest n-gram counted (default 3)")
    parser.add_argument("inputs", nargs="+")
    arguments = parser.parse_args()

    combined = [collections.Counter() for _ in range(arguments.longest)]
    combined_kinds = {}
    paragraph_total = 0
    for path in arguments.inputs:
        name = os.path.splitext(os.path.basename(path))[0]
        with open(path, encoding="utf-8") as handle:
            paragraphs = parse_text(handle.read())
        counts, kinds = count_ngrams(paragraphs, arguments.longest)
        totals = write_outputs(arguments.out, name, paragraphs, counts, kinds)
        print("{}: {:,} tokens, {:,} words, {:,} paragraphs".format(name, totals["tokens"], totals["word_tokens"], totals["paragraphs"]))
        for size in range(arguments.longest):
            combined[size].update(counts[size])
        combined_kinds.update(kinds)
        paragraph_total += len(paragraphs)
    if arguments.corpus:
        if not re.fullmatch(r"[a-z0-9_-]+", arguments.corpus):
            sys.exit("--corpus may hold only lowercase letters, digits, hyphens, and underscores")
        totals = write_outputs(arguments.out, arguments.corpus, None, combined, combined_kinds)
        totals["paragraphs"] = paragraph_total
        with open(os.path.join(arguments.out, arguments.corpus + "_totals.json"), "w", encoding="utf-8", newline="\n") as handle:
            json.dump(totals, handle, indent=2)
            handle.write("\n")
        print("{} (all files): {:,} tokens, {:,} words".format(arguments.corpus, totals["tokens"], totals["word_tokens"]))


if __name__ == "__main__":
    main()
