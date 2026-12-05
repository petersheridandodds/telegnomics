// View switch for card pages. The view is carried in the address so that a
// copied link opens the same view: ?view=advanced on the site, #advanced where
// only a hash survives.
(function () {
  var useHash = document.body.getAttribute("data-address") === "hash";
  var buttons = document.querySelectorAll(".viewtoggle button");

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

  for (var index = 0; index < buttons.length; index += 1) {
    buttons[index].addEventListener("click", function (event) {
      var view = event.currentTarget.getAttribute("data-set-view");
      show(view);
      writeView(view);
    });
  }
  window.addEventListener("hashchange", function () {
    if (useHash) {
      show(readView());
    }
  });
  show(readView());
})();
