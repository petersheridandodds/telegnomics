#!/usr/bin/env node
// Character comparison figures from the command line.
//
// Draws the same map and list as the site's Compare page, as one SVG per
// pair of characters (and a PDF with --pdf), using the same drawing code:
// templates/assets/comparison.js. The data come from a built copy of the
// site (python3 build/build_site.py ... --out site).
//
// One pair, named the way the MATLAB wrapper took them: part of each
// character's name and part of their story's name, any case.
//
//   node build/compare_figure.js "buffy" "buffy" "bella swan" "twilight"
//
// Many pairs, one per line of a file, four fields separated by "|":
//
//   node build/compare_figure.js --pairs figures/comparison_examples.txt --pdf
//
// Options:
//   --site DIRECTORY      built site to read the data from (default: site)
//   --out DIRECTORY       where figures go (default: figures/comparisons)
//   --pairs FILE          file of pairs: character | story | character | story
//   --pdf                 also make a PDF of each figure (needs Chrome or
//                         Chromium; see --chrome)
//   --chrome PATH         the Chrome or Chromium program to make PDFs with
//   --base-url ADDRESS    where the figure's links go (default: the
//                         Archetypome on compstorylab.org); "none" for no links
//   --space NAME          traits, archetypes, or both (default: both, as
//                         the MATLAB wrapper made; archetype-space figures
//                         are named comparison-archetypes-...)
//   --view NAME           advanced (default: symbols, offset axes with each
//                         character's scores, RMA fit) or basic
//   --cells               a two-dimensional histogram instead of dots
//   --no-rma              leave out the reduced major axis fit
//   --background COLOUR   page colour behind the figure (default: none)
//   --list                with one or two search terms, list matching characters

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const childProcess = require("child_process");

const repository = path.resolve(__dirname, "..");
const Comparison = require(path.join(repository, "templates", "assets", "comparison.js"));

function parseArguments(argumentList) {
  const options = {
    site: path.join(repository, "site"),
    out: path.join(repository, "figures", "comparisons"),
    pairs: null,
    pdf: false,
    chrome: null,
    baseUrl: "https://compstorylab.org/telegnomics/archetypome/",
    background: null,
    list: false,
    space: "both",
    view: "advanced",
    cells: false,
    rma: true,
    names: [],
  };
  for (let position = 0; position < argumentList.length; position++) {
    const argument = argumentList[position];
    if (argument === "--site") {
      options.site = path.resolve(argumentList[++position]);
    } else if (argument === "--out") {
      options.out = path.resolve(argumentList[++position]);
    } else if (argument === "--pairs") {
      options.pairs = argumentList[++position];
    } else if (argument === "--pdf") {
      options.pdf = true;
    } else if (argument === "--chrome") {
      options.chrome = argumentList[++position];
    } else if (argument === "--base-url") {
      options.baseUrl = argumentList[++position];
    } else if (argument === "--background") {
      options.background = argumentList[++position];
    } else if (argument === "--space") {
      options.space = argumentList[++position];
    } else if (argument === "--view") {
      options.view = argumentList[++position];
    } else if (argument === "--cells") {
      options.cells = true;
    } else if (argument === "--no-rma") {
      options.rma = false;
    } else if (argument === "--list") {
      options.list = true;
    } else if (argument === "--help" || argument === "-h") {
      const source = fs.readFileSync(__filename, "utf8");
      const lines = source.split("\n").slice(1);
      const help = [];
      for (const line of lines) {
        if (!line.startsWith("//")) {
          break;
        }
        help.push(line.replace(/^\/\/ ?/, ""));
      }
      console.log(help.join("\n"));
      process.exit(0);
    } else {
      options.names.push(argument);
    }
  }
  return options;
}

function loadMeta(site) {
  const file = path.join(site, "assets", "compare-meta.js");
  if (!fs.existsSync(file)) {
    throw new Error("No comparison data at " + file + ". Build the site first: python3 build/build_site.py --data data/2000 --derived derived/2000 --out site");
  }
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(file, "utf8"), sandbox);
  return sandbox.COMPARE_META;
}

function loadScores(site, slug) {
  const file = path.join(site, "archetypome", "compare", "data", slug + ".js");
  let scores = null;
  const sandbox = {
    compareLoaded: function (loadedSlug, values, essentialValues) {
      scores = { traits: Array.from(values), archetypes: Array.from(essentialValues || []) };
    },
  };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), sandbox);
  return scores;
}

// Characters whose name contains one term and whose story contains the other.
function findCharacters(meta, nameTerm, storyTerm) {
  const name = nameTerm.trim().toLowerCase();
  const story = (storyTerm || "").trim().toLowerCase();
  return meta.characters.filter(function (character) {
    return character.n.toLowerCase().includes(name) && character.s.toLowerCase().includes(story);
  });
}

function findCharacter(meta, nameTerm, storyTerm) {
  const found = findCharacters(meta, nameTerm, storyTerm);
  if (found.length === 1) {
    return found[0];
  }
  // several partial matches: an exact name (and story, if several still) settles it
  const name = nameTerm.trim().toLowerCase();
  const story = (storyTerm || "").trim().toLowerCase();
  const exactName = found.filter(function (character) {
    return character.n.toLowerCase() === name;
  });
  if (exactName.length === 1) {
    return exactName[0];
  }
  const exactBoth = exactName.filter(function (character) {
    return character.s.toLowerCase() === story;
  });
  if (exactBoth.length === 1) {
    return exactBoth[0];
  }
  const described = found.slice(0, 12).map(function (character) {
    return "  " + character.n + " | " + character.s;
  });
  if (found.length === 0) {
    throw new Error('No character matches "' + nameTerm + '" in "' + storyTerm + '".');
  }
  throw new Error('"' + nameTerm + '" in "' + storyTerm + '" matches ' + found.length + " characters:\n" + described.join("\n"));
}

