// Mappings: the turning three-dimensional view and the compasses (build/build_mappings.py).
//
// Data come from assets/mappings-dnd-data.js (window.DND_DATA). Every vector
// is (hero, demon, adventurer): its components along archetype dimensions 1 to
// 3, positive toward Hero, Demon, and Adventurer. A differential points from
// its Chaos or Evil end to its Law or Good end; both ends are drawn, since a
// differential has no direction.
//
// The turning view (#dnd-turn) is the D&D story's picture. Each step of the
// story (.oo-step, data-state) names a view (az, el, roll), a source, and
// whether the structure-danger plane and the alignment chart's names show.
// The view is MATLAB's view(az, el), orthographic, then turned clockwise on
// the page by roll. view(90, 0) looks straight along Fool-Hero with Demon to
// the right and Adventurer up; a further quarter turn (roll 90) puts Angel up
// and Traditionalist left, the alignment chart's layout: a turn, not a mirror.
//
// The compasses (.dnd-compass) are the structure-danger plane in the
// alignment chart's orientation: Adventurer right, Angel up. data-source
// draws a source's two differentials; data-pair one of Gygax's pairs.
// Segments are drawn at their length in the plane, so a differential with a
// Hero component stops short of the ring.

(function () {
  "use strict";

  var data = window.DND_DATA;
  if (!data) {
    return;
  }

  var svgNamespace = "http://www.w3.org/2000/svg";
  var judges = data.judges;
  var lineVariable = { LAW_CHAOS: "--dnd-law", GOOD_EVIL: "--dnd-good" };
  var poleVariable = [["--fool", "--hero"], ["--angel", "--demon"], ["--traditionalist", "--adventurer"]];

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

  function text(parent, x, y, content, attributes) {
    var element = make("text", Object.assign({ x: x.toFixed(1), y: y.toFixed(1) }, attributes || {}), parent);
    element.textContent = content;
    return element;
  }

  function clear(svg) {
    while (svg.firstChild) {
      svg.removeChild(svg.firstChild);
    }
  }

  function unit(vector) {
    var length = Math.hypot.apply(null, vector) || 1;
    return vector.map(function (value) {
      return value / length;
    });
  }

  function marker(parent, judgeKey, x, y, radius) {
    var judge = judges.filter(function (item) {
      return item.key === judgeKey;
    })[0];
    var attributes = { class: "dnd-mark j-" + judgeKey };
    if (judge.symbol === "circle") {
      return make("circle", Object.assign(attributes, { cx: x.toFixed(1), cy: y.toFixed(1), r: radius.toFixed(1) }), parent);
    }
    if (judge.symbol === "square") {
      var side = radius * 1.8;
      return make("rect", Object.assign(attributes, { x: (x - side / 2).toFixed(1), y: (y - side / 2).toFixed(1), width: side.toFixed(1), height: side.toFixed(1) }), parent);
    }
    var height = radius * 1.25;
    var points = [[x, y - height], [x - height, y + 0.8 * height], [x + height, y + 0.8 * height]];
    return make("polygon", Object.assign(attributes, { points: points.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") }), parent);
  }

  // A filled arrow from (x1, y1) to its tip at (x2, y2).
  function arrow(parent, x1, y1, x2, y2, colour, width, head) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var length = Math.hypot(dx, dy) || 1;
    var ux = dx / length;
    var uy = dy / length;
    var bx = x2 - ux * head;
    var by = y2 - uy * head;
    var half = head * 0.45;
    make("line", { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: bx.toFixed(1), y2: by.toFixed(1), stroke: colour, "stroke-width": width, "stroke-linecap": "round" }, parent);
    make("polygon", { points: [x2, y2, bx - uy * half, by + ux * half, bx + uy * half, by - ux * half].map(function (v) { return v.toFixed(1); }).join(" "), fill: colour }, parent);
  }

  // Redraw everything when the colour theme changes.
  var redrawers = [];
  function redrawAll() {
    redrawers.forEach(function (redraw) {
      redraw();
    });
  }
  new MutationObserver(redrawAll).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redrawAll);
  }
  var resizeTimer = null;
  window.addEventListener("resize", function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(redrawAll, 120);
  });

  // =========================================================================
  // Compasses

  var ringCounter = 0;

  // Text along a circle about (cx, cy), centred on angle (degrees, anticlockwise
  // from the right). The upper half reads clockwise with tops outward; the lower
  // half anticlockwise with tops inward, so nothing is upside down.
  function arcText(svg, defs, cx, cy, radius, angle, content, attributes) {
    var upper = Math.sin(angle * Math.PI / 180) >= -0.01;
    var span = 85;
    var from = upper ? angle + span : angle - span;
    var to = upper ? angle - span : angle + span;
    var r = radius;
    function point(a) {
      return [cx + r * Math.cos(a * Math.PI / 180), cy - r * Math.sin(a * Math.PI / 180)];
    }
    var start = point(from);
    var end = point(to);
    var id = "dnd-arc-" + (ringCounter += 1);
    make("path", { id: id, d: "M" + start[0].toFixed(1) + "," + start[1].toFixed(1) + " A" + r.toFixed(1) + "," + r.toFixed(1) + " 0 0 " + (upper ? 1 : 0) + " " + end[0].toFixed(1) + "," + end[1].toFixed(1) }, defs);
    var words = make("text", Object.assign({ "dominant-baseline": upper ? "auto" : "hanging" }, attributes || {}), svg);
    var along = make("textPath", { href: "#" + id, startOffset: "50%", "text-anchor": "middle" }, words);
    along.textContent = content;
    return words;
  }

  // The eight directions of the structure-danger plane in the chart's
  // orientation: angle on the page, archetype name, and Ousiome words.
  var compassDirections = [
    { angle: 0, name: "Adventurer", colour: "--adventurer", ousiome: ["unstructured"] },
    { angle: 45, name: "Playful Angel", ousiome: ["unstructured", "safe"] },
    { angle: 90, name: "Angel", colour: "--angel", ousiome: ["safe"] },
    { angle: 135, name: "Saint", ousiome: ["structured", "safe"] },
    { angle: 180, name: "Traditionalist", colour: "--traditionalist", ousiome: ["structured"] },
    { angle: 225, name: "Martinet", ousiome: ["structured", "dangerous"] },
    { angle: 270, name: "Demon", colour: "--demon", ousiome: ["dangerous"] },
    { angle: 315, name: "Chaos Agent", ousiome: ["unstructured", "dangerous"] },
  ];

  function drawCompass(element) {
    var svg = element.querySelector("svg");
    var small = element.getAttribute("data-size") === "small";
    var size = Math.round(element.getBoundingClientRect().width);
    if (size < 60) {
      return;
    }
    clear(svg);
    svg.setAttribute("viewBox", "0 0 " + size + " " + size);
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    var defs = make("defs", {}, svg);
    var half = size / 2;
    var nameFont = Math.max(8.5, size * (small ? 0.040 : 0.036));
    var outerFont = nameFont * 0.86;
    var outerBand = 2.2 * outerFont + 6;
    var band = nameFont * 1.9;
    var ringOuter = half - outerBand;
    var radius = ringOuter - band;
    var cx = half;
    var cy = half;
    function px(x) {
      return cx + x * radius;
    }
    function py(y) {
      return cy - y * radius;
    }

    // cones, in two alternating shades, centred on the eight directions
    compassDirections.forEach(function (direction, position) {
      var a0 = (direction.angle - 22.5) * Math.PI / 180;
      var a1 = (direction.angle + 22.5) * Math.PI / 180;
      var path = "M" + cx + "," + cy + " L" + (cx + radius * Math.cos(a0)).toFixed(1) + "," + (cy - radius * Math.sin(a0)).toFixed(1)
        + " A" + radius.toFixed(1) + "," + radius.toFixed(1) + " 0 0 0 " + (cx + radius * Math.cos(a1)).toFixed(1) + "," + (cy - radius * Math.sin(a1)).toFixed(1) + " Z";
      make("path", { d: path, class: position % 2 === 0 ? "dnd-cone-a" : "dnd-cone-b" }, svg);
    });
    make("line", { x1: px(-1), y1: cy, x2: px(1), y2: cy, class: "dnd-cross" }, svg);
    make("line", { x1: cx, y1: py(-1), x2: cx, y2: py(1), class: "dnd-cross" }, svg);

    // the ring: one band per direction, the archetype's name curved inside it
    compassDirections.forEach(function (direction, position) {
      var a0 = (direction.angle - 22.5) * Math.PI / 180;
      var a1 = (direction.angle + 22.5) * Math.PI / 180;
      function at(r, a) {
        return (cx + r * Math.cos(a)).toFixed(1) + "," + (cy - r * Math.sin(a)).toFixed(1);
      }
      var path = "M" + at(radius, a0) + " L" + at(ringOuter, a0) + " A" + ringOuter.toFixed(1) + "," + ringOuter.toFixed(1) + " 0 0 0 " + at(ringOuter, a1)
        + " L" + at(radius, a1) + " A" + radius.toFixed(1) + "," + radius.toFixed(1) + " 0 0 1 " + at(radius, a0) + " Z";
      var segment = make("path", { d: path, class: "dnd-band" + (position % 2 === 0 ? " cardinal" : "") }, svg);
      if (direction.colour) {
        segment.style.setProperty("--band", css(direction.colour));
      }
      var middle = (radius + ringOuter) / 2;
      // the path sits a third of an em inside the band's middle; upper text
      // stands outward from it, lower text hangs outward from it
      arcText(svg, defs, cx, cy, middle - 0.34 * nameFont, direction.angle, direction.name,
        { class: "dnd-ring-text" + (direction.colour ? " cardinal" : ""), "font-size": (direction.colour ? nameFont : nameFont * 0.92).toFixed(1) });
    });

    // the Ousiome's words, just outside the ring; combinations as two lines
    compassDirections.forEach(function (direction) {
      var upper = Math.sin(direction.angle * Math.PI / 180) >= -0.01;
      var lines = direction.ousiome;
      lines.forEach(function (line, index) {
        var step = outerFont * 1.05;
        var r = upper ? ringOuter + 3 + (lines.length - 1 - index) * step : ringOuter + 3 + index * step;
        arcText(svg, defs, cx, cy, r, direction.angle, line, { class: "dnd-ousiome-text", "font-size": outerFont.toFixed(1) });
      });
    });

    // the differentials
    var records = [];
    var source = element.getAttribute("data-source");
    if (source) {
      records = data.sources[source].differentials;
    } else if (element.hasAttribute("data-pair")) {
      records = [data.pairs[parseInt(element.getAttribute("data-pair"), 10)]];
    }
    var markerRadius = Math.max(2.4, size * 0.011);
    records.forEach(function (record) {
      var colour = css(lineVariable[record.axis]);
      function plane(vector) {
        return [vector[2], -vector[1]];
      }
      judges.forEach(function (judge) {
        var u = plane(record.judges[judge.key]);
        make("line", { x1: px(-u[0]), y1: py(-u[1]), x2: px(u[0]), y2: py(u[1]), stroke: colour, "stroke-width": 0.9, "stroke-opacity": 0.55 }, svg);
        marker(svg, judge.key, px(u[0]), py(u[1]), markerRadius);
        marker(svg, judge.key, px(-u[0]), py(-u[1]), markerRadius);
      });
      var m = plane(record.mean);
      make("line", { x1: px(-m[0]), y1: py(-m[1]), x2: px(m[0]), y2: py(m[1]), stroke: colour, "stroke-width": small ? 2.4 : 3, "stroke-linecap": "round" }, svg);

      // the two words at their ends along the mean line, each with an arrow on
      // its outside pointing to its end. Law-Chaos reads left to right;
      // Evil-Good reads with the head tilted left.
      var rotation = Math.atan2(-m[1], -m[0]) * 180 / Math.PI;
      var fromLawGood = true;
      if (record.axis === "GOOD_EVIL") {
        if (rotation <= 0) {
          rotation += 180;
          fromLawGood = false;
        }
      } else if (rotation > 90 || rotation <= -90) {
        rotation -= 180 * Math.sign(rotation);
        fromLawGood = false;
      }
      var radians = rotation * Math.PI / 180;
      var reading = [Math.cos(radians), Math.sin(radians)];
      var normal = [-Math.sin(radians), Math.cos(radians)];
      var startWord = fromLawGood ? record.law_good : record.chaos_evil;
      var finishWord = fromLawGood ? record.chaos_evil : record.law_good;
      var wordFont = small ? Math.max(8, size * 0.046) : Math.max(10, size * 0.044);
      var offset = 0.07;
      var tip = 0.95;
      var tail = tip - 0.14;
      var edge = tail - 0.03;
      function at(along, across) {
        return [px(along * reading[0] + across * normal[0]), py(along * reading[1] + across * normal[1])];
      }
      var room = (edge - 0.06) * radius;
      var probe = text(svg, 0, 0, startWord.length > finishWord.length ? startWord : finishWord, { class: "dnd-end-word", "font-size": wordFont.toFixed(1) });
      var widest = probe.getComputedTextLength ? probe.getComputedTextLength() : wordFont * 0.55 * probe.textContent.length;
      svg.removeChild(probe);
      if (widest > room) {
        wordFont = Math.max(7, wordFont * room / widest);
      }
      var arrowAcross = offset + 0.33 * wordFont / radius;
      var head = small ? 4.5 : 6;
      var a = at(-tail, arrowAcross);
      var b = at(-tip, arrowAcross);
      arrow(svg, a[0], a[1], b[0], b[1], colour, small ? 1.2 : 1.6, head);
      a = at(tail, arrowAcross);
      b = at(tip, arrowAcross);
      arrow(svg, a[0], a[1], b[0], b[1], colour, small ? 1.2 : 1.6, head);
      var place = at(-edge, offset);
      text(svg, place[0], place[1], startWord, { class: "dnd-end-word", fill: colour, "font-size": wordFont.toFixed(1), "text-anchor": "start", transform: "rotate(" + (-rotation).toFixed(1) + " " + place[0].toFixed(1) + " " + place[1].toFixed(1) + ")" });
      place = at(edge, offset);
      text(svg, place[0], place[1], finishWord, { class: "dnd-end-word", fill: colour, "font-size": wordFont.toFixed(1), "text-anchor": "end", transform: "rotate(" + (-rotation).toFixed(1) + " " + place[0].toFixed(1) + " " + place[1].toFixed(1) + ")" });
    });
  }

  var compasses = Array.prototype.slice.call(document.querySelectorAll(".dnd-compass"));
  compasses.forEach(function (element) {
    redrawers.push(function () {
      drawCompass(element);
    });
  });

  // =========================================================================
  // The turning view

  var turn = document.getElementById("dnd-turn");
  if (turn) {
    var turnSvg = document.getElementById("dnd-turn-svg");
    var steps = Array.prototype.slice.call(document.querySelectorAll(".oo-step[data-step]"));
    var states = steps.map(function (section) {
      return JSON.parse(section.getAttribute("data-state"));
    });
    var shown = { az: 45, el: 26, roll: 0, plane: 0, chart: 0 };
    var source = "gygax1976text";
    var currentStep = 0;
    var animation = null;
    var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var toggles = Array.prototype.slice.call(turn.querySelectorAll(".dnd-source-toggle button"));

    var chartNames = [
      { name: "lawful", at: [0, 0, -1] },
      { name: "chaotic", at: [0, 0, 1] },
      { name: "good", at: [0, -1, 0] },
      { name: "evil", at: [0, 1, 0] },
      { name: "lawful good", at: [0, -0.7071, -0.7071] },
      { name: "chaotic good", at: [0, -0.7071, 0.7071] },
      { name: "lawful evil", at: [0, 0.7071, -0.7071] },
      { name: "chaotic evil", at: [0, 0.7071, 0.7071] },
    ];
    var ends = [
      { name: "Fool", at: [-1, 0, 0], colour: "--fool" },
      { name: "Hero", at: [1, 0, 0], colour: "--hero" },
      { name: "Angel", at: [0, -1, 0], colour: "--angel" },
      { name: "Demon", at: [0, 1, 0], colour: "--demon" },
      { name: "Traditionalist", at: [0, 0, -1], colour: "--traditionalist" },
      { name: "Adventurer", at: [0, 0, 1], colour: "--adventurer" },
    ];

    var project = function (point, view) {
      var az = view.az * Math.PI / 180;
      var el = view.el * Math.PI / 180;
      var roll = view.roll * Math.PI / 180;
      var u = point[0] * Math.cos(az) + point[1] * Math.sin(az);
      var v = -point[0] * Math.sin(az) * Math.sin(el) + point[1] * Math.cos(az) * Math.sin(el) + point[2] * Math.cos(el);
      return [u * Math.cos(roll) + v * Math.sin(roll), -u * Math.sin(roll) + v * Math.cos(roll)];
    };

    var drawTurn = function () {
      var size = Math.round(turnSvg.parentNode.getBoundingClientRect().width);
      if (size < 60) {
        return;
      }
      size = Math.min(size, 640);
      clear(turnSvg);
      turnSvg.setAttribute("viewBox", "0 0 " + size + " " + size);
      turnSvg.setAttribute("width", size);
      turnSvg.setAttribute("height", size);
      var narrow = size < 420;
      var half = size / 2;
      var radius = size * 0.34;
      var nameFont = narrow ? 12 : 15;
      function P(point) {
        var uv = project(point, shown);
        return [half + uv[0] * radius, half - uv[1] * radius];
      }
      function ring(maker) {
        var points = [];
        for (var k = 0; k <= 96; k += 1) {
          var t = k / 96 * 2 * Math.PI;
          var p = P(maker(Math.cos(t), Math.sin(t)));
          points.push(p[0].toFixed(1) + "," + p[1].toFixed(1));
        }
        return points.join(" ");
      }

      // the structure-danger plane (Fool-Hero zero): a tinted disc, with the
      // eight cones as the view settles onto it
      make("polygon", { points: ring(function (c, s) { return [0, c, s]; }), class: "dnd-disc" }, turnSvg);
      if (shown.plane > 0.01) {
        var cones = make("g", { opacity: shown.plane.toFixed(3) }, turnSvg);
        for (var k = 0; k < 8; k += 1) {
          var points = [P([0, 0, 0])];
          for (var j = 0; j <= 8; j += 1) {
            var angle = ((k - 0.5) + j / 8) * Math.PI / 4;
            points.push(P([0, Math.sin(angle), Math.cos(angle)]));
          }
          make("polygon", { points: points.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" "), class: k % 2 === 0 ? "dnd-cone-a" : "dnd-cone-b" }, cones);
        }
      }
      // cage: the three great circles
      make("polyline", { points: ring(function (c, s) { return [c, s, 0]; }), class: "dnd-cage" }, turnSvg);
      make("polyline", { points: ring(function (c, s) { return [c, 0, s]; }), class: "dnd-cage" }, turnSvg);
      make("polyline", { points: ring(function (c, s) { return [0, c, s]; }), class: "dnd-cage" }, turnSvg);

      // the axes, each half in its pole's colour; a half pointing at the
      // viewer fades with its name
      var centre = P([0, 0, 0]);
      ends.forEach(function (end) {
        var tipPoint = P(end.at);
        var reach = Math.hypot(tipPoint[0] - centre[0], tipPoint[1] - centre[1]) / radius;
        var seen = Math.min(1, Math.max(0, (reach - 0.12) / 0.45));
        var colour = css(end.colour);
        make("line", { x1: centre[0].toFixed(1), y1: centre[1].toFixed(1), x2: tipPoint[0].toFixed(1), y2: tipPoint[1].toFixed(1), stroke: colour, "stroke-width": 2, opacity: (0.25 + 0.75 * seen).toFixed(3) }, turnSvg);
        var label = P(end.at.map(function (value) { return value * 1.16; }));
        var labelSeen = seen * (1 - shown.chart);
        if (labelSeen > 0.02) {
          text(turnSvg, label[0], label[1] + nameFont * 0.35, end.name, { class: "dnd-axis-name", fill: colour, "font-size": nameFont, "text-anchor": "middle", opacity: labelSeen.toFixed(3) });
        }
      });

      // the alignment chart's names arrive with the last quarter turn
      if (shown.chart > 0.02) {
        chartNames.forEach(function (item) {
          var place = P(item.at.map(function (value) { return value * 1.2; }));
          text(turnSvg, place[0], place[1] + nameFont * 0.35, item.name, { class: "dnd-chart-name", "font-size": nameFont, "text-anchor": "middle", opacity: shown.chart.toFixed(3) });
        });
      }

      // the differentials: per judge faint, the mean heavy, with a drop line
      // from each end of the mean to the structure-danger plane
      var outOfPlane = 1 - shown.plane;
      data.sources[source].differentials.forEach(function (record) {
        var colour = css(lineVariable[record.axis]);
        if (outOfPlane > 0.02) {
          [1, -1].forEach(function (sign) {
            var end = record.mean.map(function (value) { return sign * value; });
            var top = P(end);
            var foot = P([0, end[1], end[2]]);
            make("line", { x1: top[0].toFixed(1), y1: top[1].toFixed(1), x2: foot[0].toFixed(1), y2: foot[1].toFixed(1), class: "dnd-drop", opacity: outOfPlane.toFixed(3) }, turnSvg);
          });
        }
        judges.forEach(function (judge) {
          var u = record.judges[judge.key];
          var p1 = P(u);
          var p2 = P(u.map(function (value) { return -value; }));
          make("line", { x1: p1[0].toFixed(1), y1: p1[1].toFixed(1), x2: p2[0].toFixed(1), y2: p2[1].toFixed(1), stroke: colour, "stroke-width": 1, "stroke-opacity": 0.5 }, turnSvg);
          marker(turnSvg, judge.key, p1[0], p1[1], narrow ? 3 : 3.8);
          marker(turnSvg, judge.key, p2[0], p2[1], narrow ? 3 : 3.8);
        });
        var a = P(record.mean);
        var b = P(record.mean.map(function (value) { return -value; }));
        make("line", { x1: a[0].toFixed(1), y1: a[1].toFixed(1), x2: b[0].toFixed(1), y2: b[1].toFixed(1), stroke: colour, "stroke-width": 3.5, "stroke-linecap": "round" }, turnSvg);
        // the pole words just inside the ends, set off the line
        var dx = a[0] - b[0];
        var dy = a[1] - b[1];
        var length = Math.hypot(dx, dy) || 1;
        var nx = -dy / length;
        var ny = dx / length;
        var gap = nameFont * 1.0;
        [[record.mean, record.law_good], [record.mean.map(function (value) { return -value; }), record.chaos_evil]].forEach(function (pair) {
          var place = P(pair[0].map(function (value) { return value * 0.78; }));
          text(turnSvg, place[0] + gap * nx, place[1] + gap * ny + nameFont * 0.35, pair[1], { class: "dnd-pole-word", fill: colour, "font-size": nameFont, "text-anchor": "middle" });
        });
      });
    };

    var ease = function (t) {
      return t * t * (3 - 2 * t);
    };

    var target = function (state) {
      return { az: state.view.az, el: state.view.el, roll: state.view.roll, plane: state.plane ? 1 : 0, chart: state.chart ? 1 : 0 };
    };

    var glide = function (to, duration) {
      if (animation) {
        window.cancelAnimationFrame(animation);
        animation = null;
      }
      if (reduceMotion || !duration) {
        shown = to;
        drawTurn();
        return;
      }
      var from = Object.assign({}, shown);
      var started = null;
      var frame = function (now) {
        if (started === null) {
          started = now;
        }
        var t = Math.min(1, (now - started) / duration);
        var s = ease(t);
        Object.keys(to).forEach(function (key) {
          shown[key] = from[key] + (to[key] - from[key]) * s;
        });
        drawTurn();
        animation = t < 1 ? window.requestAnimationFrame(frame) : null;
      };
      animation = window.requestAnimationFrame(frame);
    };

    var setSource = function (key) {
      source = key;
      toggles.forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-source") === key ? "true" : "false");
      });
      drawTurn();
    };

    var showStep = function (number, animate) {
      if (number === currentStep) {
        return;
      }
      currentStep = number;
      steps.forEach(function (section) {
        section.classList.toggle("active", section.getAttribute("data-step") === String(number));
      });
      try {
        var address = new URL(window.location.href);
        if (number === 1) {
          address.searchParams.delete("step");
        } else {
          address.searchParams.set("step", String(number));
        }
        window.history.replaceState(null, "", address.toString());
      } catch (error) {
        // the step still shows
      }
      var state = states[number - 1];
      source = state.source;
      toggles.forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-source") === source ? "true" : "false");
      });
      glide(target(state), animate ? 1100 : 0);
    };

    toggles.forEach(function (button) {
      button.addEventListener("click", function () {
        setSource(button.getAttribute("data-source"));
      });
    });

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
    redrawers.push(drawTurn);
  }

  redrawAll();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(redrawAll);
  }
})();
