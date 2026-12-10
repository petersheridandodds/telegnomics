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
  var WIDTH = 400;
  var HEIGHT = 340;
  var MAP_LEFT = 72;
  var MAP_TOP = 8;
  var MAP_SIDE = 320;
  var BAR_REACH = 58;
  var BAR_GAP = 8;
  var SHADE_POWER = 0.4;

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

  function label(parent, text, x, y, anchor) {
    var node = element("text", {"class": "sb-pole", x: x, y: y, "text-anchor": anchor}, parent);
    node.textContent = text;
    return node;
  }

  function draw(holder, counted) {
    var bins = setup.bins;
    var reach = setup.reach;
    var cell = MAP_SIDE / bins;
    var svg = element("svg", {viewBox: "0 0 " + WIDTH + " " + HEIGHT, "class": "sb-plot", "aria-hidden": "true"});

    function xOf(value) {
      return MAP_LEFT + (value + reach) / (2 * reach) * MAP_SIDE;
    }

    function yOf(value) {
      return MAP_TOP + MAP_SIDE - (value + reach) / (2 * reach) * MAP_SIDE;
    }

    element("rect", {"class": "sb-ground", x: MAP_LEFT, y: MAP_TOP, width: MAP_SIDE, height: MAP_SIDE}, svg);

    // the cells: the darker, the more words
    var cells = counted.cells;
    var largest = 0;
    var position;
    for (position = 2; position < cells.length; position += 3) {
      largest = Math.max(largest, cells[position]);
    }
    var cellGroup = element("g", {"class": "sb-cells"}, svg);
    for (position = 0; position < cells.length; position += 3) {
      var shade = Math.pow(cells[position + 2] / largest, SHADE_POWER);
      element("rect", {
        x: (MAP_LEFT + cells[position] * cell).toFixed(2),
        y: (MAP_TOP + MAP_SIDE - (cells[position + 1] + 1) * cell).toFixed(2),
        width: (cell + 0.2).toFixed(2),
        height: (cell + 0.2).toFixed(2),
        "fill-opacity": (0.05 + 0.95 * shade).toFixed(3)
      }, cellGroup);
    }

    // the bars on the left: each row of cells added up
    var marginal = counted.marginal;
    var tallest = Math.max.apply(null, marginal);
    var barGroup = element("g", {"class": "sb-bars"}, svg);
    marginal.forEach(function (count, row) {
      if (count <= 0) {
        return;
      }
      var length = count / tallest * BAR_REACH;
      var isSafe = row < bins / 2;
      element("rect", {
        "class": isSafe ? "sb-bar-safe" : "sb-bar-dangerous",
        x: (MAP_LEFT - BAR_GAP - length).toFixed(2),
        y: (MAP_TOP + MAP_SIDE - (row + 1) * cell + 0.5).toFixed(2),
        width: length.toFixed(2),
        height: Math.max(0.5, cell - 1).toFixed(2)
      }, barGroup);
    });

    // the two lines through the centre, and the median
    element("line", {"class": "sb-axis", x1: MAP_LEFT - BAR_GAP - BAR_REACH, x2: MAP_LEFT + MAP_SIDE, y1: yOf(0), y2: yOf(0)}, svg);
    element("line", {"class": "sb-axis", x1: xOf(0), x2: xOf(0), y1: MAP_TOP, y2: MAP_TOP + MAP_SIDE}, svg);
    element("line", {"class": "sb-median", x1: MAP_LEFT - BAR_GAP - BAR_REACH, x2: MAP_LEFT - BAR_GAP + 4, y1: yOf(counted.median[1]), y2: yOf(counted.median[1])}, svg);
    element("circle", {"class": "sb-median-ring", cx: xOf(counted.median[0]), cy: yOf(counted.median[1]), r: 7}, svg);

    label(svg, "Dangerous", MAP_LEFT + MAP_SIDE / 2, MAP_TOP + 17, "middle");
    label(svg, "Safe", MAP_LEFT + MAP_SIDE / 2, MAP_TOP + MAP_SIDE - 8, "middle");
    label(svg, "Weak", MAP_LEFT + 6, yOf(0) - 7, "start");
    label(svg, "Powerful", MAP_LEFT + MAP_SIDE - 6, yOf(0) - 7, "end");

    holder.textContent = "";
    holder.appendChild(svg);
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
