// Controls for card pages.
// The view (basic or advanced) is carried in the address so that a copied link
// opens the same view: ?view=advanced on the site, #advanced where only a hash
// survives. The colour theme is a personal setting and is kept in the browser.
(function () {
  var useHash = document.body.getAttribute("data-address") === "hash";
  var buttons = document.querySelectorAll(".viewtoggle button");
  var themeButton = document.getElementById("theme-button");
  var themes = ["auto", "light", "dark"];

  function readView() {
    var view = "basic";
    try {
      if (useHash) {
        if (window.location.hash === "#advanced") {
          view = "advanced";
        }
      } else {
        var parameters = new URLSearchParams(window.location.search);
        if (parameters.get("view") === "advanced") {
          view = "advanced";
        }
      }
    } catch (error) {
      view = "basic";
    }
    return view;
  }

  function show(view) {
    document.body.setAttribute("data-view", view);
    for (var index = 0; index < buttons.length; index += 1) {
      var pressed = buttons[index].getAttribute("data-set-view") === view;
      buttons[index].setAttribute("aria-pressed", pressed ? "true" : "false");
    }
  }

  function writeView(view) {
    try {
      if (useHash) {
        window.location.hash = view === "advanced" ? "advanced" : "basic";
      } else {
        var address = new URL(window.location.href);
        address.searchParams.set("view", view);
        window.history.replaceState(null, "", address.toString());
      }
    } catch (error) {
      // The address could not be changed; the view still switches.
    }
  }

  function currentTheme() {
    var value = document.documentElement.getAttribute("data-theme");
    if (value === "light" || value === "dark") {
      return value;
    }
    return "auto";
  }

  function applyTheme(theme) {
    if (theme === "auto") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    if (themeButton) {
      themeButton.textContent = "Theme: " + theme;
    }
    try {
      window.localStorage.setItem("telegnomics-theme", theme);
    } catch (error) {
      // The choice lasts for this visit only.
    }
  }

  for (var index = 0; index < buttons.length; index += 1) {
    buttons[index].addEventListener("click", function (event) {
      var view = event.currentTarget.getAttribute("data-set-view");
      show(view);
      writeView(view);
    });
  }
  if (themeButton) {
    themeButton.textContent = "Theme: " + currentTheme();
    themeButton.addEventListener("click", function () {
      var next = themes[(themes.indexOf(currentTheme()) + 1) % themes.length];
      applyTheme(next);
    });
  }
  window.addEventListener("hashchange", function () {
    if (useHash) {
      show(readView());
    }
  });
  show(readView());
})();
