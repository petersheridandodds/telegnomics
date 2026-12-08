"""Find exact outside links and genres for every story, from Wikipedia and Wikidata.

For each story, the English Wikipedia article is found first: the title in
config/story_links.json's wikipedia list if it has one, otherwise the story's
(corrected) title, then a few common disambiguated forms. Redirects are
followed; disambiguation pages are skipped. The article's Wikidata item then
gives:

    P345   IMDb ID                     -> https://www.imdb.com/title/<id>/
    P6839  TV Tropes identifier        -> https://tvtropes.org/pmwiki/pmwiki.php/<id>
    P6262  Fandom article ID           -> https://<wiki>.fandom.com/wiki/<page>
    P4073  Fandom wiki ID              -> https://<wiki>.fandom.com/
    P136   genre (labels)
    P31    instance of (labels), used to check the match is a creative work

Matches whose item is not a recognisable creative work are flagged for
review. The result is written to config/story_links_wikidata.json, which the
site build reads; the build itself never needs the network.

Usage:
    python3 build/fetch_story_links.py --data data/2000
"""

import argparse
import csv
import json
import os
import sys
import time
import urllib.parse
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "..", "config")
CLIENT = "TelegnomicsBuild/1.0 (archetypome site build script)"

WORK_WORDS = (
    "film", "television", "series", "novel", "play", "literary work", "comic",
    "anime", "manga", "musical", "poem", "epic", "franchise", "book", "strip",
    "webcomic", "miniseries", "sitcom", "web series", "animated", "trilogy",
    "media", "work", "legend", "opera", "saga", "cycle", "fictional universe",
)


def get_json(url, data=None, attempts=10):
    """Fetch JSON politely: on a 429 or 503, wait as long as the server asks, then try again."""
    for attempt in range(attempts):
        request = urllib.request.Request(url, data=data, headers={"User-Agent": CLIENT, "Accept": "application/json, application/sparql-results+json"})
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            if attempt + 1 == attempts or error.code not in (429, 500, 502, 503, 504):
                raise
            wait = int(error.headers.get("Retry-After", "0") or 0) or 10 * (attempt + 1)
            print("  server asked to wait {} s ({})".format(wait, error.code), file=sys.stderr)
            time.sleep(wait + 1)
        except urllib.error.URLError as error:
            if attempt + 1 == attempts:
                raise
            print("  retrying after:", error, file=sys.stderr)
            time.sleep(10 * (attempt + 1))


def story_titles(data_folder):
    with open(os.path.join(data_folder, "data_characters.tsv"), encoding="utf-8") as handle:
        rows = list(csv.reader(handle, delimiter="\t"))[1:]
    titles = []
    for row in rows:
        story = row[3][len(row[1]) + 1:]
        if story not in titles:
            titles.append(story)
    return titles


def wikipedia_pages(titles):
    """Look up titles in batches; returns {asked title: page info or None}."""
    found = {}
    for start in range(0, len(titles), 50):
        batch = titles[start:start + 50]
        query = urllib.parse.urlencode({
            "action": "query",
            "format": "json",
            "redirects": 1,
            "prop": "pageprops",
            "ppprop": "wikibase_item|disambiguation",
            "titles": "|".join(batch),
        })
        result = get_json("https://en.wikipedia.org/w/api.php?" + query)
        body = result.get("query", {})
        renamed = {}
        for step in body.get("normalized", []) + body.get("redirects", []):
            renamed[step["from"]] = step["to"]
        pages = {page["title"]: page for page in body.get("pages", {}).values()}
        for title in batch:
            final = title
            seen = 0
            while final in renamed and seen < 5:
                final = renamed[final]
                seen += 1
            page = pages.get(final)
            if page is None or "missing" in page or "invalid" in page:
                found[title] = None
            else:
                properties = page.get("pageprops", {})
                found[title] = {
                    "title": page["title"],
                    "item": properties.get("wikibase_item"),
                    "disambiguation": "disambiguation" in properties,
                }
        time.sleep(4)
    return found


def candidates(source, shown, links):
    first = links["wikipedia"].get(source) or links["search"].get(source) or shown
    forms = [first, shown, shown + " (TV series)", shown + " (American TV series)", shown + " (film)", shown + " (novel)", shown + " (franchise)", shown + " (play)"]
    unique = []
    for form in forms:
        if form not in unique:
            unique.append(form)
    return unique


