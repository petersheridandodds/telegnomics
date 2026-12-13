// Character comparison: a map and a list.
//
// The map shows every type (a trait pair, or an essential dimension) as a
// point at the two characters' scores, turned 45 degrees so that "like both"
// is at the top, "unlike both" at the bottom, and the two characters' own
// corners left and right. Every type appears twice, once each way round, so
// the map is symmetric about its centre. Types around the edge are named.
// The list gives the types that contribute most to the similarity: shared
// ones to the right, opposing ones to the left.
//
// Two spaces:
//   traits      raw trait scores x on the trait pairs (vector χ)
//   archetypes  essential trait scores y on the essential dimensions
//               (vector ψ): the same vector, rotated by the SVD, so the
//               similarity and alignment are the same; the map and the
//               list are not.
//
// Similarity is the inner product of the two characters' vectors, scaled so
// that the most similar pair of different characters scores 100. Alignment
// is the cosine of the angle between them.
//
// Two views: basic (plain words) and advanced (the symbols, the offset
// axes with each character's scores, and the reduced major axis fit). With
// view "both", as on the site, both are drawn and the page's Basic and
// Advanced switch shows one: advanced parts carry the class "adv", basic
// parts "basic-only".
//
// This file draws SVG as text and touches no page, so the same code runs in
// the browser (compare.js) and in node (build/compare_figure.js).
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Comparison = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SQRT_HALF = Math.SQRT1_2;
  var LIST_COUNT = 40;

  var SPACES = {
    traits: {
      range: 0.5,
      binSize: 1 / 30,
      tickStep: 0.1,
      tickDigits: 1,
      raw: "x",
      vector: "χ",
      scoreName: "raw trait score",
      listNoun: "traits",
      typeNoun: "trait pairs",
      linkKind: "traits",
      poles: "traits",
    },
    archetypes: {
      range: 6,
      binSize: 0.5,
      tickStep: 1,
      tickDigits: 0,
      raw: "y",
      vector: "ψ",
      scoreName: "essential trait score",
      listNoun: "essential traits",
      typeNoun: "dimensions",
      linkKind: "dimensions",
      poles: "dimensions",
    },
  };

  // Map geometry, in the units of the map's viewBox.
  var MAP = {
    width: 1000,
    height: 1080,
    centreX: 500,
    centreY: 500,
    halfDiagonal: 290,
    axisGap: 44,
  };

  // List geometry.
  var LIST = {
    width: 560,
    top: 78,
    rowHeight: 27,
    centreX: 280,
    halfWidth: 255,
    footer: 104,
  };
  LIST.height = LIST.top + LIST_COUNT * LIST.rowHeight + LIST.footer;

  function spaceOf(name) {
    return SPACES[name] || SPACES.traits;
  }

  function escapeText(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function signed(value, digits) {
    var text = Math.abs(value).toFixed(digits);
    if (value < 0) {
      return "−" + text;
    }
    return "+" + text;
  }

  function plain(value, digits) {
    var text = Math.abs(value).toFixed(digits);
    if (value < 0 && Number(text) !== 0) {
      return "−" + text;
    }
    return text;
  }

  function round(value) {
    return Math.round(value * 10) / 10;
  }

  // Math in SVG text: an italic symbol with an optional subscript.
  function symbol(letter, subscript) {
    var text = '<tspan class="cmp-math">' + letter + "</tspan>";
    if (subscript) {
      text += '<tspan class="cmp-sub" dy="4">' + subscript + '</tspan><tspan dy="-4">​</tspan>';
    }
    return text;
  }

  function bracket(space, first, second) {
    return "⟨" + symbol(space.vector, first) + ", " + symbol(space.vector, second) + "⟩";
  }

  // Parts for one view only. view: "basic", "advanced", or "both".
  function viewer(view) {
    var current = view === "basic" || view === "advanced" ? view : "both";
    return {
      advanced: function (content) {
        if (current === "basic") {
          return "";
        }
        return current === "both" ? '<g class="adv">' + content + "</g>" : content;
      },
      basic: function (content) {
        if (current === "advanced") {
          return "";
        }
        return current === "both" ? '<g class="basic-only">' + content + "</g>" : content;
      },
    };
  }

  // ------------------------------------------------------------------
  // Numbers

  // Share of all pairs of characters below a value, from the quantiles.
  function shareBelow(quantiles, value) {
    var count = quantiles.length;
    if (value <= quantiles[0]) {
      return 0;
    }
    if (value >= quantiles[count - 1]) {
      return 1;
    }
    var low = 0;
    var high = count - 1;
    while (high - low > 1) {
      var middle = (low + high) >> 1;
      if (quantiles[middle] <= value) {
        low = middle;
      } else {
        high = middle;
      }
    }
    var span = quantiles[high] - quantiles[low];
    var within = span > 0 ? (value - quantiles[low]) / span : 0;
    return (low + within) / (count - 1);
  }

  // Everything the two drawings need, from the two characters' scores in
  // one space (spaceName: "traits" or "archetypes").
  function compute(meta, scoresA, scoresB, spaceName) {
    var space = spaceOf(spaceName);
    var poleList = meta[space.poles];
    var count = poleList.length;
    var scale = meta.scoreScale || 1;
    var a = new Array(count);
    var b = new Array(count);
    var product = new Array(count);
    var raw = 0;
    var squaresA = 0;
    var squaresB = 0;
    var shared = 0;
    var opposing = 0;
    var largest = 0;
    for (var index = 0; index < count; index++) {
      a[index] = scoresA[index] / scale;
      b[index] = scoresB[index] / scale;
      product[index] = a[index] * b[index];
      raw += product[index];
      squaresA += a[index] * a[index];
      squaresB += b[index] * b[index];
      if (product[index] > 0) {
        shared += product[index];
      } else {
        opposing += product[index];
      }
      largest = Math.max(largest, Math.abs(product[index]));
    }
    var order = [];
    for (index = 0; index < count; index++) {
      order.push(index);
    }
    order.sort(function (first, second) {
      return Math.abs(product[second]) - Math.abs(product[first]) || first - second;
    });
    var similarity = meta.scale * raw;
    var alignment = squaresA > 0 && squaresB > 0 ? raw / Math.sqrt(squaresA * squaresB) : 0;
    var sigmaA = Math.sqrt(squaresA / count);
    var sigmaB = Math.sqrt(squaresB / count);
    return {
      spaceName: spaceName === "archetypes" ? "archetypes" : "traits",
      count: count,
      a: a,
      b: b,
      product: product,
      largest: largest,
      top: order.slice(0, LIST_COUNT),
      similarity: similarity,
      shared: meta.scale * shared,
      opposing: meta.scale * opposing,
      alignment: alignment,
      similarityShare: shareBelow(meta.similarity.quantiles, similarity),
      alignmentShare: shareBelow(meta.alignment.quantiles, alignment),
      sigmaA: sigmaA,
      sigmaB: sigmaB,
      // Reduced major axis fit through the centre: scoreB = slope * scoreA.
      slope: (raw >= 0 ? 1 : -1) * (sigmaA > 0 ? sigmaB / sigmaA : 1),
    };
  }

  // A type written from one end: orientation 0 has the right-hand (or
  // positive) pole as the positive end, orientation 1 the other.
  function poles(meta, space, index, orientation) {
    var pair = meta[space.poles][index];
    if (orientation === 0) {
      return { negative: pair[0], positive: pair[1], slug: pair[2] };
    }
    return { negative: pair[1], positive: pair[0], slug: pair[3] };
  }

  // ------------------------------------------------------------------
  // Map

  function geometry(space) {
    var scale = MAP.halfDiagonal / (space.range * Math.SQRT2);
    function toScreen(scoreA, scoreB) {
      return {
        x: MAP.centreX + scale * (scoreB - scoreA) * SQRT_HALF,
        y: MAP.centreY - scale * (scoreA + scoreB) * SQRT_HALF,
      };
    }
    return { scale: scale, toScreen: toScreen, range: space.range };
  }

  function path(points, close) {
    var text = "";
    for (var index = 0; index < points.length; index++) {
      text += (index === 0 ? "M" : "L") + round(points[index].x) + " " + round(points[index].y);
    }
    return text + (close ? "Z" : "");
  }

  function convexHull(points) {
    var sorted = points.slice().sort(function (first, second) {
      return first.x - second.x || first.y - second.y;
    });
    function cross(origin, first, second) {
      return (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x);
    }
    var lower = [];
    var index;
    for (index = 0; index < sorted.length; index++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], sorted[index]) <= 0) {
        lower.pop();
      }
      lower.push(sorted[index]);
    }
    var upper = [];
    for (index = sorted.length - 1; index >= 0; index--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], sorted[index]) <= 0) {
        upper.pop();
      }
      upper.push(sorted[index]);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  // Names for the types around the edge of the cloud: walk the convex hull
  // in even steps (a twentieth of the half range) and, at each step, take
  // the outermost unnamed point in a narrow channel across the hull there.
  function edgeLabels(points, frame) {
    var step = (frame.range / 10) * frame.scale;
    var channel = 0.65 * step;
    var offset = step;
    var longest = 4 * step;
    var hull = convexHull(points);
    if (hull.length < 3) {
      return [];
    }
    var closed = hull.concat([hull[0]]);
    var distances = [0];
    var index;
    for (index = 1; index < closed.length; index++) {
      distances.push(distances[index - 1] + Math.hypot(closed[index].x - closed[index - 1].x, closed[index].y - closed[index - 1].y));
    }
    var total = distances[distances.length - 1];
    var steps = Math.max(3, Math.round(total / step));
    var even = [];
    var segment = 0;
    for (index = 0; index <= steps; index++) {
      var along = (total * index) / steps;
      while (segment < distances.length - 2 && distances[segment + 1] < along) {
        segment += 1;
      }
      var span = distances[segment + 1] - distances[segment];
      var within = span > 0 ? (along - distances[segment]) / span : 0;
      even.push({
        x: closed[segment].x + within * (closed[segment + 1].x - closed[segment].x),
        y: closed[segment].y + within * (closed[segment + 1].y - closed[segment].y),
      });
    }
    var used = {};
    var labels = [];
    for (index = 0; index < steps; index++) {
      var middle = { x: (even[index].x + even[index + 1].x) / 2, y: (even[index].y + even[index + 1].y) / 2 };
      var tangentX = even[index + 1].x - even[index].x;
      var tangentY = even[index + 1].y - even[index].y;
      var length = Math.hypot(tangentX, tangentY) || 1;
      tangentX /= length;
      tangentY /= length;
      var normalX = tangentY;
      var normalY = -tangentX;
      if (normalX * (middle.x - MAP.centreX) + normalY * (middle.y - MAP.centreY) < 0) {
        normalX = -normalX;
        normalY = -normalY;
      }
      var best = -1;
      var bestDepth = Infinity;
      for (var candidate = 0; candidate < points.length; candidate++) {
        if (used[candidate]) {
          continue;
        }
        var offsetX = middle.x - points[candidate].x;
        var offsetY = middle.y - points[candidate].y;
        if (Math.abs(offsetX * tangentX + offsetY * tangentY) > channel) {
          continue;
        }
        var depth = offsetX * normalX + offsetY * normalY;
        if (depth < bestDepth) {
          bestDepth = depth;
          best = candidate;
        }
      }
      if (best < 0) {
        continue;
      }
      used[best] = true;
      var anchor = { x: middle.x + offset * normalX, y: middle.y + offset * normalY };
      if (Math.hypot(anchor.x - points[best].x, anchor.y - points[best].y) > longest) {
        continue;
      }
      labels.push({ point: points[best], anchor: anchor, angle: (Math.atan2(normalY, normalX) * 180) / Math.PI });
    }
    return labels;
  }

  // Lines of text stacked about (x, y), turned by rotation degrees. The
  // first line is on top in the text's own frame.
  function stacked(x, y, rows, rotation, className) {
    var lineHeight = 21;
    var start = (-(rows.length - 1) * lineHeight) / 2 + 6;
    var out = '<text class="' + (className || "cmp-corner") + '" text-anchor="middle" transform="translate(' + round(x) + " " + round(y) + ")" + (rotation ? " rotate(" + rotation + ")" : "") + '">';
    for (var row = 0; row < rows.length; row++) {
      out += '<tspan x="0" y="' + round(start + row * lineHeight) + '">' + rows[row] + "</tspan>";
    }
    return out + "</text>";
  }

  function insetDistribution(distribution, value, share, left, top, headings, axisLabel, words, pairs, view) {
    var width = 230;
    var plotTop = top + 66;
    var plotHeight = 54;
    var baseline = plotTop + plotHeight;
    var counts = distribution.counts;
    var most = Math.max.apply(null, counts);
    var parts = [];
    var area = "M" + left + " " + baseline;
    for (var index = 0; index < counts.length; index++) {
      var x = left + (width * (index + 0.5)) / counts.length;
      var y = baseline - (plotHeight * counts[index]) / most;
      area += "L" + round(x) + " " + round(y);
    }
    area += "L" + (left + width) + " " + baseline + "Z";
    parts.push('<path class="cmp-inset-area" d="' + area + '"/>');
    parts.push('<line class="cmp-inset-axis" x1="' + left + '" y1="' + baseline + '" x2="' + (left + width) + '" y2="' + baseline + '"/>');
    var ticks = [distribution.low, 0, distribution.high];
    for (index = 0; index < ticks.length; index++) {
      var tickX = left + (width * (ticks[index] - distribution.low)) / (distribution.high - distribution.low);
      parts.push('<line class="cmp-inset-axis" x1="' + round(tickX) + '" y1="' + baseline + '" x2="' + round(tickX) + '" y2="' + (baseline + 5) + '"/>');
      parts.push('<text class="cmp-small" x="' + round(tickX) + '" y="' + (baseline + 18) + '" text-anchor="middle">' + plain(ticks[index], 0) + "</text>");
    }
    var clamped = Math.max(distribution.low, Math.min(distribution.high, value));
    var markX = left + (width * (clamped - distribution.low)) / (distribution.high - distribution.low);
    parts.push('<line class="cmp-inset-mark" x1="' + round(markX) + '" y1="' + baseline + '" x2="' + round(markX) + '" y2="' + (plotTop - 2) + '"/>');
    parts.push('<path class="cmp-inset-mark-head" d="M' + round(markX - 5) + " " + (plotTop + 4) + "L" + round(markX) + " " + (plotTop - 6) + "L" + round(markX + 5) + " " + (plotTop + 4) + 'Z"/>');
    var percent = 100 * share;
    var sentence = percent < 50 ? words[0] + " than " + (100 - percent).toFixed(1) + "%" : words[1] + " than " + percent.toFixed(1) + "%";
    var centre = left + width / 2;
    var number = ' = <tspan class="cmp-strong">' + plain(value, 2) + "</tspan>";
    parts.push(view.basic('<text class="cmp-inset-title" x="' + centre + '" y="' + (top + 14) + '" text-anchor="middle">' + headings.basic + number + "</text>"));
    parts.push(view.advanced('<text class="cmp-inset-title" x="' + centre + '" y="' + (top + 14) + '" text-anchor="middle">' + headings.advanced + number + "</text>"));
    parts.push('<text class="cmp-inset-text" x="' + centre + '" y="' + (top + 35) + '" text-anchor="middle">' + escapeText(sentence) + "</text>");
    parts.push('<text class="cmp-inset-text" x="' + centre + '" y="' + (top + 52) + '" text-anchor="middle">of ' + escapeText(pairs) + " character pairs</text>");
    parts.push(view.advanced('<text class="cmp-inset-label" x="' + centre + '" y="' + (baseline + 42) + '" text-anchor="middle">' + axisLabel + "</text>"));
    return parts.join("");
  }

  function pairsText(pairs) {
    if (pairs >= 1e6) {
      return (pairs / 1e6).toFixed(1) + " million";
    }
    return String(pairs).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  // The offset axis below one lower edge of the diamond. side "a" is the
  // lower-left edge (character 1's scores), side "b" the lower-right
  // (character 2's).
  function offsetAxis(space, frame, side, name) {
    var range = space.range;
    var normal = side === "a" ? { x: -SQRT_HALF, y: SQRT_HALF } : { x: SQRT_HALF, y: SQRT_HALF };
    function onEdge(value) {
      return side === "a" ? frame.toScreen(value, -range) : frame.toScreen(-range, value);
    }
    function shifted(point, distance) {
      return { x: point.x + distance * normal.x, y: point.y + distance * normal.y };
    }
    var gap = MAP.axisGap;
    var parts = [];
    var start = onEdge(-range);
    var end = onEdge(range);
    // dotted lines from the diamond's corners out to the axis
    parts.push('<path class="cmp-connector" d="' + path([start, shifted(start, gap)], false) + '"/>');
    parts.push('<path class="cmp-connector" d="' + path([end, shifted(end, gap)], false) + '"/>');
    parts.push('<path class="cmp-axis" d="' + path([shifted(start, gap), shifted(end, gap)], false) + '"/>');
    var steps = Math.round((2 * range) / space.tickStep);
    for (var index = 0; index <= steps; index++) {
      var value = -range + index * space.tickStep;
      var base = shifted(onEdge(value), gap);
      var inner = shifted(onEdge(value), gap - 6);
      parts.push('<path class="cmp-axis" d="' + path([base, inner], false) + '"/>');
      var labelPoint = shifted(onEdge(value), gap + 14);
      parts.push('<text class="cmp-tick" text-anchor="middle" x="' + round(labelPoint.x) + '" y="' + round(labelPoint.y + 4) + '">' + plain(value, space.tickDigits) + "</text>");
    }
    var middle = shifted(onEdge(0), gap + 40);
    var rotation = side === "a" ? 45 : -45;
    var title = escapeText(space.scoreName) + " " + symbol(space.raw, side === "a" ? "1" : "2") + " for " + escapeText(name);
    parts.push('<text class="cmp-axis-title" text-anchor="middle" transform="translate(' + round(middle.x) + " " + round(middle.y) + ") rotate(" + rotation + ')">' + title + "</text>");
    return parts.join("");
  }

  // The map, as the inside of an <svg> element.
  //   names: { a: "Buffy Summers", b: "Bella Swan" }
  //   options.link(kind, slug): address of a trait or dimension page, or
  //     nothing for no links
  //   options.view: "basic", "advanced", or "both" (default)
  //   options.marks: "dots" (default) or "cells" (a two-dimensional
  //     histogram, as on the MATLAB cards)
  //   options.rma: true to draw the reduced major axis fit (advanced view
  //     only; off by default)
  function mapInner(meta, result, names, options) {
    options = options || {};
    var view = viewer(options.view);
    var space = spaceOf(result.spaceName);
    var frame = geometry(space);
    var toScreen = frame.toScreen;
    var range = space.range;
    var parts = [];
    var count = result.count;
    var index;

    // The points: every type both ways round.
    var points = [];
    for (index = 0; index < count; index++) {
      var forward = toScreen(result.a[index], result.b[index]);
      points.push({ x: forward.x, y: forward.y, index: index, orientation: 0, product: result.product[index] });
      var backward = toScreen(-result.a[index], -result.b[index]);
      points.push({ x: backward.x, y: backward.y, index: index, orientation: 1, product: result.product[index] });
    }

    // Lines of equal contribution to the similarity.
    parts.push('<g class="cmp-contours">');
    for (var level = 1; level <= 8; level++) {
      var constant = Math.pow((range * level) / 9, 2);
      for (var quadrant = 0; quadrant < 4; quadrant++) {
        var signA = quadrant < 2 ? 1 : -1;
        var signB = quadrant % 2 === 0 ? 1 : -1;
        var curve = [];
        for (var sample = 0; sample <= 40; sample++) {
          var scoreA = constant / range + ((range - constant / range) * sample) / 40;
          curve.push(toScreen(signA * scoreA, (signB * constant) / scoreA));
        }
        parts.push('<path class="cmp-contour" d="' + path(curve, false) + '"/>');
      }
    }
    parts.push("</g>");

    // Frame and the two zero lines.
    var top = toScreen(range, range);
    var bottom = toScreen(-range, -range);
    var left = toScreen(range, -range);
    var right = toScreen(-range, range);
    parts.push('<path class="cmp-frame" d="' + path([top, right, bottom, left], true) + '"/>');
    parts.push('<path class="cmp-zero" d="' + path([toScreen(0, range), toScreen(0, -range)], false) + '"/>');
    parts.push('<path class="cmp-zero" d="' + path([toScreen(range, 0), toScreen(-range, 0)], false) + '"/>');

    var most = 0;
    var logShades = false;
    if (options.marks === "cells") {
      // A two-dimensional histogram.
      var binSize = space.binSize;
      var binCount = Math.round((2 * range) / binSize);
      var bins = {};
      var binOf = function (score) {
        return Math.max(0, Math.min(binCount - 1, Math.floor((score + range) / binSize)));
      };
      for (index = 0; index < count; index++) {
        var both = [[result.a[index], result.b[index]], [-result.a[index], -result.b[index]]];
        for (var way = 0; way < 2; way++) {
          var key = binOf(both[way][0]) + "," + binOf(both[way][1]);
          bins[key] = (bins[key] || 0) + 1;
          most = Math.max(most, bins[key]);
        }
      }
      // shades by count, on a log scale when a few cells hold most of the
      // points (as in archetype space, where most dimensions sit at zero)
      logShades = most > 30;
      var shade = function (cellCount) {
        if (most <= 1) {
          return 1;
        }
        var share = logShades ? Math.log(cellCount) / Math.log(most) : (cellCount - 1) / (most - 1);
        return 0.16 + 0.84 * share;
      };
      parts.push('<g class="cmp-cells">');
      Object.keys(bins).forEach(function (cellKey) {
        var cell = cellKey.split(",");
        var lowA = -range + Number(cell[0]) * binSize;
        var lowB = -range + Number(cell[1]) * binSize;
        var corners = [toScreen(lowA, lowB), toScreen(lowA + binSize, lowB), toScreen(lowA + binSize, lowB + binSize), toScreen(lowA, lowB + binSize)];
        parts.push('<path class="cmp-cell" fill-opacity="' + shade(bins[cellKey]).toFixed(2) + '" d="' + path(corners, true) + '"/>');
      });
      parts.push("</g>");
    } else {
      // One dot per point, as on the ousiograms.
      parts.push('<g class="cmp-dots">');
      for (index = 0; index < points.length; index++) {
        var dotKind = points[index].product >= 0 ? "shared" : "opposing";
        parts.push('<circle class="cmp-dot ' + dotKind + '" cx="' + round(points[index].x) + '" cy="' + round(points[index].y) + '" r="3.2"/>');
      }
      parts.push("</g>");
    }

    // The offset axes, with each character's scores, and the reduced
    // major axis fit: the advanced view.
    var advancedParts = offsetAxis(space, frame, "a", names.a) + offsetAxis(space, frame, "b", names.b);
    if (options.rma === true) {
      var reach = Math.min(range, range / Math.abs(result.slope));
      advancedParts += '<path class="cmp-fit" d="' + path([toScreen(-reach, -reach * result.slope), toScreen(reach, reach * result.slope)], false) + '"/>';
      advancedParts += '<text class="cmp-small" text-anchor="end" x="' + (MAP.width - 24) + '" y="148"><tspan class="cmp-fit-word">—</tspan> RMA fit, slope ' + plain(result.slope, 2) + "</text>";
      advancedParts += '<text class="cmp-small" text-anchor="end" x="' + (MAP.width - 24) + '" y="165">σ₁ = ' + result.sigmaA.toFixed(2) + ", σ₂ = " + result.sigmaB.toFixed(2) + "</text>";
    }
    parts.push(view.advanced(advancedParts));

    // Names around the edge.
    var labels = edgeLabels(points, frame);
    // What the words for the corners and edges must clear: the dots, the
    // names around the edge (their length estimated from their letters),
    // and, in the advanced view, the offset axes.
    var obstacles = points.slice();
    var showsAdvanced = options.view !== "basic";
    var bars = [];
    var leaders = [];
    var texts = [];
    for (index = 0; index < labels.length; index++) {
      var label = labels[index];
      var point = label.point;
      var named = poles(meta, space, point.index, point.orientation);
      var kind = point.product >= 0 ? "shared" : "opposing";
      var outward = Math.abs(label.angle) <= 90;
      var angle = outward ? label.angle : label.angle + 180;
      var barLength = result.largest > 0 ? (170 * Math.abs(point.product)) / result.largest : 0;
      var transform = "translate(" + round(label.anchor.x) + " " + round(label.anchor.y) + ") rotate(" + round(angle) + ")";
      var barX = outward ? 0 : -barLength;
      bars.push('<rect class="cmp-bar ' + kind + '" data-t="' + point.index + '" transform="' + transform + '" x="' + round(barX) + '" y="-8.5" width="' + round(barLength) + '" height="17"/>');
      leaders.push('<line class="cmp-leader" x1="' + round(point.x) + '" y1="' + round(point.y) + '" x2="' + round(label.anchor.x) + '" y2="' + round(label.anchor.y) + '"/>');
      var wording = outward
        ? " " + escapeText(named.negative) + '⇒<tspan class="cmp-strong">' + escapeText(named.positive) + "</tspan>"
        : '<tspan class="cmp-strong">' + escapeText(named.positive) + "</tspan>⇐" + escapeText(named.negative) + " ";
      var text = '<text class="cmp-label" transform="' + transform + '" x="' + (outward ? 3 : -3) + '" y="4.5" text-anchor="' + (outward ? "start" : "end") + '">' + wording + "</text>";
      var address = options.link ? options.link(space.linkKind, named.slug) : "";
      if (address) {
        text = '<a href="' + escapeText(address) + '">' + text + "</a>";
      }
      texts.push('<g class="cmp-edge" data-t="' + point.index + '">' + text + "</g>");
      var reachOut = Math.max(barLength, 7.2 * (named.negative.length + named.positive.length + 2) + 6);
      var normalAngle = (label.angle * Math.PI) / 180;
      for (var piece = 1; piece <= 4; piece++) {
        obstacles.push({
          x: label.anchor.x + ((reachOut * piece) / 4) * Math.cos(normalAngle),
          y: label.anchor.y + ((reachOut * piece) / 4) * Math.sin(normalAngle),
        });
      }
    }
    parts.push('<g class="cmp-bars">' + bars.join("") + "</g>");
    parts.push('<g class="cmp-leaders">' + leaders.join("") + "</g>");
    parts.push('<g class="cmp-labels">' + texts.join("") + "</g>");

    // Markers for the listed types, shown when a row of the list is pointed at.
    parts.push('<g class="cmp-markers">');
    for (index = 0; index < result.top.length; index++) {
      var item = result.top[index];
      var one = toScreen(result.a[item], result.b[item]);
      var other = toScreen(-result.a[item], -result.b[item]);
      parts.push('<g class="cmp-marker" data-t="' + item + '"><circle cx="' + round(one.x) + '" cy="' + round(one.y) + '" r="7"/><circle cx="' + round(other.x) + '" cy="' + round(other.y) + '" r="7"/></g>');
    }
    parts.push("</g>");

    // Words for the four corners and the four edges, arrows above or below.
    var nameA = escapeText(names.a);
    var nameB = escapeText(names.b);
    // Each sits just beyond whatever lies out in its direction (within
    // 25 degrees either side), no nearer than the frame and no further
    // than its place on the full map.
    var halfDiagonal = MAP.halfDiagonal;
    var edgeDistance = halfDiagonal * SQRT_HALF;
    var axisReach = edgeDistance + MAP.axisGap + 64;
    if (showsAdvanced) {
      [-1, 1].forEach(function (sideSign) {
        obstacles.push({ x: MAP.centreX + sideSign * axisReach * SQRT_HALF, y: MAP.centreY + axisReach * SQRT_HALF });
      });
    }
    function placed(angleDegrees, nearest, furthest, clearance) {
      var angle = (angleDegrees * Math.PI) / 180;
      var directionX = Math.cos(angle);
      var directionY = Math.sin(angle);
      var reach = 0;
      for (var which = 0; which < obstacles.length; which++) {
        var offsetX = obstacles[which].x - MAP.centreX;
        var offsetY = obstacles[which].y - MAP.centreY;
        var distance = Math.hypot(offsetX, offsetY);
        if (distance === 0) {
          continue;
        }
        if ((offsetX * directionX + offsetY * directionY) / distance >= Math.cos((25 * Math.PI) / 180)) {
          reach = Math.max(reach, offsetX * directionX + offsetY * directionY);
        }
      }
      var distanceOut = Math.min(furthest, Math.max(nearest, reach + clearance));
      return { x: MAP.centreX + distanceOut * directionX, y: MAP.centreY + distanceOut * directionY };
    }
    var at = placed(-90, halfDiagonal + 40, MAP.centreY - 44, 40);
    parts.push(stacked(at.x, at.y, ["↑", "like", "both"], 0));
    at = placed(90, halfDiagonal + 40, 452, 40);
    parts.push(stacked(at.x, at.y, ["unlike", "both", "↓"], 0));
    at = placed(180, halfDiagonal + 40, MAP.centreX - 52, 40);
    parts.push(stacked(at.x, at.y, ["↑", "like " + nameA, "but unlike " + nameB], -90));
    at = placed(0, halfDiagonal + 40, MAP.centreX - 52, 40);
    parts.push(stacked(at.x, at.y, ["unlike " + nameA, "but like " + nameB, "↓"], -90));
    at = placed(-135, edgeDistance + 40, 470, 40);
    parts.push(stacked(at.x, at.y, ["↑", "like", nameA], -45));
    at = placed(-45, edgeDistance + 40, 470, 40);
    parts.push(stacked(at.x, at.y, ["↑", "like", nameB], 45));
    at = placed(135, edgeDistance + 40, 500, 40);
    parts.push(stacked(at.x, at.y, ["unlike", nameB, "↓"], 45));
    at = placed(45, edgeDistance + 40, 500, 40);
    parts.push(stacked(at.x, at.y, ["unlike", nameA, "↓"], -45));

    // Key to the cells.
    if (options.marks === "cells") {
      var keyX = 28;
      var keyY = 96;
      var keySteps = Math.min(most, 8);
      for (index = 0; index < keySteps; index++) {
        var keyShare = keySteps > 1 ? index / (keySteps - 1) : 1;
        parts.push('<rect class="cmp-cell" fill-opacity="' + (0.16 + 0.84 * keyShare).toFixed(2) + '" x="' + keyX + '" y="' + (keyY + (keySteps - 1 - index) * 16) + '" width="16" height="16"/>');
      }
      parts.push('<text class="cmp-small" x="' + (keyX + 22) + '" y="' + (keyY + 12) + '">' + most + "</text>");
      parts.push('<text class="cmp-small" x="' + (keyX + 22) + '" y="' + (keyY + keySteps * 16 - 3) + '">1</text>');
      parts.push('<text class="cmp-small" x="' + keyX + '" y="' + (keyY - 10) + '">' + space.typeNoun + (logShades ? " (log scale)" : "") + "</text>");
    }

    // Where this pair sits among all pairs.
    var pairs = pairsText(meta.pairs);
    var similarityHeadings = { basic: "Similarity", advanced: bracket(space, "1", "2") };
    var alignmentHeadings = { basic: "Cosine", advanced: "cos " + symbol("θ") };
    var similarityAxis = "Similarity " + bracket(space, "i", "j");
    var alignmentAxis = "Alignment cos " + symbol("θ", "i,j") + " = " + bracket(space, "i", "j") + " / ‖" + symbol(space.vector, "i") + "‖‖" + symbol(space.vector, "j") + "‖";
    parts.push(insetDistribution(meta.similarity, result.similarity, result.similarityShare, 24, 902, similarityHeadings, similarityAxis, ["Less similar", "More similar"], pairs, view));
    parts.push(insetDistribution(meta.alignment, result.alignment, result.alignmentShare, MAP.width - 254, 902, alignmentHeadings, alignmentAxis, ["Less aligned", "More aligned"], pairs, view));
    parts.push('<text class="cmp-small cmp-based" text-anchor="middle" x="' + MAP.centreX + '" y="' + (MAP.height - 12) + '">based on ' + meta.counts.characters.toLocaleString("en-US") + " characters and " + meta.counts.traits + " traits across " + meta.counts.stories + " stories</text>");
    return parts.join("\n");
  }

  // ------------------------------------------------------------------
  // List

  function listInner(meta, result, names, options) {
    options = options || {};
    var view = viewer(options.view);
    var space = spaceOf(result.spaceName);
    var parts = [];
    var centre = LIST.centreX;
    parts.push('<text class="cmp-list-title" text-anchor="middle" x="' + centre + '" y="26">Leading similarity contributions</text>');
    parts.push('<text class="cmp-list-head" text-anchor="end" x="' + (centre - 14) + '" y="58">Opposing ' + escapeText(space.listNoun) + " ↑↓</text>");
    parts.push('<text class="cmp-list-head" text-anchor="start" x="' + (centre + 14) + '" y="58">Shared ' + escapeText(space.listNoun) + " ↑↑</text>");
    for (var position = 0; position < result.top.length; position++) {
      var item = result.top[position];
      var product = result.product[item];
      var y = LIST.top + position * LIST.rowHeight;
      var width = result.largest > 0 ? (0.9 * LIST.halfWidth * Math.abs(product)) / result.largest : 0;
      var row;
      var named;
      if (product >= 0) {
        // written towards the end both characters share
        named = poles(meta, space, item, result.a[item] >= 0 ? 0 : 1);
        row = '<rect class="cmp-bar shared" x="' + centre + '" y="' + y + '" width="' + round(width) + '" height="' + (LIST.rowHeight - 4) + '"/>';
        row += '<text class="cmp-row-text" text-anchor="end" x="' + (LIST.width - 8) + '" y="' + (y + 17) + '">' + escapeText(named.negative) + '⇒<tspan class="cmp-strong">' + escapeText(named.positive) + "</tspan>—" + (position + 1) + "</text>";
      } else {
        // character 1's end on the left, character 2's on the right
        named = poles(meta, space, item, result.a[item] >= 0 ? 1 : 0);
        row = '<rect class="cmp-bar opposing" x="' + round(centre - width) + '" y="' + y + '" width="' + round(width) + '" height="' + (LIST.rowHeight - 4) + '"/>';
        row += '<text class="cmp-row-text" text-anchor="start" x="8" y="' + (y + 17) + '">' + (position + 1) + "—" + escapeText(named.negative) + " ⇔ " + escapeText(named.positive) + "</text>";
      }
      row = '<rect class="cmp-row-hit" x="0" y="' + (y - 2) + '" width="' + LIST.width + '" height="' + LIST.rowHeight + '"/>' + row;
      var address = options.link ? options.link(space.linkKind, named.slug) : "";
      if (address) {
        row = '<a href="' + escapeText(address) + '">' + row + "</a>";
      }
      parts.push('<g class="cmp-row" data-t="' + item + '">' + row + "</g>");
    }
    var foot = LIST.top + LIST_COUNT * LIST.rowHeight + 12;
    var unit = (0.9 * LIST.halfWidth) / 100;
    parts.push('<line class="cmp-list-rule" x1="' + (centre - LIST.halfWidth) + '" y1="' + (foot - 8) + '" x2="' + (centre + LIST.halfWidth) + '" y2="' + (foot - 8) + '"/>');
    parts.push('<rect class="cmp-bar opposing" x="' + round(centre - unit * Math.abs(result.opposing)) + '" y="' + foot + '" width="' + round(unit * Math.abs(result.opposing)) + '" height="24"/>');
    parts.push('<rect class="cmp-bar shared" x="' + centre + '" y="' + foot + '" width="' + round(unit * result.shared) + '" height="24"/>');
    var opposingNumber = " = " + signed(result.opposing, 2);
    var sharedNumber = " = " + signed(result.shared, 2);
    parts.push(view.basic('<text class="cmp-row-text" text-anchor="end" x="' + (centre - 6) + '" y="' + (foot + 17) + '">Opposing' + opposingNumber + "</text>"));
    parts.push(view.basic('<text class="cmp-row-text" text-anchor="start" x="' + (centre + 6) + '" y="' + (foot + 17) + '">Shared' + sharedNumber + "</text>"));
    parts.push(view.advanced('<text class="cmp-row-text" text-anchor="end" x="' + (centre - 6) + '" y="' + (foot + 17) + '">' + bracket(space, "1", "2") + '<tspan class="cmp-sub">↑↓</tspan>' + opposingNumber + "</text>"));
    parts.push(view.advanced('<text class="cmp-row-text" text-anchor="start" x="' + (centre + 6) + '" y="' + (foot + 17) + '">' + bracket(space, "1", "2") + '<tspan class="cmp-sub">↑↑</tspan>' + sharedNumber + "</text>"));
    var totalWidth = unit * Math.abs(result.similarity);
    var totalKind = result.similarity >= 0 ? "shared" : "opposing";
    var totalX = result.similarity >= 0 ? centre : centre - totalWidth;
    parts.push('<rect class="cmp-bar total ' + totalKind + '" x="' + round(totalX) + '" y="' + (foot + 38) + '" width="' + round(totalWidth) + '" height="30"/>');
    parts.push(view.basic('<text class="cmp-list-total" text-anchor="middle" x="' + centre + '" y="' + (foot + 59) + '">Similarity = ' + signed(result.similarity, 2) + "</text>"));
    parts.push(view.advanced('<text class="cmp-list-total" text-anchor="middle" x="' + centre + '" y="' + (foot + 59) + '">Similarity ' + bracket(space, "1", "2") + " = " + signed(result.similarity, 2) + "</text>"));
    return parts.join("\n");
  }

  // ------------------------------------------------------------------
  // Whole figure, for node: header, map, and list in one SVG.

  // Colours and type for a figure that stands alone. On the site, the same
  // class names are styled by compare.css instead.
  var FIGURE_STYLE = [
    "text { font-family: 'Schibsted Grotesk', 'Avenir Next', 'Helvetica Neue', Arial, sans-serif; fill: #1b1a38; }",
    ".cmp-cell { fill: #2f6fb5; stroke: #8c8aa6; stroke-width: 0.25; }",
    ".cmp-dot { fill-opacity: 0.6; stroke: #ffffff; stroke-width: 0.4; }",
    ".cmp-dot.shared { fill: #2f8f57; }",
    ".cmp-dot.opposing { fill: #d9661a; }",
    ".cmp-contour { fill: none; stroke: #1b1a38; stroke-width: 0.6; stroke-dasharray: 1 3; opacity: 0.55; }",
    ".cmp-frame { fill: none; stroke: #8c8aa6; stroke-width: 1; }",
    ".cmp-zero { fill: none; stroke: #3b3a55; stroke-width: 1.5; }",
    ".cmp-axis { fill: none; stroke: #5b5978; stroke-width: 1; }",
    ".cmp-connector { fill: none; stroke: #8c8aa6; stroke-width: 1.2; stroke-dasharray: 2 3; }",
    ".cmp-tick { font-size: 11px; fill: #5b5978; }",
    ".cmp-axis-title { font-size: 15px; fill: #5b5978; }",
    ".cmp-math { font-style: italic; font-family: 'Iowan Old Style', 'Palatino Linotype', Georgia, serif; }",
    ".cmp-sub { font-size: 0.72em; }",
    ".cmp-fit { fill: none; stroke: #e0232e; stroke-width: 1.5; }",
    ".cmp-fit-word { fill: #e0232e; font-weight: 700; }",
    ".cmp-leader { stroke: #8c8aa6; stroke-width: 0.6; }",
    ".cmp-label { font-size: 13px; }",
    ".cmp-strong { font-weight: 700; }",
    ".cmp-bar.shared { fill: #9fd3b0; fill-opacity: 0.5; }",
    ".cmp-bar.opposing { fill: #f7a35c; fill-opacity: 0.45; }",
    ".cmp-bar.total { fill-opacity: 0.8; }",
    ".cmp-marker { display: none; }",
    ".cmp-corner { font-size: 17px; fill: #5b5978; }",
    ".cmp-small { font-size: 12px; fill: #5b5978; }",
    ".cmp-inset-area { fill: #d6d4e4; }",
    ".cmp-inset-axis { stroke: #5b5978; stroke-width: 1; }",
    ".cmp-inset-mark { stroke: #b80148; stroke-width: 1.5; }",
    ".cmp-inset-mark-head { fill: #b80148; }",
    ".cmp-inset-title { font-size: 16px; }",
    ".cmp-inset-text { font-size: 13px; }",
    ".cmp-inset-label { font-size: 14px; }",
    ".cmp-list-title { font-size: 21px; font-weight: 700; font-family: 'Fraunces', 'Iowan Old Style', Georgia, serif; }",
    ".cmp-list-head { font-size: 15px; font-weight: 700; }",
    ".cmp-row-text { font-size: 15px; }",
    ".cmp-row-hit { fill: none; }",
    ".cmp-list-rule { stroke: #8c8aa6; stroke-width: 1; stroke-dasharray: 2 3; }",
    ".cmp-list-total { font-size: 17px; font-weight: 700; }",
    ".cmp-name { font-size: 30px; font-weight: 700; font-family: 'Fraunces', 'Iowan Old Style', Georgia, serif; }",
    ".cmp-story { font-size: 20px; }",
    ".cmp-archetype { font-size: 20px; font-weight: 700; }",
    ".cmp-ratio { font-size: 14px; fill: #5b5978; }",
    ".cmp-versus { font-size: 34px; }",
    ".cmp-box-name { fill: #fbf9c0; }",
    ".cmp-box-archetype { fill: #ffd5d4; }",
    "a text, a tspan { cursor: pointer; }",
  ].join("\n");

  function estimateWidth(text, size, bold) {
    return String(text).length * size * (bold ? 0.53 : 0.5) + 20;
  }

  // characterA and characterB: entries of meta.characters; scoresA and
  // scoresB: their scores in the space named by options.space. The figure
  // is drawn in one view (options.view, default "advanced").
  function figure(meta, characterA, characterB, scoresA, scoresB, options) {
    options = Object.assign({ view: "advanced" }, options || {});
    var result = compute(meta, scoresA, scoresB, options.space);
    var names = { a: characterA.n, b: characterB.n };
    var headHeight = 172;
    var mapSize = 1000;
    var listWidth = 600;
    var width = mapSize + listWidth + 40;
    var height = headHeight + MAP.height;
    var listHeight = height - 30;
    var parts = [];
    parts.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + " " + height + '" width="' + width + '" height="' + height + '" font-family="sans-serif">');
    parts.push("<title>" + escapeText(characterA.n + " versus " + characterB.n + (result.spaceName === "archetypes" ? ", in archetype space" : "")) + "</title>");
    parts.push("<style>" + FIGURE_STYLE + "</style>");
    if (options.background) {
      parts.push('<rect x="0" y="0" width="' + width + '" height="' + height + '" fill="' + escapeText(options.background) + '"/>');
    }
    function side(character, anchorX, anchor) {
      var out = "";
      var direction = anchor === "end" ? -1 : 1;
      function boxed(text, y, size, className, boxClass, bold, address) {
        var boxWidth = estimateWidth(text, size, bold);
        var boxX = direction < 0 ? anchorX - boxWidth : anchorX;
        var block = '<rect class="' + boxClass + '" x="' + round(boxX) + '" y="' + (y - size - 4) + '" width="' + round(boxWidth) + '" height="' + (size + 14) + '"/>';
        var label = '<text class="' + className + '" text-anchor="' + anchor + '" x="' + (anchorX + direction * 9) + '" y="' + y + '">' + escapeText(text) + "</text>";
        if (address) {
          label = '<a href="' + escapeText(address) + '">' + label + "</a>";
        }
        return block + label;
      }
      out += boxed(character.n, 44, 30, "cmp-name", "cmp-box-name", true, options.characterLink ? options.characterLink(character.k) : "");
      out += boxed(character.s, 88, 20, "cmp-story", "cmp-box-name", false, options.storyLink ? options.storyLink(character.ss) : "");
      var archetype = character.a && character.a.length ? character.a.join("-") : "Non-archetype";
      out += boxed(archetype, 128, 20, "cmp-archetype", "cmp-box-archetype", true, options.archetypeLink && character.as ? options.archetypeLink(character.as) : "");
      out += '<text class="cmp-ratio" text-anchor="' + anchor + '" x="' + (anchorX + direction * 9) + '" y="158">Archetype ratio ' + character.r.toFixed(1) + "</text>";
      return out;
    }
    parts.push(side(characterA, 468, "end"));
    parts.push(side(characterB, 532, "start"));
    parts.push('<text class="cmp-versus" text-anchor="middle" x="500" y="46">⇔</text>');
    parts.push('<svg x="0" y="' + headHeight + '" width="' + mapSize + '" height="' + MAP.height + '" viewBox="0 0 ' + MAP.width + " " + MAP.height + '">');
    parts.push(mapInner(meta, result, names, options));
    parts.push("</svg>");
    var scaledListHeight = Math.min(listHeight, (listWidth * LIST.height) / LIST.width);
    parts.push('<svg x="' + (mapSize + 20) + '" y="14" width="' + listWidth + '" height="' + round(scaledListHeight) + '" viewBox="0 0 ' + LIST.width + " " + LIST.height + '" preserveAspectRatio="xMidYMin meet">');
    parts.push(listInner(meta, result, names, options));
    parts.push("</svg>");
    parts.push("</svg>");
    return parts.join("\n");
  }

  return {
    compute: compute,
    mapInner: mapInner,
    listInner: listInner,
    figure: figure,
    spaces: SPACES,
    mapSize: { width: MAP.width, height: MAP.height },
    listSize: { width: LIST.width, height: LIST.height },
    listCount: LIST_COUNT,
    figureStyle: FIGURE_STYLE,
    escapeText: escapeText,
  };
});
