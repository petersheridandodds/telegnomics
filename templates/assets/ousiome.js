// The Ousiome's script, loaded after site.js on every Ousiome page.
//
// Three things live here:
//   1. "Random word", "Random direction", and "Random dimension".
//   2. The ousiogram: every word as a small grey point in the space of
//      essential meaning, with some words labelled.
//   3. The words index, drawn in the browser from the word list.
//
// The ousiogram is one three-dimensional view of power, danger, and
// structure. Dragging turns the space. Let go near a plane and the view
// settles onto it, and the plane's framework appears: the Archetypome's
// compass ring, its eight cones, and the curved labels. Between planes the
// ring gives way to three lines, one per dimension, with a small straight
// tag for each pole riding on the line's end, so no label has to bend while
// the space turns. "Change plane" turns the space to a plane directly, with
// cell i–j putting dimension i across and dimension j up (1 power, 2 danger,
// 3 structure), plus the power-danger plane turned by 45 degrees so that
// goodness runs across and aggression up. With 20,000 words, the points are
// drawn on a canvas under the labels instead of as SVG circles.
//
// The view is kept in the address: ?plane=1-3 or ?plane=goodness-aggression
// on a named plane, ?turn=x,y,z,w (a rotation as a quaternion) anywhere
// else. On the ousiogram page so are the labelled words (?words=calm,storm).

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
    var plot = plotRoot.querySelector(".og-plot");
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
    var story = setup.story || null;
    var storyTitle = null;
    var landmarkSectors = 16;
    var randomWordCount = 12;
    // letting go within this many degrees of a plane settles the view onto it
    var snapAngle = 12;
    var keyStep = 15;
    var dragThreshold = 4;
    var depthBand = 10;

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

    // ---- orientations ----
    //
    // The view is an orientation of power-danger-structure space: three
    // perpendicular unit directions, the one that runs across the screen, the
    // one that runs up, and the one that points at the viewer. A plane of the
    // old flat ousiogram is the orientation whose first two directions are
    // two of the dimensions. In between, the view is free.

    function cross(a, b) {
      return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
    }

    function dot(a, b) {
      return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    }

    function scaled(a, factor) {
      return [a[0] * factor, a[1] * factor, a[2] * factor];
    }

    function normalised(a) {
      return scaled(a, 1 / Math.sqrt(dot(a, a)));
    }

    function orientationOf(across, up) {
      return [across, up, cross(across, up)];
    }

    function unitVector(dimension, sign) {
      var vector = [0, 0, 0];
      vector[dimension] = sign;
      return vector;
    }

    // The orientation after turning the screen by a rotation given in screen coordinates.
    function turned(rotation, orientation) {
      var result = [];
      for (var row = 0; row < 3; row += 1) {
        result.push([
          rotation[row][0] * orientation[0][0] + rotation[row][1] * orientation[1][0] + rotation[row][2] * orientation[2][0],
          rotation[row][0] * orientation[0][1] + rotation[row][1] * orientation[1][1] + rotation[row][2] * orientation[2][1],
          rotation[row][0] * orientation[0][2] + rotation[row][1] * orientation[1][2] + rotation[row][2] * orientation[2][2],
        ]);
      }
      return result;
    }

    // Rotation about a screen axis: 0 across, 1 up, 2 toward the viewer.
    function screenRotation(axis, angle) {
      var cosine = Math.cos(angle);
      var sine = Math.sin(angle);
      if (axis === 0) {
        return [[1, 0, 0], [0, cosine, -sine], [0, sine, cosine]];
      }
      if (axis === 1) {
        return [[cosine, 0, sine], [0, 1, 0], [-sine, 0, cosine]];
      }
      return [[cosine, -sine, 0], [sine, cosine, 0], [0, 0, 1]];
    }

    // Small errors build up over many turns; this makes the three directions perpendicular again.
    function tidied(orientation) {
      var across = normalised(orientation[0]);
      var up = orientation[1];
      up = normalised([up[0] - dot(up, across) * across[0], up[1] - dot(up, across) * across[1], up[2] - dot(up, across) * across[2]]);
      return [across, up, cross(across, up)];
    }

    function angleBetween(first, second) {
      var trace = dot(first[0], second[0]) + dot(first[1], second[1]) + dot(first[2], second[2]);
      var cosine = Math.max(-1, Math.min(1, (trace - 1) / 2));
      return Math.acos(cosine) * 180 / Math.PI;
    }

    function toQuaternion(m) {
      var trace = m[0][0] + m[1][1] + m[2][2];
      var x;
      var y;
      var z;
      var w;
      var root;
      if (trace > 0) {
        root = Math.sqrt(trace + 1) * 2;
        w = root / 4;
        x = (m[2][1] - m[1][2]) / root;
        y = (m[0][2] - m[2][0]) / root;
        z = (m[1][0] - m[0][1]) / root;
      } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
        root = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2;
        w = (m[2][1] - m[1][2]) / root;
        x = root / 4;
        y = (m[0][1] + m[1][0]) / root;
        z = (m[0][2] + m[2][0]) / root;
      } else if (m[1][1] > m[2][2]) {
        root = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2;
        w = (m[0][2] - m[2][0]) / root;
        x = (m[0][1] + m[1][0]) / root;
        y = root / 4;
        z = (m[1][2] + m[2][1]) / root;
      } else {
        root = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2;
        w = (m[1][0] - m[0][1]) / root;
        x = (m[0][2] + m[2][0]) / root;
        y = (m[1][2] + m[2][1]) / root;
        z = root / 4;
      }
      return [x, y, z, w];
    }

    function fromQuaternion(q) {
      var length = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
      var x = q[0] / length;
      var y = q[1] / length;
      var z = q[2] / length;
      var w = q[3] / length;
      return [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
      ];
    }

    // Part of the way from one orientation to another, along the shortest turn.
    function between(fromQuaternionValue, toQuaternionValue, fraction) {
      var a = fromQuaternionValue;
      var b = toQuaternionValue;
      var cosine = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      if (cosine < 0) {
        b = [-b[0], -b[1], -b[2], -b[3]];
        cosine = -cosine;
      }
      var weightA = 1 - fraction;
      var weightB = fraction;
      if (cosine < 0.9995) {
        var angle = Math.acos(cosine);
        weightA = Math.sin((1 - fraction) * angle) / Math.sin(angle);
        weightB = Math.sin(fraction * angle) / Math.sin(angle);
      }
      return fromQuaternion([
        weightA * a[0] + weightB * b[0],
        weightA * a[1] + weightB * b[1],
        weightA * a[2] + weightB * b[2],
        weightA * a[3] + weightB * b[3],
      ]);
    }

    // ---- planes: the orientations the view settles onto ----
    //
    // Every way of laying two dimensions flat on the screen (24: which
    // dimension runs across, which runs up, and which way round each points),
    // and the power-danger plane turned by 45 degrees so that goodness and
    // aggression lie along the screen (8). Seven of them have names in the
    // address: 1-2, 1-3, 2-1, 2-3, 3-1, 3-2, and goodness-aggression.

    var halfRoot = Math.SQRT1_2;
    var goodnessVector = [halfRoot, -halfRoot, 0];
    var aggressionVector = [halfRoot, halfRoot, 0];
    var planes = [];

    function addPlane(across, up, name) {
      planes.push({ orientation: orientationOf(across, up), name: name });
    }

    [0, 1, 2].forEach(function (first) {
      [0, 1, 2].forEach(function (second) {
        if (first === second) {
          return;
        }
        [1, -1].forEach(function (firstSign) {
          [1, -1].forEach(function (secondSign) {
            var name = firstSign === 1 && secondSign === 1 ? (first + 1) + "-" + (second + 1) : null;
            addPlane(unitVector(first, firstSign), unitVector(second, secondSign), name);
          });
        });
      });
    });
    [goodnessVector, aggressionVector].forEach(function (first, position) {
      var second = position === 0 ? aggressionVector : goodnessVector;
      [1, -1].forEach(function (firstSign) {
        [1, -1].forEach(function (secondSign) {
          var name = position === 0 && firstSign === 1 && secondSign === 1 ? diagonalPlane : null;
          addPlane(scaled(first, firstSign), scaled(second, secondSign), name);
        });
      });
    });

    function planeNamed(name) {
      for (var index = 0; index < planes.length; index += 1) {
        if (planes[index].name === name) {
          return planes[index];
        }
      }
      return null;
    }

    function nearestPlane(orientation) {
      var best = null;
      var bestAngle = Infinity;
      planes.forEach(function (plane) {
        var angle = angleBetween(orientation, plane.orientation);
        if (angle < bestAngle) {
          bestAngle = angle;
          best = plane;
        }
      });
      return { plane: best, angle: bestAngle };
    }

    // What a screen direction stands for when the view is on a plane: a
    // dimension or a diagonal, and which of its poles the direction points to.
    function axisOf(direction) {
      for (var dimension = 0; dimension < 3; dimension += 1) {
        if (Math.abs(direction[dimension]) > 0.99) {
          var poles = catalog.poles[dimension];
          return { name: catalog.dimensionNames[dimension], poles: direction[dimension] > 0 ? poles : [poles[1], poles[0]], diagonal: false };
        }
      }
      var candidates = [goodnessVector, aggressionVector];
      for (var position = 0; position < candidates.length; position += 1) {
        var along = dot(direction, candidates[position]);
        if (Math.abs(along) > 0.99) {
          var diagonalPoles = catalog.diagonalPoles[position];
          return { name: catalog.diagonalNames[position], poles: along > 0 ? diagonalPoles : [diagonalPoles[1], diagonalPoles[0]], diagonal: true };
        }
      }
      return null;
    }

    // ---- state ----

    var view = planeNamed(defaultPlane).orientation;
    var settled = planeNamed(defaultPlane);
    var hot = -1;
    var geometry = null;
    var animation = null;
    var moving = null;
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function project(index) {
      var base = index * 3;
      var power = values[base];
      var danger = values[base + 1];
      var structure = values[base + 2];
      return [
        power * view[0][0] + danger * view[0][1] + structure * view[0][2],
        power * view[1][0] + danger * view[1][1] + structure * view[1][2],
        power * view[2][0] + danger * view[2][1] + structure * view[2][2],
      ];
    }

    // The direction (one of the 26) that a point of the compass stands for on a plane.
    function directionAt(degrees) {
      var radians = degrees * Math.PI / 180;
      var across = Math.cos(radians);
      var up = -Math.sin(radians);
      var code = 0;
      for (var dimension = 0; dimension < 3; dimension += 1) {
        var value = across * view[0][dimension] + up * view[1][dimension];
        var digit = Math.abs(value) > 0.35 ? (value > 0 ? 1 : 2) : 0;
        code += digit * Math.pow(3, dimension);
      }
      return catalog.directions[String(code)];
    }

    // How nearly the view lies on a plane: 1 on it, 0 at snapAngle away or more.
    function planeness() {
      if (settled) {
        return 1;
      }
      return Math.max(0, 1 - nearestPlane(view).angle / snapAngle);
    }

    function readAddress() {
      try {
        var parameters = new URL(window.location.href).searchParams;
        var plane = planeNamed(parameters.get("plane") || "");
        if (plane) {
          view = plane.orientation;
          settled = plane;
          return;
        }
        var turn = (parameters.get("turn") || "").split(",").map(parseFloat);
        if (turn.length === 4 && turn.every(isFinite) && turn.some(Boolean)) {
          view = tidied(fromQuaternion(turn));
          var near = nearestPlane(view);
          settled = near.angle < 0.5 ? near.plane : null;
          if (settled) {
            view = settled.orientation;
          }
        }
      } catch (error) {
        // the page's own plane stands
      }
    }

    function writeAddress() {
      if (story) {
        // the story keeps its step in the address, not the view
        return;
      }
      try {
        var address = new URL(window.location.href);
        address.searchParams.delete("plane");
        address.searchParams.delete("turn");
        if (settled && settled.name) {
          if (settled.name !== defaultPlane) {
            address.searchParams.set("plane", settled.name);
          }
        } else {
          address.searchParams.set("turn", toQuaternion(view).map(function (value) {
            return String(Math.round(value * 1000) / 1000);
          }).join(","));
        }
        if (explorer && lexicon) {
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

    // ---- title, caption, and the selector matrix ----

    function viewTitle() {
      if (storyTitle) {
        return "Ousiogram: " + storyTitle;
      }
      if (!settled) {
        return "Ousiogram: Between planes";
      }
      return "Ousiogram: " + axisOf(view[0]).name + " vs " + axisOf(view[1]).name.toLowerCase();
    }

    function writeCaption() {
      var words = "The grey points are all " + count.toLocaleString() + " words";
      var text;
      if (settled) {
        var across = axisOf(view[0]);
        var up = axisOf(view[1]);
        text = across.name + " across (" + across.poles[0] + " ⇔ " + across.poles[1] + "), " + up.name.toLowerCase() + " up (" + up.poles[0] + " ⇔ " + up.poles[1] + "). ";
        if (across.diagonal) {
          text += "This is the power-danger plane turned by 45°. ";
        }
        if (axesOverPlane) {
          text += "The grey lines are valence, arousal, and dominance, laid over the plane. ";
        }
        text += words + "; the alternating wedges are the eight directions of the compass; each number is a word’s distance from the centre in this plane. Drag to turn the space in three dimensions.";
      } else if (axisSet === originalAxes) {
        text = "The three lines are valence, arousal, and dominance, the scores the words were given. " + words + "; each number is a word’s distance from the centre in this view. Drag to turn the space yourself.";
      } else {
        text = "A view between planes. The three lines are power, danger, and structure, each running between its two poles. " + words + ", larger when nearer; each number is a word’s distance from the centre in this view. Let go near a plane and the view settles onto it.";
      }
      if (labelsByRank()) {
        text += " Points are labelled by their rank in the list.";
      }
      caption.textContent = text;
    }

    function drawSelector() {
      var here = settled ? settled.name : null;
      var cells = [];
      for (var row = 1; row <= 3; row += 1) {
        for (var column = 1; column <= 3; column += 1) {
          if (row === column) {
            cells.push('<span class="plane-cell empty"></span>');
            continue;
          }
          var name = row + "-" + column;
          var hint = catalog.dimensionNames[row - 1] + " across, " + catalog.dimensionNames[column - 1].toLowerCase() + " up";
          cells.push('<button type="button" class="plane-cell' + (name === here ? " on" : "") + '" data-plane="' + name + '" aria-pressed="' + (name === here ? "true" : "false") + '" title="' + hint + '">' + row + "–" + column + "</button>");
        }
      }
      selector.innerHTML = cells.join("");
      diagonalButton.classList.toggle("on", here === diagonalPlane);
      diagonalButton.setAttribute("aria-pressed", here === diagonalPlane ? "true" : "false");
      diagonalButton.title = "Goodness across, aggression up: the power-danger plane turned by 45°";
      planeButton.setAttribute("aria-label", "Change plane (now " + viewTitle().replace("Ousiogram: ", "") + ")");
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
      var plane = planeNamed(button.getAttribute("data-plane"));
      closePopup();
      if (plane) {
        storyTitle = null;
        axisSet = ownAxes;
        axesOverPlane = false;
        glideTo(plane, 800);
      }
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
      return plot.getBoundingClientRect().width < 440 && members.length > 12;
    }

    function polar(centre, radius, degrees) {
      var radians = degrees * Math.PI / 180;
      return [centre + radius * Math.cos(radians), centre + radius * Math.sin(radians)];
    }

    function measure() {
      var size = Math.round(plot.getBoundingClientRect().width);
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

    // The canvas holds the disc, the cones of the compass (only on or near a
    // plane), and every word as a point. Between planes, nearer points are
    // drawn larger and stronger, so the cloud reads as a solid.
    var screenX = new Float32Array(count);
    var screenY = new Float32Array(count);
    var depthBin = new Uint8Array(count);

    function paintCanvas() {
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
      var flat = planeness();
      context.beginPath();
      context.arc(half, half, reach, 0, 2 * Math.PI);
      context.fillStyle = cssColour("--og-cone-a");
      context.fill();
      if (flat > 0) {
        context.globalAlpha = flat;
        context.fillStyle = cssColour("--og-cone-b");
        for (var cone = 1; cone < 8; cone += 2) {
          var from = (cone * 45 - 22.5) * Math.PI / 180;
          var to = (cone * 45 + 22.5) * Math.PI / 180;
          context.beginPath();
          context.moveTo(half, half);
          context.arc(half, half, reach, from, to);
          context.closePath();
          context.fill();
        }
        context.globalAlpha = 1;
      }
      context.save();
      context.setLineDash([3, 4]);
      context.strokeStyle = cssColour("--rule");
      context.lineWidth = 1;
      context.beginPath();
      context.arc(half, half, reach, 0, 2 * Math.PI);
      context.stroke();
      context.restore();

      var scale = reach / fullScale;
      var x0 = view[0][0];
      var x1 = view[0][1];
      var x2 = view[0][2];
      var y0 = view[1][0];
      var y1 = view[1][1];
      var y2 = view[1][2];
      var z0 = view[2][0];
      var z1 = view[2][1];
      var z2 = view[2][2];
      var layered = flat < 1;
      for (var index = 0; index < count; index += 1) {
        var base = index * 3;
        var power = values[base];
        var danger = values[base + 1];
        var structure = values[base + 2];
        screenX[index] = half + (power * x0 + danger * x1 + structure * x2) * scale;
        screenY[index] = half - (power * y0 + danger * y1 + structure * y2) * scale;
        if (layered) {
          var depth = power * z0 + danger * z1 + structure * z2;
          depthBin[index] = depth > depthBand ? 2 : (depth < -depthBand ? 0 : 1);
        }
      }
      // smaller plots get smaller, fainter points, so the cloud keeps its shape
      var side = Math.max(1.1, Math.min(2.0, reach / 160));
      var alpha = Math.max(0.12, Math.min(0.3, reach / 1000));
      context.fillStyle = cssColour("--muted");
      if (!layered) {
        context.globalAlpha = alpha;
        for (var position = 0; position < count; position += 1) {
          context.fillRect(screenX[position] - side / 2, screenY[position] - side / 2, side, side);
        }
      } else {
        // how much the layers differ grows as the view leaves the plane
        var spread = 1 - flat;
        var sides = [side * (1 - 0.25 * spread), side, side * (1 + 0.45 * spread)];
        var alphas = [alpha * (1 - 0.35 * spread), alpha, alpha * (1 + 0.4 * spread)];
        for (var bin = 0; bin < 3; bin += 1) {
          var binSide = sides[bin];
          context.globalAlpha = alphas[bin];
          for (var place = 0; place < count; place += 1) {
            if (depthBin[place] === bin) {
              context.fillRect(screenX[place] - binSide / 2, screenY[place] - binSide / 2, binSide, binSide);
            }
          }
        }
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

    function ringEntry(angle) {
      var record = directionAt(angle);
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

    // The compass ring, drawn only when the view lies on a plane. Each label
    // sits on a curved band, as on the Archetypome's ousiogram. A one-colour
    // band is a pole; a two-colour band is a compass diagonal (one line) or a
    // combination with structure (two lines), blending across the middle.
    function drawRing() {
      var ringLabels = [0, 45, 90, 135, 180, 225, 270, 315].map(ringEntry);
      var centre = geometry.half;
      var middle = geometry.ringMiddle;
      var baseFont = geometry.cardinalFont;
      var ring = make("g", { class: "og-ring oo-arrive" }, svg);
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

    // The three dimensions as lines through the centre, each end tagged with
    // its pole. They show while the view is between planes; the tags are small
    // straight capsules that ride on the line ends, so nothing has to bend as
    // the space turns. On a plane the compass ring takes over.
    var axisParts = [];
    // Which three lines are drawn: power, danger, and structure, or (in the
    // emergence story) the original scores, which have no pole names or colours.
    var ownAxes = [0, 1, 2].map(function (dimension) {
      return {
        vector: unitVector(dimension, 1),
        ends: [0, 1].map(function (side) {
          return {
            text: catalog.poles[dimension][side].toLowerCase(),
            colour: catalog.directions[String((side === 1 ? 1 : 2) * Math.pow(3, dimension))].segments[0].colours[0],
          };
        }),
      };
    });
    var originalAxes = story ? story.original.map(function (axis) {
      return {
        vector: normalised(axis.vector),
        ends: [{ text: "low " + axis.name, colour: "dx" }, { text: "high " + axis.name, colour: "dx" }],
      };
    }) : [];
    var axisSet = ownAxes;
    // In the emergence story, the lines of the original scores can be laid over a plane and its ring.
    var axesOverPlane = false;

    function drawAxes() {
      axisParts = [];
      var layer = make("g", { class: "oo-axes", "aria-hidden": "true" }, svg);
      var font = geometry.narrow ? 11 : 13;
      for (var dimension = 0; dimension < axisSet.length; dimension += 1) {
        var line = make("line", { class: "oo-axis" }, layer);
        var ends = [];
        for (var side = 0; side < 2; side += 1) {
          var name = axisSet[dimension].ends[side].text;
          var colour = axisSet[dimension].ends[side].colour;
          var tag = make("g", { class: "oo-tag" }, layer);
          var box = make("rect", { rx: (font * 0.85).toFixed(1), style: "fill: color-mix(in srgb, var(--" + colour + ") 34%, var(--surface)); stroke: var(--" + colour + ")" }, tag);
          var text = make("text", { "font-size": font, "text-anchor": "middle" }, tag);
          text.textContent = name;
          var width = textWidth(text) + font * 1.2;
          var height = font * 1.7;
          box.setAttribute("x", (-width / 2).toFixed(1));
          box.setAttribute("y", (-height / 2).toFixed(1));
          box.setAttribute("width", width.toFixed(1));
          box.setAttribute("height", height.toFixed(1));
          text.setAttribute("y", (font * 0.34).toFixed(1));
          tag.tagWidth = width;
          tag.tagHeight = height;
          ends.push(tag);
        }
        axisParts.push({ line: line, ends: ends, vector: axisSet[dimension].vector });
      }
      placeAxes();
    }

    function placeAxes() {
      var half = geometry.half;
      var reach = geometry.reach;
      axisParts.forEach(function (part) {
        var across = dot(view[0], part.vector);
        var up = dot(view[1], part.vector);
        var length = Math.hypot(across, up);
        // an axis pointing at the viewer has nothing to show
        var strength = Math.max(0, Math.min(1, (length - 0.2) / 0.3));
        part.line.setAttribute("x1", (half - across * reach * 0.8).toFixed(1));
        part.line.setAttribute("y1", (half + up * reach * 0.8).toFixed(1));
        part.line.setAttribute("x2", (half + across * reach * 0.8).toFixed(1));
        part.line.setAttribute("y2", (half - up * reach * 0.8).toFixed(1));
        part.line.setAttribute("opacity", strength.toFixed(2));
        part.ends.forEach(function (tag, side) {
          var sign = side === 1 ? 1 : -1;
          var x = half + sign * across * reach * 0.88;
          var y = half - sign * up * reach * 0.88;
          tag.setAttribute("transform", "translate(" + x.toFixed(1) + "," + y.toFixed(1) + ")");
          tag.setAttribute("opacity", strength.toFixed(2));
          tag.tagX = x;
          tag.tagY = y;
          tag.tagStrength = strength;
        });
      });
    }

    // Labels start beside their points, on the side away from the centre, then
    // push apart from each other and from every labelled point, with a spring
    // back toward where they started (as on the Archetypome's ousiogram).
    function placeLabels(items, size, limit, obstacles) {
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
          // names keep clear of the pole tags on the ends of the three lines
          for (var fourth = 0; fourth < obstacles.length; fourth += 1) {
            var block = obstacles[fourth];
            var blockX = (a.width + block.width) / 2 + padding - Math.abs(a.cx - block.cx);
            var blockY = (a.height + block.height) / 2 + padding - Math.abs(a.cy - block.cy);
            if (blockX > 0 && blockY > 0) {
              if (blockY < blockX) {
                a.cy += (a.cy < block.cy ? -1 : 1) * blockY * 0.5;
              } else {
                a.cx += (a.cx < block.cx ? -1 : 1) * blockX * 0.5;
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

    // Everything above the canvas. While the space is turning, only the
    // lines of the three dimensions and the labelled words' dots are drawn,
    // and they follow the turn; names and the compass ring come back when
    // the view comes to rest.
    var memberDots = [];

    function drawOverlay(turning) {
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
      memberDots = [];
      axisParts = [];
      if (turning || !settled || axesOverPlane) {
        drawAxes();
      }
      make("line", { x1: half - 14, y1: half, x2: half + 14, y2: half, class: "og-cross" }, svg);
      make("line", { x1: half, y1: half - 14, x2: half, y2: half + 14, class: "og-cross" }, svg);
      var scale = geometry.reach / fullScale;
      var layer = make("g", { class: "og-members" + (turning ? "" : " oo-arrive") }, svg);
      var items = members.map(function (item, position) {
        var place = project(item.index);
        var entry = {
          href: item.href,
          main: Boolean(item.main),
          px: half + place[0] * scale,
          py: half - place[1] * scale,
        };
        if (turning) {
          return entry;
        }
        var group = make("g", { class: "og-member" + (item.main ? " main" : ""), "data-member": position }, layer);
        var link = make("a", { href: item.href }, group);
        entry.line = make("line", { class: "og-leader" }, link);
        var tag = make("g", { class: "og-tag" }, link);
        entry.box = make("rect", { class: "og-box", rx: 3 }, tag);
        entry.label = make("text", { class: "og-name", "font-size": fontSize }, tag);
        var distance = Math.round(Math.hypot(place[0], place[1]));
        if (byRank) {
          entry.label.textContent = String(position + 1);
          entry.label.appendChild(make("title", {})).textContent = item.name + ", " + distance;
        } else {
          entry.label.innerHTML = escapeText(item.name) + ' <tspan class="og-distance" font-size="' + (fontSize - 2) + '">' + distance + "</tspan>";
        }
        entry.width = textWidth(entry.label) + (byRank ? 6 : 8);
        entry.height = fontSize + 6;
        return entry;
      });
      if (!turning) {
        var obstacles = [];
        axisParts.forEach(function (part) {
          part.ends.forEach(function (tag) {
            if (tag.tagStrength > 0.3) {
              obstacles.push({ cx: tag.tagX, cy: tag.tagY, width: tag.tagWidth, height: tag.tagHeight });
            }
          });
        });
        placeLabels(items, size, geometry.ringRadius - 1, obstacles);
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
      }
      // dots sit above every label so none is hidden
      var dots = make("g", { class: "og-dots" }, layer);
      items.forEach(function (item, position) {
        var link = make("a", { href: item.href }, dots);
        var circle = make("circle", { class: "og-dot" + (item.main ? " main" : ""), "data-member": position, cx: item.px.toFixed(1), cy: item.py.toFixed(1), r: (geometry.narrow ? 4 : 5) + (item.main ? 1.5 : 0) }, link);
        memberDots.push(circle);
      });
      if (!turning && settled) {
        drawRing();
      }
      if (!turning && hot >= 0) {
        var stillHot = hot;
        hot = -1;
        setHot(stillHot);
      }
    }

    // One frame of a turn: the points, the three lines, and the dots.
    function paintTurn() {
      paintCanvas();
      placeAxes();
      var half = geometry.half;
      var scale = geometry.reach / fullScale;
      memberDots.forEach(function (circle, position) {
        var place = project(members[position].index);
        circle.setAttribute("cx", (half + place[0] * scale).toFixed(1));
        circle.setAttribute("cy", (half - place[1] * scale).toFixed(1));
      });
    }

    // The view at rest: everything is redrawn, with names and, on a plane, the ring.
    function rest() {
      geometry = measure();
      if (geometry.size < 50) {
        return;
      }
      plot.classList.remove("turning");
      title.textContent = viewTitle();
      drawSelector();
      if (explorer && !customWords.length) {
        members = landmarkMembers();
      }
      if (explorer) {
        drawCast();
      }
      writeCaption();
      paintCanvas();
      drawOverlay(false);
    }

    function startTurning() {
      if (animation) {
        window.cancelAnimationFrame(animation);
        animation = null;
      }
      if (!moving) {
        moving = true;
        settled = null;
        plot.classList.add("turning");
        title.textContent = viewTitle();
        drawOverlay(true);
      }
    }

    // Turn smoothly to a plane, then rest there.
    function glideTo(plane, duration) {
      startTurning();
      var from = toQuaternion(view);
      var to = toQuaternion(plane.orientation);
      var started = null;
      function arrive() {
        animation = null;
        moving = false;
        view = plane.orientation;
        settled = plane.free ? null : plane;
        writeAddress();
        rest();
      }
      if (reducedMotion || duration <= 0 || angleBetween(view, plane.orientation) < 0.5) {
        arrive();
        return;
      }
      function frame(now) {
        if (started === null) {
          started = now;
        }
        var progress = Math.min(1, (now - started) / duration);
        var eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
        view = between(from, to, eased);
        paintTurn();
        if (progress < 1) {
          animation = window.requestAnimationFrame(frame);
        } else {
          arrive();
        }
      }
      animation = window.requestAnimationFrame(frame);
    }

    // The turn is over: settle onto a plane if one is near, otherwise rest where the view is.
    function stopTurning() {
      view = tidied(view);
      var near = nearestPlane(view);
      if (near.angle < snapAngle) {
        moving = true;
        glideTo(near.plane, 260);
        return;
      }
      moving = false;
      settled = null;
      writeAddress();
      rest();
    }

    // ---- turning by hand ----
    //
    // Dragging inside the disc tumbles the space, as if the cloud were a ball
    // under the pointer. Dragging on the ring outside the disc spins the view
    // about its centre. On a touch screen an up-or-down swipe still scrolls
    // the page; a drag that starts sideways turns the space.

    var drag = null;
    var pendingFrame = false;

    function requestTurnFrame() {
      if (pendingFrame) {
        return;
      }
      pendingFrame = true;
      window.requestAnimationFrame(function () {
        pendingFrame = false;
        if (moving) {
          paintTurn();
        }
      });
    }

    function pointerPlace(event) {
      var box = plot.getBoundingClientRect();
      return [event.clientX - box.left, event.clientY - box.top];
    }

    plot.addEventListener("pointerdown", function (event) {
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      if (!geometry) {
        return;
      }
      var place = pointerPlace(event);
      var fromCentre = Math.hypot(place[0] - geometry.half, place[1] - geometry.half);
      drag = { id: event.pointerId, x: place[0], y: place[1], turning: false, spin: fromCentre > geometry.ringRadius };
    });

    plot.addEventListener("pointermove", function (event) {
      if (!drag || event.pointerId !== drag.id) {
        return;
      }
      var place = pointerPlace(event);
      if (!drag.turning) {
        if (Math.hypot(place[0] - drag.x, place[1] - drag.y) < dragThreshold) {
          return;
        }
        drag.turning = true;
        storyTitle = null;
        axesOverPlane = false;
        try {
          plot.setPointerCapture(drag.id);
        } catch (error) {
          // the drag still works while the pointer stays over the plot
        }
        startTurning();
      }
      var half = geometry.half;
      if (drag.spin) {
        var before = Math.atan2(-(drag.y - half), drag.x - half);
        var after = Math.atan2(-(place[1] - half), place[0] - half);
        view = turned(screenRotation(2, after - before), view);
      } else {
        var perPixel = 1 / geometry.reach;
        view = turned(screenRotation(1, (place[0] - drag.x) * perPixel), view);
        view = turned(screenRotation(0, (place[1] - drag.y) * perPixel), view);
      }
      drag.x = place[0];
      drag.y = place[1];
      event.preventDefault();
      requestTurnFrame();
    });

    function endDrag(event) {
      if (!drag || event.pointerId !== drag.id) {
        return;
      }
      var wasTurning = drag.turning;
      drag = null;
      if (wasTurning) {
        // the click that ends a drag must not follow a link under the pointer
        var swallow = function (clickEvent) {
          clickEvent.preventDefault();
          clickEvent.stopPropagation();
        };
        window.addEventListener("click", swallow, true);
        window.setTimeout(function () {
          window.removeEventListener("click", swallow, true);
        }, 0);
        stopTurning();
      }
    }

    plot.addEventListener("pointerup", endDrag);
    plot.addEventListener("pointercancel", endDrag);
    // a drag that starts on a labelled word or a ring label turns the space; it must not drag the link away
    plot.addEventListener("dragstart", function (event) {
      event.preventDefault();
    });

    // Arrow keys turn the space in steps when the plot has the keyboard.
    plot.setAttribute("tabindex", "0");
    plot.setAttribute("aria-label", "Ousiogram. Arrow keys turn the space; drag to turn it freely.");
    plot.addEventListener("keydown", function (event) {
      var step = keyStep * Math.PI / 180;
      var rotation = null;
      if (event.key === "ArrowLeft") {
        rotation = screenRotation(1, -step);
      } else if (event.key === "ArrowRight") {
        rotation = screenRotation(1, step);
      } else if (event.key === "ArrowUp") {
        rotation = screenRotation(0, -step);
      } else if (event.key === "ArrowDown") {
        rotation = screenRotation(0, step);
      }
      if (!rotation || event.target !== plot) {
        return;
      }
      event.preventDefault();
      storyTitle = null;
      axesOverPlane = false;
      startTurning();
      view = turned(rotation, view);
      stopTurning();
    });

    // ---- linking the list and the plot ----

    function setHot(position) {
      if (position === hot && position >= 0) {
        return;
      }
      hot = position;
      svg.querySelectorAll(".og-member, .og-dot").forEach(function (element) {
        element.classList.toggle("hot", String(element.getAttribute("data-member")) === String(position));
        element.classList.toggle("dim", position >= 0 && String(element.getAttribute("data-member")) !== String(position));
      });
      // The hot word's name is lifted above the other names, once. Moving it
      // again while it is already on top would make the browser drop the
      // click that follows, and the name is a link.
      var group = svg.querySelector('.og-member[data-member="' + position + '"]');
      if (group) {
        var dots = group.parentNode.querySelector(".og-dots");
        if (group.nextSibling !== dots) {
          group.parentNode.insertBefore(group, dots);
        }
      }
      if (castList) {
        Array.prototype.forEach.call(castList.children, function (item) {
          item.classList.toggle("hot", item.getAttribute("data-member") === String(position));
        });
      }
    }

    svg.addEventListener("mouseover", function (event) {
      if (moving) {
        return;
      }
      var target = event.target.closest("[data-member]");
      if (target) {
        setHot(parseInt(target.getAttribute("data-member"), 10));
      }
    });
    svg.addEventListener("mouseleave", function () {
      if (!moving) {
        setHot(-1);
      }
    });

    // ---- the ousiogram page: which words are labelled ----

    function wordMember(index) {
      var word = lexicon.words[index];
      return { index: index, name: word, href: setup.wordPrefix + encodeURIComponent(slugOf(word)) + "/" + setup.pageSuffix };
    }

    // The farthest word from the centre in each sector of the view.
    function landmarkMembers() {
      var width = 360 / landmarkSectors;
      var best = [];
      var bestRadius = [];
      for (var index = 0; index < count; index += 1) {
        var place = project(index);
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

    function drawCast() {
      var ranked = members.map(function (item) {
        var place = project(item.index);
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
          ? "Your words, ranked by distance from the centre in this view. Add more, or go back to the landmarks."
          : "The farthest word from the centre in each of " + landmarkSectors + " directions of this view. Add any word to label it.";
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
        rest();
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

    function redrawAtRest() {
      if (!moving) {
        rest();
      }
    }

    var resizeTimer = null;
    window.addEventListener("resize", function () {
      if (resizeTimer) {
        clearTimeout(resizeTimer);
      }
      resizeTimer = setTimeout(redrawAtRest, 150);
    });
    // the canvas takes its colours from the theme, so it is repainted when the theme changes
    var themeButton = document.getElementById("theme-button");
    if (themeButton) {
      themeButton.addEventListener("click", function () {
        window.setTimeout(redrawAtRest, 0);
      });
    }
    if (window.matchMedia) {
      var scheme = window.matchMedia("(prefers-color-scheme: dark)");
      if (scheme.addEventListener) {
        scheme.addEventListener("change", redrawAtRest);
      }
    }

    // ---- the emergence story: each step turns the cloud to its view ----

    function startStory() {
      var sections = Array.prototype.slice.call(document.querySelectorAll(".oo-step[data-step]"));
      var current = 0;

      function targetOf(step) {
        if (step.view.plane) {
          return planeNamed(step.view.plane);
        }
        return { orientation: tidied(orientationOf(normalised(step.view.across), step.view.up)), name: null, free: true };
      }

      function show(number, animate) {
        if (number === current) {
          return;
        }
        current = number;
        var step = story.steps[number - 1];
        sections.forEach(function (section) {
          section.classList.toggle("active", section.getAttribute("data-step") === String(number));
        });
        storyTitle = step.title;
        axisSet = step.view.axes === "original" ? originalAxes : ownAxes;
        axesOverPlane = Boolean(step.view.plane) && step.view.axes === "original";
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
        var target = targetOf(step);
        if (animate && geometry) {
          glideTo(target, 900);
        } else {
          view = target.orientation;
          settled = target.free ? null : target;
        }
      }

      var wanted = 1;
      try {
        var parameter = parseInt(new URL(window.location.href).searchParams.get("step"), 10);
        if (parameter >= 1 && parameter <= story.steps.length) {
          wanted = parameter;
        }
      } catch (error) {
        // start at the first step
      }
      show(wanted, false);
      if (wanted > 1) {
        document.getElementById("step-" + wanted).scrollIntoView({ block: "center" });
      }
      // the step crossing the middle of the window is the one shown
      if (window.IntersectionObserver) {
        var observer = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              show(parseInt(entry.target.getAttribute("data-step"), 10), true);
            }
          });
        }, { rootMargin: "-45% 0px -45% 0px" });
        sections.forEach(function (section) {
          observer.observe(section);
        });
      }
      sections.forEach(function (section) {
        section.addEventListener("click", function () {
          show(parseInt(section.getAttribute("data-step"), 10), true);
        });
      });
    }

    readAddress();
    if (story) {
      startStory();
    }
    if (explorer) {
      withLexicon(function () {
        startExplorer();
        rest();
      });
    } else {
      rest();
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(redrawAtRest);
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