def wikidata_details(items):
    """Identifiers, genres, and types for a list of Q-ids, via one SPARQL query per batch."""
    details = {}
    for start in range(0, len(items), 120):
        batch = items[start:start + 120]
        values = " ".join("wd:" + item for item in batch)
        query = """
SELECT ?item
  (GROUP_CONCAT(DISTINCT ?imdb; separator="|") AS ?imdbs)
  (GROUP_CONCAT(DISTINCT ?tropes; separator="|") AS ?tropess)
  (GROUP_CONCAT(DISTINCT ?fandomArticle; separator="|") AS ?fandomArticles)
  (GROUP_CONCAT(DISTINCT ?fandomWiki; separator="|") AS ?fandomWikis)
  (GROUP_CONCAT(DISTINCT ?genreLabel; separator="|") AS ?genres)
  (GROUP_CONCAT(DISTINCT ?typeLabel; separator="|") AS ?types)
  (SAMPLE(?itemLabel) AS ?label)
WHERE {
  VALUES ?item { %s }
  OPTIONAL { ?item wdt:P345 ?imdb . }
  OPTIONAL { ?item wdt:P6839 ?tropes . }
  OPTIONAL { ?item wdt:P6262 ?fandomArticle . }
  OPTIONAL { ?item wdt:P4073 ?fandomWiki . }
  OPTIONAL { ?item wdt:P136 ?genre . ?genre rdfs:label ?genreLabel . FILTER(LANG(?genreLabel) = "en") }
  OPTIONAL { ?item wdt:P31 ?type . ?type rdfs:label ?typeLabel . FILTER(LANG(?typeLabel) = "en") }
  OPTIONAL { ?item rdfs:label ?itemLabel . FILTER(LANG(?itemLabel) = "en") }
}
GROUP BY ?item
""" % values
        data = urllib.parse.urlencode({"query": query, "format": "json"}).encode("utf-8")
        result = get_json("https://query.wikidata.org/sparql", data=data)
        for row in result["results"]["bindings"]:
            item = row["item"]["value"].rsplit("/", 1)[-1]

            def listed(name):
                text = row.get(name, {}).get("value", "")
                return [part for part in text.split("|") if part]

            details[item] = {
                "label": row.get("label", {}).get("value", ""),
                "imdb": listed("imdbs"),
                "tvtropes": listed("tropess"),
                "fandom_article": listed("fandomArticles"),
                "fandom_wiki": listed("fandomWikis"),
                "genres": listed("genres"),
                "types": listed("types"),
            }
        time.sleep(2)
    return details


def infobox_genres(titles):
    """Genres from each article's infobox ("| genre = ..."), as plain text pieces."""
    import re
    result = {}
    for start in range(0, len(titles), 20):
        batch = titles[start:start + 20]
        query = urllib.parse.urlencode({
            "action": "query",
            "format": "json",
            "formatversion": 2,
            "prop": "revisions",
            "rvprop": "content",
            "rvslots": "main",
            "titles": "|".join(batch),
        })
        body = get_json("https://en.wikipedia.org/w/api.php?" + query).get("query", {})
        for page in body.get("pages", []):
            revisions = page.get("revisions") or []
            if not revisions:
                continue
            wikitext = revisions[0]["slots"]["main"]["content"]
            match = re.search(r"\|\s*genres?\s*=(.*?)(?=\n\s*\||\n\}\})", wikitext, flags=re.S | re.I)
            if not match:
                result[page["title"]] = []
                continue
            field = match.group(1)
            field = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", " ", field, flags=re.S)
            field = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", field)
            field = re.sub(r"\{\{\s*(?:hlist|flatlist|plainlist|unbulleted list|ubl|plain list|nowrap)\s*\|?", " ", field, flags=re.I)
            field = re.sub(r"[{}*\[\]]", " ", field)
            pieces = [piece.strip(" ,;\n\t") for piece in re.split(r"\||<br\s*/?>|\n|,|;", field)]
            result[page["title"]] = [piece for piece in pieces if piece and len(piece) < 60 and "=" not in piece]
        time.sleep(4)
    return result


