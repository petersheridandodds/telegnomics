// The Mythome: a story's path through the space of meaning, as it is read.
//
// The page is the paper's Figure 9 made interactive. The story's reduced
// series (window.MYTHOME_STORY, from build/mythome_series.py) holds, for each
// block of 100 tokens, the number of scored words and the sums of their five
// scores. A window of any multiple of 100 tokens is then a ratio of sums, so
// the smoothing can change in the page. Windows start at tokens 1, 101, 201,
// ..., as in figtelegnomic_timeseries9017.m.
//
// State in the address: ?t=<token at the window's centre>&window=<tokens>&part=<volume-2>.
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
        var path = new URL(address, window.location.href).pathname;
        return path !== here;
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

  var planeSvg = document.getElementById("m-plane");
  var planePlot = planeSvg.parentNode;
  var tip = document.getElementById("m-tip");
  var partsSvg = document.getElementById("m-parts");
  var slider = document.getElementById("m-time");
  var readout = document.getElementById("m-readout");
  var playButton = document.getElementById("m-play");
  var windowSelect = document.getElementById("m-window");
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

  var state = {
    window: page.window,
    index: 0,
    part: "",
    playing: false
  };
  var computed = null;
  var planeView = null;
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
    var scoredCounts = new Float64Array(windowCount);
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
      scoredCounts[start] = runningCount;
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
    var span = Math.ceil((largest * 1.08) / 2.5) * 2.5;
    return {
      count: windowCount,
      values: values,
      times: times,
      scoredCounts: scoredCounts,
      span: span,
      middles: middles
    };
  }

  function epochOf(index) {
    return Math.min(page.epochs - 1, Math.floor((page.epochs * index) / computed.count));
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

  function inStretch(index) {
    var range = partRange(state.part);
    var time = computed.times[index];
    return time >= range[0] && time <= range[1];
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

  // ---------------------------------------------------------------------
  // The plane

  function drawPlane() {
    var width = planePlot.clientWidth;
    var height = planePlot.clientHeight;
    if (!width || !height) {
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
    var inner = Math.min(width, height) - 2 * margin;
    var scale = inner / span;

    function toX(value) {
      return width / 2 + (value - centreX) * scale;
    }

    function toY(value) {
      return height / 2 - (value - centreY) * scale;
    }

    planeView = { toX: toX, toY: toY, scale: scale, width: width, height: height };

    // Grid every 1 or 2 units, axes through the centre of the plane, and the
    // two diagonals (goodness, aggression) through it.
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

    // The story's average.
    var average = element("g", { "class": "adv" }, planeSvg);
    var averageX = toX(story.mean[POWER]);
    var averageY = toY(story.mean[DANGER]);
    element("line", { x1: averageX - 6, x2: averageX + 6, y1: averageY, y2: averageY, "class": "m-average" }, average);
    element("line", { x1: averageX, x2: averageX, y1: averageY - 6, y2: averageY + 6, "class": "m-average" }, average);
    var averageLabel = element("text", { x: averageX + 8, y: averageY - 6, "class": "m-average-label" }, average);
    averageLabel.textContent = "story average";

    // Layers: the whole path faded, the chosen stretch, and the path read so far.
    planeView.faded = element("g", {}, planeSvg);
    planeView.stretch = element("g", {}, planeSvg);
    planeView.gel = element("path", { "class": "m-path gel" }, planeSvg);
    planeView.done = element("g", {}, planeSvg);
    planeView.ghost = element("circle", { r: 7, "class": "m-ghost", visibility: "hidden" }, planeSvg);
    planeView.ring = element("circle", { r: 11, "class": "m-dot-ring" }, planeSvg);
    planeView.dot = element("circle", { r: 5.5, "class": "m-dot" }, planeSvg);

    var range = stretchIndices();
    for (var epoch = 0; epoch < page.epochs; epoch += 1) {
      var first = Math.floor((epoch * computed.count) / page.epochs);
      var last = Math.min(computed.count - 1, Math.floor(((epoch + 1) * computed.count) / page.epochs));
      element("path", { d: pathData(first, last), "class": "m-path faded m-epoch-" + epoch }, planeView.faded);
      var stretchFirst = Math.max(first, range[0]);
      var stretchLast = Math.min(last, range[1]);
      if (state.part && stretchLast > stretchFirst) {
        element("path", { d: pathData(stretchFirst, stretchLast), "class": "m-path stretch m-epoch-" + epoch }, planeView.stretch);
      }
    }
    planeView.doneEpochs = [];
    for (var each = 0; each < page.epochs; each += 1) {
      planeView.doneEpochs.push(element("path", { "class": "m-path done m-epoch-" + each }, planeView.done));
    }

    // Compass names around the frame, each pointing its way: the four poles
    // at the middles of the edges, the four diagonals in the corners, each
    // held against its edge so that none overlap.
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
      var text = across < -0.1 ? arrow + " " + direction.name : direction.name + " " + arrow;
      holder.innerHTML = pillHtml(text, direction.colours);
      planePlot.appendChild(holder);
    });
    updatePlane();
  }

  function pathData(first, last) {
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
    var range = stretchIndices();
    var start = state.part ? range[0] : 0;
    var end = state.index;
    var gelParts = [];
    for (var epoch = 0; epoch < page.epochs; epoch += 1) {
      var first = Math.max(start, Math.floor((epoch * computed.count) / page.epochs));
      var last = Math.min(end, Math.floor(((epoch + 1) * computed.count) / page.epochs));
      if (last > first) {
        var data = pathData(first, last);
        planeView.doneEpochs[epoch].setAttribute("d", data);
        gelParts.push(data);
      } else {
        planeView.doneEpochs[epoch].setAttribute("d", "");
      }
    }
    planeView.gel.setAttribute("d", gelParts.join(""));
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

  // ---------------------------------------------------------------------
  // The five time series

  function drawSeries() {
    seriesViews = [];
    seriesFigures.forEach(function (figure) {
      var key = figure.getAttribute("data-series");
      var position = keys.indexOf(key);
      var svg = figure.querySelector("svg");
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
      var tickStep = 100000;
      for (var token = 0; token <= story.tokens; token += tickStep) {
        element("line", { x1: toX(token), x2: toX(token), y1: top, y2: top + plotHeight, "class": "m-grid-line" }, grid);
        var tick = element("text", { x: toX(token), y: top + plotHeight + 14, "class": "m-tick", "text-anchor": "middle" }, grid);
        tick.textContent = String(token / tickStep);
      }
      var axisLabel = element("text", { x: left + plotWidth, y: height - 4, "class": "m-tick", "text-anchor": "end" }, grid);
      axisLabel.textContent = "×10⁵ tokens";
      outerParts.forEach(function (part, partIndex) {
        if (partIndex > 0) {
          element("line", { x1: toX(part.time), x2: toX(part.time), y1: top, y2: top + plotHeight, "class": "m-volume-line" }, grid);
        }
      });

      var gel = element("path", { "class": "m-path gel" }, svg);
      var gelParts = [];
      var values = computed.values[position];
      for (var epoch = 0; epoch < page.epochs; epoch += 1) {
        var first = Math.floor((epoch * computed.count) / page.epochs);
        var last = Math.min(computed.count - 1, Math.floor(((epoch + 1) * computed.count) / page.epochs));
        var parts = [];
        for (var index = first; index <= last; index += 1) {
          parts.push((index === first ? "M" : "L") + toX(computed.times[index]).toFixed(1) + "," + toY(values[index]).toFixed(1));
        }
        var data = parts.join("");
        gelParts.push(data);
        element("path", { d: data, "class": "m-path m-epoch-" + epoch }, svg);
      }
      gel.setAttribute("d", gelParts.join(""));

      // Shade what lies outside the chosen stretch.
      var range = partRange(state.part);
      if (state.part) {
        element("rect", { x: left, y: top, width: Math.max(0, toX(range[0]) - left), height: plotHeight, "class": "m-outside" }, svg);
        element("rect", { x: toX(range[1]), y: top, width: Math.max(0, left + plotWidth - toX(range[1])), height: plotHeight, "class": "m-outside" }, svg);
      }

      var cursor = element("line", { y1: top, y2: top + plotHeight, "class": "m-cursor" }, svg);
      var dot = element("circle", { r: 3.5, "class": "m-dot" }, svg);
      var view = { key: key, position: position, svg: svg, toX: toX, toY: toY, left: left, plotWidth: plotWidth, cursor: cursor, dot: dot, valueNode: figure.querySelector("[data-value]") };
      seriesViews.push(view);
      attachScrub(svg, function (clientX) {
        var box = svg.getBoundingClientRect();
        var fraction = (clientX - box.left - view.left) / view.plotWidth;
        return fraction * story.tokens;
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
    var dragging = false;
    node.addEventListener("pointerdown", function (event) {
      dragging = true;
      stop();
      if (node.setPointerCapture) {
        node.setPointerCapture(event.pointerId);
      }
      setIndex(indexOfTime(tokenAt(event.clientX)));
    });
    node.addEventListener("pointermove", function (event) {
      if (dragging) {
        setIndex(indexOfTime(tokenAt(event.clientX)));
      }
    });
    function end() {
      dragging = false;
    }
    node.addEventListener("pointerup", end);
    node.addEventListener("pointercancel", end);
  }

  // ---------------------------------------------------------------------
  // The timeline: parts as bands, the ten colours, a slider over it all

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
    for (var epoch = 0; epoch < page.epochs; epoch += 1) {
      var first = Math.floor((epoch * computed.count) / page.epochs);
      var last = Math.min(computed.count - 1, Math.floor(((epoch + 1) * computed.count) / page.epochs));
      var x1 = epoch === 0 ? 0 : toX(computed.times[first]);
      var x2 = epoch === page.epochs - 1 ? width : toX(computed.times[last]);
      element("rect", { x: x1, y: 37, width: Math.max(0, x2 - x1), height: 9, style: "fill: var(--m-epoch-" + epoch + ")" }, strip);
    }
    // The slider runs over window centres, so its thumb sits at the cursor.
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

  // ---------------------------------------------------------------------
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

  // ---------------------------------------------------------------------
  // Words pulling the stretch

  var wordList = story.words.list;
  var wordSegments = story.words.segments;
  var lastWordsKey = "";

  function wordSlug(word) {
    return word.trim().replace(/[ \/]/g, "-");
  }

  function wordItem(entry, count) {
    var word = entry[0];
    var power = entry[1 + POWER];
    var danger = entry[1 + DANGER];
    var direction = nearestDirection((Math.atan2(danger, power) * 180) / Math.PI);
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

  // ---------------------------------------------------------------------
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
        if (state.window !== page.window) {
          address.searchParams.set("window", String(state.window));
        } else {
          address.searchParams.delete("window");
        }
        if (state.part) {
          address.searchParams.set("part", state.part);
        } else {
          address.searchParams.delete("part");
        }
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
    var token = parseInt(parameters.get("t"), 10);
    return isNaN(token) ? null : token;
  }

  // ---------------------------------------------------------------------
  // Moving

  var wordsTimer = null;

  function setIndex(index) {
    // With a stretch chosen, the cursor stays inside it.
    var range = state.part ? stretchIndices() : [0, computed.count - 1];
    state.index = Math.max(range[0], Math.min(range[1], index));
    slider.value = String(state.index);
    updatePlane();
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
    if (state.playing) {
      stop();
    } else {
      play();
    }
  });

  function setPart(part) {
    state.part = part;
    stretchButtons.forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-part") === part ? "true" : "false");
    });
    var range = stretchIndices();
    var index = state.index;
    if (index < range[0] || index > range[1]) {
      index = range[0];
    }
    redraw();
    setIndex(index);
  }

  stretchButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      stop();
      setPart(button.getAttribute("data-part"));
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

  function redraw() {
    drawPlane();
    drawSeries();
    drawTimeline();
  }

  var resizeTimer = null;
  window.addEventListener("resize", function () {
    if (resizeTimer) {
      window.clearTimeout(resizeTimer);
    }
    resizeTimer = window.setTimeout(redraw, 120);
  });

  // ---------------------------------------------------------------------
  // Start

  var startToken = readAddress();
  computed = compute(state.window);
  windowSelect.value = String(state.window);
  Array.prototype.slice.call(document.querySelectorAll("[data-window-text]")).forEach(function (node) {
    node.textContent = formatNumber(state.window);
  });
  stretchButtons.forEach(function (button) {
    button.setAttribute("aria-pressed", button.getAttribute("data-part") === state.part ? "true" : "false");
  });
  // Without a place in the address, open at the end, with the whole path
  // drawn as in the paper's figure; Play then starts from the beginning.
  state.index = startToken === null ? stretchIndices()[1] : indexOfTime(startToken);
  redraw();
  setIndex(state.index);
})();
