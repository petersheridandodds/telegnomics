// Mappings: the story of the D&D alignment chart, 1953 to the present
// (build/build_mappings.py, page mappings/dungeons-and-dragons/alignment-chart/).
//
// Data come from assets/mappings-evolution-data.js (window.EVOLUTION_DATA), the
// nine charts of the paper's figure (config/mappings/alignment_evolution.json).
//
// One chart stays in place while the steps scroll past; each step morphs it into
// the next edition's chart. A chart is a set of named items, mostly boxes, each
// with a place, a size, a roundness, a fill, an edge, and a label. Between two
// charts, an item in both glides and recolours, a label that changes crossfades,
// and an item in only one fades. The nine cells of the 3 x 3 chart keep their
// names throughout (c00 is Lawful Good, top left; c22 is Chaotic Evil), so the
// three boxes of Chainmail become Original D&D's middle row, and Gygax's four
// corners shrink into the corners of the full chart.
//
// The page ends with all nine charts at once (#evo-composite): a 3 x 3 grid with
// labels on a wide screen; on a narrow one, small charts with no labels, five to
// a row. Each links back to its step.

(function () {
  "use strict";

  var data = window.EVOLUTION_DATA;
  if (!data) {
    return;
  }

  var svgNamespace = "http://www.w3.org/2000/svg";
  var unitSize = 100;          // the chart is 3 x 3 units, drawn 300 x 300
  var chartSide = 3 * unitSize;
  var margin = 6;

  // -------------------------------------------------------------------------
  // helpers

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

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

  function clear(svg) {
    while (svg.firstChild) {
      svg.removeChild(svg.firstChild);
    }
  }

  function parseColour(value) {
    var hex = (value || "#000000").replace("#", "");
    if (hex.length === 3) {
      hex = hex.split("").map(function (digit) {
        return digit + digit;
      }).join("");
    }
    return [0, 2, 4].map(function (start) {
      return parseInt(hex.substr(start, 2), 16);
    });
  }

  function mixColour(first, second, amount) {
    var a = parseColour(first);
    var b = parseColour(second);
    var mixed = a.map(function (value, index) {
      return Math.round(value + (b[index] - value) * amount);
    });
    return "rgb(" + mixed.join(",") + ")";
  }

  function mix(a, b, amount) {
    return a + (b - a) * amount;
  }

  function palette() {
    return {
      box: css("--evo-box") || "#dff2f4",
      pre: css("--evo-pre") || "#ffd5d4",
      edge: css("--evo-edge") || "#2b2b2b",
      ink: css("--evo-ink") || "#262626",
      absent: css("--evo-absent") || "#b3b3b3",
      grid: css("--evo-grid") || "#4d4d4d",
      disc: css("--evo-disc") || "#bfbfbf",
    };
  }

  // -------------------------------------------------------------------------
  // the charts as items

  // an item: kind box, text, or grid; boxes have x, y, w, h (px, y down),
  // round (0 square, 1 circle), boxOpacity, edge (0 or 1), pre (0 blue, 1 pink),
  // absent (0 ink label, 1 grey label), label (lines), lx, ly, size, z

  function box(id, x, y, w, h, props) {
    return Object.assign({ id: id, kind: "box", x: x, y: y, w: w, h: h, round: 0, boxOpacity: 1, edge: 1, pre: 0, absent: 0, label: [], lx: x + w / 2, ly: y + h / 2, size: 15, z: 1 }, props || {});
  }

  // a disc whose area is linear in a count (the largest, Neutral's 222, has radius 29.5),
  // with the count and its share written below
  var discLargestCount = 222;
  var discLargestRadius = 29.5;

  function disc(id, cx, cy, count, total) {
    return {
      id: id,
      kind: "disc",
      cx: cx,
      cy: cy,
      r: discLargestRadius * Math.sqrt(count / discLargestCount),
      text: count + " (" + (100 * count / total).toFixed(1) + "%)",
      z: 3,
    };
  }

  function words(id, x, y, parts, size) {
    return { id: id, kind: "text", x: x, y: y, parts: parts, size: size, z: 2 };
  }

  function itemsFor(chart) {
    var names = data.names;
    var items = [];
    var cellName = function (row, col) {
      var key = row + "," + col;
      return (chart.rename && chart.rename[key]) || names[row][col];
    };
    if (chart.kind === "preDnD") {
      // the coordinates of the paper's figure, y turned to run downward
      items.push(words("title-anderson", 150, 14, [{ t: "1953–: " }, { t: "Three Hearts and Three Lions", i: true }], 14));
      items.push(box("anderson-law", 55, 30, 80, 40, { edge: 0, pre: 1, label: ["LAW"], size: 14 }));
      items.push(box("anderson-chaos", 165, 30, 80, 40, { edge: 0, pre: 1, label: ["CHAOS"], size: 14 }));
      items.push(words("vs-anderson", 150, 50, [{ t: "VS." }], 9));
      items.push(words("title-moorcock", 150, 94, [{ t: "1961–: " }, { t: "Elric of Melniboné", i: true }, { t: " stories" }], 14));
      items.push(box("moorcock-law", 0, 110, 80, 40, { edge: 0, pre: 1, label: ["LAW"], size: 14 }));
      items.push(box("moorcock-balance", 110, 110, 80, 40, { edge: 0, pre: 1, label: ["COSMIC", "BALANCE"], size: 12 }));
      items.push(box("moorcock-chaos", 220, 110, 80, 40, { edge: 0, pre: 1, label: ["CHAOS"], size: 14 }));
      items.push(words("vs-moorcock-1", 95, 130, [{ t: "VS." }], 9));
      items.push(words("vs-moorcock-2", 205, 130, [{ t: "VS." }], 9));
      items.push(words("title-chainmail", 150, 182, [{ t: "1971–: " }, { t: "Chainmail", i: true }, { t: " tabletop game" }], 14));
      items.push(box("c10", 0, 200, 100, 100, { pre: 1, label: ["LAW"] }));
      items.push(box("c11", 100, 200, 100, 100, { label: ["NEUTRAL"] }));
      items.push(box("c12", 200, 200, 100, 100, { pre: 1, label: ["CHAOS"] }));
      return items;
    }
    if (chart.kind === "row") {
      [0, 1, 2].forEach(function (col) {
        items.push(box("c1" + col, col * unitSize, unitSize, unitSize, unitSize, { label: cellName(1, col) }));
      });
      return items;
    }
    if (chart.kind === "corners") {
      // four quadrants, labelled at the corner cells' centres, and a central
      // Neutral two thirds of a quadrant wide: square for Gygax, a circle for Basic
      var half = chartSide / 2;
      [[0, 0], [0, 2], [2, 0], [2, 2]].forEach(function (corner) {
        var row = corner[0];
        var col = corner[1];
        items.push(box("c" + row + col, col === 0 ? 0 : half, row === 0 ? 0 : half, half, half, {
          label: cellName(row, col),
          lx: col * unitSize + unitSize / 2,
          ly: row * unitSize + unitSize / 2,
          z: 0,
        }));
      });
      items.push(box("c11", unitSize, unitSize, unitSize, unitSize, { label: cellName(1, 1), round: chart.neutral_shape === "circle" ? 1 : 0, z: 2 }));
      return items;
    }
    // grid: a dashed grid behind; the alignments an edition lacks are cells with
    // no box and their names in grey
    items.push({ id: "grid", kind: "grid", z: -1 });
    for (var row = 0; row < 3; row++) {
      for (var col = 0; col < 3; col++) {
        var has = chart.board[row][col] === 1;
        var label = cellName(row, col);
        var longest = Math.max.apply(null, label.map(function (line) { return line.length; }));
        var count = chart.counts ? chart.counts[row][col] : null;
        var labelY = row * unitSize + unitSize / 2;
        if (count !== null && count !== undefined) {
          // a counted cell: name at the top, the disc below it, the count at the bottom
          labelY = row * unitSize + (label.length > 1 ? 22 : 16);
          items.push(disc("disc" + row + col, col * unitSize + unitSize / 2, row * unitSize + 52, count, chart.total));
        }
        items.push(box("c" + row + col, col * unitSize, row * unitSize, unitSize, unitSize, {
          label: label,
          ly: labelY,
          size: longest > 8 ? 12.5 : 15,
          boxOpacity: has ? 1 : 0,
          edge: has ? 1 : 0,
          absent: has ? 0 : 1,
        }));
      }
    }
    return items;
  }

  var chartItems = data.charts.map(itemsFor);

  // -------------------------------------------------------------------------
  // blending two charts

  var numberKeys = ["x", "y", "w", "h", "round", "boxOpacity", "edge", "pre", "absent", "lx", "ly", "size"];

  function byId(items) {
    var map = {};
    items.forEach(function (item) {
      map[item.id] = item;
    });
    return map;
  }

  function blend(fromItems, toItems, amount) {
    var from = byId(fromItems);
    var to = byId(toItems);
    var ids = [];
    fromItems.concat(toItems).forEach(function (item) {
      if (ids.indexOf(item.id) < 0) {
        ids.push(item.id);
      }
    });
    return ids.map(function (id) {
      var a = from[id];
      var b = to[id];
      if (a && b) {
        var item = Object.assign({}, b, { opacity: 1 });
        if (a.kind === "box") {
          numberKeys.forEach(function (key) {
            item[key] = mix(a[key], b[key], amount);
          });
          item.z = amount < 0.5 ? a.z : b.z;
          var same = a.label.join("|") === b.label.join("|");
          item.labels = same ? [{ lines: b.label, opacity: 1 }] : [
            { lines: a.label, opacity: Math.max(0, 1 - 2 * amount) },
            { lines: b.label, opacity: Math.max(0, 2 * amount - 1) },
          ];
        }
        return item;
      }
      var only = a || b;
      var shown = Object.assign({}, only, { opacity: a ? 1 - amount : amount });
      if (only.kind === "box") {
        shown.labels = [{ lines: only.label, opacity: 1 }];
      }
      return shown;
    }).sort(function (first, second) {
      return first.z - second.z;
    });
  }

  // -------------------------------------------------------------------------
  // drawing

  function drawChart(svg, items, options) {
    var colours = palette();
    var withLabels = options.labels !== false;
    clear(svg);
    svg.setAttribute("viewBox", [-margin, -margin, chartSide + 2 * margin, chartSide + 2 * margin].join(" "));
    items.forEach(function (item) {
      if (item.opacity <= 0.001) {
        return;
      }
      var group = make("g", { opacity: item.opacity.toFixed(3) }, svg);
      if (item.kind === "grid") {
        for (var k = 0; k <= 3; k++) {
          make("line", { x1: 0, y1: k * unitSize, x2: chartSide, y2: k * unitSize, class: "evo-grid", stroke: colours.grid }, group);
          make("line", { x1: k * unitSize, y1: 0, x2: k * unitSize, y2: chartSide, class: "evo-grid", stroke: colours.grid }, group);
        }
        return;
      }
      if (item.kind === "disc") {
        var growth = options.growth === undefined ? 1 : options.growth;
        if (growth <= 0.001) {
          return;
        }
        make("circle", { cx: item.cx, cy: item.cy, r: (item.r * growth).toFixed(2), fill: colours.disc, "fill-opacity": 0.9 }, group);
        if (withLabels) {
          var countText = make("text", { x: item.cx, y: item.cy + 38, class: "evo-count", "font-size": 12.5, "text-anchor": "middle", fill: colours.ink, opacity: growth.toFixed(3) }, group);
          countText.textContent = item.text;
        }
        return;
      }
      if (item.kind === "text") {
        if (!withLabels) {
          return;
        }
        var line = make("text", { x: item.x, y: item.y + item.size * 0.35, class: "evo-work", "font-size": item.size, "text-anchor": "middle", fill: colours.ink }, group);
        item.parts.forEach(function (part) {
          var span = make("tspan", part.i ? { "font-style": "italic" } : {}, line);
          span.textContent = part.t;
        });
        return;
      }
      var radius = item.round * Math.min(item.w, item.h) / 2;
      if (item.boxOpacity > 0.001) {
        make("rect", {
          x: item.x.toFixed(2),
          y: item.y.toFixed(2),
          width: item.w.toFixed(2),
          height: item.h.toFixed(2),
          rx: radius.toFixed(2),
          ry: radius.toFixed(2),
          fill: mixColour(colours.box, colours.pre, item.pre),
          "fill-opacity": item.boxOpacity.toFixed(3),
          stroke: colours.edge,
          "stroke-opacity": (item.edge * item.boxOpacity).toFixed(3),
          "stroke-width": 1.2,
        }, group);
      }
      if (!withLabels) {
        return;
      }
      var colour = mixColour(colours.ink, colours.absent, item.absent);
      item.labels.forEach(function (label) {
        if (label.opacity <= 0.001) {
          return;
        }
        var lines = label.lines;
        var spacing = item.size * 1.15;
        var top = item.ly - (lines.length - 1) * spacing / 2;
        lines.forEach(function (content, index) {
          var element = make("text", {
            x: item.lx.toFixed(2),
            y: (top + index * spacing + item.size * 0.35).toFixed(2),
            class: "evo-label",
            "font-size": item.size.toFixed(2),
            "text-anchor": "middle",
            fill: colour,
            opacity: label.opacity.toFixed(3),
          }, group);
          element.textContent = content;
        });
      });
    });
  }

  function drawTime(svg, start, end) {
    var axis = data.time_axis;
    var width = 300;
    var barTop = 4;
    var barHeight = 7;
    var span = axis.end - axis.start;
    var xOf = function (year) {
      return (year - axis.start) / span * width;
    };
    clear(svg);
    svg.setAttribute("viewBox", "-12 0 324 28");
    make("rect", { x: 0, y: barTop, width: width, height: barHeight, class: "evo-time-bar" }, svg);
    make("rect", { x: xOf(start).toFixed(2), y: barTop, width: Math.max(1.5, xOf(end + 1) - xOf(start)).toFixed(2), height: barHeight, class: "evo-time-range" }, svg);
    axis.ticks.forEach(function (tick) {
      make("line", { x1: xOf(tick), y1: barTop, x2: xOf(tick), y2: barTop + barHeight + 2, class: "evo-time-tick" }, svg);
      var label = make("text", { x: xOf(tick), y: barTop + barHeight + 12, class: "evo-time-label", "text-anchor": "middle" }, svg);
      label.textContent = String(tick);
    });
  }

  // -------------------------------------------------------------------------
  // the story

  var chartSvg = document.getElementById("evo-chart");
  var timeSvg = document.getElementById("evo-time");
  var titleElement = document.getElementById("evo-title");
  var letterElement = document.getElementById("evo-letter");
  var steps = Array.prototype.slice.call(document.querySelectorAll(".oo-step[data-step]"));
  var redrawers = [];

  if (chartSvg && steps.length) {
    var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var shownFrom = 0;
    var shownTo = 0;
    var shownAmount = 1;
    var shownYears = data.charts[0].years.slice();
    var currentStep = 0;
    var animation = null;

    // the discs of a counted chart (the Monster Manual) grow as its step scrolls
    // past the middle of the screen; they are full size once the step is a little
    // more than half way through, and stay so while the next chart fades them out
    var countedSteps = steps.filter(function (section) {
      var chart = data.charts[parseInt(section.getAttribute("data-step"), 10) - 1];
      return chart && chart.counts;
    });

    var discGrowth = function () {
      if (!countedSteps.length) {
        return 1;
      }
      var rectangle = countedSteps[0].getBoundingClientRect();
      var middle = window.innerHeight / 2;
      var progress = (middle - rectangle.top) / (0.6 * rectangle.height);
      var clamped = Math.max(0, Math.min(1, progress));
      return clamped * clamped * (3 - 2 * clamped);
    };

    var draw = function () {
      drawChart(chartSvg, blend(chartItems[shownFrom], chartItems[shownTo], shownAmount), { labels: true, growth: discGrowth() });
      if (timeSvg) {
        drawTime(timeSvg, shownYears[0], shownYears[1]);
      }
    };

    var ease = function (t) {
      return t * t * (3 - 2 * t);
    };

    var morphTo = function (index, animate) {
      if (animation) {
        window.cancelAnimationFrame(animation);
        animation = null;
      }
      // start from what is on screen: the nearer of the two charts being blended
      var startIndex = shownAmount < 0.5 ? shownFrom : shownTo;
      var startYears = shownYears.slice();
      var endYears = data.charts[index].years;
      shownFrom = startIndex;
      shownTo = index;
      if (reduceMotion || !animate || startIndex === index) {
        shownAmount = 1;
        shownYears = endYears.slice();
        draw();
        return;
      }
      var duration = 1200;
      var started = null;
      var frame = function (now) {
        if (started === null) {
          started = now;
        }
        var t = Math.min(1, (now - started) / duration);
        var s = ease(t);
        shownAmount = s;
        shownYears = [mix(startYears[0], endYears[0], s), mix(startYears[1], endYears[1], s)];
        draw();
        animation = t < 1 ? window.requestAnimationFrame(frame) : null;
      };
      animation = window.requestAnimationFrame(frame);
    };

    var showStep = function (number, animate) {
      if (number === currentStep) {
        return;
      }
      currentStep = number;
      steps.forEach(function (section) {
        section.classList.toggle("active", section.getAttribute("data-step") === String(number));
      });
      var chart = data.charts[number - 1];
      if (titleElement) {
        titleElement.textContent = chart.title;
      }
      if (letterElement) {
        letterElement.textContent = chart.letter;
      }
      try {
        var address = new URL(window.location.href);
        if (number === 1) {
          address.searchParams.delete("step");
        } else {
          address.searchParams.set("step", String(number));
        }
        address.hash = "";
        window.history.replaceState(null, "", address.toString());
      } catch (error) {
        // the step still shows
      }
      morphTo(number - 1, animate);
    };

    var wanted = 1;
    try {
      var parameter = parseInt(new URL(window.location.href).searchParams.get("step"), 10);
      if (parameter >= 1 && parameter <= steps.length) {
        wanted = parameter;
      }
    } catch (error) {
      // start at the first step
    }
    showStep(wanted, false);
    if (wanted > 1) {
      document.getElementById("step-" + wanted).scrollIntoView({ block: "center" });
    }
    if (window.IntersectionObserver) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            showStep(parseInt(entry.target.getAttribute("data-step"), 10), true);
          }
        });
      }, { rootMargin: "-45% 0px -45% 0px" });
      steps.forEach(function (section) {
        observer.observe(section);
      });
    }
    steps.forEach(function (section) {
      section.addEventListener("click", function () {
        showStep(parseInt(section.getAttribute("data-step"), 10), true);
      });
    });
    redrawers.push(draw);

    if (countedSteps.length) {
      var scrollFrame = null;
      window.addEventListener("scroll", function () {
        if (scrollFrame !== null) {
          return;
        }
        scrollFrame = window.requestAnimationFrame(function () {
          scrollFrame = null;
          var rectangle = countedSteps[0].getBoundingClientRect();
          var nearby = rectangle.bottom > -window.innerHeight && rectangle.top < 2 * window.innerHeight;
          if (nearby && !animation) {
            draw();
          }
        });
      }, { passive: true });
    }
  }

  // -------------------------------------------------------------------------
  // the composite: all nine charts, each a link back to its step

  var composite = Array.prototype.slice.call(document.querySelectorAll(".evo-cell"));
  composite.forEach(function (cell) {
    var index = parseInt(cell.getAttribute("data-index"), 10);
    var svg = cell.querySelector("svg");
    var drawCell = function () {
      var narrow = window.matchMedia("(max-width: 699px)").matches;
      var items = chartItems[index].map(function (item) {
        return Object.assign({}, item, { opacity: 1, labels: item.kind === "box" ? [{ lines: item.label, opacity: 1 }] : undefined });
      }).sort(function (first, second) {
        return first.z - second.z;
      });
      drawChart(svg, items, { labels: !narrow });
    };
    redrawers.push(drawCell);
    cell.addEventListener("click", function (event) {
      var target = document.getElementById("step-" + (index + 1));
      if (!target) {
        return;
      }
      event.preventDefault();
      target.scrollIntoView({ behavior: reduceMotionComposite() ? "auto" : "smooth", block: "center" });
    });
  });

  function reduceMotionComposite() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function redrawAll() {
    redrawers.forEach(function (redraw) {
      redraw();
    });
  }

  var resizeTimer = null;
  window.addEventListener("resize", function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(redrawAll, 120);
  });
  if (window.matchMedia) {
    var scheme = window.matchMedia("(prefers-color-scheme: dark)");
    if (scheme.addEventListener) {
      scheme.addEventListener("change", redrawAll);
    }
  }
  new MutationObserver(redrawAll).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  redrawAll();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(redrawAll);
  }
})();
