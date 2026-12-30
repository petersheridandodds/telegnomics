// The Compare page: pick two characters, see the map and the list.
// The drawing is comparison.js; this file is the page around it.
// The pair is kept in the address: ?a=<character>&b=<character>.
(function () {
  "use strict";
  var meta = window.COMPARE_META;
  var page = window.COMPARE_PAGE;
  var Comparison = window.Comparison;
  if (!meta || !page || !Comparison) {
    return;
  }
  var mapHolder = document.getElementById("compare-map");
  var listHolder = document.getElementById("compare-list");
  var head = document.getElementById("compare-head");
  var bySlug = {};
  meta.characters.forEach(function (character, index) {
    bySlug[character.k] = index;
  });
  var chosen = { a: null, b: null };
  var space = "traits";
  var scores = {};
  var essential = {};
  var waiting = {};
  var escapeText = Comparison.escapeText;

  function address(kind, slug) {
    return page.prefix + kind + "/" + slug + "/" + page.pageSuffix;
  }

  function cssName(name) {
    return name.toLowerCase().replace(/ /g, "-");
  }

  function capsule(character) {
    if (!character.a || !character.a.length) {
      return '<span class="parts"><span class="part none">Non-archetype</span></span>';
    }
    var parts = character.a.map(function (name, position) {
      var blend = position + 1 < character.a.length ? ' style="--next: var(--' + cssName(character.a[position + 1]) + ')"' : "";
      return '<span class="part a-' + cssName(name) + '"' + blend + ">" + escapeText(name) + "</span>";
    }).join("");
    return '<a class="parts" href="' + escapeText(address("archetypes", character.as)) + '">' + parts + "</a>";
  }

  // Scores arrive as small scripts that call compareLoaded, so that the
  // copy of the site opened from disk can load them too.
  window.compareLoaded = function (slug, values, essentialValues) {
    scores[slug] = values;
    essential[slug] = essentialValues;
    var callbacks = waiting[slug] || [];
    delete waiting[slug];
    callbacks.forEach(function (callback) {
      callback();
    });
  };

  function load(slug, callback) {
    if (scores[slug]) {
      callback();
      return;
    }
    if (waiting[slug]) {
      waiting[slug].push(callback);
      return;
    }
    waiting[slug] = [callback];
    var script = document.createElement("script");
    script.src = page.dataPrefix + slug + ".js";
    script.async = true;
    document.head.appendChild(script);
  }

  function headSide(character, side) {
    return (
      '<div class="compare-side ' + side + '">' +
      '<h2 class="compare-name"><a href="' + escapeText(address("characters", character.k)) + '">' + escapeText(character.n) + "</a></h2>" +
      '<a class="story" href="' + escapeText(address("stories", character.ss)) + '">' + escapeText(character.s) + "</a>" +
      (character.an ? '<div class="archetype-name small">' + escapeText(character.an) + "</div>" : "") +
      '<div class="compare-archetype">' + capsule(character) + "</div>" +
      '<div class="ratio-line">Archetype ratio <b>' + character.r.toFixed(1) + "</b></div>" +
      "</div>"
    );
  }

  function highlight(trait, on) {
    var selector = '[data-t="' + trait + '"]';
    [mapHolder, listHolder].forEach(function (holder) {
      Array.prototype.forEach.call(holder.querySelectorAll(selector), function (element) {
        element.classList.toggle("hot", on);
      });
    });
  }

  function watch(holder) {
    function traitOf(target) {
      var element = target.closest ? target.closest("[data-t]") : null;
      return element ? element.getAttribute("data-t") : null;
    }
    holder.addEventListener("mouseover", function (event) {
      var trait = traitOf(event.target);
      if (trait !== null) {
        highlight(trait, true);
      }
    });
    holder.addEventListener("mouseout", function (event) {
      var trait = traitOf(event.target);
      if (trait !== null) {
        highlight(trait, false);
      }
    });
  }
  watch(mapHolder);
  watch(listHolder);

  function draw() {
    if (chosen.a === null || chosen.b === null) {
      return;
    }
    var characterA = meta.characters[chosen.a];
    var characterB = meta.characters[chosen.b];
    var source = space === "archetypes" ? essential : scores;
    var valuesA = source[characterA.k];
    var valuesB = source[characterB.k];
    if (!valuesA || !valuesB) {
      return;
    }
    var result = Comparison.compute(meta, valuesA, valuesB, space);
    var names = { a: characterA.n, b: characterB.n };
    var options = {
      view: "both",
      link: function (kind, slug) {
        return address(kind, slug);
      },
    };
    head.innerHTML = headSide(characterA, "left") + '<div class="compare-versus" aria-hidden="true">⇔</div>' + headSide(characterB, "right");
    var map = Comparison.mapSize;
    var list = Comparison.listSize;
    mapHolder.innerHTML = '<svg class="cmp-svg" viewBox="0 0 ' + map.width + " " + map.height + '" role="img" aria-label="Map of trait scores for ' + escapeText(names.a) + " and " + escapeText(names.b) + '">' + Comparison.mapInner(meta, result, names, options) + "</svg>";
    listHolder.innerHTML = '<svg class="cmp-svg" viewBox="0 0 ' + list.width + " " + list.height + '" role="img" aria-label="Trait pairs that contribute most to the similarity">' + Comparison.listInner(meta, result, names, options) + "</svg>";
    document.title = characterA.n + " ⇔ " + characterB.n + " · Compare · The Archetypome";
  }

  function setAddress() {
    try {
      var current = new URL(window.location.href);
      current.searchParams.set("a", meta.characters[chosen.a].k);
      current.searchParams.set("b", meta.characters[chosen.b].k);
      if (space === "archetypes") {
        current.searchParams.set("space", "archetypes");
      } else {
        current.searchParams.delete("space");
      }
      window.history.replaceState(null, "", current.toString());
    } catch (error) {
      // the address cannot always be rewritten; the page still works
    }
    var ensembleLink = document.getElementById("compare-ensemble");
    if (ensembleLink) {
      ensembleLink.href = address("ensemble", "").replace(/\/\//g, "/") + "?c=" + encodeURIComponent(meta.characters[chosen.a].k) + "," + encodeURIComponent(meta.characters[chosen.b].k);
    }
  }

  function choose(side, index) {
    chosen[side] = index;
    var input = document.getElementById("compare-search-" + side);
    var character = meta.characters[index];
    input.value = "";
    input.placeholder = character.n + " (" + character.s + ")";
    if (chosen.a !== null && chosen.b !== null) {
      setAddress();
    }
    load(character.k, draw);
  }

  // Search boxes.
  function matches(query) {
    var words = query.toLowerCase().split(/\s+/).filter(Boolean);
    var found = [];
    for (var index = 0; index < meta.characters.length && found.length < 30; index++) {
      var character = meta.characters[index];
      var text = (character.n + " " + character.s).toLowerCase();
      var all = true;
      for (var word = 0; word < words.length; word++) {
        if (text.indexOf(words[word]) < 0) {
          all = false;
          break;
        }
      }
      if (all) {
        found.push(index);
      }
    }
    // names that start with the query come first
    var first = words[0] || "";
    found.sort(function (one, two) {
      var oneStarts = meta.characters[one].n.toLowerCase().indexOf(first) === 0 ? 0 : 1;
      var twoStarts = meta.characters[two].n.toLowerCase().indexOf(first) === 0 ? 0 : 1;
      return oneStarts - twoStarts || one - two;
    });
    return found;
  }

  ["a", "b"].forEach(function (side) {
    var input = document.getElementById("compare-search-" + side);
    var results = document.getElementById("compare-results-" + side);
    function close() {
      results.hidden = true;
      results.innerHTML = "";
    }
    function show() {
      var query = input.value.trim();
      if (!query) {
        close();
        return;
      }
      var found = matches(query);
      if (!found.length) {
        results.innerHTML = '<li class="sub">No character found.</li>';
      } else {
        results.innerHTML = found.map(function (index) {
          var character = meta.characters[index];
          return '<li><button type="button" data-index="' + index + '">' + escapeText(character.n) + ' <span class="from">(' + escapeText(character.s) + ")</span></button></li>";
        }).join("");
      }
      results.hidden = false;
    }
    input.addEventListener("input", show);
    input.addEventListener("focus", show);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        var firstButton = results.querySelector("button");
        if (firstButton) {
          event.preventDefault();
          firstButton.click();
        }
      } else if (event.key === "Escape") {
        close();
      }
    });
    results.addEventListener("click", function (event) {
      var button = event.target.closest("button");
      if (!button) {
        return;
      }
      choose(side, Number(button.getAttribute("data-index")));
      close();
      input.blur();
    });
    document.addEventListener("click", function (event) {
      if (!event.target.closest || !event.target.closest('.compare-picker[data-side="' + side + '"]')) {
        close();
      }
    });
  });

  document.getElementById("compare-swap").addEventListener("click", function () {
    if (chosen.a === null || chosen.b === null) {
      return;
    }
    var first = chosen.a;
    choose("a", chosen.b);
    choose("b", first);
  });

  // Traits or archetype space.
  var spaceButtons = Array.prototype.slice.call(document.querySelectorAll("#compare-space button"));
  function setSpace(name) {
    space = name === "archetypes" ? "archetypes" : "traits";
    spaceButtons.forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-space") === space ? "true" : "false");
    });
  }
  spaceButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      setSpace(button.getAttribute("data-space"));
      if (chosen.a !== null && chosen.b !== null) {
        setAddress();
      }
      draw();
    });
  });

  function randomIndex() {
    return Math.floor(Math.random() * meta.characters.length);
  }

  document.getElementById("compare-random").addEventListener("click", function () {
    var first = randomIndex();
    var second = randomIndex();
    while (second === first) {
      second = randomIndex();
    }
    choose("a", first);
    choose("b", second);
  });

  // Start from the address, else the default pair. With only one character
  // given (as from a character's page), the other is picked at random.
  var startA = null;
  var startB = null;
  try {
    var parameters = new URL(window.location.href).searchParams;
    startA = parameters.get("a");
    startB = parameters.get("b");
    setSpace(parameters.get("space"));
  } catch (error) {
    // keep the defaults
  }
  var hasA = startA !== null && bySlug[startA] !== undefined;
  var hasB = startB !== null && bySlug[startB] !== undefined;
  if (!hasA && !hasB) {
    startA = meta.default[0];
    startB = meta.default[1];
  } else if (!hasB) {
    do {
      startB = meta.characters[randomIndex()].k;
    } while (startB === startA);
  } else if (!hasA) {
    do {
      startA = meta.characters[randomIndex()].k;
    } while (startA === startB);
  }
  choose("a", bySlug[startA]);
  choose("b", bySlug[startB]);
})();
