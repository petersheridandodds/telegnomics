// Controls shared by every page.
//
// The view (basic or advanced) and the ordering of ranked lists (component
// size or alignment) are carried in the address, so a copied link opens the
// same view: ?view=advanced&order=alignment on the site, #advanced where only
// a hash survives. Without them in the address, the reader's last choice is
// used. The colour theme is a personal setting kept in the browser.
(function () {
  var body = document.body;
  var useHash = body.getAttribute("data-address") === "hash";
  var root = body.getAttribute("data-root") || "";
  var offline = body.getAttribute("data-offline") === "true";
  var kind = body.getAttribute("data-kind") || "";
  var themes = ["auto", "light", "dark"];
  var settings = {
    view: { values: ["basic", "advanced"], fallback: "basic" },
    order: { values: ["component", "alignment"], fallback: "component" }
  };

  function remembered(name) {
    try {
      return window.localStorage.getItem("telegnomics-" + name);
    } catch (error) {
      return null;
    }
  }

  function remember(name, value) {
    try {
      window.localStorage.setItem("telegnomics-" + name, value);
    } catch (error) {
      // The choice lasts for this visit only.
    }
  }

  function fromAddress(name) {
    try {
      if (useHash) {
        if (name === "view" && window.location.hash === "#advanced") {
          return "advanced";
        }
        if (name === "view" && window.location.hash === "#basic") {
          return "basic";
        }
        return null;
      }
      return new URLSearchParams(window.location.search).get(name);
    } catch (error) {
      return null;
    }
  }

  function current(name) {
    var setting = settings[name];
    var value = fromAddress(name);
    if (setting.values.indexOf(value) < 0) {
      value = remembered(name);
    }
    if (setting.values.indexOf(value) < 0) {
      value = setting.fallback;
    }
    return value;
  }

  function show(name, value) {
    body.setAttribute("data-" + name, value);
    var buttons = document.querySelectorAll("[data-set-" + name + "]");
    for (var index = 0; index < buttons.length; index += 1) {
      var pressed = buttons[index].getAttribute("data-set-" + name) === value;
      buttons[index].setAttribute("aria-pressed", pressed ? "true" : "false");
    }
  }

  function writeAddress(name, value) {
    try {
      if (useHash) {
        if (name === "view") {
          window.history.replaceState(null, "", "#" + value);
        }
        return;
      }
      var address = new URL(window.location.href);
      address.searchParams.set(name, value);
      window.history.replaceState(null, "", address.toString());
    } catch (error) {
      // The address could not be changed; the page still switches.
    }
  }

  Object.keys(settings).forEach(function (name) {
    show(name, current(name));
    var buttons = document.querySelectorAll("[data-set-" + name + "]");
    for (var index = 0; index < buttons.length; index += 1) {
      buttons[index].addEventListener("click", function (event) {
        var value = event.currentTarget.getAttribute("data-set-" + name);
        show(name, value);
        writeAddress(name, value);
        remember(name, value);
      });
    }
  });

  // Theme.
  var themeButton = document.getElementById("theme-button");
  function currentTheme() {
    var value = document.documentElement.getAttribute("data-theme");
    if (value === "light" || value === "dark") {
      return value;
    }
    return "auto";
  }
  if (themeButton) {
    themeButton.textContent = "Theme: " + currentTheme();
    themeButton.addEventListener("click", function () {
      var next = themes[(themes.indexOf(currentTheme()) + 1) % themes.length];
      if (next === "auto") {
        document.documentElement.removeAttribute("data-theme");
      } else {
        document.documentElement.setAttribute("data-theme", next);
      }
      themeButton.textContent = "Theme: " + next;
      remember("theme", next);
    });
  }

  // Random page of the same kind. From one story to another, the ousiogram's
  // plane (?plane=) comes along, so the same view opens on the next story.
  var randomButton = document.getElementById("random-button");
  var catalog = window.TELEGNOMICS_CATALOG || null;
  function goRandom(targetKind) {
    var slugs = catalog[targetKind];
    var here = window.location.pathname.split("/").filter(function (part) {
      return part && part !== "index.html";
    }).pop();
    var slug = here;
    while (slug === here && slugs.length > 1) {
      slug = slugs[Math.floor(Math.random() * slugs.length)];
    }
    var target = root + "archetypome/" + targetKind + "/" + slug + "/";
    if (offline) {
      target += "index.html";
    }
    if (targetKind === "stories" && kind === "stories") {
      try {
        var plane = new URL(window.location.href).searchParams.get("plane");
        if (plane) {
          target += "?plane=" + encodeURIComponent(plane);
        }
      } catch (error) {
        // no plane to carry over
      }
    }
    window.location.href = target;
  }
  if (catalog && catalog.stories) {
    window.telegnomicsRandom = goRandom;
  }
  if (randomButton) {
    if (!catalog || !catalog[kind] || !catalog[kind].length) {
      kind = "characters";
    }
    if (!catalog || !catalog[kind]) {
      randomButton.hidden = true;
    } else {
      randomButton.textContent = "Random " + catalog.labels[kind];
      randomButton.addEventListener("click", function () {
        goRandom(kind);
      });
    }
  }

  // Jump to a dimension by number.
  var jumpForm = document.querySelector("form[data-jump-total]");
  if (jumpForm) {
    jumpForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var total = parseInt(jumpForm.getAttribute("data-jump-total"), 10);
      var value = parseInt(jumpForm.querySelector("input").value, 10);
      if (isNaN(value)) {
        return;
      }
      value = Math.min(Math.max(value, 1), total);
      var slug = ("00" + value).slice(-3);
      var target = root + "archetypome/dimensions/" + slug + "/";
      if (offline) {
        target += "index.html";
      }
      window.location.href = target;
    });
  }

  // Filter box on index pages.
  var filter = document.getElementById("filter");
  // the stories index runs its own filter, combining text, medium, and genre
  if (filter && !document.getElementById("story-grid")) {
    var items = document.querySelectorAll("[data-search]");
    var groups = document.querySelectorAll("[data-group]");
    var counter = document.getElementById("filter-count");
    filter.addEventListener("input", function () {
      var words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
      var shown = 0;
      for (var index = 0; index < items.length; index += 1) {
        var text = items[index].getAttribute("data-search");
        var match = words.every(function (word) {
          return text.indexOf(word) >= 0;
        });
        items[index].hidden = !match;
        if (match) {
          shown += 1;
        }
      }
      for (var position = 0; position < groups.length; position += 1) {
        groups[position].hidden = groups[position].querySelector("[data-search]:not([hidden])") === null;
      }
      if (counter) {
        counter.textContent = shown + " shown";
      }
    });
  }
})();

