// Ousiogram for a story page.
//
// The plot shows one plane of archetype space: two of the six archetype
// dimensions, one across and one up. The shaded squares are a 2-d histogram
// of all base characters on that plane; the story's characters are the
// points, labelled horizontally and pushed apart so names do not overlap.
// Each label's number is the character's distance from the centre in the
// plane (the length of its two components together).
//
// Planes are chosen with the selector matrix: cell "i–j" puts dimension i
// across and dimension j up. Cell 3–2 is D&D: dimension 3 across, dimension 2
// up. From there, the down button goes to the Upside Down, where dimension 2
// is flipped and the axes read as D&D's alignment chart: lawful and chaotic
// across, evil and good up.
//
// The plane is kept in the address (?plane=1-2, ?plane=upside-down) so a view
// can be shared.

(function () {
  "use strict";

  var data = window.OUSIOGRAM_DATA;
  var story = window.STORY;
  if (!data || !story) {
    return;
  }

  var dimensionCount = data.dimensions;
  var characterCount = data.count;
  var upsideDown = "upside-down";
  var dndPlane = "3-2";

  // ---- data ----

  function decodeComponents(text, scale) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    var view = new DataView(bytes.buffer);
    var values = new Float32Array(binary.length / 2);
    for (var position = 0; position < values.length; position += 1) {
      values[position] = view.getInt16(position * 2, true) / scale;
    }
    return values;
  }

  var components = decodeComponents(data.components, data.scale);

  function component(character, dimension) {
    return components[character * dimensionCount + dimension];
  }

  var plural = {
    "Fool": "fools",
    "Hero": "heroes",
    "Angel": "angels",
    "Demon": "demons",
    "Traditionalist": "traditionalists",
    "Adventurer": "adventurers",
    "Lone Wolf": "lone wolves",
    "Diva": "divas",
    "Outcast": "outcasts",
    "Sophisticate": "sophisticates",
    "Brute": "brutes",
    "Geek": "geeks",
  };

  function cssName(name) {
    return name.toLowerCase().replace(/ /g, "-");
  }

  function archetypeAddress(slug) {
    return story.archetypePrefix + slug + "/" + story.pageSuffix;
  }

  // ---- planes ----

  function validPlane(text) {
    if (text === upsideDown) {
      return true;
    }
    var match = /^([1-6])-([1-6])$/.exec(text || "");
    return Boolean(match) && match[1] !== match[2];
  }

  // A pole: dimension index (0-based) and side (+1 positive, -1 negative).
  function pole(dimension, side) {
    var name = data.poles[dimension][side > 0 ? 1 : 0];
    return { dimension: dimension, side: side, name: name };
  }

  function planeSpec(plane) {
    if (plane === upsideDown) {
      return {
        x: 2,
        y: 1,
        ySign: -1,
        dnd: true,
        labels: {
          left: "lawful",
          right: "chaotic",
          top: "good",
          bottom: "evil",
          tl: "lawful good",
          tr: "chaotic good",
          bl: "lawful evil",
          br: "chaotic evil",
        },
      };
    }
    var parts = plane.split("-");
    return { x: parseInt(parts[0], 10) - 1, y: parseInt(parts[1], 10) - 1, ySign: 1, dnd: false };
  }

  // The class of two poles, named with the higher dimension first, the
  // second in the plural: "demon-heroes".
  function cornerLabel(first, second) {
    var higher = first.dimension > second.dimension ? first : second;
    var lower = higher === first ? second : first;
    return {
      text: higher.name.toLowerCase() + "-" + plural[lower.name],
      slug: (higher.name + "-" + lower.name).replace(/ /g, "-"),
      poles: [higher, lower],
    };
  }

  // ---- elements ----

  var root = document.getElementById("ousiogram");
  var svg = document.getElementById("og-svg");
  var caption = document.getElementById("og-caption");
  var easter = document.getElementById("og-easter");
  var selector = document.getElementById("plane-selector");
  var castItems = Array.prototype.slice.call(document.querySelectorAll(".cast [data-member]"));
  var svgNamespace = "http://www.w3.org/2000/svg";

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

  function escapeText(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // ---- state ----

  var currentPlane = "1-2";
  var savedTheme = null;

  function readPlane() {
    try {
      var parameter = new URL(window.location.href).searchParams.get("plane");
      if (validPlane(parameter)) {
        return parameter;
      }
    } catch (error) {
      // fall through to the default plane
    }
    return "1-2";
  }

  function writePlane() {
    try {
      var address = new URL(window.location.href);
      if (currentPlane === "1-2") {
        address.searchParams.delete("plane");
      } else {
        address.searchParams.set("plane", currentPlane);
      }
      window.history.replaceState(null, "", address.toString());
    } catch (error) {
      // addresses cannot always be rewritten (some local files); the view still changes
    }
  }

  function enterUpsideDown(entering) {
    var html = document.documentElement;
    if (entering && !html.hasAttribute("data-upside-down")) {
      savedTheme = html.getAttribute("data-theme");
      html.setAttribute("data-upside-down", "");
      html.setAttribute("data-theme", "dark");
    } else if (!entering && html.hasAttribute("data-upside-down")) {
      html.removeAttribute("data-upside-down");
      if (savedTheme === null) {
        html.removeAttribute("data-theme");
      } else {
        html.setAttribute("data-theme", savedTheme);
      }
    }
  }

  // ---- selector matrix ----

  var downTriangle = '<svg viewBox="0 0 20 20" aria-hidden="true"><polygon points="3,5 17,5 10,16"></polygon></svg>';
  var upTriangle = '<svg viewBox="0 0 20 20" aria-hidden="true"><polygon points="3,15 17,15 10,4"></polygon></svg>';

  function drawSelector() {
    var cells = [];
    for (var row = 1; row <= dimensionCount; row += 1) {
      for (var column = 1; column <= dimensionCount; column += 1) {
        if (row === column) {
          cells.push('<span class="plane-cell empty"></span>');
          continue;
        }
        var plane = row + "-" + column;
        if (plane === dndPlane) {
          if (currentPlane === dndPlane) {
            cells.push('<button type="button" class="plane-cell dnd here" data-plane="' + upsideDown + '" title="Go down" aria-label="Go down into the Upside Down">' + downTriangle + "</button>");
          } else if (currentPlane === upsideDown) {
            cells.push('<button type="button" class="plane-cell dnd upside" data-plane="' + dndPlane + '" title="Back up" aria-label="Come back up">' + upTriangle + "</button>");
          } else {
            cells.push('<button type="button" class="plane-cell dnd" data-plane="' + dndPlane + '" title="Dimension 3 across, dimension 2 up">D&amp;D</button>');
          }
          continue;
        }
        cells.push('<button type="button" class="plane-cell' + (plane === currentPlane ? " on" : "") + '" data-plane="' + plane + '" aria-pressed="' + (plane === currentPlane ? "true" : "false") + '" title="Dimension ' + row + " across, dimension " + column + ' up">' + row + "–" + column + "</button>");
      }
    }
    selector.innerHTML = cells.join("");
  }

  selector.addEventListener("click", function (event) {
    var button = event.target.closest("[data-plane]");
    if (!button) {
      return;
    }
    setPlane(button.getAttribute("data-plane"));
  });

  // ---- pole and corner labels ----

  function drawLabels(spec) {
    var left;
    var right;
    var top;
    var bottom;
    var corners;
    if (spec.dnd) {
      left = spec.labels.left;
      right = spec.labels.right;
      top = spec.labels.top;
      bottom = spec.labels.bottom;
      corners = { tl: spec.labels.tl, tr: spec.labels.tr, bl: spec.labels.bl, br: spec.labels.br };
    } else {
      left = pole(spec.x, -1);
      right = pole(spec.x, 1);
      top = pole(spec.y, spec.ySign);
      bottom = pole(spec.y, -spec.ySign);
      corners = {
        tl: cornerLabel(left, top),
        tr: cornerLabel(right, top),
        bl: cornerLabel(left, bottom),
        br: cornerLabel(right, bottom),
      };
    }
    // Compass ring: screen angles, clockwise from the right (0 right, 90 down,
    // 180 left, 270 up). Corner bands blend from the colour of the pole at the
    // start of the arc to the pole at its end, in the direction text is read.
    function poleEntry(item, angle) {
      if (typeof item === "string") {
        return { angle: angle, text: item, href: null, colours: [], kind: "cardinal" };
      }
      return { angle: angle, text: plural[item.name], href: archetypeAddress(item.name.replace(/ /g, "-")), colours: [item.name], kind: "cardinal" };
    }
    // Intercardinal labels are stacked in two lines, first word on top:
    // "demon-" over "heroes", "lawful" over "good".
    function cornerEntry(item, angle) {
      if (typeof item === "string") {
        var parts = item.split(" ");
        return { angle: angle, lines: [parts[0], parts.slice(1).join(" ")], href: null, colours: [], kind: "corner" };
      }
      // Pairs of the first three dimensions have cube names: paragons, rogue heroes.
      var cube = item.poles[0].dimension < 3 && item.poles[1].dimension < 3 ? (data.cubeNames || {})[item.slug] : null;
      var lines = [item.poles[0].name.toLowerCase() + "-", plural[item.poles[1].name]];
      if (cube) {
        var cubeWords = cube.split(" ");
        lines = cubeWords.length > 1 ? [cubeWords[0], cubeWords.slice(1).join(" ")] : [cube];
      }
      return {
        angle: angle,
        lines: lines,
        href: archetypeAddress(item.slug),
        colours: [item.poles[0].name, item.poles[1].name],
        kind: "corner",
      };
    }
    ringLabels = [
      poleEntry(right, 0),
      cornerEntry(corners.br, 45),
      poleEntry(bottom, 90),
      cornerEntry(corners.bl, 135),
      poleEntry(left, 180),
      cornerEntry(corners.tl, 225),
      poleEntry(top, 270),
      cornerEntry(corners.tr, 315),
    ];
    if (spec.dnd) {
      caption.textContent = "The Upside Down: dimension 3 across as lawful ⇔ chaotic, dimension 2 flipped and up as evil ⇔ good. The shading shows where all " + characterCount.toLocaleString() + " characters fall, smoothed; the alternating wedges are the eight directions of the compass; each number is a character’s distance from the centre.";
    } else {
      var across = data.poles[spec.x][0] + " ⇔ " + data.poles[spec.x][1];
      var up = data.poles[spec.y][0] + " ⇔ " + data.poles[spec.y][1];
      var text = "Dimension " + (spec.x + 1) + " across (" + across + "), dimension " + (spec.y + 1) + " up (" + up + "). The shading shows where all " + characterCount.toLocaleString() + " characters fall, smoothed; the alternating wedges are the eight directions of the compass; each number is a character’s distance from the centre.";
      if (currentPlane === dndPlane) {
        text += " This is the D&D plane: ▼ in the selector goes down.";
      }
      caption.textContent = text;
    }
    if (labelsByRank()) {
      caption.textContent += " Points are labelled by their rank in the list.";
    }
    easter.hidden = !spec.dnd;
  }

  // ---- the plot ----

  function cssColour(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function parseColour(text) {
    var hex = text.replace("#", "");
    if (hex.length === 3) {
      hex = hex.split("").map(function (digit) {
        return digit + digit;
      }).join("");
    }
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }

  function ramp(stops, fraction) {
    var scaled = Math.max(0, Math.min(1, fraction)) * (stops.length - 1);
    var low = Math.min(Math.floor(scaled), stops.length - 2);
    var mix = scaled - low;
    var colour = [0, 1, 2].map(function (channel) {
      return Math.round(stops[low][channel] + (stops[low + 1][channel] - stops[low][channel]) * mix);
    });
    return "rgb(" + colour.join(",") + ")";
  }

  function textWidth(element) {
    try {
      return element.getComputedTextLength();
    } catch (error) {
      return element.textContent.length * 7;
    }
  }

  var hot = -1;
  var ringLabels = [];

  // On a narrow screen a big cast is labelled by list rank, not by name.
  function labelsByRank() {
    return svg.parentNode.getBoundingClientRect().width < 440 && story.members.length > 12;
  }

  function drawPlot(spec) {
    var size = Math.round(svg.parentNode.getBoundingClientRect().width);
    if (size < 50) {
      return;
    }
    var narrow = size < 440;
    var fontSize = narrow ? 11 : 13;
    var byRank = labelsByRank();
    svg.setAttribute("viewBox", "0 0 " + size + " " + size);
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.innerHTML = "";
    var half = size / 2;
    var cardinalFont = narrow ? 14 : 18;
    var cornerFont = cardinalFont;
    var bandHalf = Math.max(0.725 * cardinalFont, 1.3 * cornerFont);
    var ringMiddle = half - bandHalf - 2;
    var ringRadius = ringMiddle - bandHalf;
    // Components are at most 100 in any plane (a character's whole size), so
    // radius 100 fills the circle inside the ring.
    var reach = ringRadius - 6;
    var fullScale = 100;
    function toX(value) {
      return half + value / fullScale * reach;
    }
    function toY(value) {
      return half - spec.ySign * value / fullScale * reach;
    }
    make("circle", { cx: half, cy: half, r: reach.toFixed(1), class: "og-bound" }, svg);

    // the eight cones of the compass, alternating two shades
    var cones = make("g", { class: "og-cones" }, svg);
    for (var cone = 0; cone < 8; cone += 1) {
      var middleAngle = cone * 45;
      var startPoint = polar(half, reach, middleAngle - 22.5);
      var endPoint = polar(half, reach, middleAngle + 22.5);
      make("path", {
        d: "M" + half + "," + half + " L" + startPoint[0].toFixed(2) + "," + startPoint[1].toFixed(2) + " A" + reach.toFixed(2) + "," + reach.toFixed(2) + " 0 0 1 " + endPoint[0].toFixed(2) + "," + endPoint[1].toFixed(2) + " Z",
        class: "og-cone " + (cone % 2 ? "intercardinal" : "cardinal"),
      }, cones);
    }

    // smoothed distribution of all characters
    drawDensity(spec, half, reach, fullScale);

    make("line", { x1: half - 14, y1: half, x2: half + 14, y2: half, class: "og-cross" }, svg);
    make("line", { x1: half, y1: half - 14, x2: half, y2: half + 14, class: "og-cross" }, svg);

    // the story's characters
    var layer = make("g", { class: "og-members" }, svg);
    var members = story.members.map(function (member, position) {
      var across = component(member.index, spec.x);
      var up = component(member.index, spec.y);
      var group = make("g", { class: "og-member", "data-member": position }, layer);
      var link = make("a", { href: member.href }, group);
      var line = make("line", { class: "og-leader" }, link);
      var box = make("rect", { class: "og-box", rx: 3 }, link);
      var label = make("text", { class: "og-name", "font-size": fontSize }, link);
      var distance = Math.round(Math.sqrt(across * across + up * up));
      if (byRank) {
        label.textContent = String(position + 1);
        label.appendChild(make("title", {})).textContent = member.name + ", " + distance;
      } else {
        label.innerHTML = escapeText(member.name) + ' <tspan class="og-distance" font-size="' + (fontSize - 2) + '">' + distance + "</tspan>";
      }
      var width = textWidth(label) + (byRank ? 6 : 8);
      var height = fontSize + 6;
      return {
        group: group,
        line: line,
        box: box,
        label: label,
        href: member.href,
        px: toX(across),
        py: toY(up),
        width: width,
        height: height,
        cx: 0,
        cy: 0,
        wantX: 0,
        wantY: 0,
      };
    });

    placeLabels(members, size, ringRadius - 1);

    members.forEach(function (member) {
      var left = member.cx - member.width / 2;
      var top = member.cy - member.height / 2;
      member.box.setAttribute("x", left.toFixed(1));
      member.box.setAttribute("y", top.toFixed(1));
      member.box.setAttribute("width", member.width.toFixed(1));
      member.box.setAttribute("height", member.height.toFixed(1));
      member.label.setAttribute("x", (left + 4).toFixed(1));
      member.label.setAttribute("y", (member.cy + fontSize * 0.36).toFixed(1));
      var nearX = Math.max(left, Math.min(member.px, left + member.width));
      var nearY = Math.max(top, Math.min(member.py, top + member.height));
      var gap = Math.hypot(nearX - member.px, nearY - member.py);
      if (gap > 3) {
        member.line.setAttribute("x1", member.px.toFixed(1));
        member.line.setAttribute("y1", member.py.toFixed(1));
        member.line.setAttribute("x2", nearX.toFixed(1));
        member.line.setAttribute("y2", nearY.toFixed(1));
      } else {
        member.line.remove();
      }
    });
    // dots sit above every label so none is hidden
    var dots = make("g", { class: "og-dots" }, svg);
    members.forEach(function (member, position) {
      var link = make("a", { href: member.href }, dots);
      make("circle", { class: "og-dot", "data-member": position, cx: member.px.toFixed(1), cy: member.py.toFixed(1), r: narrow ? 4 : 5 }, link);
    });
    drawRing(half, ringMiddle, cardinalFont, cornerFont);
    if (hot >= 0) {
      setHot(hot);
    }
  }

  // ---- smoothed distribution ----

  // All characters are binned on a fine grid over the plane, then blurred
  // with a Gaussian (two passes, across and up). The result is drawn as an
  // image under the points: colour rises with density, and the faint edges
  // fade out so the cones show through.
  var densityCache = {};
  var densityGrid = 160;
  var densitySigma = 5;

  function densityFor(spec) {
    var key = spec.x + "-" + spec.y;
    if (densityCache[key]) {
      return densityCache[key];
    }
    var size = densityGrid;
    var cellWidth = 200 / size;
    var grid = new Float32Array(size * size);
    for (var character = 0; character < characterCount; character += 1) {
      var column = Math.floor((component(character, spec.x) + 100) / cellWidth);
      var row = Math.floor((component(character, spec.y) + 100) / cellWidth);
      if (column >= 0 && row >= 0 && column < size && row < size) {
        grid[row * size + column] += 1;
      }
    }
    var sigma = densitySigma / cellWidth;
    var radius = Math.ceil(3 * sigma);
    var kernel = [];
    var total = 0;
    for (var offset = -radius; offset <= radius; offset += 1) {
      var weight = Math.exp(-offset * offset / (2 * sigma * sigma));
      kernel.push(weight);
      total += weight;
    }
    kernel = kernel.map(function (weight) {
      return weight / total;
    });
    function blur(source, across) {
      var result = new Float32Array(size * size);
      for (var rowIndex = 0; rowIndex < size; rowIndex += 1) {
        for (var columnIndex = 0; columnIndex < size; columnIndex += 1) {
          var sum = 0;
          for (var step = -radius; step <= radius; step += 1) {
            var r = across ? rowIndex : rowIndex + step;
            var c = across ? columnIndex + step : columnIndex;
            if (r >= 0 && c >= 0 && r < size && c < size) {
              sum += source[r * size + c] * kernel[step + radius];
            }
          }
          result[rowIndex * size + columnIndex] = sum;
        }
      }
      return result;
    }
    var smooth = blur(blur(grid, true), false);
    var largest = 0;
    for (var index = 0; index < smooth.length; index += 1) {
      largest = Math.max(largest, smooth[index]);
    }
    densityCache[key] = { values: smooth, largest: largest };
    return densityCache[key];
  }

  function drawDensity(spec, half, reach, fullScale) {
    var density = densityFor(spec);
    var size = densityGrid;
    var canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    var context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    var image = context.createImageData(size, size);
    var stops = [cssColour("--og-low"), cssColour("--og-mid"), cssColour("--og-high")].map(parseColour);
    for (var row = 0; row < size; row += 1) {
      // image rows run downward; plane rows run upward (or downward when flipped)
      var planeRow = spec.ySign > 0 ? size - 1 - row : row;
      for (var column = 0; column < size; column += 1) {
        var value = density.values[planeRow * size + column] / density.largest;
        var level = Math.sqrt(value);
        var colour = ramp(stops, level).match(/\d+/g).map(Number);
        var pixel = (row * size + column) * 4;
        image.data[pixel] = colour[0];
        image.data[pixel + 1] = colour[1];
        image.data[pixel + 2] = colour[2];
        image.data[pixel + 3] = Math.round(255 * Math.min(1, level / 0.22));
      }
    }
    context.putImageData(image, 0, 0);
    var extent = reach * 100 / fullScale;
    var clipId = "og-clip-" + (ringCounter + 1);
    var clip = make("clipPath", { id: clipId }, svg);
    make("circle", { cx: half, cy: half, r: reach.toFixed(1) }, clip);
    var picture = make("image", {
      href: canvas.toDataURL("image/png"),
      x: (half - extent).toFixed(1),
      y: (half - extent).toFixed(1),
      width: (2 * extent).toFixed(1),
      height: (2 * extent).toFixed(1),
      preserveAspectRatio: "none",
      "clip-path": "url(#" + clipId + ")",
      class: "og-density",
    }, svg);
    picture.appendChild(make("title", {})).textContent = "Where all " + characterCount.toLocaleString() + " characters fall, smoothed";
  }

  // ---- compass ring of axis labels ----

  function polar(centre, radius, degrees) {
    var radians = degrees * Math.PI / 180;
    return [centre + radius * Math.cos(radians), centre + radius * Math.sin(radians)];
  }

  // Text reads left to right: clockwise along the upper half and the sides,
  // anticlockwise along the bottom (where the baseline sits further out so
  // the letters stay outside the circle).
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

  // Each label sits on a curved band. Cardinal labels are one line; the
  // band is one colour. Intercardinal labels are two lines; the band's outer
  // half takes the colour of the outer line's archetype, the inner half the
  // inner line's, blending across the middle.
  function drawRing(centre, middle, cardinalFont, cornerFont) {
    var ring = make("g", { class: "og-ring" }, svg);
    var defs = make("defs", {}, ring);
    var prefix = "og-ring-" + (ringCounter += 1) + "-";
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
        var group = make(label.href ? "a" : "g", label.href ? { href: label.href, class: "og-ring-label " + label.kind } : { class: "og-ring-label dnd " + label.kind }, ring);
        var band = make("path", { class: "og-band" }, group);
        var font;
        var length;
        var width;
        var outerWord = 0;
        if (label.kind === "corner") {
          font = cornerFont * fontScale;
          // Upright text reads top line first. Along the top and sides the top
          // line is the outer one; along the bottom it is the inner one.
          var outerRadius = clockwise ? middle + 0.12 * font : middle + 1.0 * font;
          var innerRadius = clockwise ? middle - 1.0 * font : middle - 0.12 * font;
          outerWord = clockwise ? 0 : 1;
          if (label.lines.length === 1) {
            var single = clockwise ? middle - 0.36 * font : middle + 0.36 * font;
            length = textOnArc(group, label.lines[0], single, label.angle, clockwise, font, prefix + position + "-a");
          } else {
            var first = textOnArc(group, label.lines[0], clockwise ? outerRadius : innerRadius, label.angle, clockwise, font, prefix + position + "-a");
            var second = textOnArc(group, label.lines[1], clockwise ? innerRadius : outerRadius, label.angle, clockwise, font, prefix + position + "-b");
            length = Math.max(first, second);
          }
          width = 2.55 * font;
        } else {
          // cardinal pills match the intercardinals: same height, text centred
          font = cardinalFont * fontScale;
          var baseline = clockwise ? middle - 0.36 * font : middle + 0.36 * font;
          length = textOnArc(group, label.text, baseline, label.angle, clockwise, font, prefix + position);
          width = 2.55 * font;
        }
        var halfSpan = (length / 2 + font * 0.3) / middle * 180 / Math.PI;
        // the band's rounded ends reach half its width further
        var reach = (length / 2 + font * 0.3 + width / 2) / middle * 180 / Math.PI;
        return { label: label, group: group, band: band, font: font, width: width, halfSpan: halfSpan, reach: reach, clockwise: clockwise, outerWord: outerWord };
      });
      // all eight pills share one length: the longest label's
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
      var bandRadius = middle;
      item.band.setAttribute("d", arcPath(centre, bandRadius, from, to, item.clockwise));
      item.band.setAttribute("stroke-width", item.width.toFixed(1));
      if (label.colours.length === 1) {
        item.band.setAttribute("style", "stroke: color-mix(in srgb, var(--" + cssName(label.colours[0]) + ") 34%, var(--surface))");
      } else if (label.colours.length === 2) {
        var outerColour = label.colours[item.outerWord];
        var innerColour = label.colours[1 - item.outerWord];
        var outer = bandRadius + item.width / 2;
        var gradientId = prefix + "gradient-" + position;
        var gradient = make("radialGradient", { id: gradientId, gradientUnits: "userSpaceOnUse", cx: centre, cy: centre, r: outer.toFixed(1) }, defs);
        make("stop", { offset: ((bandRadius - 0.25 * item.font) / outer).toFixed(4), style: "stop-color: color-mix(in srgb, var(--" + cssName(innerColour) + ") 32%, var(--surface))" }, gradient);
        make("stop", { offset: ((bandRadius + 0.25 * item.font) / outer).toFixed(4), style: "stop-color: color-mix(in srgb, var(--" + cssName(outerColour) + ") 32%, var(--surface))" }, gradient);
        item.band.setAttribute("style", "stroke: url(#" + gradientId + ")");
      }
    });
  }

  // Labels start beside their points, on the side away from the centre, then
  // push apart from each other and from every point, with a spring back
  // toward where they started. A few hundred small steps are plenty for 30.
  function placeLabels(members, size, limit) {
    var half = size / 2;
    members.forEach(function (member, position) {
      var dx = member.px - half;
      var dy = member.py - half;
      var side = Math.abs(dx) < 2 ? (position % 2 ? 1 : -1) : Math.sign(dx);
      member.wantX = member.px + side * (member.width / 2 + 9);
      member.wantY = member.py + (Math.abs(dy) < 2 ? 0 : Math.sign(dy) * 2);
      member.cx = member.wantX;
      member.cy = member.wantY;
    });
    var padding = 2;
    var radius = 7;
    for (var step = 0; step < 400; step += 1) {
      for (var first = 0; first < members.length; first += 1) {
        var a = members[first];
        for (var second = first + 1; second < members.length; second += 1) {
          var b = members[second];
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
        members.forEach(function (other) {
          var clearX = a.width / 2 + radius - Math.abs(a.cx - other.px);
          var clearY = a.height / 2 + radius - Math.abs(a.cy - other.py);
          if (clearX > 0 && clearY > 0) {
            if (clearY < clearX) {
              a.cy += (a.cy < other.py ? -1 : 1) * clearY * 0.5;
            } else {
              a.cx += (a.cx < other.px ? -1 : 1) * clearX * 0.5;
            }
          }
        });
        a.cx += (a.wantX - a.cx) * 0.03;
        a.cy += (a.wantY - a.cy) * 0.03;
        // keep every label inside the compass ring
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

  // ---- linking the list and the plot ----

  function setHot(position) {
    hot = position;
    svg.querySelectorAll(".og-member, .og-dot").forEach(function (element) {
      element.classList.toggle("hot", String(element.getAttribute("data-member")) === String(position));
      element.classList.toggle("dim", position >= 0 && String(element.getAttribute("data-member")) !== String(position));
    });
    var group = svg.querySelector('.og-member[data-member="' + position + '"]');
    if (group) {
      group.parentNode.appendChild(group);
    }
    castItems.forEach(function (item) {
      item.classList.toggle("hot", item.getAttribute("data-member") === String(position));
    });
  }

  castItems.forEach(function (item) {
    item.addEventListener("mouseenter", function () {
      setHot(parseInt(item.getAttribute("data-member"), 10));
    });
    item.addEventListener("mouseleave", function () {
      setHot(-1);
    });
    item.addEventListener("focusin", function () {
      setHot(parseInt(item.getAttribute("data-member"), 10));
    });
    item.addEventListener("focusout", function () {
      setHot(-1);
    });
  });
  svg.addEventListener("mouseover", function (event) {
    var target = event.target.closest("[data-member]");
    if (target) {
      setHot(parseInt(target.getAttribute("data-member"), 10));
    }
  });
  svg.addEventListener("mouseleave", function () {
    setHot(-1);
  });

  // ---- drawing ----

  function draw() {
    var spec = planeSpec(currentPlane);
    enterUpsideDown(spec.dnd);
    root.classList.toggle("upside", spec.dnd);
    drawSelector();
    drawLabels(spec);
    drawPlot(spec);
  }

  function setPlane(plane) {
    if (!validPlane(plane)) {
      return;
    }
    currentPlane = plane;
    writePlane();
    draw();
  }

  var resizeTimer = null;
  window.addEventListener("resize", function () {
    if (resizeTimer) {
      clearTimeout(resizeTimer);
    }
    resizeTimer = setTimeout(draw, 150);
  });

  currentPlane = readPlane();
  draw();
})();
