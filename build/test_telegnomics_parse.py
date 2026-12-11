#!/usr/bin/env python3
"""Hard cases for telegnomics_parse.py. Run: python3 build/test_telegnomics_parse.py"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import telegnomics_parse

CASES = [
    # contractions: clitics split, negatives whole
    ("It's done.", "It 's done ."),
    ("It’s the man’s hat, isn’t it?", "It 's the man 's hat , isn't it ?"),
    ("I'm sure we'll go; she'd've known.", "I 'm sure we 'll go ; she 'd 've known ."),
    ("Don't, can't, won't, shan't.", "Don't , can't , won't , shan't ."),
    ("Let's see; James's coat.", "Let 's see ; James 's coat ."),
    # apostrophes that are not clitics
    ("At four o'clock, ma'am, y'all came.", "At four o'clock , ma'am , y'all came ."),
    ("'Tis true, ’twas so; tell 'em.", "'Tis true , 'twas so ; tell 'em ."),
    ("The Bennets' house.", "The Bennets ' house ."),
    # quote marks are kept as written
    ("“Oh!” said she. ‘Yes,’ he said.", "“ Oh ! ” said she . ‘ Yes , ’ he said ."),
    ("\"Hello,\" 'Fine,' I said.", "\" Hello , \" ' Fine , ' I said ."),
    # dashes and dots
    ("pleasure--but no---never—ever", "pleasure — but no — never — ever"),
    ("I wonder... perhaps.", "I wonder ... perhaps ."),
    # abbreviations, initials, acronyms
    ("Mr. and Mrs. Bennet met Dr. Jones.", "Mr. and Mrs. Bennet met Dr. Jones ."),
    ("M. Madeleine spoke to J. Valjean.", "M. Madeleine spoke to J. Valjean ."),
    ("So said I. Then I left.", "So said I . Then I left ."),
    ("The U.S. and e.g. this.", "The U.S. and e.g. this ."),
    ("Books, &c. and more.", "Books , &c . and more ."),
    # numbers, accents, hyphens, marks
    ("On the 28th of May, 1811, at 221b.", "On the 28th of May , 1811 , at 221b ."),
    ("A tête-à-tête with Thénardier.", "A tête-à-tête with Thénardier ."),
    ("an ill-disposed self- made man", "an ill-disposed self - made man"),
    ("[Illustration] Chapter 1", "[Illustration] Chapter 1"),
    ("as fondly[341] she said", "as fondly she said"),
    ("_very_ well", "very well"),
]

TABLE_CASES = [
    ("it's", [("it", "word"), ("'s", "clitic")]),
    ("'s", [("'s", "clitic")]),
    ("[noise]", [("[noise]", "mark")]),
    ("u.s", [("u.s", "word")]),
    ("w.", [("w.", "word")]),
    ("...", [("...", "punctuation")]),
    ("'cause", [("'cause", "word")]),
    ("don't", [("don't", "word")]),
    ('"', [('"', "punctuation")]),
]


def main():
    failures = 0
    for text, expected in CASES:
        paragraphs = telegnomics_parse.parse_text(text)
        got = " ".join(token for tokens in paragraphs for token, kind in tokens)
        if got != expected:
            failures += 1
            print("FAIL text  ", repr(text))
            print("   expected", repr(expected))
            print("   got     ", repr(got))
    for entry, expected in TABLE_CASES:
        got = telegnomics_parse.tokenise_entry(entry)
        if got != expected:
            failures += 1
            print("FAIL table ", repr(entry), "expected", expected, "got", got)
    paragraphs = telegnomics_parse.parse_text("One two.\n\nThree four.")
    counts, kinds = telegnomics_parse.count_ngrams(paragraphs)
    if counts[1].get(". three"):
        failures += 1
        print("FAIL an n-gram crossed a paragraph break")
    if counts[1].get("two .") != 1:
        failures += 1
        print("FAIL punctuation missing from 2-grams")
    # names: titles take the capitalised words after them; a form a book
    # capitalises mid-sentence more than it writes lowercase is a name
    import telegnomics_names
    book = "Frank came in. We saw Frank and Mrs. Long. He spoke frankly, and was frank. Then Frank left with Lady Catherine de Bourgh."
    paragraphs = telegnomics_parse.parse_text(book)
    marks = telegnomics_names.find_names(paragraphs)
    runs = telegnomics_names.name_runs(paragraphs, marks)
    expected_runs = {"Frank": 3, "Mrs. Long": 1, "Lady Catherine de Bourgh": 1}
    if dict(runs) != expected_runs:
        failures += 1
        print("FAIL names", dict(runs), "expected", expected_runs)
    print("{} of {} cases passed".format(len(CASES) + len(TABLE_CASES) + 3 - failures, len(CASES) + len(TABLE_CASES) + 3))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