// Long lists on phones: show the rest of the rows.
document.addEventListener("click", function (event) {
  var button = event.target.closest ? event.target.closest("[data-show-all]") : null;
  if (button) {
    button.closest(".long-list").classList.add("expanded");
  }
});

// Sortable indexes. Characters: overall strength, archetype strength, name,
// or story. Traits: magnitude or alphabetical. Either way round; the order is
// kept in the address (?sort=, ?reverse=1).
(function () {
  "use strict";
  var setups = [
    {
      list: "character-list",
      select: "character-sort",
      reverse: "character-reverse",
      notes: {
        size: "Overall strength: how far each character sits from the centre of character space, where 100 is the largest.",
        archetype: "Archetype strength: the size of each character along its archetype, from 0 for a non-archetype.",
        ratio: "Archetype ratio: the energy along a character's archetype over the energy along its sub-archetype. The higher, the more clearly the character is its archetype. Non-archetypes are 0.",
        m600: "Method 600 (for exploration): each character's class is the combination of one to six archetypes whose rotated frame makes its diagonal stand out most, and the ratio is the energy along that diagonal over the largest energy on any other axis of the frame. The classes shown are method 600's. Non-archetypes are 0.",
        name: "Alphabetical by first name.",
        story: "By story, then by overall strength within each story.",
      },
    },
    {
      list: "trait-list",
      select: "trait-sort",
      reverse: "trait-reverse",
      notes: {
        size: "Magnitude: the size of each trait pair in character space, where 100 is the largest.",
        name: "Alphabetical by the left-hand end of each pair.",
      },
    },
  ];
  setups.forEach(function (setup) {
    var list = document.getElementById(setup.list);
    var select = document.getElementById(setup.select);
    var reverse = document.getElementById(setup.reverse);
    if (!list || !select || !reverse) {
      return;
    }
    var note = document.getElementById("sort-note");
    var items = Array.prototype.slice.call(list.children);
    var notes = setup.notes;
    var reversed = false;
    try {
      var parameters = new URL(window.location.href).searchParams;
      if (notes[parameters.get("sort")]) {
        select.value = parameters.get("sort");
      }
      reversed = parameters.get("reverse") === "1";
    } catch (error) {
      // keep the defaults
    }
    function number(item, key) {
      return parseFloat(item.getAttribute("data-" + key));
    }
    function compare(first, second) {
      var key = select.value;
      var result;
      if (key === "name") {
        result = first.getAttribute("data-name").localeCompare(second.getAttribute("data-name"));
      } else if (key === "story") {
        result = first.getAttribute("data-story").localeCompare(second.getAttribute("data-story")) || number(second, "size") - number(first, "size");
      } else {
        result = number(second, key) - number(first, key);
      }
      return reversed ? -result : result;
    }
    function apply() {
      items.sort(compare);
      var key = select.value;
      items.forEach(function (item, position) {
        item.querySelector(".rank").textContent = position + 1;
        var tieredLabel = item.querySelector(".tiered-label");
        var rotatedLabel = item.querySelector(".m600-label");
        if (tieredLabel && rotatedLabel) {
          tieredLabel.hidden = key === "m600";
          rotatedLabel.hidden = key !== "m600";
        }
        if (key === "ratio" || key === "m600") {
          item.querySelector(".strength").textContent = number(item, key).toFixed(1);
        } else {
          var shown = key === "archetype" ? number(item, "archetype") : number(item, "size");
          item.querySelector(".strength").textContent = Math.round(shown);
        }
        list.appendChild(item);
      });
      reverse.setAttribute("aria-pressed", reversed ? "true" : "false");
      if (note) {
        note.textContent = notes[key] + (reversed ? " Reversed." : "");
      }
      try {
        var address = new URL(window.location.href);
        if (key === "size") {
          address.searchParams.delete("sort");
        } else {
          address.searchParams.set("sort", key);
        }
        if (reversed) {
          address.searchParams.set("reverse", "1");
        } else {
          address.searchParams.delete("reverse");
        }
        window.history.replaceState(null, "", address.toString());
      } catch (error) {
        // the address cannot always be rewritten; the order still changes
      }
    }
    select.addEventListener("change", apply);
    reverse.addEventListener("click", function () {
      reversed = !reversed;
      apply();
    });
    apply();
  });
})();

