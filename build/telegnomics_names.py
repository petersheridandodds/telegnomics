#!/usr/bin/env python3
"""Find the names in a parsed text: which tokens are part of a name.

A layer on top of the record made by telegnomics_parse.py. The record is not
changed; this says which token positions are names, so that a measure can let
them pass by (the ousiometer, where "Miss Bates" is not the verb "miss" and
Frank Churchill is not "frank").

Names are found one book at a time, because what counts as a name depends on
how a book uses its words: "Price" is a name in Mansfield Park.

Two rules, both case-sensitive:

  1. A title and the capitalised words after it are a name:
     Mr. Darcy, Miss Bennet, Lady Catherine de Bourgh, Sir William Lucas,
     Colonel Fitzwilliam. Particles (de, du, van, von, le, la) may sit inside.
  2. A form is a name in a book when that book uses it capitalised in the
     middle of a sentence more often than it uses it lowercase anywhere.
     Every capitalised use of such a form is then a name, sentence starts
     included. Lowercase uses never are: "frank" stays a word in Emma while
     "Frank" is Frank Churchill.

A sentence starts at the start of a paragraph or after . ! ? : — ( or an
opening quote mark. Words in capitals throughout (CHAPTER) and "I" are never
names.

This finds names, not characters: telling which character a name means
(Miss Bennet is Jane) needs a cast list for the book (telegnomics_cast.py).
"""

import collections

TITLES = {
    "Mr.", "Mrs.", "Ms.", "Miss", "Misses", "Master", "Messrs.", "Dr.", "Rev.",
    "Lady", "Lord", "Sir", "Dame", "Madam", "Madame", "Mme.", "Mademoiselle", "Mlle.",
    "Monsieur", "M.", "Colonel", "Captain", "Capt.", "Admiral", "General", "Major",
    "Lieutenant", "Lt.", "Sergeant", "Bishop", "Father", "Sister", "Brother",
    "Saint", "St.", "King", "Queen", "Prince", "Princess", "Duke", "Duchess",
    "Earl", "Count", "Countess", "Baron", "Baroness",
}
PARTICLES = {"de", "du", "van", "von", "le", "la", "di", "da", "del", "der"}
SENTENCE_OPENERS = {".", "!", "?", ":", "—", "(", "“", "\"", "‘", "'", "...", "…"}
NEVER_NAMES = {"I", "O"}


def is_capitalised(token):
    return token[:1].isupper() and not (len(token) > 1 and token.isupper() and token.isalpha())


def starts_sentence(tokens, index):
    if index == 0:
        return True
    return tokens[index - 1][0] in SENTENCE_OPENERS


def proper_forms(paragraphs):
    """Lowercased forms a book uses capitalised mid-sentence more often than lowercase."""
    capitalised_mid_sentence = collections.Counter()
    lowercase_uses = collections.Counter()
    for tokens in paragraphs:
        for index, (token, kind) in enumerate(tokens):
            if kind != "word":
                continue
            if token[:1].islower():
                lowercase_uses[token] += 1
            elif is_capitalised(token) and token not in NEVER_NAMES and not starts_sentence(tokens, index):
                capitalised_mid_sentence[token.lower()] += 1
    return {form for form, count in capitalised_mid_sentence.items() if count > lowercase_uses[form]}


def find_names(paragraphs):
    """For each paragraph, a list of True or False: is this token part of a name."""
    proper = proper_forms(paragraphs)
    marks = []
    for tokens in paragraphs:
        marked = [False] * len(tokens)
        index = 0
        while index < len(tokens):
            token, kind = tokens[index]
            if kind == "word" and token in TITLES:
                end = index + 1
                while end < len(tokens) and tokens[end][1] == "word" and tokens[end][0] not in NEVER_NAMES and (is_capitalised(tokens[end][0]) or tokens[end][0] in PARTICLES):
                    end += 1
                while end > index + 1 and tokens[end - 1][0] in PARTICLES:
                    end -= 1
                if end > index + 1:
                    for position in range(index, end):
                        marked[position] = True
                    index = end
                    continue
            if kind == "word" and is_capitalised(token) and token not in NEVER_NAMES and token.lower() in proper:
                marked[index] = True
            index += 1
        marks.append(marked)
    return marks


def name_runs(paragraphs, marks):
    """Counts of each run of consecutive name tokens, as written: "Mr. Darcy" 221."""
    runs = collections.Counter()
    for tokens, marked in zip(paragraphs, marks):
        index = 0
        while index < len(tokens):
            if marked[index]:
                end = index
                while end + 1 < len(tokens) and marked[end + 1]:
                    end += 1
                runs[" ".join(token for token, kind in tokens[index:end + 1])] += 1
                index = end + 1
            else:
                index += 1
    return runs
