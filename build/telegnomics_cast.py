#!/usr/bin/env python3
"""Say which character each name in a book means, from the book's cast list.

A layer on top of the record made by telegnomics_parse.py. A cast list
(config/casts/<story>.json) gives each character's names as the book writes
them. Names are matched case-sensitively, the longest first, so "Lady
Catherine" is Lady Catherine de Bourgh while "Catherine" alone is Kitty.

The replaced view writes each matched name as CHAR_<id>, one token, so a
measure can let characters pass by or follow them through the book:

    CHAR_Elizabeth-Bennet was walking with CHAR_Jane-Bennet .
"""

import json

import telegnomics_parse


def read_cast(path):
    """Characters' names as token sequences, longest first."""
    with open(path, encoding="utf-8") as handle:
        cast = json.load(handle)
    forms = []
    for character in cast["characters"]:
        for name in character["names"]:
            paragraphs = telegnomics_parse.parse_text(name)
            tokens = tuple(token for token, kind in paragraphs[0])
            forms.append((tokens, character["id"]))
    forms.sort(key=lambda form: -len(form[0]))
    return cast, forms


def assign_characters(paragraphs, forms):
    """For each paragraph, a list as long as its tokens: the character's id
    where a name starts, "" for the rest of that name, None elsewhere."""
    longest = max(len(tokens) for tokens, character in forms)
    by_length = {}
    for tokens, character in forms:
        by_length.setdefault(len(tokens), {})[tokens] = character
    assignments = []
    for paragraph in paragraphs:
        words = [token for token, kind in paragraph]
        assigned = [None] * len(words)
        index = 0
        while index < len(words):
            matched = 0
            for length in range(min(longest, len(words) - index), 0, -1):
                character = by_length.get(length, {}).get(tuple(words[index:index + length]))
                if character is not None:
                    assigned[index] = character
                    for position in range(index + 1, index + length):
                        assigned[position] = ""
                    matched = length
                    break
            index += matched if matched else 1
        assignments.append(assigned)
    return assignments


def replaced_view(paragraph, assigned):
    """A paragraph's tokens with each matched name written as CHAR_<id>."""
    tokens = []
    for (token, kind), character in zip(paragraph, assigned):
        if character is None:
            tokens.append(token)
        elif character:
            tokens.append("CHAR_" + character)
    return tokens
