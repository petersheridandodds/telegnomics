// The Ousiome's script, loaded after site.js on every Ousiome page.
//
// Three things live here:
//   1. "Random word", "Random direction", and "Random dimension".
//   2. The ousiogram: every word as a small grey point on one plane of
//      essential meaning, inside the compass ring, with some words labelled.
//   3. The words index, drawn in the browser from the word list.
//
// The ousiogram follows the Archetypome's story ousiogram: the same compass
// ring, cones, labels pushed apart, and "Change plane" selector, with cell
// i–j putting dimension i across and dimension j up (1 power, 2 danger,
// 3 structure). One more view turns the power-danger plane by 45 degrees so
// goodness runs across and aggression up. With 20,000 words, the points are
// drawn on a canvas under the labels instead of as SVG circles. The plane is
// kept in the address (?plane=1-3, ?plane=goodness-aggression), and on the
// ousiogram page so are the labelled words (?words=calm,storm).

(function () {
  "use strict";

  var body = document.body;
  if (body.getAttribute("data-part") !== "ousiome") {
    return;
  }
  var root = body.getAttribute("data-root") || "";
  var offline = body.getAttribute("data-offline") === "true";
  var catalog = window.OUSIOME_CATALOG;
  var pageSuffix = offline ? "index.html" : "";

  // ---- addresses ----

  // spaces and slashes become hyphens, as in build/ousiome_data.py
  function slugOf(word) {
    return word.replace(/[ \/]/g, "-");
  }

  function pageAddress(kind, slug) {
    return root + "ousiome/" + kind + "/" + (slug ? encodeURIComponent(slug) + "/" : "") + pageSuffix;
  }

  function currentSlug() {
    var parts = window.location.pathname.split("/").filter(function (part) {
      return part && part !== "index.html";
    });
    return decodeURIComponent(parts.pop() || "");
  }

  function escapeText(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function decodeBytes(text) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  // ---- the word list, loaded when first needed ----

  var lexicon = null;
  var lexiconWaiting = [];

  function parseLexicon() {
    var source = window.OUSIOME_WORDS;
    var words = source.words.split("\n");
    var lookup = {};
    for (var index = 0; index < words.length; index += 1) {
      lookup[words[index]] = index;
      lookup[slugOf(words[index])] = index;
    }
    lexicon = { words: words, directions: decodeBytes(source.directions), lookup: lookup };
  }

  function withLexicon(then) {
    if (lexicon) {
      then(lexicon);
      return;
    }
    if (window.OUSIOME_WORDS) {
      parseLexicon();
      then(lexicon);
      return;
    }
    lexiconWaiting.push(then);
    if (lexiconWaiting.length > 1) {
      return;
    }
    var script = document.createElement("script");
    script.src = root + "assets/ousiome-words.js";
    script.onload = function () {
      parseLexicon();
      lexiconWaiting.forEach(function (waiting) {
        waiting(lexicon);
      });
      lexiconWaiting = [];
    };
    document.head.appendChild(script);
  }

  // ---- every word's power, danger, and structure ----

  var points = null;

  function loadPoints() {
    if (points || !window.OUSIOME_POINTS) {
      return points;
    }
    var source = window.OUSIOME_POINTS;
    var bytes = decodeBytes(source.components);
    var view = new DataView(bytes.buffer);
    var values = new Float32Array(bytes.length / 2);
    for (var position = 0; position < values.length; position += 1) {
      values[position] = view.getInt16(position * 2, true) / source.scale;
    }
    points = { count: source.count, reach: source.reach, values: values };
    return points;
  }

  // ---- capsules ----

  // A direction's capsule. For a word (index given), the weaker part comes
  // first, as on the word's own page: structure leads unless it is the stronger part.
  function pillsHtml(code, index) {
    var record = catalog.directions[String(code)];
    if (!record) {
      return "";
    }
    var segments = record.segments;
    if (segments.length === 2 && index !== undefined && points) {
      var power = points.values[index * 3];
      var danger = points.values[index * 3 + 1];
      var structure = points.values[index * 3 + 2];
      if (structure * structure > power * power + danger * danger) {
        segments = [segments[1], segments[0]];
      }
    }
    return segments.map(function (segment, position) {
      var classes = "part a-" + segment.colours[0];
      var styles = [];
      if (segment.colours.length === 2) {
        classes += " o-blend";
        styles.push("--mate: var(--" + segment.colours[1] + ")");
      }
      if (position + 1 < segments.length) {
        styles.push("--next: var(--" + segments[position + 1].colours[0] + ")");
      }
      return '<span class="' + classes + '"' + (styles.length ? ' style="' + styles.join("; ") + '"' : "") + ">" + escapeText(segment.text) + "</span>";
    }).join("");
  }

  // ---- Random ----

  var randomButton = document.getElementById("ousiome-random");
  if (randomButton && catalog) {
    randomButton.addEventListener("click", function () {
      var kind = randomButton.getAttribute("data-random-kind") || "words";
      var here = currentSlug();
      function go(slugs) {
        var slug = here;
        while (slug === here && slugs.length > 1) {
          slug = slugs[Math.floor(Math.random() * slugs.length)];
        }
        window.location.href = pageAddress(kind, slug);
      }
      if (kind === "directions") {
        go(catalog.directionOrder.map(function (code) {
          return catalog.directions[String(code)].slug;
        }));
      } else if (kind === "dimensions") {
        go(catalog.dimensions);
      } else {
        withLexicon(function (loaded) {
          go(loaded.words.map(slugOf));
        });
      }
    });
  }

  // =========================================================================
  // The ousiogram

  var plotRoot = document.getElementById("oo-ousiogram");
  var setup = window.OUSIOGRAM;
  if (plotRoot && setup && loadPoints()) {
    startOusiogram();
  }

  function startOusiogram() {
    var svg = document.getElementById("oo-svg");
    var canvas = document.getElementById("oo-canvas");
    var caption = document.getElementById("oo-caption");
    var title = document.getElementById("oo-title");
    var selector = document.getElementById("oo-plane-selector");
    var planeButton = document.getElementById("oo-plane-button");
    var popup = document.getElementById("oo-plane-popup");
    var diagonalButton = document.getElementById("oo-plane-diagonals");
    var castList = document.getElementById("oo-cast");
    var svgNamespace = "http://www.w3.org/2000/svg";
    var diagonalPlane = "goodness-aggression";
    var defaultPlane = setup.plane || "1-2";
    var count = points.count;
    var values = points.values;
    var fullScale = points.reach;
    var members = setup.members.slice();
    var customWords = [];
    var explorer = Boolean(setup.explorer);
    var landmarkSectors = 16;
    var randomWordCount = 12;

    function make(tag, attributes, parent) {
      var element = document.createElementNS(svgNamespace, tag);
      Object.keys(attributes || {}).forEach(function (key) {
        element.setAttribute(key, attributes[key]);
      });
      if (parent) {
        parent.appendChild(element);
      }
      return element;
    }

    // ---- planes ----

    function validPlane(text) {
      if (text === diagonalPlane) {
        return true;
      }
      var match = /^([1-3])-([1-3])$/.exec(text || "");
      return Boolean(match) && match[1] !== match[2];
    }

    // A plane is two directions in power-danger-structure space: one across, one up.
    function planeSpec(plane) {
      if (plane === diagonalPlane) {
        var half = Math.SQRT1_2;
        return { x: [half, -half, 0], y: [half, half, 0], diagonal: true, across: catalog.diagonalNames[0], up: catalog.diagonalNames[1], acrossPoles: catalog.diagonalPoles[0], upPoles: catalog.diagonalPoles[1] };
      }
      var parts = plane.split("-");
      var first = parseInt(parts[0], 10) - 1;
      var second = parseInt(parts[1], 10) - 1;
      var x = [0, 0, 0];
      var y = [0, 0, 0];
      x[first] = 1;
      y[second] = 1;
      return { x: x, y: y, diagonal: false, across: catalog.dimensionNames[first], up: catalog.dimensionNames[second], acrossPoles: catalog.poles[first], upPoles: catalog.poles[second] };
    }

    function project(spec, index) {
      var base = index * 3;
      var power = values[base];
      var danger = values[base + 1];
      var structure = values[base + 2];
      return [
        power * spec.x[0] + danger * spec.x[1] + structure * spec.x[2],
        power * spec.y[0] + danger * spec.y[1] + structure * spec.y[2],
      ];
    }

    // The direction (one of the 26) that a point of the compass stands for in a plane.
    function directionAt(spec, degrees) {
      var radians = degrees * Math.PI / 180;
      var across = Math.cos(radians);
      var up = -Math.sin(radians);
      var code = 0;
      for (var dimension = 0; dimension < 3; dimension += 1) {
        var value = across * spec.x[dimension] + up * spec.y[dimension];
        var digit = Math.abs(value) > 0.35 ? (value > 0 ? 1 : 2) : 0;
        code += digit * Math.pow(3, dimension);
      }
      return catalog.directions[String(code)];
    }

    var currentPlane = defaultPlane;

    function readPlane() {
      try {
        var parameter = new URL(window.location.href).searchParams.get("plane");
        if (validPlane(parameter)) {
          return parameter;
        }
      } catch (error) {
        // fall through to the page's own plane
      }
      return defaultPlane;
    }

    function writeAddress() {
      try {
        var address = new URL(window.location.href);
        if (currentPlane === defaultPlane) {
          address.searchParams.delete("plane");
        } else {
          address.searchParams.set("plane", currentPlane);
        }
        if (explorer) {
          if (customWords.length) {
            address.searchParams.set("words", customWords.map(function (index) {
              return slugOf(lexicon.words[index]);
            }).join(","));
          } else {
            address.searchParams.delete("words");
          }
        }
        window.history.replaceState(null, "", address.toString().replace(/%2C/g, ","));
      } catch (error) {
        // addresses cannot always be rewritten (some local files); the view still changes
      }
    }

    // ---- selector matrix ----

    function planeName(plane) {
      var spec = planeSpec(plane);
      return spec.across + " vs " + spec.up.toLowerCase();
    }

    function drawSelector() {
      var cells = [];
      for (var row = 1; row <= 3; row += 1) {
        for (var column = 1; column <= 3; column += 1) {
          if (row === column) {
            cells.push('<span class="plane-cell empty"></span>');
            continue;
          }
          var plane = row + "-" + column;
          var spec = planeSpec(plane);
          cells.push('<button type="button" class="plane-cell' + (plane === currentPlane ? " on" : "") + '" data-plane="' + plane + '" aria-pressed="' + (plane === currentPlane ? "true" : "false") + '" title="' + spec.across + " across, " + spec.up.toLowerCase() + ' up">' + row + "–" + column + "</button>");
        }
      }
      selector.innerHTML = cells.join("");
      diagonalButton.classList.toggle("on", currentPlane === diagonalPlane);
      diagonalButton.setAttribute("aria-pressed", currentPlane === diagonalPlane ? "true" : "false");
      diagonalButton.title = "Goodness across, aggression up: the power-danger plane turned by 45°";
    }

    function openPopup() {
      popup.hidden = false;
      planeButton.setAttribute("aria-expanded", "true");
      var here = popup.querySelector(".on");
      (here || popup.querySelector("button")).focus();
    }

    function closePopup() {
      if (popup.hidden) {
        return;
      }
      popup.hidden = true;
      planeButton.setAttribute("aria-expanded", "false");
    }

    popup.addEventListener("click", function (event) {
      var button = event.target.closest("[data-plane]");
      if (!button) {
        return;
      }
      setPlane(button.getAttribute("data-plane"));
      closePopup();
    });
    planeButton.addEventListener("click", function () {
      if (popup.hidden) {
        openPopup();
      } else {
        closePopup();
      }
    });
    document.addEventListener("click", function (event) {
      if (!popup.hidden && !popup.contains(event.target) && !planeButton.contains(event.target)) {
        closePopup();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !popup.hidden) {
        closePopup();
        planeButton.focus();
      }
    });

    // ---- compass ring labels ----

    var ringLabels = [];

    function ringEntry(spec, angle) {
      var record = directionAt(spec, angle);
      var lines = record.segments.map(function (segment) {
        return segment.text.toLowerCase();
      });
      var colours = [];
      if (record.segments.length === 2) {
        lines[0] += "-";
        colours = [record.segments[0].colours[0], record.segments[1].colours[0]];
      } else {
        colours = record.segments[0].colours.slice();
      }
      return { angle: angle, lines: lines, colours: colours, href: setup.directionPrefix + record.slug + "/" + setup.pageSuffix };
    }

    function drawLabels(spec) {
      ringLabels = [0, 45, 90, 135, 180, 225, 270, 315].map(function (angle) {
        return ringEntry(spec, angle);
      });
      var across = spec.acrossPoles[0] + " ⇔ " + spec.acrossPoles[1];
      var up = spec.upPoles[0] + " ⇔ " + spec.upPoles[1];
      var text = spec.across + " across (" + across + "), " + spec.up.toLowerCase() + " up (" + up + "). ";
      if (spec.diagonal) {
        text += "This is the power-danger plane turned by 45°. ";
      }
      text += "The grey points are all " + count.toLocaleString() + " words; the alternating wedges are the eight directions of the compass; each number is a word’s distance from the centre in this plane.";
      if (labelsByRank()) {
        text += " Points are labelled by their rank in the list.";
      }
      caption.textContent = text;
    }

    // ---- drawing ----

    function cssColour(name) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    }

    function textWidth(element) {
      try {
        return element.getComputedTextLength();
      } catch (error) {
        return element.textContent.length * 7;
      }
    }

    function labelsByRank() {
      return svg.parentNode.getBoundingClientRect().width < 440 && members.length > 12;
    }

    var hot = -1;
    var geometry = null;
    var shownPlaces = null;
    var animation = null;
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function polar(centre, radius, degrees) {
      var radians = degrees * Math.PI / 180;
      return [centre + radius * Math.cos(radians), centre + radius * Math.sin(radians)];
    }

    function measure() {
      var size = Math.round(svg.parentNode.getBoundingClientRect().width);
      var narrow = size < 440;
      var half = size / 2;
      var cardinalFont = narrow ? 14 : 18;
      var bandHalf = 1.3 * cardinalFont;
      var ringMiddle = half - bandHalf - 2;
      var ringRadius = ringMiddle - bandHalf;
      return {
        size: size,
        narrow: narrow,
        half: half,
        fontSize: narrow ? 11 : 13,
        cardinalFont: cardinalFont,
        ringMiddle: ringMiddle,
        ringRadius: ringRadius,
        reach: ringRadius - 6,
      };
    }

    // Places of every word in the current plane, in plane units.
    function placesFor(spec) {
      var places = new Float32Array(count * 2);
      for (var index = 0; index < count; index += 1) {
        var place = project(spec, index);
        places[index * 2] = place[0];
        places[index * 2 + 1] = place[1];
      }
      return places;
    }

    // The canvas holds the cones of the compass and every word as a point.
    function paintCanvas(places) {
      var ratio = window.devicePixelRatio || 1;
      var size = geometry.size;
      if (canvas.width !== Math.round(size * ratio)) {
        canvas.width = Math.round(size * ratio);
        canvas.height = Math.round(size * ratio);
      }
      var context = canvas.getContext("2d");
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, size, size);
      var half = geometry.half;
      var reach = geometry.reach;
      var coneColours = [cssColour("--og-cone-a"), cssColour("--og-cone-b")];
      for (var cone = 0; cone < 8; cone += 1) {
        var from = (cone * 45 - 22.5) * Math.PI / 180;
        var to = (cone * 45 + 22.5) * Math.PI / 180;
        context.beginPath();
        context.moveTo(half, half);
        context.arc(half, half, reach, from, to);
        context.closePath();
        context.fillStyle = coneColours[cone % 2];
        context.fill();
      }
      context.save();
      context.setLineDash([3, 4]);
      context.strokeStyle = cssColour("--rule");
      context.lineWidth = 1;
      context.beginPath();
      context.arc(half, half, reach, 0, 2 * Math.PI);
      context.stroke();
      context.restore();
      // smaller plots get smaller, fainter points, so the cloud keeps its shape
      var side = Math.max(1.1, Math.min(2.0, reach / 160));
      context.fillStyle = cssColour("--muted");
      context.globalAlpha = Math.max(0.12, Math.min(0.3, reach / 1000));
      var scale = reach / fullScale;
      for (var index = 0; index < count; index += 1) {
        var x = half + places[index * 2] * scale;
        var y = half - places[index * 2 + 1] * scale;
        context.fillRect(x - side / 2, y - side / 2, side, side);
      }
      context.globalAlpha = 1;
    }

    function readsClockwise(angle) {
      return !(angle > 20 && angle < 160);
    }

    function arcPath(centre, radius, from, to, clockwise) {
      var start = polar(centre, radius, from);
      var end = polar(centre, radius, to);
      var sweep = clockwise ? 1 : 0;
      var span = Math.abs(to - from);
      var large = span > 180 ? 1 : 0;
      return "M" + start[0].toFixed(2) + "," + start[1].toFixed(2) + " A" + radius.toFixed(2) + "," + radius.toFixed(2) + " 0 " + large + " " + sweep + " " + end[0].toFixed(2) + "," + end[1].toFixed(2);
    }

    var ringCounter = 0;

    // Each label sits on a curved band, as on the Archetypome's ousiogram. A
    // one-colour band is a pole; a two-colour band is a compass diagonal (one
    // line) or a combination with structure (two lines), blending across the
    // middle of the band.
    function drawRing() {
      var centre = geometry.half;
      var middle = geometry.ringMiddle;
      var baseFont = geometry.cardinalFont;
      var ring = make("g", { class: "og-ring" }, svg);
      var defs = make("defs", {}, ring);
      var prefix = "oo-ring-" + (ringCounter += 1) + "-";
      var fontScale = 1;
      var placed = [];

      function textOnArc(group, content, radius, angle, clockwise, font, id) {
        var from = clockwise ? angle - 80 : angle + 80;
        var to = clockwise ? angle + 80 : angle - 80;
        make("path", { id: id, d: arcPath(centre, radius, from, to, clockwise) }, defs);
        var words = make("text", { class: "og-ring-text", "font-size": font.toFixed(1) }, group);
        var along = make("textPath", { href: "#" + id, startOffset: "50%", "text-anchor": "middle" }, words);
        along.textContent = content;
        try {
          return words.getComputedTextLength();
        } catch (error) {
          return content.length * font * 0.55;
        }
      }

      for (var attempt = 0; attempt < 10; attempt += 1) {
        while (ring.childNodes.length > 1) {
          ring.removeChild(ring.lastChild);
        }
        while (defs.firstChild) {
          defs.removeChild(defs.firstChild);
        }
        placed = ringLabels.map(function (label, position) {
          var clockwise = readsClockwise(label.angle);
          var kind = label.lines.length === 2 ? "corner" : "cardinal";
          var group = make("a", { href: label.href, class: "og-ring-label " + kind }, ring);
          var band = make("path", { class: "og-band" }, group);
          var font = baseFont * fontScale;
          var length;
          var outerWord = 0;
          if (label.lines.length === 2) {
            var outerRadius = clockwise ? middle + 0.12 * font : middle + 1.0 * font;
            var innerRadius = clockwise ? middle - 1.0 * font : middle - 0.12 * font;
            outerWord = clockwise ? 0 : 1;
            var first = textOnArc(group, label.lines[0], clockwise ? outerRadius : innerRadius, label.angle, clockwise, font, prefix + position + "-a");
            var second = textOnArc(group, label.lines[1], clockwise ? innerRadius : outerRadius, label.angle, clockwise, font, prefix + position + "-b");
            length = Math.max(first, second);
          } else {
            var baseline = clockwise ? middle - 0.36 * font : middle + 0.36 * font;
            length = textOnArc(group, label.lines[0], baseline, label.angle, clockwise, font, prefix + position);
          }
          var width = 2.55 * font;
          var halfSpan = (length / 2 + font * 0.3) / middle * 180 / Math.PI;
          var reach = (length / 2 + font * 0.3 + width / 2) / middle * 180 / Math.PI;
          return { label: label, band: band, font: font, width: width, halfSpan: halfSpan, reach: reach, clockwise: clockwise, outerWord: outerWord };
        });
        var widest = 0;
        placed.forEach(function (item) {
          widest = Math.max(widest, item.halfSpan);
        });
        placed.forEach(function (item) {
          item.halfSpan = widest;
          item.reach = widest + item.width / 2 / middle * 180 / Math.PI;
        });
        if (2 * placed[0].reach + 2 <= 45) {
          break;
        }
        fontScale *= 0.94;
      }

      placed.forEach(function (item, position) {
        var label = item.label;
        var from = item.clockwise ? label.angle - item.halfSpan : label.angle + item.halfSpan;
        var to = item.clockwise ? label.angle + item.halfSpan : label.angle - item.halfSpan;
        item.band.setAttribute("d", arcPath(centre, middle, from, to, item.clockwise));
        item.band.setAttribute("stroke-width", item.width.toFixed(1));
        if (label.colours.length === 1) {
          item.band.setAttribute("style", "stroke: color-mix(in srgb, var(--" + label.colours[0] + ") 34%, var(--surface))");
        } else {
          var outerColour = label.colours[item.outerWord];
          var innerColour = label.colours[1 - item.outerWord];
          var outer = middle + item.width / 2;
          var gradientId = prefix + "gradient-" + position;
          var gradient = make("radialGradient", { id: gradientId, gradientUnits: "userSpaceOnUse", cx: centre, cy: centre, r: outer.toFixed(1) }, defs);
          make("stop", { offset: ((middle - 0.25 * item.font) / outer).toFixed(4), style: "stop-color: color-mix(in srgb, var(--" + innerColour + ") 32%, var(--surface))" }, gradient);
          make("stop", { offset: ((middle + 0.25 * item.font) / outer).toFixed(4), style: "stop-color: color-mix(in srgb, var(--" + outerColour + ") 32%, var(--surface))" }, gradient);
          item.band.setAttribute("style", "stroke: url(#" + gradientId + ")");
        }
      });
    }

    // Labels start beside their points, on the side away from the centre, then
    // push apart from each other and from every labelled point, with a spring
    // back toward where they started (as on the Archetypome's ousiogram).
    function placeLabels(items, size, limit) {
      var half = size / 2;
      items.forEach(function (item, position) {
        var dx = item.px - half;
        var dy = item.py - half;
        var side = Math.abs(dx) < 2 ? (position % 2 ? 1 : -1) : Math.sign(dx);
        item.wantX = item.px + side * (item.width / 2 + 9);
        item.wantY = item.py + (Math.abs(dy) < 2 ? 0 : Math.sign(dy) * 2);
        item.cx = item.wantX;
        item.cy = item.wantY;
      });
      var padding = 2;
      var radius = 7;
      for (var step = 0; step < 400; step += 1) {
        for (var first = 0; first < items.length; first += 1) {
          var a = items[first];
          for (var second = first + 1; second < items.length; second += 1) {
            var b = items[second];
            var overlapX = (a.width + b.width) / 2 + padding - Math.abs(a.cx - b.cx);
            var overlapY = (a.height + b.height) / 2 + padding - Math.abs(a.cy - b.cy);
            if (overlapX > 0 && overlapY > 0) {
              if (overlapY < overlapX * 1.6) {
                var pushY = overlapY / 2 + 0.1;
                var downward = a.cy < b.cy || (a.cy === b.cy && first < second) ? -1 : 1;
                a.cy += downward * pushY;
                b.cy -= downward * pushY;
              } else {
                var pushX = overlapX / 2 + 0.1;
                var leftward = a.cx < b.cx ? -1 : 1;
                a.cx += leftward * pushX;
                b.cx -= leftward * pushX;
              }
            }
          }
          for (var third = 0; third < items.length; third += 1) {
            var other = items[third];
            var clearX = a.width / 2 + radius - Math.abs(a.cx - other.px);
            var clearY = a.height / 2 + radius - Math.abs(a.cy - other.py);
            if (clearX > 0 && clearY > 0) {
              if (clearY < clearX) {
                a.cy += (a.cy < other.py ? -1 : 1) * clearY * 0.5;
              } else {
                a.cx += (a.cx < other.px ? -1 : 1) * clearX * 0.5;
              }
            }
          }
          a.cx += (a.wantX - a.cx) * 0.03;
          a.cy += (a.wantY - a.cy) * 0.03;
          var offsetX = a.cx - half;
          var offsetY = a.cy - half;
          var farthest = Math.hypot(Math.abs(offsetX) + a.width / 2, Math.abs(offsetY) + a.height / 2);
          var tries = 0;
          while (farthest > limit && tries < 40) {
            offsetX *= 0.96;
            offsetY *= 0.96;
            farthest = Math.hypot(Math.abs(offsetX) + a.width / 2, Math.abs(offsetY) + a.height / 2);
            tries += 1;
          }
          a.cx = half + offsetX;
          a.cy = half + offsetY;
        }
      }
    }

    // The labelled words, the centre cross, and the compass ring. With hidden
    // set, the labelled words stay out of sight until the class is removed.
    function drawOverlay(spec, hidden) {
      var size = geometry.size;
      var half = geometry.half;
      var fontSize = geometry.fontSize;
      var byRank = labelsByRank();
      svg.setAttribute("viewBox", "0 0 " + size + " " + size);
      svg.setAttribute("width", size);
      svg.setAttribute("height", size);
      while (svg.firstChild) {
        svg.removeChild(svg.firstChild);
      }
      make("line", { x1: half - 14, y1: half, x2: half + 14, y2: half, class: "og-cross" }, svg);
      make("line", { x1: half, y1: half - 14, x2: half, y2: half + 14, class: "og-cross" }, svg);
      var scale = geometry.reach / fullScale;
      var layer = make("g", { class: "og-members" + (hidden ? " moving" : "") }, svg);
      var items = members.map(function (item, position) {
        var place = project(spec, item.index);
        var group = make("g", { class: "og-member" + (item.main ? " main" : ""), "data-member": position }, layer);
        var link = make("a", { href: item.href }, group);
        var line = make("line", { class: "og-leader" }, link);
        var tag = make("g", { class: "og-tag" }, link);
        var box = make("rect", { class: "og-box", rx: 3 }, tag);
        var label = make("text", { class: "og-name", "font-size": fontSize }, tag);
        var distance = Math.round(Math.hypot(place[0], place[1]));
        if (byRank) {
          label.textContent = String(position + 1);
          label.appendChild(make("title", {})).textContent = item.name + ", " + distance;
        } else {
          label.innerHTML = escapeText(item.name) + ' <tspan class="og-distance" font-size="' + (fontSize - 2) + '">' + distance + "</tspan>";
        }
        return {
          line: line,
          box: box,
          label: label,
          href: item.href,
          main: Boolean(item.main),
          px: half + place[0] * scale,
          py: half - place[1] * scale,
          width: textWidth(label) + (byRank ? 6 : 8),
          height: fontSize + 6,
          cx: 0,
          cy: 0,
          wantX: 0,
          wantY: 0,
        };
      });
      placeLabels(items, size, geometry.ringRadius - 1);
      items.forEach(function (item) {
        var left = item.cx - item.width / 2;
        var top = item.cy - item.height / 2;
        item.box.setAttribute("x", left.toFixed(1));
        item.box.setAttribute("y", top.toFixed(1));
        item.box.setAttribute("width", item.width.toFixed(1));
        item.box.setAttribute("height", item.height.toFixed(1));
        item.label.setAttribute("x", (left + 4).toFixed(1));
        item.label.setAttribute("y", (item.cy + fontSize * 0.36).toFixed(1));
        var nearX = Math.max(left, Math.min(item.px, left + item.width));
        var nearY = Math.max(top, Math.min(item.py, top + item.height));
        if (Math.hypot(nearX - item.px, nearY - item.py) > 3) {
          item.line.setAttribute("x1", item.px.toFixed(1));
          item.line.setAttribute("y1", item.py.toFixed(1));
          item.line.setAttribute("x2", nearX.toFixed(1));
          item.line.setAttribute("y2", nearY.toFixed(1));
        } else {
          item.line.remove();
        }
      });
      // dots sit above every label so none is hidden
      var dots = make("g", { class: "og-dots" }, layer);
      items.forEach(function (item, position) {
        var link = make("a", { href: item.href }, dots);
        make("circle", { class: "og-dot" + (item.main ? " main" : ""), "data-member": position, cx: item.px.toFixed(1), cy: item.py.toFixed(1), r: (geometry.narrow ? 4 : 5) + (item.main ? 1.5 : 0) }, link);
      });
      drawRing();
      if (hot >= 0) {
        setHot(hot);
      }
    }

    function draw(animate) {
      geometry = measure();
      if (geometry.size < 50) {
        return;
      }
      var spec = planeSpec(currentPlane);
      drawSelector();
      planeButton.setAttribute("aria-label", "Change plane (now " + planeName(currentPlane) + ")");
      title.textContent = "Ousiogram: " + planeName(currentPlane);
      if (explorer && !customWords.length) {
        members = landmarkMembers(spec);
      }
      if (explorer) {
        drawCast(spec);
      }
      drawLabels(spec);
      var target = placesFor(spec);
      if (animation) {
        window.cancelAnimationFrame(animation);
        animation = null;
      }
      if (!animate || !shownPlaces || reducedMotion) {
        shownPlaces = target;
        paintCanvas(shownPlaces);
        drawOverlay(spec, false);
        return;
      }
      // every point glides from its old place to its new one
      var from = shownPlaces;
      var started = null;
      var duration = 800;
      // the labels wait, hidden, until the points have arrived
      drawOverlay(spec, true);
      function frame(now) {
        if (started === null) {
          started = now;
        }
        var progress = Math.min(1, (now - started) / duration);
        var eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
        var between = new Float32Array(from.length);
        for (var position = 0; position < from.length; position += 1) {
          between[position] = from[position] + (target[position] - from[position]) * eased;
        }
        paintCanvas(between);
        if (progress < 1) {
          animation = window.requestAnimationFrame(frame);
        } else {
          animation = null;
          shownPlaces = target;
          var arrived = svg.querySelector(".og-members");
          if (arrived) {
            arrived.classList.remove("moving");
          }
        }
      }
      shownPlaces = target;
      animation = window.requestAnimationFrame(frame);
    }

    function setPlane(plane) {
      if (!validPlane(plane)) {
        return;
      }
      currentPlane = plane;
      writeAddress();
      draw(true);
    }

    // ---- linking the list and the plot ----

    function setHot(position) {
      hot = position;
      svg.querySelectorAll(".og-member, .og-dot").forEach(function (element) {
        element.classList.toggle("hot", String(element.getAttribute("data-member")) === String(position));
        element.classList.toggle("dim", position >= 0 && String(element.getAttribute("data-member")) !== String(position));
      });
      var group = svg.querySelector('.og-member[data-member="' + position + '"]');
      if (group) {
        group.parentNode.insertBefore(group, group.parentNode.querySelector(".og-dots"));
      }
      if (castList) {
        Array.prototype.forEach.call(castList.children, function (item) {
          item.classList.toggle("hot", item.getAttribute("data-member") === String(position));
        });
      }
    }

    svg.addEventListener("mouseover", function (event) {
      var target = event.target.closest("[data-member]");
      if (target) {
        setHot(parseInt(target.getAttribute("data-member"), 10));
      }
    });
    svg.addEventListener("mouseleave", function () {
      setHot(-1);
    });

    // ---- the ousiogram page: which words are labelled ----

    function wordMember(index) {
      var word = lexicon.words[index];
      return { index: index, name: word, href: setup.wordPrefix + encodeURIComponent(slugOf(word)) + "/" + setup.pageSuffix };
    }

    // The farthest word from the centre in each sector of the plane.
    function landmarkMembers(spec) {
      var width = 360 / landmarkSectors;
      var best = [];
      var bestRadius = [];
      for (var index = 0; index < count; index += 1) {
        var place = project(spec, index);
        var radius = Math.hypot(place[0], place[1]);
        var angle = (Math.atan2(place[1], place[0]) * 180 / Math.PI + 360) % 360;
        var sector = Math.floor(((angle + width / 2) % 360) / width);
        if (bestRadius[sector] === undefined || radius > bestRadius[sector]) {
          bestRadius[sector] = radius;
          best[sector] = index;
        }
      }
      return best.filter(function (index) {
        return index !== undefined;
      }).map(wordMember);
    }

    function drawCast(spec) {
      var ranked = members.map(function (item) {
        var place = project(spec, item.index);
        return { item: item, distance: Math.hypot(place[0], place[1]) };
      }).sort(function (first, second) {
        return second.distance - first.distance;
      });
      members = ranked.map(function (entry) {
        return entry.item;
      });
      castList.innerHTML = ranked.map(function (entry, position) {
        var item = entry.item;
        var remove = customWords.length ? '<button type="button" class="cast-remove" data-remove="' + item.index + '" aria-label="Remove ' + escapeText(item.name) + '" title="Remove">×</button>' : "";
        return '<li data-member="' + position + '"><span class="cast-rank">' + (position + 1) + "</span>"
          + '<a class="cast-name" href="' + escapeText(item.href) + '">' + escapeText(item.name) + "</a>"
          + '<span class="cast-size">' + Math.round(entry.distance) + remove + "</span>"
          + '<div class="cast-archetype"><span class="parts small">' + pillsHtml(lexicon.directions[item.index], item.index) + "</span></div></li>";
      }).join("");
      var note = document.getElementById("oo-cast-note");
      if (note) {
        note.textContent = customWords.length
          ? "Your words, ranked by distance from the centre in this plane. Add more, or go back to the landmarks."
          : "The farthest word from the centre in each of " + landmarkSectors + " directions of this plane. Add any word to label it.";
      }
      if (window.stackCapsules) {
        window.stackCapsules(castList);
      }
    }

    function startExplorer() {
      var form = document.getElementById("oo-add-form");
      var input = document.getElementById("oo-add");
      var suggestions = document.getElementById("oo-suggestions");
      var message = document.getElementById("oo-message");

      function useCustom(indices) {
        var seen = {};
        customWords = indices.filter(function (index) {
          if (seen[index]) {
            return false;
          }
          seen[index] = true;
          return true;
        });
        members = customWords.map(wordMember);
        writeAddress();
        draw(false);
      }

      function addWord(text) {
        var wanted = text.trim().toLowerCase();
        if (!wanted) {
          return;
        }
        var index = lexicon.lookup[wanted];
        if (index === undefined) {
          message.textContent = "“" + wanted + "” is not among the " + count.toLocaleString() + " words.";
          return;
        }
        message.textContent = "";
        input.value = "";
        suggestions.innerHTML = "";
        useCustom(customWords.concat([index]));
      }

      form.addEventListener("submit", function (event) {
        event.preventDefault();
        addWord(input.value);
      });
      input.addEventListener("input", function () {
        var wanted = input.value.trim().toLowerCase();
        message.textContent = "";
        if (wanted.length < 2) {
          suggestions.innerHTML = "";
          return;
        }
        var found = [];
        for (var index = 0; index < lexicon.words.length && found.length < 8; index += 1) {
          if (lexicon.words[index].indexOf(wanted) === 0) {
            found.push(lexicon.words[index]);
          }
        }
        suggestions.innerHTML = found.map(function (word) {
          return '<button type="button" data-word="' + escapeText(word) + '">' + escapeText(word) + "</button>";
        }).join("");
      });
      suggestions.addEventListener("click", function (event) {
        var button = event.target.closest("[data-word]");
        if (button) {
          addWord(button.getAttribute("data-word"));
        }
      });
      document.getElementById("oo-landmarks").addEventListener("click", function () {
        message.textContent = "";
        useCustom([]);
      });
      document.getElementById("oo-random-words").addEventListener("click", function () {
        var chosen = [];
        while (chosen.length < randomWordCount) {
          var index = Math.floor(Math.random() * count);
          if (chosen.indexOf(index) < 0) {
            chosen.push(index);
          }
        }
        message.textContent = "";
        useCustom(chosen);
      });
      castList.addEventListener("click", function (event) {
        var button = event.target.closest("[data-remove]");
        if (button) {
          var removed = parseInt(button.getAttribute("data-remove"), 10);
          useCustom(customWords.filter(function (index) {
            return index !== removed;
          }));
        }
      });
      castList.addEventListener("mouseover", function (event) {
        var item = event.target.closest("[data-member]");
        if (item) {
          setHot(parseInt(item.getAttribute("data-member"), 10));
        }
      });
      castList.addEventListener("mouseleave", function () {
        setHot(-1);
      });
      castList.addEventListener("focusin", function (event) {
        var item = event.target.closest("[data-member]");
        if (item) {
          setHot(parseInt(item.getAttribute("data-member"), 10));
        }
      });
      castList.addEventListener("focusout", function () {
        setHot(-1);
      });

      try {
        var wanted = new URL(window.location.href).searchParams.get("words");
        if (wanted) {
          var unknown = [];
          wanted.split(",").forEach(function (slug) {
            var index = lexicon.lookup[slug.trim().toLowerCase()];
            if (index === undefined) {
              unknown.push(slug);
            } else if (customWords.indexOf(index) < 0) {
              customWords.push(index);
            }
          });
          members = customWords.map(wordMember);
          if (unknown.length) {
            message.textContent = "Not among the " + count.toLocaleString() + " words: " + unknown.join(", ") + ".";
          }
        }
      } catch (error) {
        // no words in the address
      }
    }

    // ---- start ----

    var resizeTimer = null;
    window.addEventListener("resize", function () {
      if (resizeTimer) {
        clearTimeout(resizeTimer);
      }
      resizeTimer = setTimeout(function () {
        draw(false);
      }, 150);
    });
    // the canvas takes its colours from the theme, so it is repainted when the theme changes
    var themeButton = document.getElementById("theme-button");
    if (themeButton) {
      themeButton.addEventListener("click", function () {
        window.setTimeout(function () {
          draw(false);
        }, 0);
      });
    }
    if (window.matchMedia) {
      var scheme = window.matchMedia("(prefers-color-scheme: dark)");
      if (scheme.addEventListener) {
        scheme.addEventListener("change", function () {
          draw(false);
        });
      }
    }

    currentPlane = readPlane();
    if (explorer) {
      withLexicon(function () {
        startExplorer();
        draw(false);
      });
    } else {
      draw(false);
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        draw(false);
      });
    }
  }

  // =========================================================================
  // The words index

  var wordList = document.getElementById("word-list");
  if (wordList && loadPoints()) {
    withLexicon(startWordsIndex);
  }

  function startWordsIndex(loaded) {
    var filter = document.getElementById("word-filter");
    var select = document.getElementById("word-sort");
    var directionSelect = document.getElementById("word-direction");
    var reverseButton = document.getElementById("word-reverse");
    var counter = document.getElementById("word-count");
    var note = document.getElementById("word-note");
    var moreButton = document.getElementById("word-more");
    var words = loaded.words;
    var count = words.length;
    var values = points.values;
    var pageSize = 300;
    var shown = pageSize;
    var reversed = false;
    var notes = {
      name: "Alphabetical. The number is each word’s size: how far it sits from the centre of meaning, where the largest is " + Math.round(maximumSize()) + ".",
      size: "Size: how far each word sits from the centre of meaning.",
      power: "Power: from powerful (positive) to weak (negative).",
      danger: "Danger: from dangerous (positive) to safe (negative).",
      structure: "Structure: from unstructured (positive) to structured (negative).",
      goodness: "Goodness: from good (positive) to bad (negative). Good is powerful and safe.",
      aggression: "Aggression: from aggressive (positive) to gentle (negative). Aggressive is powerful and dangerous.",
    };
    var directionCodes = {};
    Object.keys(catalog.directions).forEach(function (code) {
      directionCodes[catalog.directions[code].slug] = parseInt(code, 10);
    });

    function valueOf(index, key) {
      var power = values[index * 3];
      var danger = values[index * 3 + 1];
      var structure = values[index * 3 + 2];
      if (key === "power") {
        return power;
      }
      if (key === "danger") {
        return danger;
      }
      if (key === "structure") {
        return structure;
      }
      if (key === "goodness") {
        return (power - danger) * Math.SQRT1_2;
      }
      if (key === "aggression") {
        return (power + danger) * Math.SQRT1_2;
      }
      return Math.sqrt(power * power + danger * danger + structure * structure);
    }

    function maximumSize() {
      var largest = 0;
      for (var index = 0; index < count; index += 1) {
        largest = Math.max(largest, valueOf(index, "size"));
      }
      return largest;
    }

    function signed(value) {
      var text = Math.abs(value).toFixed(1);
      if (parseFloat(text) === 0) {
        return text;
      }
      return (value < 0 ? "−" : "+") + text;
    }

    var alphabetical = [];
    for (var position = 0; position < count; position += 1) {
      alphabetical.push(position);
    }
    alphabetical.sort(function (first, second) {
      return words[first] < words[second] ? -1 : (words[first] > words[second] ? 1 : 0);
    });
    var orders = { name: alphabetical };

    function orderFor(key) {
      if (!orders[key]) {
        var keyed = new Float32Array(count);
        for (var index = 0; index < count; index += 1) {
          keyed[index] = valueOf(index, key);
        }
        orders[key] = alphabetical.slice().sort(function (first, second) {
          return keyed[second] - keyed[first];
        });
      }
      return orders[key];
    }

    function readAddress() {
      try {
        var parameters = new URL(window.location.href).searchParams;
        if (notes[parameters.get("sort")]) {
          select.value = parameters.get("sort");
        }
        if (parameters.get("direction") && directionCodes[parameters.get("direction")] !== undefined) {
          directionSelect.value = parameters.get("direction");
        }
        if (parameters.get("q")) {
          filter.value = parameters.get("q");
        }
        reversed = parameters.get("reverse") === "1";
      } catch (error) {
        // keep the defaults
      }
    }

    function writeAddress() {
      try {
        var address = new URL(window.location.href);
        var settings = {
          q: filter.value.trim(),
          sort: select.value === "name" ? "" : select.value,
          direction: directionSelect.value,
          reverse: reversed ? "1" : "",
        };
        Object.keys(settings).forEach(function (name) {
          if (settings[name]) {
            address.searchParams.set(name, settings[name]);
          } else {
            address.searchParams.delete(name);
          }
        });
        window.history.replaceState(null, "", address.toString());
      } catch (error) {
        // the address could not be changed; the list still changes
      }
    }

    function apply() {
      var key = select.value;
      var wanted = filter.value.trim().toLowerCase();
      var direction = directionSelect.value ? directionCodes[directionSelect.value] : null;
      var order = orderFor(key);
      var matched = [];
      for (var position = 0; position < count; position += 1) {
        var index = order[reversed ? count - 1 - position : position];
        if (direction !== null && loaded.directions[index] !== direction) {
          continue;
        }
        if (wanted && words[index].indexOf(wanted) < 0) {
          continue;
        }
        matched.push(index);
      }
      var rows = [];
      var limit = Math.min(shown, matched.length);
      for (var place = 0; place < limit; place += 1) {
        var word = matched[place];
        var number = key === "name" || key === "size" ? valueOf(word, "size").toFixed(1) : signed(valueOf(word, key));
        rows.push('<li><a href="' + pageAddress("words", slugOf(words[word])) + '"><span class="rank">' + (place + 1) + '</span><span class="who">' + escapeText(words[word]) + '</span><span class="meta"><span class="parts small">' + pillsHtml(loaded.directions[word], word) + '</span></span><span class="strength">' + number + "</span></a></li>");
      }
      wordList.innerHTML = rows.join("");
      counter.textContent = matched.length.toLocaleString() + (matched.length === 1 ? " word" : " words");
      note.textContent = notes[key];
      reverseButton.setAttribute("aria-pressed", reversed ? "true" : "false");
      moreButton.hidden = matched.length <= limit;
      moreButton.textContent = "Show " + Math.min(pageSize, matched.length - limit).toLocaleString() + " more";
      writeAddress();
    }

    function restart() {
      shown = pageSize;
      apply();
    }

    filter.addEventListener("input", restart);
    select.addEventListener("change", restart);
    directionSelect.addEventListener("change", restart);
    reverseButton.addEventListener("click", function () {
      reversed = !reversed;
      restart();
    });
    moreButton.addEventListener("click", function () {
      shown += pageSize;
      apply();
    });
    readAddress();
    apply();
  }
})();