def fandom_address(entry):
    """The story's own Fandom wiki if Wikidata names one (P4073); otherwise an
    article on an English-language wiki (P6262). Wikis with a language prefix
    (no.something) are skipped."""
    for wiki in entry["fandom_wiki"]:
        if "." not in wiki:
            return "https://{}.fandom.com/".format(wiki)
    for article in entry["fandom_article"]:
        if ":" in article:
            wiki, page = article.split(":", 1)
            if "." in wiki:
                continue
            return "https://{}.fandom.com/wiki/{}".format(wiki, urllib.parse.quote(page.replace(" ", "_"), safe="_()'!,:-"))
    return ""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True)
    arguments = parser.parse_args()

    links = json.load(open(os.path.join(CONFIG, "story_links.json"), encoding="utf-8"))
    corrections = json.load(open(os.path.join(CONFIG, "corrections.json"), encoding="utf-8"))
    sources = story_titles(arguments.data)

    asked = {}
    for source in sources:
        shown = corrections["stories"].get(source, source)
        asked[source] = candidates(source, shown, links)

    # first choices for every story, then fallback forms only for the misses
    chosen = {}
    pages = {}
    for round_number in range(len(max(asked.values(), key=len))):
        forms = sorted({asked[source][round_number] for source in sources if source not in chosen and round_number < len(asked[source])} - set(pages))
        if not forms:
            continue
        print("round {}: looking up {} Wikipedia titles".format(round_number + 1, len(forms)), file=sys.stderr)
        pages.update(wikipedia_pages(forms))
        for source in sources:
            if source in chosen or round_number >= len(asked[source]):
                continue
            page = pages.get(asked[source][round_number])
            if page and page["item"] and not page["disambiguation"]:
                chosen[source] = page

    items = sorted({page["item"] for page in chosen.values()})
    print("found Wikipedia articles for", len(chosen), "stories; fetching", len(items), "Wikidata items", file=sys.stderr)
    details = wikidata_details(items)

    print("fetching infobox genres for", len(chosen), "articles", file=sys.stderr)
    infobox = infobox_genres(sorted({page["title"] for page in chosen.values()}))

    result = {}
    for source in sources:
        page = chosen.get(source)
        if page is None:
            result[source] = {"review": "no Wikipedia article found"}
            continue
        entry = details.get(page["item"], {"label": "", "imdb": [], "tvtropes": [], "fandom_article": [], "fandom_wiki": [], "genres": [], "types": []})
        looks_like_work = any(word in kind.lower() for kind in entry["types"] for word in WORK_WORDS)
        record = {
            "wikidata": page["item"],
            "wikipedia": page["title"],
            "label": entry["label"],
            "types": entry["types"],
            "genres": entry["genres"],
            "infobox_genres": infobox.get(page["title"], []),
        }
        if entry["imdb"]:
            record["imdb"] = sorted(identifier for identifier in entry["imdb"] if identifier.startswith("tt"))[:1][0] if any(identifier.startswith("tt") for identifier in entry["imdb"]) else ""
        if entry["tvtropes"]:
            record["tvtropes"] = entry["tvtropes"][0]
        fandom = fandom_address(entry)
        if fandom:
            record["fandom"] = fandom
        if not looks_like_work:
            record["review"] = "Wikidata item is not clearly a creative work: " + (", ".join(entry["types"]) or "no type")
        result[source] = {key: value for key, value in record.items() if value not in ("", [], None)}

    output = os.path.join(CONFIG, "story_links_wikidata.json")
    with open(output, "w", encoding="utf-8", newline="\n") as handle:
        json.dump({"note": "Generated by build/fetch_story_links.py from Wikipedia and Wikidata. Entries with review need a human check; fix them with the wikipedia list in story_links.json and run the script again.", "stories": result}, handle, indent=2, ensure_ascii=False, sort_keys=True)
        handle.write("\n")
    flagged = [source for source, record in result.items() if "review" in record]
    print("wrote", output, "with", len(result), "stories;", len(flagged), "need review", file=sys.stderr)
    for source in flagged:
        print("  review:", source, "--", result[source]["review"], file=sys.stderr)


if __name__ == "__main__":
    main()
