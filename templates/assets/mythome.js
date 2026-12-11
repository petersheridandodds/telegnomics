// The Mythome: a story's path through the space of meaning, as it is read.
//
// The page is the paper's Figure 9 made interactive, in two layouts:
//
//   Projections (big screens): the power-danger plane as a disc with the
//   compass ring, and each of the plane's four time series set around it as
//   a projection. Each panel's value axis lies along its direction of meaning
//   at the plane's own scale, and narrative time runs outward, so the path
//   traces outward into every panel as the story is read. Goodness comes off
//   to the northeast, aggression to the southeast, power to the north, and
//   danger to the west: the four sides on which each panel reads without
//   being mirrored. Structure, not in the plane, is its own panel below.
//
//   As in the paper: the plane and the five series side by side (Figure 9).
//
// The story's reduced series (window.MYTHOME_STORY, from build/mythome_series.py)
// holds, for each block of 100 tokens, the number of scored words and the sums
// of their five scores. A window of any multiple of 100 tokens is a ratio of
// sums, so the smoothing can change in the page. Windows start at tokens 1,
// 101, 201, ..., as in figtelegnomic_timeseries9017.m.
//
// State in the address: ?t=<token at the window's centre>&window=<tokens>
// &part=<volume-2>&layout=paper&colour=parts&centre=story.
(function () {
  "use strict";

  var SVG = "http://www.w3.org/2000/svg";

  // Random story, on any Mythome page with more than one story.
  var randomButton = document.getElementById("m-random");
  if (randomButton) {
    randomButton.addEventListener("click", function () {
      var addresses = JSON.parse(randomButton.getAttribute("data-stories"));
      var here = window.location.pathname;
      var choices = addresses.filter(function (address) {
        return new URL(address, window.location.href).pathname !== here;
      });
      if (choices.length) {
        window.location.href = choices[Math.floor(Math.random() * choices.length)];
      }
    });
  }

  var page = window.MYTHOME_PAGE;
  var story = window.MYTHOME_STORY;
  if (!page || !story) {
    return;
  }

  var figure = document.getElementById("m-figure");
  var planeSvg = document.getElementById("m-plane");
  var planePlot = planeSvg.parentNode;
  var tip = document.getElementById("m-tip");
  var radialBox = document.getElementById("m-radial");
  var radialCanvas = document.getElementById("m-radial-canvas");
  var radialSvg = document.getElementById("m-radial-svg");
  var radialTip = document.getElementById("m-radial-tip");
  var partsSvg = document.getElementById("m-parts");
  var slider = document.getElementById("m-time");
  var readout = document.getElementById("m-readout");
  var playButton = document.getElementById("m-play");
  var windowSelect = document.getElementById("m-window");
  var colourSelect = document.getElementById("m-colour");
  var centreSelect = document.getElementById("m-centre");
  var layoutButtons = Array.prototype.slice.call(document.querySelectorAll("[data-layout]"));
  var leanText = document.getElementById("m-lean");
  var towardList = document.getElementById("m-words-toward");
  var againstList = document.getElementById("m-words-against");
  var seriesFigures = Array.prototype.slice.call(document.querySelectorAll(".m-series"));
  var stretchButtons = Array.prototype.slice.call(document.querySelectorAll(".m-stretch [data-part]"));

  var keys = page.series.map(function (item) {
    return item.key;
  });
  var POWER = keys.indexOf("power");
  var DANGER = keys.indexOf("danger");
  var RADIAL_MINIMUM_WIDTH = 1000;

  var state = {
    window: page.window,
    index: 0,
    part: "",
    playing: false,
    layout: "radial",
    colour: "continuous",
    centre: "story"
  };
  var computed = null;
  var bins = [];
  var planeView = null;
  var radialView = null;
  var seriesViews = [];

  // ---------------------------------------------------------------------
  // Helpers

  function element(name, attributes, parent) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attributes || {}).forEach(function (key) {
      node.setAttribute(key, attributes[key]);
    });
    if (parent) {
      parent.appendChild(node);
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatNumber(value) {
    return Math.round(value).toLocaleString("en-US");
  }

  function formatScore(value) {
    var text = value.toFixed(1);
    if (text === "-0.0") {
      text = "0.0";
    }
    return value > 0 ? "+" + text : text.replace("-", "−");
  }

  function escapeText(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function pillHtml(name, colours, extraClass) {
    var cssClass = "parts" + (extraClass ? " " + extraClass : "");
    if (colours.length === 1) {
      return '<span class="' + cssClass + '"><span class="part a-' + colours[0] + '">' + escapeText(name) + "</span></span>";
    }
    return '<span class="' + cssClass + '"><span class="part m-blend a-' + colours[0] + '" style="--mate: var(--' + colours[1] + ')">' + escapeText(name) + "</span></span>";
  }

  function cssValue(name) {
    return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function isDark() {
    var chosen = document.documentElement.getAttribute("data-theme");
    if (chosen === "dark") {
      return true;
    }
    if (chosen === "light") {
      return false;
    }
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  // The compass direction nearest an angle in the power-danger plane (degrees,
  // power to the right, danger up).
  function nearestDirection(angle) {
    var best = page.compass[0];
    var bestGap = 360;
    page.compass.forEach(function (direction) {
      var gap = Math.abs(((angle - direction.angle + 540) % 360) - 180);
      if (gap < bestGap) {
        bestGap = gap;
        best = direction;
      }
    });
    return best;
  }

  // ---------------------------------------------------------------------
  // Colour for time
  //
  // Continuous: plasma, a perceptually even scale that runs from dark to
  // light, so earlier and later read as darker and lighter as well as by hue.
  // Light pages drop its palest end, dark pages its darkest, so the whole
  // story stays visible on either. Ten parts: turbo in ten bands, as in the
  // paper (colours in mythome.css). By volume: one hue per part of the story.

  var PLASMA = [
    [0.05873234392399702, 0.02333670892565664, 0.5433401826748754],
    [2.176514634195958, 0.2383834171260182, 0.7539604599784036],
    [-2.689460476458034, -7.455851135738909, 3.110799939717086],
    [6.130348345893603, 42.3461881477227, -28.51885465332158],
    [-11.10743619062271, -82.66631109428045, 60.13984767418263],
    [10.02306557647065, 71.41361770095349, -54.07218655560067],
    [-3.658713842777788, -22.93153465461149, 18.19190778539828]
  ];
  var CONTINUOUS_BINS = 72;
  var PART_HUES = ["#2f6fd6", "#d2463c", "#1f9a5b", "#c4861a", "#8a4fc4", "#1497a8", "#c2408f", "#6b8e23"];

  function plasma(fraction) {
    var channels = [0, 1, 2].map(function (channel) {
      var value = 0;
      for (var power = PLASMA.length - 1; power >= 0; power -= 1) {
        value = value * fraction + PLASMA[power][channel];
      }
      return Math.max(0, Math.min(255, Math.round(value * 255)));
    });
    return "rgb(" + channels.join(",") + ")";
  }

  function timeColour(fraction) {
    var dark = isDark();
    var low = dark ? 0.16 : 0.0;
    var high = dark ? 1.0 : 0.86;
    return plasma(low + (high - low) * fraction);
  }

  // Runs of windows that share one colour: [{ first, last, colour }].
  function makeBins() {
    var count = computed.count;
    var result = [];
    if (state.colour === "parts") {
      for (var epoch = 0; epoch < page.epochs; epoch += 1) {
        result.push({
          first: Math.floor((epoch * count) / page.epochs),
          last: Math.min(count - 1, Math.floor(((epoch + 1) * count) / page.epochs)),
          colour: cssValue("--m-epoch-" + epoch)
        });
      }
    } else if (state.colour === "volumes" && outerParts.length) {
      outerParts.forEach(function (part, position) {
        var start = position === 0 ? 0 : part.time;
        var end = position + 1 < outerParts.length ? outerParts[position + 1].time : story.tokens;
        var first = Math.max(0, Math.min(count - 1, indexOfTime(start)));
        var last = Math.max(0, Math.min(count - 1, indexOfTime(end)));
        if (position === 0) {
          first = 0;
        }
        if (position + 1 === outerParts.length) {
          last = count - 1;
        }
        result.push({ first: first, last: last, colour: PART_HUES[position % PART_HUES.length] });
      });
    } else {
      for (var bin = 0; bin < CONTINUOUS_BINS; bin += 1) {
        result.push({
          first: Math.floor((bin * count) / CONTINUOUS_BINS),
          last: Math.min(count - 1, Math.floor(((bin + 1) * count) / CONTINUOUS_BINS)),
          colour: timeColour((bin + 0.5) / CONTINUOUS_BINS)
        });
      }
    }
    return result;
  }

  // ---------------------------------------------------------------------
  // Numbers: windows from block sums

  function compute(windowTokens) {
    var block = story.block;
    var width = Math.round(windowTokens / block);
    var counts = story.blocks.count;
    var scale = story.blocks.sum_scale;
    var totalBlocks = Math.floor(story.tokens / block);
    var windowCount = totalBlocks - width + 1;
    var values = keys.map(function () {
      return new Float64Array(windowCount);
    });
    var times = new Float64Array(windowCount);
    var runningCount = 0;
    var running = keys.map(function () {
      return 0;
    });
    var sums = keys.map(function (key) {
      return story.blocks.sums[key];
    });
    for (var position = 0; position < width; position += 1) {
      runningCount += counts[position];
      for (var key = 0; key < keys.length; key += 1) {
        running[key] += sums[key][position];
      }
    }
    for (var start = 0; start < windowCount; start += 1) {
      if (start > 0) {
        runningCount += counts[start + width - 1] - counts[start - 1];
        for (var other = 0; other < keys.length; other += 1) {
          running[other] += sums[other][start + width - 1] - sums[other][start - 1];
        }
      }
      for (var each = 0; each < keys.length; each += 1) {
        values[each][start] = running[each] / scale / runningCount;
      }
      times[start] = start * block + windowTokens / 2 + 0.5;
    }
    // One span for all five series (the paper uses 0.20 for all), each
    // centred on its own middle, so slopes compare across panels.
    var largest = 0;
    var middles = values.map(function (series) {
      var low = Infinity;
      var high = -Infinity;
      for (var index = 0; index < series.length; index += 1) {
        low = Math.min(low, series[index]);
        high = Math.max(high, series[index]);
      }
      largest = Math.max(largest, high - low);
      return (low + high) / 2;
    });
    return {
      count: windowCount,
      values: values,
      times: times,
      span: Math.ceil((largest * 1.08) / 2.5) * 2.5,
      middles: middles
    };
  }

  function indexOfTime(token) {
    var index = Math.round((token - state.window / 2 - 0.5) / story.block);
    return Math.max(0, Math.min(computed.count - 1, index));
  }

  // ---------------------------------------------------------------------
  // Parts of the story: headings

  var headingsByLevel = {};
  page.levels.forEach(function (level) {
    headingsByLevel[level.level] = story.headings.filter(function (heading) {
      return heading.level === level.level;
    });
  });
  var outerLevel = page.levels[0].level;
  var outerParts = headingsByLevel[outerLevel] || [];

  function headingAt(level, token) {
    var list = headingsByLevel[level] || [];
    var found = null;
    for (var index = 0; index < list.length; index += 1) {
      if (list[index].time <= token) {
        found = list[index];
      } else {
        break;
      }
    }
    return found;
  }

  function partRange(part) {
    if (!part) {
      return [0, story.tokens];
    }
    var number = parseInt(part.split("-").pop(), 10);
    var start = outerParts[number - 1];
    if (!start) {
      return [0, story.tokens];
    }
    var next = outerParts[number];
    return [start.time, next ? next.time : story.tokens];
  }

  function stretchIndices() {
    var range = partRange(state.part);
    var first = 0;
    while (first < computed.count - 1 && computed.times[first] < range[0]) {
      first += 1;
    }
    var last = computed.count - 1;
    while (last > 0 && computed.times[last] > range[1]) {
      last -= 1;
    }
    return [first, Math.max(first, last)];
  }

  // The windows to draw in colour: from the start of the chosen stretch (or
  // the story) up to the cursor.
  function drawnRange() {
    var range = stretchIndices();
    return [state.part ? range[0] : 0, state.index];
  }

  // ---------------------------------------------------------------------
  // Layout

  function radialFits() {
    return figure.clientWidth >= RADIAL_MINIMUM_WIDTH;
  }

  function currentLayout() {
    return state.layout === "radial" && radialFits() ? "radial" : "paper";
  }

  function showLayout() {
    var layout = currentLayout();
    figure.setAttribute("data-layout", layout);
    layoutButtons.forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-layout") === layout ? "true" : "false");
    });
    var toggle = document.querySelector(".m-layout");
    if (toggle) {
      toggle.hidden = !radialFits();
    }
  }

  // =====================================================================
  // The projections layout

  // Each panel: the direction of its positive pole in the plane (degrees,
  // power right, danger up), and the two sides it may sit on, time running
  // out at right angles to its values. Goodness sits to the northeast; for
  // the others, the page tries both sides and keeps the arrangement that
  // leaves the largest disc. Every label is drawn upright, so a panel on
  // either side reads the same way.
  var PANELS = [
    { key: "goodness", along: -45, sides: [45] },
    { key: "power", along: 0, sides: [90, -90] },
    { key: "aggression", along: 45, sides: [-45, 135] },
    { key: "danger", along: 90, sides: [180, 0] }
  ];
  // Where each pole colour points in the plane (degrees, power right, danger up).
  var POLE_ANGLES = { hero: 0, demon: 90, fool: 180, angel: -90 };

  function unit(degrees) {
    var radians = (degrees * Math.PI) / 180;
    return [Math.cos(radians), -Math.sin(radians)];
  }

  function seriesInfo(key) {
    return page.series[keys.indexOf(key)];
  }

  // Every arrangement of sides: one choice per panel.
  function arrangements() {
    var result = [[]];
    PANELS.forEach(function (panel) {
      var next = [];
      result.forEach(function (partial) {
        panel.sides.forEach(function (side) {
          next.push(partial.concat([side]));
        });
      });
      result = next;
    });
    return result;
  }

  // How far each projection reaches either way from the centre (data units).
  function projectionRanges(centre) {
    var xs = computed.values[POWER];
    var ys = computed.values[DANGER];
    return PANELS.map(function (panel) {
      var alongMath = [Math.cos((panel.along * Math.PI) / 180), Math.sin((panel.along * Math.PI) / 180)];
      var low = Infinity;
      var high = -Infinity;
      for (var index = 0; index < computed.count; index += 1) {
        var value = (xs[index] - centre[0]) * alongMath[0] + (ys[index] - centre[1]) * alongMath[1];
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
      var pad = (high - low) * 0.06 + 0.5;
      if (centre[0] === 0 && centre[1] === 0) {
        low = Math.min(low, 0);
        high = Math.max(high, 0);
      }
      return { alongMath: alongMath, low: low - pad, high: high + pad };
    });
  }

  // Layout in pixels for a given disc radius and arrangement: the panels'
  // places, and the box around everything, relative to the plane's centre.
  function radialGeometry(radius, scale, ranges, sides) {
    var band = Math.max(30, Math.min(42, radius * 0.13));
    var gap = 14;
    var panels = PANELS.map(function (panel, position) {
      var range = ranges[position];
      var lowPixels = range.low * scale;
      var highPixels = range.high * scale;
      return {
        key: panel.key,
        along: unit(panel.along),
        out: unit(sides[position]),
        alongMath: range.alongMath,
        low: lowPixels,
        high: highPixels,
        base: radius + band + gap,
        // Time runs a little further than the disc is wide.
        length: Math.max(radius * 1.2, 0.8 * (highPixels - lowPixels))
      };
    });
    // Push each panel out along its own time axis until it clears the
    // panels already placed. Moving along its time axis keeps it a projection.
    panels.forEach(function (panel, position) {
      for (var attempt = 0; attempt < 400; attempt += 1) {
        var clash = false;
        for (var other = 0; other < position; other += 1) {
          if (overlaps(corners(panel, 10), corners(panels[other], 10))) {
            clash = true;
          }
        }
        if (!clash) {
          break;
        }
        panel.base += 4;
      }
    });
    var box = { left: -radius - band, right: radius + band, top: -radius - band, bottom: radius + band };
    panels.forEach(function (panel) {
      corners(panel, 72).forEach(function (point) {
        box.left = Math.min(box.left, point[0]);
        box.right = Math.max(box.right, point[0]);
        box.top = Math.min(box.top, point[1]);
        box.bottom = Math.max(box.bottom, point[1]);
      });
    });
    return { radius: radius, band: band, panels: panels, box: box };
  }

  // A panel's four corners on the screen (relative to the plane's centre),
  // with a margin around it.
  function corners(panel, margin) {
    var points = [];
    [[panel.low - margin, panel.base - margin], [panel.high + margin, panel.base - margin], [panel.high + margin, panel.base + panel.length + margin], [panel.low - margin, panel.base + panel.length + margin]].forEach(function (pair) {
      points.push([pair[0] * panel.along[0] + pair[1] * panel.out[0], pair[0] * panel.along[1] + pair[1] * panel.out[1]]);
    });
    return points;
  }

  // Two convex shapes overlap unless some edge separates them.
  function overlaps(first, second) {
    var shapes = [first, second];
    for (var shape = 0; shape < 2; shape += 1) {
      var points = shapes[shape];
      for (var index = 0; index < points.length; index += 1) {
        var next = points[(index + 1) % points.length];
        var normal = [next[1] - points[index][1], points[index][0] - next[0]];
        var range = shapes.map(function (each) {
          var low = Infinity;
          var high = -Infinity;
          each.forEach(function (point) {
            var value = point[0] * normal[0] + point[1] * normal[1];
            low = Math.min(low, value);
            high = Math.max(high, value);
          });
          return [low, high];
        });
        if (range[0][1] < range[1][0] || range[1][1] < range[0][0]) {
          return false;
        }
      }
    }
    return true;
  }

  function drawRadial() {
    var width = radialBox.clientWidth;
    if (!width) {
      return;
    }
    var heightBudget = Math.max(900, window.innerHeight - 40);
    var xs = computed.values[POWER];
    var ys = computed.values[DANGER];
    var centre = [0, 0];
    if (state.centre === "story") {
      var low = [Infinity, Infinity];
      var high = [-Infinity, -Infinity];
      for (var index = 0; index < computed.count; index += 1) {
        low = [Math.min(low[0], xs[index]), Math.min(low[1], ys[index])];
        high = [Math.max(high[0], xs[index]), Math.max(high[1], ys[index])];
      }
      centre = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2];
    }
    var reach = 0;
    for (var each = 0; each < computed.count; each += 1) {
      reach = Math.max(reach, Math.hypot(xs[each] - centre[0], ys[each] - centre[1]));
    }
    reach *= 1.06;

    // The largest disc for which everything fits the width and the height,
    // over every arrangement of the panels' sides.
    var ranges = projectionRanges(centre);
    var best = null;
    arrangements().forEach(function (sides) {
      var radius = 260;
      var trial = null;
      // The arrangement is chosen on a fixed frame (13 wide to 10 high), so it
      // stays the same from one screen to another; only its size changes.
      for (var attempt = 0; attempt < 40; attempt += 1) {
        trial = radialGeometry(radius, radius / reach, ranges, sides);
        var fit = Math.min(1300 / (trial.box.right - trial.box.left), 1000 / (trial.box.bottom - trial.box.top));
        if (fit > 0.995 && fit < 1.01) {
          break;
        }
        radius = Math.max(100, Math.min(460, radius * Math.min(fit, 1.2)));
      }
      if (!best || trial.radius > best.radius) {
        best = trial;
        best.sides = sides;
      }
    });
    // Then the largest disc for which that arrangement fits this screen.
    var radius = best.radius;
    var geometry = null;
    for (var resize = 0; resize < 40; resize += 1) {
      geometry = radialGeometry(radius, radius / reach, ranges, best.sides);
      var screenFit = Math.min(width / (geometry.box.right - geometry.box.left), heightBudget / (geometry.box.bottom - geometry.box.top));
      if (screenFit > 0.995 && screenFit < 1.01) {
        break;
      }
      radius = Math.max(100, Math.min(560, radius * Math.min(screenFit, 1.2)));
    }
    var scale = radius / reach;
    geometry = radialGeometry(radius, scale, ranges, best.sides);
    var box = geometry.box;
    var height = Math.ceil(box.bottom - box.top);
    var origin = [(width - (box.right - box.left)) / 2 - box.left, -box.top];

    radialBox.style.height = height + "px";
    var ratio = window.devicePixelRatio || 1;
    radialCanvas.width = Math.round(width * ratio);
    radialCanvas.height = Math.round(height * ratio);
    radialCanvas.style.width = width + "px";
    radialCanvas.style.height = height + "px";
    clear(radialSvg);
    radialSvg.setAttribute("viewBox", "0 0 " + width + " " + height);
    radialSvg.style.height = height + "px";

    function toX(power) {
      return origin[0] + (power - centre[0]) * scale;
    }

    function toY(danger) {
      return origin[1] - (danger - centre[1]) * scale;
    }

    radialView = {
      width: width,
      height: height,
      ratio: ratio,
      origin: origin,
      centre: centre,
      scale: scale,
      radius: radius,
      geometry: geometry,
      toX: toX,
      toY: toY
    };
    radialView.background = paintRadialBackground();
    drawRadialLabels();
    paintRadial();
  }

  // Everything that does not move: the disc, its cones, the panels' frames
  // and grids, and every path faint. Kept on its own canvas.
  function paintRadialBackground() {
    var view = radialView;
    var canvas = document.createElement("canvas");
    canvas.width = radialCanvas.width;
    canvas.height = radialCanvas.height;
    var context = canvas.getContext("2d");
    context.scale(view.ratio, view.ratio);
    var ink = cssValue("--ink");
    var grid = cssValue("--m-grid");
    var axis = cssValue("--m-axis");
    var coneA = cssValue("--og-cone-a");
    var coneB = cssValue("--og-cone-b");
    var surface = cssValue("--surface");
    var muted = cssValue("--muted");

    // The disc and the eight cones of the compass around the centre of meaning.
    var cx = view.origin[0];
    var cy = view.origin[1];
    context.save();
    context.beginPath();
    context.arc(cx, cy, view.radius, 0, 2 * Math.PI);
    context.fillStyle = surface;
    context.fill();
    context.clip();
    var zero = [view.toX(0), view.toY(0)];
    for (var cone = 0; cone < 8; cone += 1) {
      var middle = (cone * 45 * Math.PI) / 180;
      context.beginPath();
      context.moveTo(zero[0], zero[1]);
      context.arc(zero[0], zero[1], view.radius * 4, middle - Math.PI / 8, middle + Math.PI / 8);
      context.closePath();
      context.fillStyle = cone % 2 ? coneB : coneA;
      context.fill();
    }
    context.strokeStyle = grid;
    context.lineWidth = 1;
    var step = 5;
    for (var ring = step; ring * view.scale < view.radius * 3; ring += step) {
      context.beginPath();
      context.arc(zero[0], zero[1], ring * view.scale, 0, 2 * Math.PI);
      context.stroke();
    }
    context.strokeStyle = axis;
    [[1, 0], [0, 1], [1, 1], [1, -1]].forEach(function (direction, position) {
      context.setLineDash(position < 2 ? [] : [3, 4]);
      context.beginPath();
      context.moveTo(zero[0] - direction[0] * view.radius * 3, zero[1] + direction[1] * view.radius * 3);
      context.lineTo(zero[0] + direction[0] * view.radius * 3, zero[1] - direction[1] * view.radius * 3);
      context.stroke();
    });
    context.setLineDash([]);
    context.restore();

    // The whole path, faint.
    context.globalAlpha = 0.16;
    context.strokeStyle = muted;
    context.lineWidth = 1.1;
    tracePlane(context, 0, computed.count - 1);
    context.stroke();
    context.globalAlpha = 1;

    // Panels: a frame, value lines every 5, time lines every 100,000 tokens.
    view.geometry.panels.forEach(function (panel) {
      var position = keys.indexOf(panel.key);
      context.save();
      context.translate(cx, cy);
      context.transform(panel.along[0], panel.along[1], panel.out[0], panel.out[1], 0, 0);
      context.fillStyle = surface;
      context.fillRect(panel.low, panel.base, panel.high - panel.low, panel.length);
      context.strokeStyle = grid;
      context.lineWidth = 1;
      for (var value = Math.ceil(panel.low / view.scale / 5) * 5; value * view.scale <= panel.high; value += 5) {
        context.beginPath();
        context.moveTo(value * view.scale, panel.base);
        context.lineTo(value * view.scale, panel.base + panel.length);
        context.strokeStyle = Math.abs(value) < 1e-9 ? axis : grid;
        context.stroke();
      }
      context.strokeStyle = grid;
      for (var token = 0; token <= story.tokens; token += 100000) {
        var radius = panel.base + (token / story.tokens) * panel.length;
        context.beginPath();
        context.moveTo(panel.low, radius);
        context.lineTo(panel.high, radius);
        context.stroke();
      }
      context.strokeStyle = axis;
      context.strokeRect(panel.low, panel.base, panel.high - panel.low, panel.length);
      // The whole series, faint.
      context.globalAlpha = 0.16;
      context.strokeStyle = muted;
      context.lineWidth = 1.1;
      tracePanel(context, panel, position, 0, computed.count - 1);
      context.stroke();
      context.globalAlpha = 1;
      context.restore();
    });
    return canvas;
  }

  function panelValue(panel, index) {
    var x = computed.values[POWER][index] - radialView.centre[0];
    var y = computed.values[DANGER][index] - radialView.centre[1];
    return (x * panel.alongMath[0] + y * panel.alongMath[1]) * radialView.scale;
  }

  function panelRadius(panel, index) {
    return panel.base + (computed.times[index] / story.tokens) * panel.length;
  }

  function tracePlane(context, first, last) {
    context.beginPath();
    for (var index = first; index <= last; index += 1) {
      var x = radialView.toX(computed.values[POWER][index]);
      var y = radialView.toY(computed.values[DANGER][index]);
      if (index === first) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
  }

  function tracePanel(context, panel, position, first, last) {
    context.beginPath();
    for (var index = first; index <= last; index += 1) {
      var x = panelValue(panel, index);
      var y = panelRadius(panel, index);
      if (index === first) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
  }

  // The moving parts: the path read so far, in colour, in the plane and in
  // every panel; the lines that project the head out to each panel.
  function paintRadial() {
    var view = radialView;
    if (!view) {
      return;
    }
    var context = radialCanvas.getContext("2d");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, radialCanvas.width, radialCanvas.height);
    context.drawImage(view.background, 0, 0);
    context.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
    var range = drawnRange();
    var cx = view.origin[0];
    var cy = view.origin[1];
    var gel = cssValue("--m-gel");
    var ink = cssValue("--ink");

    function paintRuns(trace, width) {
      if (range[1] <= range[0]) {
        return;
      }
      context.lineJoin = "round";
      context.lineCap = "round";
      context.strokeStyle = gel;
      context.lineWidth = width + 1.6;
      trace(range[0], range[1]);
      context.stroke();
      context.lineWidth = width;
      bins.forEach(function (bin) {
        var first = Math.max(bin.first, range[0]);
        var last = Math.min(bin.last, range[1]);
        if (last > first) {
          context.strokeStyle = bin.colour;
          trace(first, last);
          context.stroke();
        }
      });
    }

    context.save();
    context.beginPath();
    context.arc(cx, cy, view.radius, 0, 2 * Math.PI);
    context.clip();
    paintRuns(function (first, last) {
      tracePlane(context, first, last);
    }, 1.7);
    context.restore();

    var headX = view.toX(computed.values[POWER][state.index]);
    var headY = view.toY(computed.values[DANGER][state.index]);
    view.geometry.panels.forEach(function (panel) {
      var position = keys.indexOf(panel.key);
      context.save();
      context.translate(cx, cy);
      context.transform(panel.along[0], panel.along[1], panel.out[0], panel.out[1], 0, 0);
      context.save();
      context.beginPath();
      context.rect(panel.low, panel.base, panel.high - panel.low, panel.length);
      context.clip();
      paintRuns(function (first, last) {
        tracePanel(context, panel, position, first, last);
      }, 1.4);
      // The cursor across the panel.
      var radius = panelRadius(panel, state.index);
      context.strokeStyle = ink;
      context.globalAlpha = 0.5;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(panel.low, radius);
      context.lineTo(panel.high, radius);
      context.stroke();
      context.globalAlpha = 1;
      context.restore();
      context.restore();
      // The projection: from the head in the plane, straight out to the panel.
      var value = panelValue(panel, state.index);
      var endX = cx + value * panel.along[0] + panelRadius(panel, state.index) * panel.out[0];
      var endY = cy + value * panel.along[1] + panelRadius(panel, state.index) * panel.out[1];
      context.strokeStyle = ink;
      context.globalAlpha = 0.45;
      context.lineWidth = 1;
      context.setLineDash([3, 4]);
      context.beginPath();
      context.moveTo(headX, headY);
      context.lineTo(endX, endY);
      context.stroke();
      context.setLineDash([]);
      context.globalAlpha = 1;
      dot(context, endX, endY, 3.5);
    });
    dot(context, headX, headY, 5.5);
    context.globalAlpha = 0.35;
    context.strokeStyle = ink;
    context.beginPath();
    context.arc(headX, headY, 11, 0, 2 * Math.PI);
    context.stroke();
    context.globalAlpha = 1;
    updateRadialValues();
  }

  function dot(context, x, y, radius) {
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fillStyle = cssValue("--surface");
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = cssValue("--ink");
    context.stroke();
  }

  // The compass ring with curved names, as on the Ousiome's ousiograms, and
  // each panel's names and time ticks (upright, for reading).
  function drawRadialLabels() {
    var view = radialView;
    var cx = view.origin[0];
    var cy = view.origin[1];
    var middle = view.radius + view.geometry.band / 2;
    var font = Math.max(13, Math.min(17, view.geometry.band * 0.42));
    var defs = element("defs", {}, radialSvg);
    var ring = element("g", { "class": "m-ring" }, radialSvg);
    element("circle", { cx: cx, cy: cy, r: view.radius, "class": "m-disc-edge" }, ring);

    function screenPoint(radius, screenDegrees) {
      var radians = (screenDegrees * Math.PI) / 180;
      return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)];
    }

    function arcPath(radius, from, to, clockwise) {
      var start = screenPoint(radius, from);
      var end = screenPoint(radius, to);
      return "M" + start[0].toFixed(2) + "," + start[1].toFixed(2) + " A" + radius.toFixed(2) + "," + radius.toFixed(2) + " 0 0 " + (clockwise ? 1 : 0) + " " + end[0].toFixed(2) + "," + end[1].toFixed(2);
    }

    var halfSpan = 17;
    page.compass.forEach(function (direction, position) {
      var screenAngle = -direction.angle;
      var clockwise = !(screenAngle > 20 && screenAngle < 160);
      var from = clockwise ? screenAngle - halfSpan : screenAngle + halfSpan;
      var to = clockwise ? screenAngle + halfSpan : screenAngle - halfSpan;
      var band = element("path", { d: arcPath(middle, from, to, clockwise), "class": "m-band-arc", "stroke-width": view.geometry.band.toFixed(1) }, ring);
      if (direction.colours.length === 1) {
        band.setAttribute("style", "stroke: color-mix(in srgb, var(--" + direction.colours[0] + ") 34%, var(--surface))");
      } else {
        var gradientId = "m-ring-gradient-" + position;
        var gradient = element("linearGradient", { id: gradientId, gradientUnits: "userSpaceOnUse" }, defs);
        var start = screenPoint(middle, from);
        var end = screenPoint(middle, to);
        gradient.setAttribute("x1", start[0]);
        gradient.setAttribute("y1", start[1]);
        gradient.setAttribute("x2", end[0]);
        gradient.setAttribute("y2", end[1]);
        // Each end of a diagonal's band takes the colour of the pole beside
        // it: the pole whose screen angle is nearer that end.
        var fromScreen = from;
        var sideColours = direction.colours.slice().sort(function (first, second) {
          function gap(colour) {
            var screen = -POLE_ANGLES[colour];
            return Math.abs(((screen - fromScreen + 540) % 360) - 180);
          }
          return gap(first) - gap(second);
        });
        element("stop", { offset: "0.15", style: "stop-color: color-mix(in srgb, var(--" + sideColours[0] + ") 34%, var(--surface))" }, gradient);
        element("stop", { offset: "0.85", style: "stop-color: color-mix(in srgb, var(--" + sideColours[1] + ") 34%, var(--surface))" }, gradient);
        band.setAttribute("style", "stroke: url(#" + gradientId + ")");
      }
      var pathId = "m-ring-text-" + position;
      var baseline = clockwise ? middle - 0.36 * font : middle + 0.36 * font;
      element("path", { id: pathId, d: arcPath(baseline, from - (clockwise ? 20 : -20), to + (clockwise ? 20 : -20), clockwise) }, defs);
      var text = element("text", { "class": "m-ring-text", "font-size": font.toFixed(1) }, ring);
      var along = element("textPath", { href: "#" + pathId, startOffset: "50%", "text-anchor": "middle" }, text);
      along.textContent = direction.name.toLowerCase();
    });

    // Panels: the name of the projection at the outer end, the poles at
    // its two sides, and narrative time along one edge.
    var panelLabels = element("g", { "class": "m-panel-labels" }, radialSvg);
    view.geometry.panels.forEach(function (panel) {
      var info = seriesInfo(panel.key);

      function place(value, radius) {
        return [cx + value * panel.along[0] + radius * panel.out[0], cy + value * panel.along[1] + radius * panel.out[1]];
      }

      var outer = panel.base + panel.length;
      // The pole names at the outer end, each at its own side.
      var highName = info.positive;
      var lowName = info.negative;
      [[panel.high, highName, 1], [panel.low, lowName, -1]].forEach(function (triple) {
        var point = place(triple[0] - triple[2] * 2, outer + 14);
        var sideX = triple[2] * panel.along[0];
        var anchor = sideX > 0.3 ? "end" : (sideX < -0.3 ? "start" : "middle");
        if (Math.abs(panel.along[0]) > 0.3 && Math.abs(panel.along[1]) > 0.3) {
          anchor = "middle";
        }
        var pole = element("text", { x: point[0], y: point[1] + 5, "class": "m-panel-pole", "text-anchor": anchor }, panelLabels);
        pole.textContent = triple[1];
      });
      // Time ticks along the edge nearer the start of the value axis.
      for (var token = 0; token <= story.tokens; token += 100000) {
        var radius = panel.base + (token / story.tokens) * panel.length;
        var edge = panel.low;
        var tick = place(edge - 4, radius);
        var sideX = -panel.along[0];
        var anchor = sideX > 0.3 ? "start" : (sideX < -0.3 ? "end" : "middle");
        var label = element("text", { x: tick[0], y: tick[1] + 4, "class": "m-tick", "text-anchor": anchor }, panelLabels);
        label.textContent = String(token / 100000);
      }
      // The value at the cursor (advanced view).
      var valuePoint = place((panel.low + panel.high) / 2, outer + 32);
      view["value-" + panel.key] = element("text", { x: valuePoint[0], y: valuePoint[1] + 4, "class": "m-panel-value adv", "text-anchor": "middle" }, panelLabels);
    });
    view.ghost = element("circle", { r: 7, "class": "m-ghost", visibility: "hidden" }, radialSvg);
  }

  function updateRadialValues() {
    if (!radialView) {
      return;
    }
    PANELS.forEach(function (panel) {
      var node = radialView["value-" + panel.key];
      if (node) {
        node.textContent = formatScore(computed.values[keys.indexOf(panel.key)][state.index]);
      }
    });
  }

  // Pointer on the projections figure: the plane shows the nearest point;
  // dragging along a panel moves through the story.
  var radialDragging = null;

  function radialHit(event) {
    var box = radialSvg.getBoundingClientRect();
    var x = event.clientX - box.left;
    var y = event.clientY - box.top;
    var view = radialView;
    var relative = [x - view.origin[0], y - view.origin[1]];
    if (Math.hypot(relative[0], relative[1]) <= view.radius) {
      return { kind: "plane", x: x, y: y };
    }
    for (var index = 0; index < view.geometry.panels.length; index += 1) {
      var panel = view.geometry.panels[index];
      var value = relative[0] * panel.along[0] + relative[1] * panel.along[1];
      var radius = relative[0] * panel.out[0] + relative[1] * panel.out[1];
      if (value >= panel.low - 6 && value <= panel.high + 6 && radius >= panel.base - 6 && radius <= panel.base + panel.length + 6) {
        return { kind: "panel", panel: panel, token: ((radius - panel.base) / panel.length) * story.tokens };
      }
    }
    return null;
  }

  function nearestRadial(x, y) {
    var range = stretchIndices();
    var best = -1;
    var bestDistance = Infinity;
    for (var index = range[0]; index <= range[1]; index += 1) {
      var dx = radialView.toX(computed.values[POWER][index]) - x;
      var dy = radialView.toY(computed.values[DANGER][index]) - y;
      var distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return { index: best, distance: Math.sqrt(bestDistance) };
  }

  radialSvg.addEventListener("pointerdown", function (event) {
    if (!radialView) {
      return;
    }
    var hit = radialHit(event);
    if (!hit) {
      return;
    }
    stop();
    if (hit.kind === "panel") {
      radialDragging = hit.panel;
      if (radialSvg.setPointerCapture) {
        radialSvg.setPointerCapture(event.pointerId);
      }
      setIndex(indexOfTime(hit.token));
    } else {
      var found = nearestRadial(hit.x, hit.y);
      if (found.index >= 0 && found.distance <= 24) {
        setIndex(found.index);
      }
    }
  });
  radialSvg.addEventListener("pointermove", function (event) {
    if (!radialView) {
      return;
    }
    var box = radialSvg.getBoundingClientRect();
    if (radialDragging) {
      var relative = [event.clientX - box.left - radialView.origin[0], event.clientY - box.top - radialView.origin[1]];
      var radius = relative[0] * radialDragging.out[0] + relative[1] * radialDragging.out[1];
      setIndex(indexOfTime(((radius - radialDragging.base) / radialDragging.length) * story.tokens));
      return;
    }
    var hit = radialHit(event);
    if (!hit || hit.kind !== "plane") {
      radialView.ghost.setAttribute("visibility", "hidden");
      radialTip.hidden = true;
      return;
    }
    var found = nearestRadial(hit.x, hit.y);
    if (found.index < 0 || found.distance > 24) {
      radialView.ghost.setAttribute("visibility", "hidden");
      radialTip.hidden = true;
      return;
    }
    radialView.ghost.setAttribute("cx", radialView.toX(computed.values[POWER][found.index]));
    radialView.ghost.setAttribute("cy", radialView.toY(computed.values[DANGER][found.index]));
    radialView.ghost.setAttribute("visibility", "visible");
    radialTip.innerHTML = placeHtml(found.index, true);
    radialTip.hidden = false;
    var left = hit.x + 14;
    if (left + 260 > radialView.width) {
      left = hit.x - 274;
    }
    radialTip.style.left = Math.max(4, left) + "px";
    radialTip.style.top = Math.max(4, hit.y - 10) + "px";
  });
  function endRadialDrag() {
    radialDragging = null;
  }
  radialSvg.addEventListener("pointerup", endRadialDrag);
  radialSvg.addEventListener("pointercancel", endRadialDrag);
  radialSvg.addEventListener("pointerleave", function () {
    if (radialView) {
      radialView.ghost.setAttribute("visibility", "hidden");
    }
    radialTip.hidden = true;
  });

  // =====================================================================
  // The layout as in the paper

  function binPaths(parent, first, last, extraClass, pathFor) {
    bins.forEach(function (bin) {
      var from = Math.max(bin.first, first);
      var to = Math.min(bin.last, last);
      if (to > from) {
        element("path", { d: pathFor(from, to), "class": "m-path " + extraClass, style: "stroke: " + bin.colour }, parent);
      }
    });
  }

  function drawPlane() {
    var width = planePlot.clientWidth;
    var height = planePlot.clientHeight;
    if (!width || !height) {
      planeView = null;
      return;
    }
    clear(planeSvg);
    planeSvg.setAttribute("viewBox", "0 0 " + width + " " + height);
    Array.prototype.slice.call(planePlot.querySelectorAll(".m-compass")).forEach(function (node) {
      node.parentNode.removeChild(node);
    });

    var xs = computed.values[POWER];
    var ys = computed.values[DANGER];
    var lowX = Infinity;
    var highX = -Infinity;
    var lowY = Infinity;
    var highY = -Infinity;
    for (var index = 0; index < computed.count; index += 1) {
      lowX = Math.min(lowX, xs[index]);
      highX = Math.max(highX, xs[index]);
      lowY = Math.min(lowY, ys[index]);
      highY = Math.max(highY, ys[index]);
    }
    var span = Math.max(highX - lowX, highY - lowY) * 1.3;
    var centreX = (lowX + highX) / 2;
    var centreY = (lowY + highY) / 2;
    var margin = width < 500 ? 30 : 44;
    var scale = (Math.min(width, height) - 2 * margin) / span;

    function toX(value) {
      return width / 2 + (value - centreX) * scale;
    }

    function toY(value) {
      return height / 2 - (value - centreY) * scale;
    }

    planeView = { toX: toX, toY: toY, scale: scale, width: width, height: height };

    var step = span > 20 ? 2 : 1;
    var grid = element("g", {}, planeSvg);
    var minX = centreX - width / 2 / scale;
    var maxX = centreX + width / 2 / scale;
    var minY = centreY - height / 2 / scale;
    var maxY = centreY + height / 2 / scale;
    for (var gridX = Math.ceil(minX / step) * step; gridX <= maxX; gridX += step) {
      element("line", { x1: toX(gridX), x2: toX(gridX), y1: 0, y2: height, "class": gridX === 0 ? "m-axis-line" : "m-grid-line" }, grid);
    }
    for (var gridY = Math.ceil(minY / step) * step; gridY <= maxY; gridY += step) {
      element("line", { x1: 0, x2: width, y1: toY(gridY), y2: toY(gridY), "class": gridY === 0 ? "m-axis-line" : "m-grid-line" }, grid);
    }
    var reach = span * 4;
    element("line", { x1: toX(-reach), y1: toY(-reach), x2: toX(reach), y2: toY(reach), "class": "m-diagonal" }, grid);
    element("line", { x1: toX(-reach), y1: toY(reach), x2: toX(reach), y2: toY(-reach), "class": "m-diagonal" }, grid);

    // Tick labels (advanced view): power along the bottom, danger up the left.
    var ticks = element("g", { "class": "adv" }, planeSvg);
    var tickStep = step * (span > 12 ? 2 : 1);
    for (var tickX = Math.ceil((minX + 1) / tickStep) * tickStep; tickX <= maxX - 1; tickX += tickStep) {
      var labelX = element("text", { x: toX(tickX), y: height - 34, "class": "m-tick", "text-anchor": "middle" }, ticks);
      labelX.textContent = tickX === 0 ? "0" : String(tickX).replace("-", "−");
    }
    for (var tickY = Math.ceil((minY + 1) / tickStep) * tickStep; tickY <= maxY - 1; tickY += tickStep) {
      var labelY = element("text", { x: 8, y: toY(tickY) + 4, "class": "m-tick" }, ticks);
      labelY.textContent = tickY === 0 ? "0" : String(tickY).replace("-", "−");
    }

    var average = element("g", { "class": "adv" }, planeSvg);
    var averageX = toX(story.mean[POWER]);
    var averageY = toY(story.mean[DANGER]);
    element("line", { x1: averageX - 6, x2: averageX + 6, y1: averageY, y2: averageY, "class": "m-average" }, average);
    element("line", { x1: averageX, x2: averageX, y1: averageY - 6, y2: averageY + 6, "class": "m-average" }, average);
    var averageLabel = element("text", { x: averageX + 8, y: averageY - 6, "class": "m-average-label" }, average);
    averageLabel.textContent = "story average";

    var faded = element("g", {}, planeSvg);
    binPaths(faded, 0, computed.count - 1, "faded", planePathData);
    var range = stretchIndices();
    if (state.part) {
      var stretch = element("g", {}, planeSvg);
      binPaths(stretch, range[0], range[1], "stretch", planePathData);
    }
    planeView.gel = element("path", { "class": "m-path gel" }, planeSvg);
    planeView.done = element("g", {}, planeSvg);
    planeView.ghost = element("circle", { r: 7, "class": "m-ghost", visibility: "hidden" }, planeSvg);
    planeView.ring = element("circle", { r: 11, "class": "m-dot-ring" }, planeSvg);
    planeView.dot = element("circle", { r: 5.5, "class": "m-dot" }, planeSvg);

    // Compass names around the frame, held against the edges.
    var arrows = { "90": "↑", "45": "↗", "0": "→", "-45": "↘", "-90": "↓", "-135": "↙", "180": "←", "135": "↖" };
    var inset = 4;
    page.compass.forEach(function (direction) {
      var radians = (direction.angle * Math.PI) / 180;
      var across = Math.round(Math.cos(radians) * 1000) / 1000;
      var up = Math.round(Math.sin(radians) * 1000) / 1000;
      var holder = document.createElement("div");
      holder.className = "m-compass";
      var shiftX = "-50%";
      var shiftY = "-50%";
      var left = width / 2;
      var top = height / 2;
      if (across > 0.1) {
        left = width - inset;
        shiftX = "-100%";
      } else if (across < -0.1) {
        left = inset;
        shiftX = "0%";
      }
      if (up > 0.1) {
        top = inset;
        shiftY = "0%";
      } else if (up < -0.1) {
        top = height - inset;
        shiftY = "-100%";
      }
      holder.style.left = left + "px";
      holder.style.top = top + "px";
      holder.style.transform = "translate(" + shiftX + ", " + shiftY + ")";
      var arrow = arrows[String(direction.angle)];
      holder.innerHTML = pillHtml(across < -0.1 ? arrow + " " + direction.name : direction.name + " " + arrow, direction.colours);
      planePlot.appendChild(holder);
    });
    updatePlane();
  }

  function planePathData(first, last) {
    var xs = computed.values[POWER];
    var ys = computed.values[DANGER];
    var parts = [];
    for (var index = first; index <= last; index += 1) {
      parts.push((index === first ? "M" : "L") + planeView.toX(xs[index]).toFixed(1) + "," + planeView.toY(ys[index]).toFixed(1));
    }
    return parts.join("");
  }

  function updatePlane() {
    if (!planeView) {
      return;
    }
    var range = drawnRange();
    clear(planeView.done);
    planeView.gel.setAttribute("d", range[1] > range[0] ? planePathData(range[0], range[1]) : "");
    binPaths(planeView.done, range[0], range[1], "done", planePathData);
    var x = planeView.toX(computed.values[POWER][state.index]);
    var y = planeView.toY(computed.values[DANGER][state.index]);
    planeView.dot.setAttribute("cx", x);
    planeView.dot.setAttribute("cy", y);
    planeView.ring.setAttribute("cx", x);
    planeView.ring.setAttribute("cy", y);
  }

  function nearestPoint(event) {
    var box = planeSvg.getBoundingClientRect();
    var x = event.clientX - box.left;
    var y = event.clientY - box.top;
    var range = stretchIndices();
    var best = -1;
    var bestDistance = Infinity;
    var xs = computed.values[POWER];
    var ys = computed.values[DANGER];
    for (var index = range[0]; index <= range[1]; index += 1) {
      var dx = planeView.toX(xs[index]) - x;
      var dy = planeView.toY(ys[index]) - y;
      var distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return { index: best, distance: Math.sqrt(bestDistance), x: x, y: y };
  }

  planeSvg.addEventListener("pointermove", function (event) {
    if (!planeView) {
      return;
    }
    var found = nearestPoint(event);
    if (found.index < 0 || found.distance > 24) {
      planeView.ghost.setAttribute("visibility", "hidden");
      tip.hidden = true;
      return;
    }
    planeView.ghost.setAttribute("cx", planeView.toX(computed.values[POWER][found.index]));
    planeView.ghost.setAttribute("cy", planeView.toY(computed.values[DANGER][found.index]));
    planeView.ghost.setAttribute("visibility", "visible");
    tip.innerHTML = placeHtml(found.index, true);
    tip.hidden = false;
    var left = found.x + 14;
    if (left + 260 > planeView.width) {
      left = found.x - 274;
    }
    tip.style.left = Math.max(4, left) + "px";
    tip.style.top = Math.max(4, found.y - 10) + "px";
  });
  planeSvg.addEventListener("pointerleave", function () {
    if (planeView) {
      planeView.ghost.setAttribute("visibility", "hidden");
    }
    tip.hidden = true;
  });
  planeSvg.addEventListener("click", function (event) {
    var found = nearestPoint(event);
    if (found.index >= 0 && found.distance <= 24) {
      stop();
      setIndex(found.index);
    }
  });

  // The time series: all five in the paper's layout, structure alone in the
  // projections layout.
  function drawSeries() {
    seriesViews = [];
    seriesFigures.forEach(function (seriesFigure) {
      var key = seriesFigure.getAttribute("data-series");
      var position = keys.indexOf(key);
      var svg = seriesFigure.querySelector("svg");
      var plot = svg.parentNode;
      var width = plot.clientWidth;
      var height = plot.clientHeight;
      clear(svg);
      if (!width || !height) {
        return;
      }
      svg.setAttribute("viewBox", "0 0 " + width + " " + height);
      var left = 40;
      var right = 10;
      var top = 20;
      var bottom = 38;
      var plotWidth = width - left - right;
      var plotHeight = height - top - bottom;
      var middle = computed.middles[position];
      var low = middle - computed.span / 2;
      var high = middle + computed.span / 2;

      function toX(token) {
        return left + (token / story.tokens) * plotWidth;
      }

      function toY(value) {
        return top + ((high - value) / (high - low)) * plotHeight;
      }

      var grid = element("g", {}, svg);
      // Gridlines at least 18 pixels apart.
      var step = 2.5;
      while ((step / computed.span) * plotHeight < 18) {
        step *= 2;
      }
      for (var value = Math.ceil(low / step) * step; value <= high; value += step) {
        element("line", { x1: left, x2: left + plotWidth, y1: toY(value), y2: toY(value), "class": Math.abs(value) < 1e-9 ? "m-axis-line" : "m-grid-line" }, grid);
        var label = element("text", { x: left - 4, y: toY(value) + 4, "class": "m-tick", "text-anchor": "end" }, grid);
        label.textContent = Math.abs(value) < 1e-9 ? "0" : String(value).replace("-", "−");
      }
      for (var token = 0; token <= story.tokens; token += 100000) {
        element("line", { x1: toX(token), x2: toX(token), y1: top, y2: top + plotHeight, "class": "m-grid-line" }, grid);
        var tick = element("text", { x: toX(token), y: top + plotHeight + 14, "class": "m-tick", "text-anchor": "middle" }, grid);
        tick.textContent = String(token / 100000);
      }
      var axisLabel = element("text", { x: left + plotWidth, y: height - 4, "class": "m-tick", "text-anchor": "end" }, grid);
      axisLabel.textContent = "×10⁵ tokens";
      outerParts.forEach(function (part, partIndex) {
        if (partIndex > 0) {
          element("line", { x1: toX(part.time), x2: toX(part.time), y1: top, y2: top + plotHeight, "class": "m-volume-line" }, grid);
        }
      });

      function pathFor(first, last) {
        var parts = [];
        for (var index = first; index <= last; index += 1) {
          parts.push((index === first ? "M" : "L") + toX(computed.times[index]).toFixed(1) + "," + toY(computed.values[position][index]).toFixed(1));
        }
        return parts.join("");
      }

      element("path", { d: pathFor(0, computed.count - 1), "class": "m-path gel" }, svg);
      binPaths(svg, 0, computed.count - 1, "", pathFor);

      var range = partRange(state.part);
      if (state.part) {
        element("rect", { x: left, y: top, width: Math.max(0, toX(range[0]) - left), height: plotHeight, "class": "m-outside" }, svg);
        element("rect", { x: toX(range[1]), y: top, width: Math.max(0, left + plotWidth - toX(range[1])), height: plotHeight, "class": "m-outside" }, svg);
      }
      var cursor = element("line", { y1: top, y2: top + plotHeight, "class": "m-cursor" }, svg);
      var marker = element("circle", { r: 3.5, "class": "m-dot" }, svg);
      var view = { position: position, toX: toX, toY: toY, left: left, plotWidth: plotWidth, cursor: cursor, dot: marker, valueNode: seriesFigure.querySelector("[data-value]") };
      seriesViews.push(view);
      attachScrub(svg, function (clientX) {
        var box = svg.getBoundingClientRect();
        return ((clientX - box.left - view.left) / view.plotWidth) * story.tokens;
      });
    });
    updateSeries();
  }

  function updateSeries() {
    seriesViews.forEach(function (view) {
      var x = view.toX(computed.times[state.index]);
      var value = computed.values[view.position][state.index];
      view.cursor.setAttribute("x1", x);
      view.cursor.setAttribute("x2", x);
      view.dot.setAttribute("cx", x);
      view.dot.setAttribute("cy", view.toY(value));
      if (view.valueNode) {
        view.valueNode.textContent = formatScore(value);
      }
    });
  }

  // Dragging across a time series or the timeline moves through the story.
  function attachScrub(node, tokenAt) {
    if (node.getAttribute("data-scrub")) {
      node.mythomeTokenAt = tokenAt;
      return;
    }
    node.setAttribute("data-scrub", "yes");
    node.mythomeTokenAt = tokenAt;
    var dragging = false;
    node.addEventListener("pointerdown", function (event) {
      dragging = true;
      stop();
      if (node.setPointerCapture) {
        node.setPointerCapture(event.pointerId);
      }
      setIndex(indexOfTime(node.mythomeTokenAt(event.clientX)));
    });
    node.addEventListener("pointermove", function (event) {
      if (dragging) {
        setIndex(indexOfTime(node.mythomeTokenAt(event.clientX)));
      }
    });
    function end() {
      dragging = false;
    }
    node.addEventListener("pointerup", end);
    node.addEventListener("pointercancel", end);
  }

  // =====================================================================
  // The timeline: parts as bands, the colour for time under them, a slider

  function drawTimeline() {
    clear(partsSvg);
    var width = partsSvg.clientWidth;
    var height = 46;
    if (!width) {
      return;
    }
    partsSvg.setAttribute("viewBox", "0 0 " + width + " " + height);

    function toX(token) {
      return (token / story.tokens) * width;
    }

    var bands = element("g", {}, partsSvg);
    var starts = outerParts.length ? outerParts.map(function (part) {
      return part.time;
    }) : [0];
    starts[0] = 0;
    starts.forEach(function (start, index) {
      var end = index + 1 < starts.length ? starts[index + 1] : story.tokens;
      var chosen = state.part === outerLevel + "-" + (index + 1);
      element("rect", { x: toX(start), y: 0, width: toX(end) - toX(start), height: 34, "class": "m-band " + (chosen ? "on" : (index % 2 ? "b" : "a")) }, bands);
      var part = outerParts[index];
      if (part) {
        var label = element("text", { x: toX(start) + 6, y: 15, "class": "m-band-label" }, bands);
        label.textContent = part.numeral + (toX(end) - toX(start) > 110 ? " " + part.title : "");
      }
    });
    (headingsByLevel[page.levels[1] ? page.levels[1].level : ""] || []).forEach(function (heading) {
      element("line", { x1: toX(heading.time), x2: toX(heading.time), y1: 24, y2: 34, "class": "m-book-tick" }, bands);
    });
    var strip = element("g", { "class": "m-epoch-strip" }, partsSvg);
    bins.forEach(function (bin, position) {
      var x1 = position === 0 ? 0 : toX(computed.times[bin.first]);
      var x2 = position === bins.length - 1 ? width : toX(computed.times[bin.last]);
      element("rect", { x: x1, y: 37, width: Math.max(0, x2 - x1 + 0.5), height: 9, style: "fill: " + bin.colour }, strip);
    });
    slider.max = String(computed.count - 1);
    slider.value = String(state.index);
    var firstCentre = toX(computed.times[0]);
    var lastCentre = toX(computed.times[computed.count - 1]);
    slider.style.left = Math.max(0, firstCentre - 2) + "px";
    slider.style.width = Math.max(10, lastCentre - firstCentre + 4) + "px";
  }

  slider.addEventListener("input", function () {
    stop();
    setIndex(parseInt(slider.value, 10));
  });
  attachScrub(partsSvg, function (clientX) {
    var box = partsSvg.getBoundingClientRect();
    return ((clientX - box.left) / box.width) * story.tokens;
  });

  // =====================================================================
  // Where we are

  function numeralText(numeral) {
    if (/^[IVXLC]+$/.test(numeral) || /^\d+$/.test(numeral)) {
      return numeral;
    }
    return numeral.charAt(0) + numeral.slice(1).toLowerCase();
  }

  function placeHtml(index, short) {
    var token = computed.times[index];
    var pieces = [];
    page.levels.forEach(function (level) {
      var heading = headingAt(level.level, token);
      if (heading) {
        var title = heading.title ? ": " + escapeText(heading.title) : "";
        pieces.push("<span><b>" + escapeText(level.label + " " + numeralText(heading.numeral)) + "</b>" + title + "</span>");
      }
    });
    var timeText = "<span>Narrative time <b>" + formatNumber(token) + "</b> of " + formatNumber(story.tokens) + "</span>";
    if (short) {
      var values = keys.map(function (key, position) {
        return page.series[position].symbol + " " + formatScore(computed.values[position][index]);
      });
      return pieces.join("<br>") + "<br>" + timeText + '<br><span class="adv">' + values.join(" · ") + "</span>";
    }
    return [timeText].concat(pieces).join("");
  }

  function updateReadout() {
    readout.innerHTML = placeHtml(state.index, false);
  }

  // =====================================================================
  // Words pulling the stretch

  var wordList = story.words.list;
  var wordSegments = story.words.segments;
  var lastWordsKey = "";

  function wordSlug(word) {
    return word.trim().replace(/[ \/]/g, "-");
  }

  function wordItem(entry, count) {
    var word = entry[0];
    var direction = nearestDirection((Math.atan2(entry[1 + DANGER], entry[1 + POWER]) * 180) / Math.PI);
    var address = page.wordBase + encodeURIComponent(wordSlug(word)) + "/" + page.pageSuffix;
    return '<li><a href="' + escapeText(address) + '" title="' + escapeText(direction.name) + '">' + pillHtml(word, direction.colours, "small") + '</a><span class="count">×' + count + "</span></li>";
  }

  function updateWords() {
    var centre = computed.times[state.index];
    var start = centre - state.window / 2;
    var end = centre + state.window / 2;
    var firstSegment = Math.max(0, Math.floor(start / story.segment));
    var lastSegment = Math.min(wordSegments.length - 1, Math.floor((end - 1) / story.segment));
    var key = firstSegment + ":" + lastSegment;
    if (key === lastWordsKey) {
      return;
    }
    lastWordsKey = key;
    var counts = {};
    for (var segment = firstSegment; segment <= lastSegment; segment += 1) {
      wordSegments[segment].forEach(function (pair) {
        counts[pair[0]] = (counts[pair[0]] || 0) + pair[1];
      });
    }
    var offsetX = computed.values[POWER][state.index] - story.mean[POWER];
    var offsetY = computed.values[DANGER][state.index] - story.mean[DANGER];
    var length = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
    if (length < 0.05) {
      leanText.textContent = "This stretch sits at the story's average in power and danger.";
      towardList.innerHTML = "";
      againstList.innerHTML = "";
      return;
    }
    var unitX = offsetX / length;
    var unitY = offsetY / length;
    var direction = nearestDirection((Math.atan2(offsetY, offsetX) * 180) / Math.PI);
    leanText.innerHTML = "Compared with the whole story, this stretch leans " + pillHtml(direction.name, direction.colours, "small") +
      ", by " + length.toFixed(1) + " (power " + formatScore(offsetX) + ", danger " + formatScore(offsetY) + ").";
    var scored = Object.keys(counts).map(function (index) {
      var entry = wordList[index];
      var along = (entry[1 + POWER] - story.mean[POWER]) * unitX + (entry[1 + DANGER] - story.mean[DANGER]) * unitY;
      return { entry: entry, count: counts[index], pull: counts[index] * along };
    });
    scored.sort(function (a, b) {
      return b.pull - a.pull;
    });
    towardList.innerHTML = scored.slice(0, 14).filter(function (item) {
      return item.pull > 0;
    }).map(function (item) {
      return wordItem(item.entry, item.count);
    }).join("");
    againstList.innerHTML = scored.slice(-10).reverse().filter(function (item) {
      return item.pull < 0;
    }).map(function (item) {
      return wordItem(item.entry, item.count);
    }).join("");
  }

  // =====================================================================
  // The address

  var addressTimer = null;

  function writeAddress() {
    if (addressTimer) {
      window.clearTimeout(addressTimer);
    }
    addressTimer = window.setTimeout(function () {
      try {
        var address = new URL(window.location.href);
        address.searchParams.set("t", String(Math.round(computed.times[state.index])));
        var settings = [
          ["window", state.window === page.window ? null : String(state.window)],
          ["part", state.part || null],
          ["layout", state.layout === "radial" ? null : state.layout],
          ["colour", state.colour === "continuous" ? null : state.colour],
          ["centre", state.centre === "story" ? null : state.centre]
        ];
        settings.forEach(function (pair) {
          if (pair[1] === null) {
            address.searchParams.delete(pair[0]);
          } else {
            address.searchParams.set(pair[0], pair[1]);
          }
        });
        window.history.replaceState(null, "", address.toString());
      } catch (error) {
        // The address could not be changed; the page still works.
      }
    }, 300);
  }

  function readAddress() {
    var parameters;
    try {
      parameters = new URLSearchParams(window.location.search);
    } catch (error) {
      return null;
    }
    var windowValue = parseInt(parameters.get("window"), 10);
    if (page.windows.indexOf(windowValue) >= 0) {
      state.window = windowValue;
    }
    var part = parameters.get("part") || "";
    if (/^[a-z]+-\d+$/.test(part) && outerParts[parseInt(part.split("-")[1], 10) - 1]) {
      state.part = part;
    }
    if (parameters.get("layout") === "paper") {
      state.layout = "paper";
    }
    if (["parts", "volumes"].indexOf(parameters.get("colour")) >= 0) {
      state.colour = parameters.get("colour");
    }
    if (parameters.get("centre") === "origin") {
      state.centre = "origin";
    }
    var token = parseInt(parameters.get("t"), 10);
    return isNaN(token) ? null : token;
  }

  // =====================================================================
  // Moving

  var wordsTimer = null;

  function setIndex(index) {
    // With a stretch chosen, the cursor stays inside it.
    var range = state.part ? stretchIndices() : [0, computed.count - 1];
    state.index = Math.max(range[0], Math.min(range[1], index));
    slider.value = String(state.index);
    if (currentLayout() === "radial") {
      paintRadial();
    } else {
      updatePlane();
    }
    updateSeries();
    updateReadout();
    if (state.playing) {
      if (!wordsTimer) {
        wordsTimer = window.setTimeout(function () {
          wordsTimer = null;
          updateWords();
        }, 250);
      }
    } else {
      updateWords();
    }
    writeAddress();
  }

  var lastFrame = 0;
  var playPosition = 0;

  function frame(now) {
    if (!state.playing) {
      return;
    }
    var elapsed = lastFrame ? now - lastFrame : 16;
    lastFrame = now;
    var range = stretchIndices();
    // The whole story in about 40 seconds; a stretch at the same pace.
    playPosition += (elapsed * computed.count) / 40000;
    var index = Math.floor(playPosition);
    if (index >= range[1]) {
      setIndex(range[1]);
      stop();
      return;
    }
    setIndex(index);
    window.requestAnimationFrame(frame);
  }

  function play() {
    var range = stretchIndices();
    if (state.index >= range[1] || state.index < range[0]) {
      state.index = range[0];
    }
    playPosition = state.index;
    state.playing = true;
    lastFrame = 0;
    playButton.setAttribute("aria-pressed", "true");
    playButton.textContent = "Pause";
    window.requestAnimationFrame(frame);
  }

  function stop() {
    if (!state.playing) {
      return;
    }
    state.playing = false;
    playButton.setAttribute("aria-pressed", "false");
    playButton.textContent = "Play";
    lastWordsKey = "";
    updateWords();
  }

  playButton.addEventListener("click", function () {
    autoplayed = true;
    if (state.playing) {
      stop();
    } else {
      play();
    }
  });

  stretchButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      stop();
      state.part = button.getAttribute("data-part");
      stretchButtons.forEach(function (other) {
        other.setAttribute("aria-pressed", other.getAttribute("data-part") === state.part ? "true" : "false");
      });
      var range = stretchIndices();
      var index = state.index;
      if (index < range[0] || index > range[1]) {
        index = range[1];
      }
      redraw();
      setIndex(index);
    });
  });

  windowSelect.addEventListener("change", function () {
    stop();
    var token = computed.times[state.index];
    state.window = parseInt(windowSelect.value, 10);
    computed = compute(state.window);
    Array.prototype.slice.call(document.querySelectorAll("[data-window-text]")).forEach(function (node) {
      node.textContent = formatNumber(state.window);
    });
    redraw();
    lastWordsKey = "";
    setIndex(indexOfTime(token));
  });

  colourSelect.addEventListener("change", function () {
    state.colour = colourSelect.value;
    redraw();
    setIndex(state.index);
  });

  centreSelect.addEventListener("change", function () {
    state.centre = centreSelect.value;
    redraw();
    setIndex(state.index);
  });

  layoutButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      state.layout = button.getAttribute("data-layout");
      redraw();
      setIndex(state.index);
    });
  });

  // Colours are read from the theme, so a change of theme redraws.
  var themeButton = document.getElementById("theme-button");
  if (themeButton) {
    themeButton.addEventListener("click", function () {
      window.setTimeout(function () {
        redraw();
        setIndex(state.index);
      }, 30);
    });
  }
  if (window.matchMedia) {
    var scheme = window.matchMedia("(prefers-color-scheme: dark)");
    if (scheme.addEventListener) {
      scheme.addEventListener("change", function () {
        redraw();
        setIndex(state.index);
      });
    }
  }

  function redraw() {
    showLayout();
    bins = makeBins();
    if (currentLayout() === "radial") {
      planeView = null;
      drawRadial();
    } else {
      radialView = null;
      drawPlane();
    }
    drawSeries();
    drawTimeline();
  }

  var resizeTimer = null;
  var lastWidth = window.innerWidth;
  window.addEventListener("resize", function () {
    if (resizeTimer) {
      window.clearTimeout(resizeTimer);
    }
    resizeTimer = window.setTimeout(function () {
      if (window.innerWidth === lastWidth && currentLayout() !== "radial") {
        return;
      }
      lastWidth = window.innerWidth;
      redraw();
      setIndex(state.index);
    }, 120);
  });

  // =====================================================================
  // Start
  //
  // With no place in the address, the story plays itself through once when
  // the figure first comes into view (unless the reader asks for less
  // motion); until then the whole path is drawn, as in the paper.

  var autoplayed = false;
  var startToken = readAddress();
  computed = compute(state.window);
  windowSelect.value = String(state.window);
  colourSelect.value = state.colour;
  centreSelect.value = state.centre;
  Array.prototype.slice.call(document.querySelectorAll("[data-window-text]")).forEach(function (node) {
    node.textContent = formatNumber(state.window);
  });
  stretchButtons.forEach(function (button) {
    button.setAttribute("aria-pressed", button.getAttribute("data-part") === state.part ? "true" : "false");
  });
  state.index = startToken === null ? stretchIndices()[1] : indexOfTime(startToken);
  redraw();
  setIndex(state.index);

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (startToken === null && !reduceMotion && "IntersectionObserver" in window) {
    var watcher = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && !autoplayed) {
          autoplayed = true;
          watcher.disconnect();
          state.index = stretchIndices()[0];
          play();
        }
      });
    }, { threshold: 0.35 });
    watcher.observe(radialBox.offsetParent ? radialBox : figure);
  }
})();
