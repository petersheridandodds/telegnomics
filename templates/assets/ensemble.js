// The Ensemble page: a group of characters on the archetype dimensions.
//
//   1. Number lines, one per dimension: each character a dot at their
//      component, so a profile reads across the lines. The six archetype
//      dimensions always; 7 to 11 in the advanced view.
//   2. The same numbers as a grid, sortable by any column.
//   3. The similarity of every pair, as a grid of squares; a square opens
//      the Compare page for that pair.
//
// The characters are in the address: ?c=<character>,<character>,...
(function () {
  "use strict";
  var meta = window.COMPARE_META;
  var page = window.COMPARE_PAGE;
  if (!meta || !page) {
    return;
  }
  var MAXIMUM = 40;
  var NAMED = 11;
  var ARCHETYPE_DIMENSIONS = 6;
  // Okabe and Ito's colours, without the yellow (too pale on a light page).
  // Past seven characters every dot is the same ink, and pointing picks one out.
  var COLOURS = ["#0072b2", "#d55e00", "#009e73", "#cc79a7", "#e69f00", "#56b4e9", "var(--ink)"];

  var bySlug = {};
  meta.characters.forEach(function (character, index) {
    bySlug[character.k] = index;
  });
  var chosen = [];
  var scores = {};
  var waiting = {};
  var sortColumn = -1;
  var sortDescending = true;
  var hot = -1;

  var chips = document.getElementById("ensemble-chips");
  var linesHolder = document.getElementById("ensemble-lines");
  var gridHolder = document.getElementById("ensemble-grid");
  var pairsHolder = document.getElementById("ensemble-pairs");
  var empty = document.getElementById("ensemble-empty");
  var panels = ["ensemble-lines-panel", "ensemble-grid-panel", "ensemble-pairs-panel"].map(function (id) {
    return document.getElementById(id);
  });

  function escapeText(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function address(kind, slug) {
    return page.prefix + kind + "/" + (slug ? slug + "/" : "") + page.pageSuffix;
  }

  function cssName(name) {
    return name.toLowerCase().replace(/ /g, "-");
  }

  function minus(value, digits) {
    var text = Math.abs(value).toFixed(digits);
    return value < 0 && Number(text) !== 0 ? "−" + text : text;
  }

  function colourOf(position) {
    if (chosen.length > COLOURS.length) {
      return "var(--ink)";
    }
    return COLOURS[position % COLOURS.length];
  }

  // The poles of a dimension, from the comparison data: names for 1 to 6,
  // complex semantic differentials for 7 to 11.
  function polesOf(dimension) {
    var entry = meta.dimensions[dimension];
    return { left: entry[0], right: entry[1], code: entry[2] };
  }

  // ------------------------------------------------------------------
  // Address and choosing

  function setAddress() {
    try {
      var current = new URL(window.location.href);
      if (chosen.length) {
        current.searchParams.set("c", chosen.map(function (index) {
          return meta.characters[index].k;
        }).join(","));
      } else {
        current.searchParams.delete("c");
      }
      window.history.replaceState(null, "", current.toString());
    } catch (error) {
      // the address cannot always be rewritten; the page still works
    }
  }

  function add(index) {
    if (chosen.indexOf(index) >= 0 || chosen.length >= MAXIMUM) {
      return;
    }
    chosen.push(index);
    changed();
  }

  function remove(index) {
    chosen = chosen.filter(function (other) {
      return other !== index;
    });
    changed();
  }

  function changed() {
    setAddress();
    draw();
    loadAll();
  }

  // ------------------------------------------------------------------
  // Scores for the pair similarities, loaded as small scripts.

  window.compareLoaded = function (slug, values) {
    scores[slug] = values;
    var callbacks = waiting[slug] || [];
    delete waiting[slug];
    callbacks.forEach(function (callback) {
      callback();
    });
  };

  function load(slug, callback) {
    if (scores[slug]) {
      callback();
      return;
    }
    if (waiting[slug]) {
      waiting[slug].push(callback);
      return;
    }
    waiting[slug] = [callback];
    var script = document.createElement("script");
    script.src = page.dataPrefix + slug + ".js";
    script.async = true;
    document.head.appendChild(script);
  }

  function loadAll() {
    chosen.forEach(function (index) {
      load(meta.characters[index].k, drawPairs);
    });
  }

  // ------------------------------------------------------------------
  // Drawing

  function drawChips() {
    chips.innerHTML = chosen.map(function (index, position) {
      var character = meta.characters[index];
      return (
        '<span class="ensemble-chip" data-who="' + position + '">' +
        '<span class="ensemble-swatch" style="background:' + colourOf(position) + '"></span>' +
        '<a href="' + escapeText(address("characters", character.k)) + '">' + escapeText(character.n) + "</a>" +
        ' <span class="from">' + escapeText(character.s) + "</span>" +
        '<button type="button" class="ensemble-remove" data-index="' + index + '" aria-label="Remove ' + escapeText(character.n) + '">×</button>' +
        "</span>"
      );
    }).join("");
  }

  // Dots that would overlap on a line move up or down into lanes.
  function lanes(values, width, range) {
    var order = values.map(function (value, position) {
      return { x: ((value + range) / (2 * range)) * width, position: position };
    }).sort(function (first, second) {
      return first.x - second.x;
    });
    var placed = [];
    var laneOf = {};
    var offsets = [0, -1, 1, -2, 2, -3, 3];
    order.forEach(function (dot) {
      for (var attempt = 0; attempt < offsets.length; attempt++) {
        var lane = offsets[attempt];
        var clear = placed.every(function (other) {
          return other.lane !== lane || Math.abs(other.x - dot.x) >= 13;
        });
        if (clear || attempt === offsets.length - 1) {
          placed.push({ x: dot.x, lane: lane });
          laneOf[dot.position] = lane;
          return;
        }
      }
    });
    return laneOf;
  }

  function drawLines() {
    var width = 1000;
    var labelWidth = 200;
    var axisLeft = labelWidth;
    var axisWidth = width - 2 * labelWidth;
    var rowHeight = 74;
    var top = 34;
    var range = 0;
    chosen.forEach(function (index) {
      meta.characters[index].p.forEach(function (value) {
        range = Math.max(range, Math.abs(value));
      });
    });
    range = Math.max(20, Math.ceil(range / 10) * 10);
    var rows = [];
    for (var dimension = 0; dimension < NAMED; dimension++) {
      var poles = polesOf(dimension);
      var y = top + dimension * rowHeight + (dimension >= ARCHETYPE_DIMENSIONS ? 30 : 0);
      var row = [];
      var advanced = dimension >= ARCHETYPE_DIMENSIONS;
      var leftClass = advanced ? "ens-pole ens-complex" : "ens-pole";
      var leftHue = advanced ? "var(--dx)" : "var(--" + cssName(poles.left) + ")";
      var rightHue = advanced ? "var(--dx)" : "var(--" + cssName(poles.right) + ")";
      row.push('<line class="ens-axis" x1="' + axisLeft + '" y1="' + y + '" x2="' + (axisLeft + axisWidth / 2) + '" y2="' + y + '" style="stroke:' + leftHue + '"/>');
      row.push('<line class="ens-axis" x1="' + (axisLeft + axisWidth / 2) + '" y1="' + y + '" x2="' + (axisLeft + axisWidth) + '" y2="' + y + '" style="stroke:' + rightHue + '"/>');
      row.push('<line class="ens-zero" x1="' + (axisLeft + axisWidth / 2) + '" y1="' + (y - 22) + '" x2="' + (axisLeft + axisWidth / 2) + '" y2="' + (y + 22) + '"/>');
      var leftLabel = advanced ? escapeText(poles.left.split("/").join("/​")) : escapeText(poles.left);
      var rightLabel = advanced ? escapeText(poles.right.split("/").join("/​")) : escapeText(poles.right);
      var dimensionLink = address("dimensions", poles.code);
      if (!advanced) {
        var leftWidth = poles.left.length * 9.6 + 26;
        var rightWidth = poles.right.length * 9.6 + 26;
        row.push('<rect class="ens-pill" x="' + (axisLeft - 12 - leftWidth).toFixed(1) + '" y="' + (y - 15) + '" width="' + leftWidth.toFixed(1) + '" height="30" rx="15" style="--hue:' + leftHue + '"/>');
        row.push('<rect class="ens-pill" x="' + (axisLeft + axisWidth + 12) + '" y="' + (y - 15) + '" width="' + rightWidth.toFixed(1) + '" height="30" rx="15" style="--hue:' + rightHue + '"/>');
      }
      var leftX = advanced ? axisLeft - 14 : axisLeft - 12 - (poles.left.length * 9.6 + 26) / 2;
      var rightX = advanced ? axisLeft + axisWidth + 14 : axisLeft + axisWidth + 12 + (poles.right.length * 9.6 + 26) / 2;
      row.push('<a href="' + escapeText(dimensionLink) + '"><text class="' + leftClass + '" x="' + leftX.toFixed(1) + '" y="' + (y + 6) + '" text-anchor="' + (advanced ? "end" : "middle") + '">' + leftLabel + "</text></a>");
      row.push('<a href="' + escapeText(dimensionLink) + '"><text class="' + leftClass + '" x="' + rightX.toFixed(1) + '" y="' + (y + 6) + '" text-anchor="' + (advanced ? "start" : "middle") + '">' + rightLabel + "</text></a>");
      var values = chosen.map(function (index) {
        return meta.characters[index].p[dimension];
      });
      var laneOf = lanes(values, axisWidth, range);
      chosen.forEach(function (index, position) {
        var character = meta.characters[index];
        var x = axisLeft + ((values[position] + range) / (2 * range)) * axisWidth;
        var dotY = y + laneOf[position] * 9;
        var left = values[position] < 0;
        var pole = left ? poles.left : poles.right;
        row.push(
          '<circle class="ens-dot" data-who="' + position + '" cx="' + x.toFixed(1) + '" cy="' + dotY.toFixed(1) + '" r="6.5" style="fill:' + colourOf(position) + '">' +
          "<title>" + escapeText(character.n + ": " + Math.abs(values[position]).toFixed(1) + " toward " + pole) + "</title></circle>"
        );
      });
      var group = '<g class="ens-row' + (advanced ? " adv" : "") + '">' + row.join("") + "</g>";
      rows.push(group);
    }
    var ticks = [];
    [-range, -range / 2, 0, range / 2, range].forEach(function (value) {
      var x = axisLeft + ((value + range) / (2 * range)) * axisWidth;
      ticks.push('<text class="ens-tick" x="' + x.toFixed(1) + '" y="14" text-anchor="middle">' + minus(value, 0) + "</text>");
    });
    var height = top + ARCHETYPE_DIMENSIONS * rowHeight;
    var heightAdvanced = top + NAMED * rowHeight + 30;
    // the readout of the character pointed at
    linesHolder.innerHTML =
      '<div class="ens-readout" id="ens-readout"><span class="ens-readout-hint">Point at a dot or a name to see one character.</span></div>' +
      '<svg class="ens-svg basic-only" viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="Characters on the six archetype dimensions">' + ticks.join("") + rows.slice(0, ARCHETYPE_DIMENSIONS).join("") + "</svg>" +
      '<svg class="ens-svg adv" viewBox="0 0 ' + width + " " + heightAdvanced + '" role="img" aria-label="Characters on essential dimensions 1 to 11">' + ticks.join("") + rows.join("").replace(/ class="ens-row adv"/g, ' class="ens-row"') +
      '<text class="ens-tick" x="' + width / 2 + '" y="' + (top + ARCHETYPE_DIMENSIONS * rowHeight + 6) + '" text-anchor="middle">Essential dimensions 7 to 11: complex semantic differentials</text></svg>';
  }

  function drawGrid() {
    var columns = [];
    for (var dimension = 0; dimension < NAMED; dimension++) {
      columns.push(dimension);
    }
    var order = chosen.map(function (index, position) {
      return position;
    });
    if (sortColumn >= 0) {
      order.sort(function (first, second) {
        var difference = meta.characters[chosen[first]].p[sortColumn] - meta.characters[chosen[second]].p[sortColumn];
        return sortDescending ? -difference : difference;
      });
    }
    var head = '<tr><th class="ens-name-head">Character</th>' + columns.map(function (dimension) {
      var poles = polesOf(dimension);
      var mark = sortColumn === dimension ? (sortDescending ? " ↓" : " ↑") : "";
      var words = dimension < ARCHETYPE_DIMENSIONS ? escapeText(poles.left) + " ⇔ " + escapeText(poles.right) : String(dimension + 1);
      var title = escapeText(poles.left + " ⇔ " + poles.right);
      return '<th class="' + (dimension >= ARCHETYPE_DIMENSIONS ? "adv" : "") + '"><button type="button" class="ens-sort" data-column="' + dimension + '" title="' + title + '">' + words + mark + "</button></th>";
    }).join("") + "</tr>";
    var body = order.map(function (position) {
      var index = chosen[position];
      var character = meta.characters[index];
      var cells = columns.map(function (dimension) {
        var value = character.p[dimension];
        var poles = polesOf(dimension);
        var hue = dimension < ARCHETYPE_DIMENSIONS ? "var(--" + cssName(value < 0 ? poles.left : poles.right) + ")" : "var(--dx)";
        var strength = Math.min(70, Math.round(Math.abs(value) * 0.9));
        var title = escapeText(character.n + ": " + Math.abs(value).toFixed(1) + " toward " + (value < 0 ? poles.left : poles.right));
        return '<td class="ens-cell' + (dimension >= ARCHETYPE_DIMENSIONS ? " adv" : "") + '" style="background: color-mix(in srgb, ' + hue + " " + strength + '%, transparent)" title="' + title + '">' + minus(value, 0) + "</td>";
      }).join("");
      return '<tr data-who="' + position + '"><th class="ens-name"><span class="ensemble-swatch" style="background:' + colourOf(position) + '"></span><a href="' + escapeText(address("characters", character.k)) + '">' + escapeText(character.n) + "</a></th>" + cells + "</tr>";
    }).join("");
    gridHolder.innerHTML = '<table class="ens-grid"><thead>' + head + "</thead><tbody>" + body + "</tbody></table>" +
      '<p class="sub ens-grid-note">Negative numbers lean toward the left-hand pole, positive toward the right.<span class="adv"> Columns 7 to 11 are the complex semantic differentials; point at a heading to read it.</span></p>';
  }

  function drawPairs() {
    if (chosen.length < 2) {
      pairsHolder.innerHTML = "";
      return;
    }
    var ready = chosen.every(function (index) {
      return scores[meta.characters[index].k];
    });
    if (!ready) {
      pairsHolder.innerHTML = '<p class="sub">Loading…</p>';
      return;
    }
    var vectors = chosen.map(function (index) {
      return scores[meta.characters[index].k];
    });
    var factor = meta.scale / (meta.scoreScale * meta.scoreScale);
    function similarity(first, second) {
      var total = 0;
      var one = vectors[first];
      var two = vectors[second];
      for (var trait = 0; trait < one.length; trait++) {
        total += one[trait] * two[trait];
      }
      return factor * total;
    }
    var head = "<tr><th></th>" + chosen.map(function (index, position) {
      return '<th class="ens-pair-head" data-who="' + position + '"><span class="ensemble-swatch" style="background:' + colourOf(position) + '"></span><span>' + escapeText(meta.characters[index].n) + "</span></th>";
    }).join("") + "</tr>";
    var body = chosen.map(function (rowIndex, row) {
      var cells = chosen.map(function (columnIndex, column) {
        if (row === column) {
          return '<td class="ens-pair self">—</td>';
        }
        var value = similarity(row, column);
        var colour = value >= 0 ? "var(--cmp-shared)" : "var(--cmp-opposing)";
        var strength = Math.min(85, Math.round(Math.abs(value) * 0.85));
        var link = address("compare") + "?a=" + encodeURIComponent(meta.characters[rowIndex].k) + "&b=" + encodeURIComponent(meta.characters[columnIndex].k);
        var title = escapeText(meta.characters[rowIndex].n + " ⇔ " + meta.characters[columnIndex].n + ": similarity " + minus(value, 1));
        return '<td class="ens-pair" style="background: color-mix(in srgb, ' + colour + " " + strength + '%, transparent)"><a href="' + escapeText(link) + '" title="' + title + '">' + minus(value, 0) + "</a></td>";
      }).join("");
      return '<tr data-who="' + row + '"><th class="ens-name"><span class="ensemble-swatch" style="background:' + colourOf(row) + '"></span>' + escapeText(meta.characters[rowIndex].n) + "</th>" + cells + "</tr>";
    }).join("");
    pairsHolder.innerHTML = '<table class="ens-pairs"><thead>' + head + "</thead><tbody>" + body + "</tbody></table>";
    setHot(hot);
  }

  function draw() {
    drawChips();
    empty.hidden = chosen.length >= 2;
    panels[0].hidden = chosen.length === 0;
    panels[1].hidden = chosen.length === 0;
    panels[2].hidden = chosen.length < 2;
    if (chosen.length === 0) {
      linesHolder.innerHTML = "";
      gridHolder.innerHTML = "";
      pairsHolder.innerHTML = "";
      return;
    }
    drawLines();
    drawGrid();
    drawPairs();
    document.title = (chosen.length <= 4 ? chosen.map(function (index) {
      return meta.characters[index].n;
    }).join(", ") : chosen.length + " characters") + " · Ensemble · The Archetypome";
  }

  // ------------------------------------------------------------------
  // Pointing at one character picks them out everywhere.

  function setHot(position) {
    hot = position;
    var readout = document.getElementById("ens-readout");
    document.querySelectorAll(".ensemblepage [data-who]").forEach(function (element) {
      var mine = String(element.getAttribute("data-who")) === String(position);
      element.classList.toggle("hot", position >= 0 && mine);
      element.classList.toggle("dim", position >= 0 && !mine);
    });
    if (readout) {
      if (position >= 0 && position < chosen.length) {
        var character = meta.characters[chosen[position]];
        var parts = [];
        for (var dimension = 0; dimension < ARCHETYPE_DIMENSIONS; dimension++) {
          var poles = polesOf(dimension);
          var value = character.p[dimension];
          var pole = value < 0 ? poles.left : poles.right;
          parts.push('<span class="parts small"><span class="part a-' + cssName(pole) + '">' + Math.abs(value).toFixed(0) + " " + escapeText(pole) + "</span></span>");
        }
        readout.innerHTML =
          '<span class="ens-readout-name" style="--who:' + colourOf(position) + '"><span class="ensemble-swatch"></span>' + escapeText(character.n) + "</span>" +
          '<span class="ens-readout-story">' + escapeText(character.s) + (character.an ? ' · <span class="alias">' + escapeText(character.an) + "</span>" : "") + "</span>" +
          '<span class="ens-readout-values">' + parts.join("") + "</span>";
      } else {
        readout.innerHTML = '<span class="ens-readout-hint">Point at a dot or a name to see one character.</span>';
      }
    }
  }

  document.addEventListener("mouseover", function (event) {
    var target = event.target.closest ? event.target.closest(".ensemblepage [data-who]") : null;
    if (target) {
      setHot(Number(target.getAttribute("data-who")));
    }
  });
  document.addEventListener("mouseout", function (event) {
    var target = event.target.closest ? event.target.closest(".ensemblepage [data-who]") : null;
    if (target) {
      setHot(-1);
    }
  });

  chips.addEventListener("click", function (event) {
    var button = event.target.closest(".ensemble-remove");
    if (button) {
      remove(Number(button.getAttribute("data-index")));
      setHot(-1);
    }
  });
  gridHolder.addEventListener("click", function (event) {
    var button = event.target.closest(".ens-sort");
    if (!button) {
      return;
    }
    var column = Number(button.getAttribute("data-column"));
    if (sortColumn === column) {
      sortDescending = !sortDescending;
    } else {
      sortColumn = column;
      sortDescending = true;
    }
    drawGrid();
  });
  document.getElementById("ensemble-clear").addEventListener("click", function () {
    chosen = [];
    changed();
  });

  // ------------------------------------------------------------------
  // Search box

  var input = document.getElementById("ensemble-search");
  var results = document.getElementById("ensemble-results");
  function close() {
    results.hidden = true;
    results.innerHTML = "";
  }
  function matches(query) {
    var words = query.toLowerCase().split(/\s+/).filter(Boolean);
    var found = [];
    for (var index = 0; index < meta.characters.length && found.length < 30; index++) {
      var character = meta.characters[index];
      var text = (character.n + " " + character.s).toLowerCase();
      if (words.every(function (word) {
        return text.indexOf(word) >= 0;
      })) {
        found.push(index);
      }
    }
    var first = words[0] || "";
    found.sort(function (one, two) {
      var oneStarts = meta.characters[one].n.toLowerCase().indexOf(first) === 0 ? 0 : 1;
      var twoStarts = meta.characters[two].n.toLowerCase().indexOf(first) === 0 ? 0 : 1;
      return oneStarts - twoStarts || one - two;
    });
    return found;
  }
  function show() {
    var query = input.value.trim();
    if (!query) {
      close();
      return;
    }
    var found = matches(query);
    results.innerHTML = found.length
      ? found.map(function (index) {
        var character = meta.characters[index];
        var already = chosen.indexOf(index) >= 0;
        return '<li><button type="button" data-index="' + index + '"' + (already ? " disabled" : "") + ">" + escapeText(character.n) + ' <span class="from">(' + escapeText(character.s) + ")</span></button></li>";
      }).join("")
      : '<li class="sub">No character found.</li>';
    results.hidden = false;
  }
  input.addEventListener("input", show);
  input.addEventListener("focus", show);
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      var firstButton = results.querySelector("button:not([disabled])");
      if (firstButton) {
        event.preventDefault();
        firstButton.click();
      }
    } else if (event.key === "Escape") {
      close();
    }
  });
  results.addEventListener("click", function (event) {
    var button = event.target.closest("button");
    if (!button) {
      return;
    }
    add(Number(button.getAttribute("data-index")));
    input.value = "";
    close();
    input.focus();
  });
  document.addEventListener("click", function (event) {
    if (!event.target.closest || !event.target.closest('.compare-picker[data-side="add"]')) {
      close();
    }
  });

  // ------------------------------------------------------------------
  // Start from the address.

  try {
    var given = new URL(window.location.href).searchParams.get("c");
    if (given) {
      given.split(",").forEach(function (slug) {
        var index = bySlug[slug.trim()];
        if (index !== undefined && chosen.indexOf(index) < 0 && chosen.length < MAXIMUM) {
          chosen.push(index);
        }
      });
    }
  } catch (error) {
    // start empty
  }
  draw();
  loadAll();
})();