// Stories index: sort by title, cast size, strongest character, or average
// strength, either way round (kept in the address), and colour the grid as a
// checkerboard, whatever the number of columns, counting only the stories
// still shown by the filter.
(function () {
  "use strict";
  var grid = document.getElementById("story-grid");
  if (!grid) {
    return;
  }
  var select = document.getElementById("story-sort");
  var reverse = document.getElementById("story-reverse");
  var note = document.getElementById("sort-note");
  var cells = Array.prototype.slice.call(grid.children);
  var notes = {
    title: "Alphabetical, ignoring a leading The or A. The number is the cast size.",
    cast: "By the number of characters. The number is the cast size.",
    lead: "By the overall strength of each story's strongest character, shown.",
    mean: "By the average overall strength of each story's characters, shown.",
  };
  var reversed = false;
  try {
    var parameters = new URL(window.location.href).searchParams;
    if (select && notes[parameters.get("sort")]) {
      select.value = parameters.get("sort");
    }
    reversed = parameters.get("reverse") === "1";
  } catch (error) {
    // keep the defaults
  }

  function paint() {
    var columns = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length || 1;
    var position = 0;
    Array.prototype.forEach.call(grid.children, function (cell) {
      if (cell.hidden) {
        return;
      }
      var row = Math.floor(position / columns);
      var column = position % columns;
      cell.classList.toggle("alt", (row + column) % 2 === 1);
      position += 1;
    });
  }

  function value(cell, key) {
    return parseFloat(cell.getAttribute("data-" + key));
  }

  function apply() {
    if (!select) {
      paint();
      return;
    }
    var key = select.value;
    cells.sort(function (first, second) {
      var result;
      if (key === "title") {
        result = first.getAttribute("data-title").localeCompare(second.getAttribute("data-title"));
      } else {
        result = value(second, key) - value(first, key) || first.getAttribute("data-title").localeCompare(second.getAttribute("data-title"));
      }
      return reversed ? -result : result;
    });
    cells.forEach(function (cell) {
      var shown = key === "lead" || key === "mean" ? Math.round(value(cell, key)) : value(cell, "cast");
      cell.querySelector(".count").textContent = shown;
      grid.appendChild(cell);
    });
    reverse.setAttribute("aria-pressed", reversed ? "true" : "false");
    if (note) {
      note.textContent = notes[key] + (reversed ? " Reversed." : "");
    }
    try {
      var address = new URL(window.location.href);
      if (key === "title") {
        address.searchParams.delete("sort");
      } else {
        address.searchParams.set("sort", key);
      }
      if (reversed) {
        address.searchParams.set("reverse", "1");
      } else {
        address.searchParams.delete("reverse");
      }
      window.history.replaceState(null, "", address.toString());
    } catch (error) {
      // the address cannot always be rewritten; the order still changes
    }
    paint();
  }

  if (select) {
    select.addEventListener("change", apply);
    reverse.addEventListener("click", function () {
      reversed = !reversed;
      apply();
    });
  }
  // filtering: text, medium, and genre together
  var filter = document.getElementById("filter");
  var medium = document.getElementById("story-medium");
  var genre = document.getElementById("story-genre");
  var counter = document.getElementById("filter-count");

  function refilter() {
    var words = filter ? filter.value.toLowerCase().split(/\s+/).filter(Boolean) : [];
    var wantMedium = medium ? medium.value : "";
    var wantGenre = genre ? genre.value : "";
    var shown = 0;
    cells.forEach(function (cell) {
      var text = cell.getAttribute("data-search");
      var match = words.every(function (word) {
        return text.indexOf(word) >= 0;
      });
      if (match && wantMedium) {
        match = cell.getAttribute("data-medium").split("|").indexOf(wantMedium) >= 0;
      }
      if (match && wantGenre) {
        match = cell.getAttribute("data-genre").split("|").indexOf(wantGenre) >= 0;
      }
      cell.hidden = !match;
      if (match) {
        shown += 1;
      }
    });
    if (counter) {
      counter.textContent = words.length || wantMedium || wantGenre ? shown + " shown" : "";
    }
    try {
      var address = new URL(window.location.href);
      if (wantMedium) {
        address.searchParams.set("medium", wantMedium);
      } else {
        address.searchParams.delete("medium");
      }
      if (wantGenre) {
        address.searchParams.set("genre", wantGenre);
      } else {
        address.searchParams.delete("genre");
      }
      window.history.replaceState(null, "", address.toString());
    } catch (error) {
      // the address cannot always be rewritten; the filter still applies
    }
    paint();
  }

  try {
    var facetParameters = new URL(window.location.href).searchParams;
    if (medium && facetParameters.get("medium")) {
      medium.value = facetParameters.get("medium");
    }
    if (genre && facetParameters.get("genre")) {
      genre.value = facetParameters.get("genre");
    }
  } catch (error) {
    // keep the defaults
  }
  window.addEventListener("resize", paint);
  [filter, medium, genre].forEach(function (control) {
    if (control) {
      control.addEventListener(control.tagName === "SELECT" ? "change" : "input", refilter);
    }
  });
  apply();
  refilter();
})();

