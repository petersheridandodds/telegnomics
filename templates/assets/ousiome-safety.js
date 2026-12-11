/* The Ousiome's safety-bias page.
   For each corpus the page holds two plots of the power-danger plane: every
   word counted once, and every word counted as often as it is used. The
   build writes the bin counts (window.SAFETY); this script draws them, and
   keeps the chosen corpus in the address (?corpus=jane-austen). Without a
   corpus in the address, the first one is shown. */
(function () {
  "use strict";

  var setup = window.SAFETY;
  if (!setup || !setup.corpora.length) {
    return;
  }

  var SVG = "http://www.w3.org/2000/svg";
  var BAR_REACH = 58;
  var BAR_GAP = 8;
  var MAP_SIDE = 320;
  var MAP_LEFT = BAR_REACH + BAR_GAP + 6;
  var MAP_TOP = BAR_REACH + BAR_GAP + 6;
  var WIDTH = MAP_LEFT + MAP_SIDE + 8;
  var HEIGHT = MAP_TOP + MAP_SIDE + 8;
  var CENTRE_X = MAP_LEFT + MAP_SIDE / 2;
  var CENTRE_Y = MAP_TOP + MAP_SIDE / 2;
  var SHADE_POWER = 0.4;
  // the compass ring: curved bands round the disc, as on the ousiograms
  var RING_FONT = 12.5;
  var BAND_WIDTH = 2.55 * RING_FONT;
  var RING_MIDDLE = MAP_SIDE / 2 - BAND_WIDTH / 2 - 1;
  var DISC_RADIUS = RING_MIDDLE - BAND_WIDTH / 2 - 3;
  var plotCounter = 0;

  function element(name, attributes, parent) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attributes).forEach(function (key) {
      node.setAttribute(key, attributes[key]);
    });
    if (parent) {
      parent.appendChild(node);
    }
    return node;
  }

  // a point at a radius and a compass angle (degrees from east, turning north)
  function polar(radius, angle) {
    var radians = angle * Math.PI / 180;
    return [CENTRE_X + radius * Math.cos(radians), CENTRE_Y - radius * Math.sin(radians)];
  }

  // an arc from one angle to another; clockwise on the screen when the angle falls
  function arcPath(radius, from, to) {
    var start = polar(radius, from);
    var end = polar(radius, to);
    var sweep = to < from ? 1 : 0;
    var large = Math.abs(to - from) > 180 ? 1 : 0;
    return "M" + start[0].toFixed(2) + "," + start[1].toFixed(2) + " A" + radius.toFixed(2) + "," + radius.toFixed(2) + " 0 " + large + " " + sweep + " " + end[0].toFixed(2) + "," + end[1].toFixed(2);
  }

  // Labels on the upper half (east and west included) read clockwise, with
  // their letters standing outward; those on the lower half read the other
  // way, so that every label is upright.
  function drawCompass(svg, prefix) {
    var defs = element("defs", {}, svg);
    var ring = element("g", {"class": "og-ring sb-ring"}, svg);
    var placed = [];
    var font = RING_FONT;
    for (var attempt = 0; attempt < 8; attempt += 1) {
      while (ring.firstChild) {
        ring.removeChild(ring.firstChild);
      }
      while (defs.firstChild) {
        defs.removeChild(defs.firstChild);
      }
      placed = setup.compass.map(function (label, position) {
        var clockwise = label.angle <= 180;
        var group = element("a", {href: label.href, "class": "og-ring-label " + (label.colours.length === 1 ? "cardinal" : "corner")}, ring);
        var band = element("path", {"class": "og-band"}, group);
        var baseline = clockwise ? RING_MIDDLE - 0.36 * font : RING_MIDDLE + 0.36 * font;
        var pathId = prefix + "text-" + position;
        var from = clockwise ? label.angle + 80 : label.angle - 80;
        var to = clockwise ? label.angle - 80 : label.angle + 80;
        element("path", {id: pathId, d: arcPath(baseline, from, to)}, defs);
        var words = element("text", {"class": "og-ring-text", "font-size": font.toFixed(1)}, group);
        var along = element("textPath", {href: "#" + pathId, startOffset: "50%", "text-anchor": "middle"}, words);
        along.textContent = label.text;
        var length;
        try {
          length = words.getComputedTextLength();
        } catch (error) {
          length = label.text.length * font * 0.55;
        }
        var halfSpan = (length / 2 + font * 0.3) / RING_MIDDLE * 180 / Math.PI;
        return {label: label, band: band, clockwise: clockwise, halfSpan: halfSpan};
      });
      var widest = 0;
      placed.forEach(function (item) {
        widest = Math.max(widest, item.halfSpan);
      });
      var capAngle = BAND_WIDTH / 2 / RING_MIDDLE * 180 / Math.PI;
      placed.forEach(function (item) {
        item.halfSpan = widest;
      });
      if (2 * (widest + capAngle) + 2 <= 45) {
        break;
      }
      font *= 0.94;
    }
    placed.forEach(function (item, position) {
      var label = item.label;
      var from = item.clockwise ? label.angle + item.halfSpan : label.angle - item.halfSpan;
      var to = item.clockwise ? label.angle - item.halfSpan : label.angle + item.halfSpan;
      item.band.setAttribute("d", arcPath(RING_MIDDLE, from, to));
      item.band.setAttribute("stroke-width", BAND_WIDTH.toFixed(1));
      if (label.colours.length === 1) {
        item.band.setAttribute("style", "stroke: color-mix(in srgb, var(--" + label.colours[0] + ") 34%, var(--surface))");
      } else {
        // a diagonal blends its two poles across the band, as on the ousiograms
        var outer = RING_MIDDLE + BAND_WIDTH / 2;
        var gradientId = prefix + "gradient-" + position;
        var gradient = element("radialGradient", {id: gradientId, gradientUnits: "userSpaceOnUse", cx: CENTRE_X, cy: CENTRE_Y, r: outer.toFixed(1)}, defs);
        element("stop", {offset: ((RING_MIDDLE - 0.25 * RING_FONT) / outer).toFixed(4), style: "stop-color: color-mix(in srgb, var(--" + label.colours[1] + ") 32%, var(--surface))"}, gradient);
        element("stop", {offset: ((RING_MIDDLE + 0.25 * RING_FONT) / outer).toFixed(4), style: "stop-color: color-mix(in srgb, var(--" + label.colours[0] + ") 32%, var(--surface))"}, gradient);
        item.band.setAttribute("style", "stroke: url(#" + gradientId + ")");
      }
    });
  }

  function draw(holder, counted) {
    var bins = setup.bins;
    var reach = setup.reach;
    var scale = DISC_RADIUS / reach;
    var cell = 2 * DISC_RADIUS / bins;
    var prefix = "sb-plot-" + (plotCounter += 1) + "-";
    var svg = element("svg", {viewBox: "0 0 " + WIDTH + " " + HEIGHT, "class": "sb-plot"});
    holder.textContent = "";
    // in the page before the labels are made, so their text can be measured
    holder.appendChild(svg);

    function xOf(value) {
      return CENTRE_X + value * scale;
    }

    function yOf(value) {
      return CENTRE_Y - value * scale;
    }

    var clipId = prefix + "disc";
    var clip = element("clipPath", {id: clipId}, svg);
    element("circle", {cx: CENTRE_X, cy: CENTRE_Y, r: DISC_RADIUS}, clip);
    element("circle", {"class": "sb-ground", cx: CENTRE_X, cy: CENTRE_Y, r: DISC_RADIUS}, svg);

    // the cells: the stronger, the more words
    var cells = counted.cells;
    var largest = 0;
    var position;
    for (position = 2; position < cells.length; position += 3) {
      largest = Math.max(largest, cells[position]);
    }
    var left = CENTRE_X - DISC_RADIUS;
    var bottom = CENTRE_Y + DISC_RADIUS;
    var cellGroup = element("g", {"class": "sb-cells", "clip-path": "url(#" + clipId + ")"}, svg);
    for (position = 0; position < cells.length; position += 3) {
      var shade = Math.pow(cells[position + 2] / largest, SHADE_POWER);
      element("rect", {
        x: (left + cells[position] * cell).toFixed(2),
        y: (bottom - (cells[position + 1] + 1) * cell).toFixed(2),
        width: (cell + 0.2).toFixed(2),
        height: (cell + 0.2).toFixed(2),
        "fill-opacity": (0.05 + 0.95 * shade).toFixed(3)
      }, cellGroup);
    }

    // the bars on the left: each row added up, safe to dangerous
    var marginal = counted.marginal;
    var tallest = Math.max.apply(null, marginal);
    var barGroup = element("g", {"class": "sb-bars"}, svg);
    marginal.forEach(function (count, row) {
      if (count <= 0) {
        return;
      }
      var length = count / tallest * BAR_REACH;
      element("rect", {
        "class": row < bins / 2 ? "sb-bar-safe" : "sb-bar-dangerous",
        x: (MAP_LEFT - BAR_GAP - length).toFixed(2),
        y: (bottom - (row + 1) * cell + 0.5).toFixed(2),
        width: length.toFixed(2),
        height: Math.max(0.5, cell - 1).toFixed(2)
      }, barGroup);
    });

    // the bars on top: each column added up, weak to powerful
    var powerMarginal = counted.powerMarginal;
    var tallestColumn = Math.max.apply(null, powerMarginal);
    powerMarginal.forEach(function (count, column) {
      if (count <= 0) {
        return;
      }
      var length = count / tallestColumn * BAR_REACH;
      element("rect", {
        "class": column < bins / 2 ? "sb-bar-weak" : "sb-bar-powerful",
        x: (left + column * cell + 0.5).toFixed(2),
        y: (MAP_TOP - BAR_GAP - length).toFixed(2),
        width: Math.max(0.5, cell - 1).toFixed(2),
        height: length.toFixed(2)
      }, barGroup);
    });

    // the two lines through the centre, and the medians
    element("line", {"class": "sb-axis", x1: MAP_LEFT - BAR_GAP - BAR_REACH, x2: CENTRE_X + DISC_RADIUS, y1: CENTRE_Y, y2: CENTRE_Y}, svg);
    element("line", {"class": "sb-axis", x1: CENTRE_X, x2: CENTRE_X, y1: MAP_TOP - BAR_GAP - BAR_REACH, y2: CENTRE_Y + DISC_RADIUS}, svg);
    element("line", {"class": "sb-median", x1: MAP_LEFT - BAR_GAP - BAR_REACH, x2: MAP_LEFT - BAR_GAP + 4, y1: yOf(counted.median[1]), y2: yOf(counted.median[1])}, svg);
    element("line", {"class": "sb-median", x1: xOf(counted.median[0]), x2: xOf(counted.median[0]), y1: MAP_TOP - BAR_GAP - BAR_REACH, y2: MAP_TOP - BAR_GAP + 4}, svg);
    element("circle", {"class": "sb-median-ring", cx: xOf(counted.median[0]), cy: yOf(counted.median[1]), r: 6}, svg);

    drawCompass(svg, prefix);
  }

  var bySlug = {};
  setup.corpora.forEach(function (corpus) {
    bySlug[corpus.slug] = corpus;
  });
  var drawn = {};

  function show(slug) {
    if (!bySlug[slug]) {
      slug = setup.corpora[0].slug;
    }
    Array.prototype.forEach.call(document.querySelectorAll(".sb-corpus"), function (section) {
      section.hidden = section.getAttribute("data-corpus") !== slug;
    });
    Array.prototype.forEach.call(document.querySelectorAll(".sb-choice"), function (choice) {
      var isOn = choice.getAttribute("data-corpus") === slug;
      choice.classList.toggle("on", isOn);
      if (isOn) {
        choice.setAttribute("aria-current", "true");
      } else {
        choice.removeAttribute("aria-current");
      }
    });
    if (!drawn[slug]) {
      Array.prototype.forEach.call(document.querySelectorAll('.sb-map[data-corpus="' + slug + '"]'), function (holder) {
        draw(holder, bySlug[slug][holder.getAttribute("data-count")]);
      });
      drawn[slug] = true;
    }
    return slug;
  }

  function slugInAddress() {
    return new URLSearchParams(window.location.search).get("corpus");
  }

  function choose(slug, scrollToCorpus) {
    var shown = show(slug);
    var address = new URL(window.location.href);
    address.searchParams.set("corpus", shown);
    window.history.pushState(null, "", address.toString());
    if (scrollToCorpus) {
      var chooser = document.getElementById("corpora");
      if (chooser && chooser.getBoundingClientRect().top < 0) {
        chooser.scrollIntoView({block: "start"});
      }
    }
  }

  document.addEventListener("click", function (event) {
    var link = event.target.closest ? event.target.closest("a.sb-choice, a.sb-step") : null;
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    choose(link.getAttribute("data-corpus"), link.classList.contains("sb-step"));
  });

  window.addEventListener("popstate", function () {
    show(slugInAddress());
  });

  show(slugInAddress());
}());