function readPairs(file) {
  const pairs = [];
  const lines = fs.readFileSync(file, "utf8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("%")) {
      continue;
    }
    const fields = trimmed.split("|").map(function (field) {
      return field.trim();
    });
    if (fields.length !== 4) {
      throw new Error("Each line of " + file + ' needs four fields, "character | story | character | story". Got: ' + line);
    }
    pairs.push(fields);
  }
  return pairs;
}

function findChrome(given) {
  const candidates = [
    given,
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

// A PDF the exact size of the figure, printed by Chrome from a bare page.
function writePdf(chrome, svgText, pdfFile) {
  const size = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svgText);
  const width = Number(size[1]);
  const height = Number(size[2]);
  const pageText =
    "<!doctype html><html><head><meta charset=\"utf-8\"><style>" +
    "@page { size: " + width + "px " + height + "px; margin: 0; } " +
    "html, body { margin: 0; padding: 0; } " +
    "svg { display: block; }" +
    "</style></head><body>" + svgText + "</body></html>";
  const workFolder = fs.mkdtempSync(path.join(os.tmpdir(), "comparison-"));
  const pageFile = path.join(workFolder, "figure.html");
  fs.writeFileSync(pageFile, pageText);
  const result = childProcess.spawnSync(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-pdf-header-footer",
      "--user-data-dir=" + path.join(workFolder, "profile"),
      "--print-to-pdf=" + pdfFile,
      "file://" + pageFile,
    ],
    { stdio: "ignore", timeout: 120000 }
  );
  fs.rmSync(workFolder, { recursive: true, force: true });
  return result.status === 0 && fs.existsSync(pdfFile);
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const meta = loadMeta(options.site);

  if (options.list) {
    const found = findCharacters(meta, options.names[0] || "", options.names[1] || "");
    for (const character of found) {
      console.log(character.n + " | " + character.s);
    }
    return;
  }

  let pairs = [];
  if (options.pairs) {
    pairs = readPairs(options.pairs);
  } else if (options.names.length === 4) {
    pairs = [options.names];
  } else {
    console.error('Give a pair as four terms (character, story, character, story), or --pairs FILE. See --help.');
    process.exit(2);
  }

  let chrome = null;
  if (options.pdf) {
    chrome = findChrome(options.chrome);
    if (!chrome) {
      console.error("No Chrome or Chromium found for --pdf; writing SVG only. Point to one with --chrome PATH.");
    }
  }

  const drawOptions = { view: options.view, marks: options.cells ? "cells" : "dots", rma: options.rma };
  const spaces = options.space === "both" ? ["traits", "archetypes"] : [options.space === "archetypes" ? "archetypes" : "traits"];
  if (options.background) {
    drawOptions.background = options.background;
  }
  if (options.baseUrl && options.baseUrl !== "none") {
    const base = options.baseUrl.replace(/\/?$/, "/");
    drawOptions.link = function (kind, slug) {
      return base + kind + "/" + slug + "/";
    };
    drawOptions.characterLink = function (slug) {
      return base + "characters/" + slug + "/";
    };
    drawOptions.storyLink = function (slug) {
      return base + "stories/" + slug + "/";
    };
    drawOptions.archetypeLink = function (slug) {
      return base + "archetypes/" + slug + "/";
    };
  }

  fs.mkdirSync(options.out, { recursive: true });
  const counts = meta.counts;
  const suffix = counts.characters + "-" + counts.traits + "-" + counts.stories;
  let made = 0;
  let failed = 0;
  for (const pair of pairs) {
    let characterA;
    let characterB;
    try {
      characterA = findCharacter(meta, pair[0], pair[1]);
      characterB = findCharacter(meta, pair[2], pair[3]);
    } catch (error) {
      console.error("Skipping: " + error.message);
      failed += 1;
      continue;
    }
    const scoresA = loadScores(options.site, characterA.k);
    const scoresB = loadScores(options.site, characterB.k);
    for (const space of spaces) {
      const spaceOptions = Object.assign({}, drawOptions, { space: space });
      const svgText = Comparison.figure(meta, characterA, characterB, scoresA[space], scoresB[space], spaceOptions);
      const stem = "comparison-" + (space === "archetypes" ? "archetypes-" : "") + characterA.k + "-vs-" + characterB.k + "-" + suffix;
      const svgFile = path.join(options.out, stem + ".svg");
      fs.writeFileSync(svgFile, svgText + "\n");
      let report = path.relative(process.cwd(), svgFile);
      if (chrome) {
        const pdfFile = path.join(options.out, stem + ".pdf");
        if (writePdf(chrome, svgText, pdfFile)) {
          report += " and .pdf";
        } else {
          report += " (the PDF failed)";
        }
      }
      const result = Comparison.compute(meta, scoresA[space], scoresB[space], space);
      console.log(characterA.n + " vs " + characterB.n + " (" + space + "): similarity " + result.similarity.toFixed(2) + ", alignment " + result.alignment.toFixed(2) + " -> " + report);
    }
    made += 1;
  }
  console.log(made + " figure" + (made === 1 ? "" : "s") + " written to " + path.relative(process.cwd(), options.out) + (failed ? "; " + failed + " pair" + (failed === 1 ? "" : "s") + " skipped" : ""));
}

main();