// Archetype capsules that would wrap onto a second line stack instead: one
// archetype per row inside a single rounded capsule. Rechecked when the
// window changes size; the builder calls window.stackCapsules after it
// redraws its archetype.
(function () {
  function stack(scope) {
    // (the archetype index's capsules stay on one line)
    var capsules = (scope || document).querySelectorAll(".parts:not(.inline)");
    for (var index = 0; index < capsules.length; index++) {
      var capsule = capsules[index];
      capsule.classList.remove("stacked");
      if (capsule.closest(".archetype-entries")) {
        continue;
      }
      var first = capsule.firstElementChild;
      var last = capsule.lastElementChild;
      if (!first || first === last) {
        continue;
      }
      if (last.offsetTop > first.offsetTop + 2) {
        capsule.classList.add("stacked");
      }
    }
  }
  window.stackCapsules = stack;
  var timer = null;
  window.addEventListener("resize", function () {
    clearTimeout(timer);
    timer = setTimeout(function () { stack(document); }, 120);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { stack(document); });
  }
  stack(document);
})();

// Trait pages: each way round has its own page (realistic--ambitious and
// ambitious--realistic). An old address with ?flip=1 goes to the other one.
(function () {
  "use strict";
  var other = document.getElementById("trait-flip");
  if (!other || !other.getAttribute("href")) {
    return;
  }
  try {
    if (new URL(window.location.href).searchParams.get("flip") === "1") {
      window.location.replace(other.href);
    }
  } catch (error) {
    // no flip in the address
  }
})();

