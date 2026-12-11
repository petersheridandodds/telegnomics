// Archetypometrics of People.
//
// The page holds one record per respondent (assets/people-data.js) but never
// shows one. The reader chooses a group; this script counts it, and only
// when it has at least the minimum group size does it draw the group's
// distribution on each archetype dimension, over the 2,000 fictional
// characters (assets/ousiogram-data.js), which never change.
//
// The group is carried in the address, so a copied link opens the same
// group: ?where=US&gender=female&age=2&typed=typed&letters=IxFx&weights=mbti2018
//
// Units: components on the site's scale, as on every character page
// (100 x cosine x relative size).
(function () {
  var data = window.PEOPLE_DATA;
  var charactersData = window.OUSIOGRAM_DATA;
  var pairsElement = document.getElementById("people-pairs");
  if (!data || !charactersData || !pairsElement) {
    return;
  }

  var body = document.body;
  var root = body.getAttribute("data-root") || "";
  var offline = body.getAttribute("data-offline") === "true";
  var DIMENSIONS = 6;
  var BIN_COUNT = 400;
  var BIN_WIDTH = 200 / BIN_COUNT;
  var PLOT_WIDTH = 1000;
  var PLOT_HEIGHT = 150;
  var NEAREST_COUNT = 12;
  var LETTER_PAIRS = ["EI", "SN", "TF", "JP"];
  var SVG = "http://www.w3.org/2000/svg";

  // -------------------------------------------------------------------------
  // Unpacking

  function bytesOf(text) {
    var binary = window.atob(text);
    var bytes = new Uint8Array(binary.length);
    var index;
    for (index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  var count = data.count;
  var minimum = data.minimumGroupSize;
  var coordinates = new Int16Array(bytesOf(data.coordinates).buffer);
  var errors = bytesOf(data.errors);
  var codes = bytesOf(data.codes);
  var codeWidth = data.codeColumns.length;
  var column = {};
  data.codeColumns.forEach(function (name, index) {
    column[name] = index;
  });
  var weightings = {};
  Object.keys(data.weightings).forEach(function (key) {
    weightings[key] = {
      label: data.weightings[key].label,
      population: data.weightings[key].population,
      values: new Uint16Array(bytesOf(data.weightings[key].values).buffer)
    };
  });

  var characterCount = charactersData.count;
  var characterValues = new Int16Array(bytesOf(charactersData.components).buffer);
  var characterScale = charactersData.scale;

  // Code tables: which codes mean what.
  var tables = data.codeTables;
  var genderCode = { male: tables.gender.indexOf("male"), female: tables.gender.indexOf("female"), other: tables.gender.indexOf("other") };
  var mbtiTable = tables.mbti;
  var mbtiNotAsked = mbtiTable.indexOf("NA");
  var mbtiNo = mbtiTable.indexOf("NO");
  var countryTable = tables.country;
  var countryUS = countryTable.indexOf("US");

  // -------------------------------------------------------------------------
  // The group in the address

  var defaults = { where: "all", gender: "all", age: "all", typed: "all", letters: "xxxx", weights: "none" };
  var state = {};

  function readState() {
    var parameters;
    try {
      parameters = new URLSearchParams(window.location.search);
    } catch (error) {
      parameters = null;
    }
    Object.keys(defaults).forEach(function (key) {
      var value = parameters ? parameters.get(key) : null;
      state[key] = value === null ? defaults[key] : value;
    });
    if (state.where !== "all" && state.where !== "other" && countryTable.indexOf(state.where) < 0) {
      state.where = "all";
    }
    if (["all", "female", "male", "other"].indexOf(state.gender) < 0) {
      state.gender = "all";
    }
    if (["all", "1", "2", "3"].indexOf(state.age) < 0) {
      state.age = "all";
    }
    if (["all", "typed", "no", "unasked"].indexOf(state.typed) < 0) {
      state.typed = "all";
    }
    if (!/^[ExI][SxN][TxF][JxP]$/.test(state.letters)) {
      state.letters = "xxxx";
    }
    if (state.weights !== "none" && !weightings[state.weights]) {
      state.weights = "none";
    }
    if (state.letters !== "xxxx") {
      state.typed = "typed";
    }
  }

  function writeState() {
    var parameters;
    var text;
    try {
      parameters = new URLSearchParams(window.location.search);
    } catch (error) {
      return;
    }
    Object.keys(defaults).forEach(function (key) {
      if (state[key] === defaults[key]) {
        parameters.delete(key);
      } else {
        parameters.set(key, state[key]);
      }
    });
    text = parameters.toString();
    try {
      window.history.replaceState(null, "", window.location.pathname + (text ? "?" + text : "") + window.location.hash);
    } catch (error) {
      // The address stays as it was; the page still works.
    }
  }

  // -------------------------------------------------------------------------
  // Numbers

  function whole(value) {
    return Math.round(value).toLocaleString("en-US");
  }

  function fixed(value, digits) {
    var text = value.toFixed(digits);
    if (parseFloat(text) === 0) {
      text = (0).toFixed(digits);
    }
    return text.replace("-", "−");
  }

  function signed(value, digits) {
    var text = fixed(value, digits);
    if (value > 0 && parseFloat(value.toFixed(digits)) !== 0) {
      text = "+" + text;
    }
    return text;
  }

  // A smoothed histogram: the share of the group per unit of the scale.
  function density(bins, total, bandwidth) {
    var radius = Math.ceil(3 * bandwidth / BIN_WIDTH);
    var kernel = [];
    var kernelSum = 0;
    var offset;
    var index;
    var sum;
    var position;
    var result = new Float64Array(BIN_COUNT);
    for (offset = -radius; offset <= radius; offset += 1) {
      kernel.push(Math.exp(-0.5 * Math.pow(offset * BIN_WIDTH / bandwidth, 2)));
      kernelSum += kernel[kernel.length - 1];
    }
    for (index = 0; index < BIN_COUNT; index += 1) {
      sum = 0;
      for (offset = -radius; offset <= radius; offset += 1) {
        position = index + offset;
        // Reflect at the ends, so nothing is lost off the scale.
        if (position < 0) {
          position = -position - 1;
        }
        if (position >= BIN_COUNT) {
          position = 2 * BIN_COUNT - position - 1;
        }
        sum += bins[position] * kernel[offset + radius];
      }
      result[index] = sum / kernelSum / total / BIN_WIDTH;
    }
    return result;
  }

  function binOf(value) {
    var bin = Math.floor((value + 100) / BIN_WIDTH);
    if (bin < 0) {
      return 0;
    }
    if (bin >= BIN_COUNT) {
      return BIN_COUNT - 1;
    }
    return bin;
  }

  function medianOf(bins, total) {
    var running = 0;
    var index;
    var inside;
    for (index = 0; index < BIN_COUNT; index += 1) {
      if (running + bins[index] >= total / 2) {
        inside = bins[index] > 0 ? (total / 2 - running) / bins[index] : 0.5;
        return -100 + (index + inside) * BIN_WIDTH;
      }
      running += bins[index];
    }
    return 0;
  }

  function bandwidthFor(spread, effective) {
    var width = 0.9 * spread * Math.pow(effective, -0.2);
    return Math.min(Math.max(width, 1.2), 8);
  }

  // -------------------------------------------------------------------------
  // The characters: computed once

  var characters = [];
  (function () {
    var dimension;
    var index;
    var value;
    var bins;
    var sum;
    var squares;
    var sorted;
    var mean;
    var spread;
    for (dimension = 0; dimension < DIMENSIONS; dimension += 1) {
      bins = new Float64Array(BIN_COUNT);
      sum = 0;
      squares = 0;
      sorted = new Float64Array(characterCount);
      for (index = 0; index < characterCount; index += 1) {
        value = characterValues[index * charactersData.dimensions + dimension] / characterScale;
        bins[binOf(value)] += 1;
        sum += value;
        squares += value * value;
        sorted[index] = value;
      }
      Array.prototype.sort.call(sorted, function (a, b) {
        return a - b;
      });
      mean = sum / characterCount;
      spread = Math.sqrt(squares / characterCount - mean * mean);
      characters.push({
        mean: mean,
        spread: spread,
        sorted: sorted,
        density: density(bins, characterCount, bandwidthFor(spread, characterCount))
      });
    }
  })();

  function shareOfCharactersBelow(dimension, value) {
    var sorted = characters[dimension].sorted;
    var low = 0;
    var high = sorted.length;
    var middle;
    while (low < high) {
      middle = (low + high) >> 1;
      if (sorted[middle] < value) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low / sorted.length;
  }

  // -------------------------------------------------------------------------
  // The group

  function letterFilter() {
    // For each Myers-Briggs code, whether it fits the chosen letters.
    return mbtiTable.map(function (type) {
      var position;
      if (type.length !== 4) {
        return false;
      }
      for (position = 0; position < 4; position += 1) {
        if (state.letters[position] !== "x" && state.letters[position] !== type[position]) {
          return false;
        }
      }
      return true;
    });
  }

  function measureGroup() {
    var weighting = state.weights === "none" ? null : weightings[state.weights];
    var fits = letterFilter();
    var anyLetter = state.letters !== "xxxx";
    var whereCode = state.where === "all" || state.where === "other" ? -1 : countryTable.indexOf(state.where);
    var genderWanted = state.gender === "all" ? -1 : genderCode[state.gender];
    var ageWanted = state.age === "all" ? -1 : parseInt(state.age, 10);
    var bins = [];
    var sums = new Float64Array(DIMENSIONS);
    var squares = new Float64Array(DIMENSIONS);
    var noise = new Float64Array(DIMENSIONS);
    var total = 0;
    var totalSquared = 0;
    var members = 0;
    var dimension;
    var row;
    var base;
    var weight;
    var mbti;
    var country;
    var value;
    var error;
    for (dimension = 0; dimension < DIMENSIONS; dimension += 1) {
      bins.push(new Float64Array(BIN_COUNT));
    }
    for (row = 0; row < count; row += 1) {
      base = row * codeWidth;
      if (weighting) {
        // A weighting has its own fixed population; no further choice applies.
        if (weighting.values[row] === data.weightAbsent) {
          continue;
        }
        weight = weighting.values[row] / data.weightSteps;
      } else {
        weight = 1;
        country = codes[base + column.country];
        if (state.where === "other") {
          if (country === countryUS) {
            continue;
          }
        } else if (whereCode >= 0 && country !== whereCode) {
          continue;
        }
        if (genderWanted >= 0 && codes[base + column.gender] !== genderWanted) {
          continue;
        }
        if (ageWanted >= 0 && codes[base + column.age_group] !== ageWanted) {
          continue;
        }
        mbti = codes[base + column.mbti];
        if (state.typed === "typed" && (mbti === mbtiNotAsked || mbti === mbtiNo)) {
          continue;
        }
        if (state.typed === "no" && mbti !== mbtiNo) {
          continue;
        }
        if (state.typed === "unasked" && mbti !== mbtiNotAsked) {
          continue;
        }
        if (anyLetter && !fits[mbti]) {
          continue;
        }
      }
      members += 1;
      total += weight;
      totalSquared += weight * weight;
      for (dimension = 0; dimension < DIMENSIONS; dimension += 1) {
        value = coordinates[row * DIMENSIONS + dimension] / data.coordinateSteps;
        error = errors[row * DIMENSIONS + dimension] / data.errorSteps;
        bins[dimension][binOf(value)] += weight;
        sums[dimension] += weight * value;
        squares[dimension] += weight * value * value;
        noise[dimension] += weight * error * error;
      }
    }
    var group = {
      members: members,
      effective: total > 0 ? total * total / totalSquared : 0,
      weighted: Boolean(weighting),
      dimensions: []
    };
    var mean;
    var variance;
    var spread;
    for (dimension = 0; dimension < DIMENSIONS; dimension += 1) {
      if (total === 0) {
        group.dimensions.push(null);
        continue;
      }
      mean = sums[dimension] / total;
      variance = Math.max(squares[dimension] / total - mean * mean, 0);
      spread = Math.sqrt(variance);
      group.dimensions.push({
        mean: mean,
        spread: spread,
        spreadCorrected: Math.sqrt(Math.max(variance - noise[dimension] / total, 0)),
        median: medianOf(bins[dimension], total),
        density: density(bins[dimension], total, bandwidthFor(spread, Math.max(group.effective, 2)))
      });
    }
    return group;
  }

  // -------------------------------------------------------------------------
  // Drawing

  function cssName(pole) {
    return pole.toLowerCase().replace(/ /g, "-");
  }

  function pathOf(values, top, closed) {
    var pieces = [];
    var index;
    var x;
    var y;
    if (closed) {
      pieces.push("M0," + PLOT_HEIGHT);
    }
    for (index = 0; index < BIN_COUNT; index += 1) {
      x = (index + 0.5) / BIN_COUNT * PLOT_WIDTH;
      y = PLOT_HEIGHT - values[index] / top * (PLOT_HEIGHT - 6);
      pieces.push((index === 0 && !closed ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1));
    }
    if (closed) {
      pieces.push("L" + PLOT_WIDTH + "," + PLOT_HEIGHT + "Z");
    }
    return pieces.join("");
  }

  function element(name, attributes) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attributes).forEach(function (key) {
      node.setAttribute(key, attributes[key]);
    });
    return node;
  }

  function xOf(value) {
    return (Math.max(-100, Math.min(100, value)) + 100) / 200 * PLOT_WIDTH;
  }

  function drawPair(pair, dimension, group, show) {
    var svg = pair.querySelector("svg");
    var reference = characters[dimension];
    var people = show ? group.dimensions[dimension] : null;
    var top = 0;
    var index;
    var layer;
    var clipLeft = "people-clip-left-" + dimension;
    var clipRight = "people-clip-right-" + dimension;
    var defs;
    var clip;
    var path;
    for (index = 0; index < BIN_COUNT; index += 1) {
      top = Math.max(top, reference.density[index]);
      if (people) {
        top = Math.max(top, people.density[index]);
      }
    }
    while (svg.firstChild) {
      svg.removeChild(svg.firstChild);
    }
    defs = element("defs", {});
    clip = element("clipPath", { id: clipLeft });
    clip.appendChild(element("rect", { x: 0, y: 0, width: PLOT_WIDTH / 2, height: PLOT_HEIGHT }));
    defs.appendChild(clip);
    clip = element("clipPath", { id: clipRight });
    clip.appendChild(element("rect", { x: PLOT_WIDTH / 2, y: 0, width: PLOT_WIDTH / 2, height: PLOT_HEIGHT }));
    defs.appendChild(clip);
    svg.appendChild(defs);
    svg.appendChild(element("path", { "class": "area-characters", d: pathOf(reference.density, top, true) }));
    if (people) {
      layer = element("g", { "class": "people-layer" });
      path = pathOf(people.density, top, true);
      layer.appendChild(element("path", { "class": "area-left", d: path, "clip-path": "url(#" + clipLeft + ")" }));
      layer.appendChild(element("path", { "class": "area-right", d: path, "clip-path": "url(#" + clipRight + ")" }));
      layer.appendChild(element("path", { "class": "outline", d: pathOf(people.density, top, false) }));
      svg.appendChild(layer);
    }
    svg.appendChild(element("path", { "class": "outline-characters", d: pathOf(reference.density, top, false) }));
    svg.appendChild(element("line", { "class": "base", x1: 0, x2: PLOT_WIDTH, y1: PLOT_HEIGHT, y2: PLOT_HEIGHT }));
    svg.appendChild(element("line", { "class": "zero", x1: PLOT_WIDTH / 2, x2: PLOT_WIDTH / 2, y1: 0, y2: PLOT_HEIGHT }));
    svg.appendChild(element("line", { "class": "mark-characters", x1: xOf(reference.mean), x2: xOf(reference.mean), y1: PLOT_HEIGHT - 16, y2: PLOT_HEIGHT }));
    if (people) {
      svg.appendChild(element("line", { "class": "mark-people people-layer", x1: xOf(people.mean), x2: xOf(people.mean), y1: PLOT_HEIGHT - 24, y2: PLOT_HEIGHT }));
    }
  }

  function describeSpread(ratio) {
    if (ratio < 0.9) {
      return "Less varied than the characters: " + fixed(ratio, 2) + " of their spread.";
    }
    if (ratio > 1.1) {
      return "More varied than the characters: " + fixed(ratio, 2) + " of their spread.";
    }
    return "About as varied as the characters: " + fixed(ratio, 2) + " of their spread.";
  }

  function fillPair(pair, dimension, group, show) {
    var left = pair.getAttribute("data-left");
    var right = pair.getAttribute("data-right");
    var reading = pair.querySelector(".people-reading");
    var measures = pair.querySelector(".people-measures");
    var poles = pair.querySelectorAll(".pole");
    var people = group.dimensions[dimension];
    var reference = characters[dimension];
    var side;
    var pole;
    var share;
    var shift;
    pair.style.setProperty("--left-hue", "var(--" + cssName(left) + ")");
    pair.style.setProperty("--right-hue", "var(--" + cssName(right) + ")");
    drawPair(pair, dimension, group, show);
    if (!show || !people) {
      reading.textContent = "";
      measures.textContent = "";
      poles[0].classList.remove("on");
      poles[1].classList.remove("on");
      return;
    }
    side = people.median >= 0 ? "right" : "left";
    pole = side === "right" ? right : left;
    pair.setAttribute("data-side", side);
    pair.className = "pair people-pair a-" + cssName(pole);
    poles[0].classList.toggle("on", side === "left");
    poles[1].classList.toggle("on", side === "right");
    share = shareOfCharactersBelow(dimension, people.median);
    if (side === "left") {
      share = 1 - share;
    }
    if (Math.abs(people.median) < 0.5) {
      reading.innerHTML = "The middle person sits <b>at the centre</b>, further toward " + pole + " than " + whole(100 * share) + "% of the characters. <span class=\"quiet\">" + describeSpread(people.spreadCorrected / reference.spread) + "</span>";
    } else {
      reading.innerHTML = "The middle person sits <b>" + fixed(Math.abs(people.median), 0) + " toward " + pole + "</b>, further that way than " + whole(100 * share) + "% of the characters. <span class=\"quiet\">" + describeSpread(people.spreadCorrected / reference.spread) + "</span>";
    }
    shift = (people.mean - reference.mean) / reference.spread;
    measures.innerHTML = "<span>Mean <b>" + signed(people.mean, 1) + "</b> (characters " + signed(reference.mean, 1) + ")</span><span>Shift <b>" + signed(shift, 2) + "</b> SD</span><span>Spread <b>" + fixed(people.spread / reference.spread, 2) + "</b> as measured, <b>" + fixed(people.spreadCorrected / reference.spread, 2) + "</b> corrected</span>";
  }

  function characterAddress(slug) {
    return root + "archetypome/characters/" + slug + "/" + (offline ? "index.html" : "");
  }

  function fillNearest(group, show) {
    var list = document.getElementById("people-nearest-rows");
    var panel = document.getElementById("people-nearest");
    var distances = [];
    var index;
    var dimension;
    var difference;
    var sum;
    var html = [];
    var entry;
    var person;
    panel.classList.toggle("toofew", !show);
    if (!show) {
      list.innerHTML = "";
      return;
    }
    for (index = 0; index < characterCount; index += 1) {
      sum = 0;
      for (dimension = 0; dimension < DIMENSIONS; dimension += 1) {
        difference = characterValues[index * charactersData.dimensions + dimension] / characterScale - group.dimensions[dimension].mean;
        sum += difference * difference;
      }
      distances.push([Math.sqrt(sum), index]);
    }
    distances.sort(function (a, b) {
      return a[0] - b[0];
    });
    for (index = 0; index < NEAREST_COUNT; index += 1) {
      entry = distances[index];
      person = data.characters[entry[1]];
      html.push("<li><a class=\"row\" href=\"" + characterAddress(person[2]) + "\" style=\"--v:" + Math.max(0, 100 - 4 * entry[0]).toFixed(1) + "\"><span class=\"fill\"></span><span class=\"label\"><span class=\"rank\">" + (index + 1) + ".</span> <b>" + escapeText(person[0]) + "</b> <span class=\"from\">" + escapeText(person[1]) + "</span></span><span class=\"num\">" + fixed(entry[0], 1) + "<span class=\"extra\"> away</span></span></a></li>");
    }
    list.innerHTML = html.join("");
  }

  function escapeText(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function fillTable(group, show) {
    var rows = document.getElementById("people-table-rows");
    var note = document.getElementById("people-effective");
    var html = [];
    var dimension;
    var people;
    var reference;
    if (!show) {
      rows.innerHTML = "";
      note.textContent = "";
      return;
    }
    for (dimension = 0; dimension < DIMENSIONS; dimension += 1) {
      people = group.dimensions[dimension];
      reference = characters[dimension];
      html.push("<tr><td>" + escapeText(data.poles[dimension][0]) + " ⇔ " + escapeText(data.poles[dimension][1]) + "</td><td>" + signed(people.mean, 1) + "</td><td>" + signed((people.mean - reference.mean) / reference.spread, 2) + "</td><td>" + fixed(people.spreadCorrected / reference.spread, 2) + "</td></tr>");
    }
    rows.innerHTML = html.join("");
    if (group.weighted) {
      note.textContent = whole(group.members) + " people, worth " + whole(group.effective) + " after weighting (the effective number).";
    } else {
      note.textContent = whole(group.members) + " people, unweighted.";
    }
  }

  // -------------------------------------------------------------------------
  // The controls

  function countryName(code) {
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
    } catch (error) {
      return code;
    }
  }

  function fillWhere() {
    var select = document.getElementById("people-where");
    var counts = new Uint32Array(countryTable.length);
    var row;
    var listed = [];
    var group;
    function option(value, text, parent) {
      var node = document.createElement("option");
      node.value = value;
      node.textContent = text;
      (parent || select).appendChild(node);
    }
    for (row = 0; row < count; row += 1) {
      counts[codes[row * codeWidth + column.country]] += 1;
    }
    option("all", "Everywhere");
    if (countryUS >= 0) {
      option("US", "United States (" + whole(counts[countryUS]) + ")");
      option("other", "Outside the United States (" + whole(count - counts[countryUS]) + ")");
    }
    countryTable.forEach(function (code, index) {
      if (code && code !== "US" && counts[index] >= minimum) {
        listed.push([counts[index], code]);
      }
    });
    listed.sort(function (a, b) {
      return b[0] - a[0];
    });
    if (listed.length) {
      group = document.createElement("optgroup");
      group.label = "Countries with at least " + whole(minimum) + " people";
      listed.forEach(function (entry) {
        option(entry[1], countryName(entry[1]) + " (" + whole(entry[0]) + ")", group);
      });
      select.appendChild(group);
    }
    select.addEventListener("change", function () {
      state.where = select.value;
      update();
    });
  }

  function fillWeights() {
    var select = document.getElementById("people-weights");
    var node = document.createElement("option");
    node.value = "none";
    node.textContent = "As answered (no weighting)";
    select.appendChild(node);
    Object.keys(weightings).forEach(function (key) {
      node = document.createElement("option");
      node.value = key;
      node.textContent = weightings[key].label;
      select.appendChild(node);
    });
    select.addEventListener("change", function () {
      state.weights = select.value;
      update();
    });
  }

  function wireButtons() {
    ["gender", "age", "typed"].forEach(function (name) {
      var buttons = document.querySelectorAll("[data-choice=\"" + name + "\"] button");
      Array.prototype.forEach.call(buttons, function (button) {
        button.addEventListener("click", function () {
          state[name] = button.getAttribute("data-value");
          if (name === "typed" && state.typed !== "typed") {
            state.letters = "xxxx";
          }
          update();
        });
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".letter-pair"), function (pairNode) {
      var position = LETTER_PAIRS.indexOf(pairNode.getAttribute("data-pair"));
      Array.prototype.forEach.call(pairNode.querySelectorAll("button"), function (button) {
        button.addEventListener("click", function () {
          var letter = button.getAttribute("data-value");
          var letters = state.letters.split("");
          // Pressing a pressed letter lets go of it.
          letters[position] = letters[position] === letter ? "x" : letter;
          state.letters = letters.join("");
          if (state.letters !== "xxxx") {
            state.typed = "typed";
          }
          update();
        });
      });
    });
    // A type is its four letters: choosing one sets all four, and choosing
    // the type that is already chosen lets go of all four.
    Array.prototype.forEach.call(document.querySelectorAll("[data-choice=\"types\"] button"), function (button) {
      button.addEventListener("click", function () {
        var type = button.getAttribute("data-value");
        if (state.letters === type) {
          state.letters = "xxxx";
        } else {
          state.letters = type;
          state.typed = "typed";
        }
        update();
      });
    });
    document.getElementById("people-reset").addEventListener("click", function () {
      Object.keys(defaults).forEach(function (key) {
        state[key] = defaults[key];
      });
      update();
    });
  }

  function showControls() {
    var locked = state.weights !== "none";
    ["gender", "age", "typed"].forEach(function (name) {
      var buttons = document.querySelectorAll("[data-choice=\"" + name + "\"] button");
      Array.prototype.forEach.call(buttons, function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-value") === state[name] ? "true" : "false");
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".letter-pair"), function (pairNode) {
      var position = LETTER_PAIRS.indexOf(pairNode.getAttribute("data-pair"));
      Array.prototype.forEach.call(pairNode.querySelectorAll("button"), function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-value") === state.letters[position] ? "true" : "false");
      });
    });
    // Types follow the letters: the type whose four letters are all chosen is
    // pressed; with only some letters chosen, the types that still fit are
    // marked and the rest are dimmed.
    Array.prototype.forEach.call(document.querySelectorAll("[data-choice=\"types\"] button"), function (button) {
      var type = button.getAttribute("data-value");
      var fits = true;
      var position;
      for (position = 0; position < 4; position += 1) {
        if (state.letters[position] !== "x" && state.letters[position] !== type[position]) {
          fits = false;
        }
      }
      button.setAttribute("aria-pressed", state.letters === type ? "true" : "false");
      button.classList.toggle("fits", fits && state.letters !== "xxxx" && state.letters !== type);
      button.classList.toggle("out", !fits);
    });
    document.getElementById("people-where").value = state.where;
    document.getElementById("people-weights").value = state.weights;
    Array.prototype.forEach.call(document.querySelectorAll("#people-builder .choice"), function (choice) {
      if (choice.getAttribute("data-choice") !== "weights") {
        choice.classList.toggle("locked", locked);
      }
    });
    document.getElementById("people-weights-note").textContent = locked ? weightings[state.weights].population + " The other choices are set aside while a weighting is on." : "";
  }

  // -------------------------------------------------------------------------
  // Everything, whenever the group changes

  function update() {
    var group = measureGroup();
    // The minimum applies to the number of people and, under a weighting, to
    // what they are worth after weighting (the effective number).
    var show = group.members >= minimum && group.effective >= minimum;
    var panel = document.querySelector(".people-panel");
    var tooFew = document.getElementById("people-toofew");
    var countLine = document.getElementById("people-count");
    var legend = document.getElementById("people-legend-count");
    showControls();
    writeState();
    countLine.innerHTML = "<b>" + whole(group.members) + "</b> " + (group.members === 1 ? "person" : "people") + " in this group" + (group.weighted ? ", weighted" : "") + (group.members === count ? ": everyone" : ", of " + whole(count)) + ".";
    legend.textContent = show ? whole(group.members) + " people" + (group.weighted ? ", weighted" : "") : "Group not shown";
    panel.classList.toggle("toofew", !show);
    document.querySelector(".people-table").classList.toggle("toofew", !show);
    tooFew.hidden = show;
    if (!show) {
      if (group.members >= minimum) {
        tooFew.textContent = "After weighting, these " + whole(group.members) + " people are worth " + whole(group.effective) + ". Groups worth fewer than " + whole(minimum) + " are not drawn.";
      } else {
        tooFew.textContent = "This group has " + whole(group.members) + " " + (group.members === 1 ? "person" : "people") + ". Groups of fewer than " + whole(minimum) + " are not drawn: one person's position is too uncertain to show, and a small group's is little better.";
      }
    }
    Array.prototype.forEach.call(pairsElement.querySelectorAll(".people-pair"), function (pair) {
      var dimension = parseInt(pair.getAttribute("data-dimension"), 10) - 1;
      fillPair(pair, dimension, group, show);
    });
    fillNearest(group, show);
    fillTable(group, show);
  }

  readState();
  fillWhere();
  fillWeights();
  wireButtons();
  update();
})();
