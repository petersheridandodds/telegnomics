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

  // Random page of the same kind.
  var randomButton = document.getElementById("random-button");
  var catalog = window.TELEGNOMICS_CATALOG || null;
  if (randomButton) {
    if (!catalog || !catalog[kind] || !catalog[kind].length) {
      kind = "characters";
    }
    if (!catalog || !catalog[kind]) {
      randomButton.hidden = true;
    } else {
      randomButton.textContent = "Random " + catalog.labels[kind];
      randomButton.addEventListener("click", function () {
        var slugs = catalog[kind];
        var slug = slugs[Math.floor(Math.random() * slugs.length)];
        var target = root + "archetypome/" + kind + "/" + slug + "/";
        if (offline) {
          target += "index.html";
        }
        window.location.href = target;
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
  if (filter) {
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