// A trait title whose ends are long words (small-vocabulary ⇔ big-vocabulary)
// shrinks until neither end spills out of its half, so words break only at
// their own hyphens.
(function () {
  "use strict";
  var title = document.querySelector(".title-poles.diff");
  if (!title) {
    return;
  }
  function fit() {
    title.style.fontSize = "";
    var size = parseFloat(window.getComputedStyle(title).fontSize);
    var ends = title.querySelectorAll(".l, .r");
    var middle = title.querySelector(".vs");
    function spills() {
      // each end gets half of what the ⇔ leaves, less the gaps beside it
      var room = (title.clientWidth - middle.getBoundingClientRect().width) / 2 - size * 0.2;
      for (var index = 0; index < ends.length; index++) {
        if (ends[index].getBoundingClientRect().width > room) {
          return true;
        }
      }
      return false;
    }
    while (spills() && size > 18) {
      size -= 2;
      title.style.fontSize = size + "px";
    }
  }
  var timer = null;
  window.addEventListener("resize", function () {
    clearTimeout(timer);
    timer = setTimeout(fit, 120);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(fit);
  }
  fit();
})();

// Story pages: tick characters, then Compare two (exactly two ticked) opens
// the Compare page, and Ensemble (two or more) the Ensemble page. Buttons
// stay dim until they can be used; pressed before then, they say why.
(function () {
  "use strict";
  var pairButton = document.getElementById("cast-compare");
  var groupButton = document.getElementById("cast-ensemble");
  if (!pairButton || !groupButton) {
    return;
  }
  var hint = document.getElementById("cast-compare-hint");
  var ticks = Array.prototype.slice.call(document.querySelectorAll(".cast-tick"));
  var chosen = [];
  var hintTimer = null;
  function refresh() {
    pairButton.setAttribute("aria-disabled", chosen.length === 2 ? "false" : "true");
    groupButton.setAttribute("aria-disabled", chosen.length >= 2 ? "false" : "true");
  }
  function say(text) {
    if (!hint) {
      return;
    }
    hint.textContent = text;
    hint.hidden = false;
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(function () {
      hint.hidden = true;
    }, 2600);
  }
  ticks.forEach(function (tick) {
    tick.checked = false;
    tick.addEventListener("change", function () {
      var slug = tick.getAttribute("data-slug");
      chosen = chosen.filter(function (other) {
        return other !== slug;
      });
      if (tick.checked) {
        chosen.push(slug);
      }
      if (hint) {
        hint.hidden = true;
      }
      refresh();
    });
  });
  pairButton.addEventListener("click", function () {
    if (chosen.length !== 2) {
      say(chosen.length > 2 ? "Compare two takes exactly two characters; Ensemble takes any number." : chosen.length === 1 ? "Choose one more character to compare." : "Choose two characters to compare.");
      return;
    }
    window.location.href = pairButton.getAttribute("data-address") + "?a=" + encodeURIComponent(chosen[0]) + "&b=" + encodeURIComponent(chosen[1]);
  });
  groupButton.addEventListener("click", function () {
    if (chosen.length < 2) {
      say(chosen.length === 1 ? "Choose at least one more character." : "Choose two or more characters.");
      return;
    }
    window.location.href = groupButton.getAttribute("data-address") + "?c=" + chosen.map(encodeURIComponent).join(",");
  });
  refresh();
})();
