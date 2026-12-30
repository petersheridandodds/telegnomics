// Build a character.
//
// The character is a vector of trait ratings, one per trait pair, each in
// [-0.5, 0.5] (negative toward the left pole). Its archetype components come
// from projecting that vector onto the fixed SVD dimensions of the base set.
//
// The controls are the six archetype dimensions and essential dimensions 7
// to 10. Moving one changes the unlocked traits as little as possible so that
// every control reaches its target: the moved one goes to its new value, the
// others stay put. Moving a trait changes that rating; if any controls are
// locked, the other unlocked traits are adjusted to hold them fixed.
//
// The traits move inside a soft bound: each rating is softBound * tanh(z),
// and the solver makes the smallest change in z (Gauss-Newton steps). A trait
// near the end of its range is therefore hard to push further, and the change
// spreads to traits with room to move. Ratings stay within [-0.5, 0.5]; a
// trait that reaches an end is held there and the rest are solved again.
(function () {
  var data = window.BUILDER_DATA;
  if (!data) {
    return;
  }
  var body = document.body;
  var root = body.getAttribute("data-root") || "";
  var offline = body.getAttribute("data-offline") === "true";
  var traitCount = data.traits.length;
  var characterCount = data.characters.length;
  var dimensionCount = data.dimensions;
  var maximumSize = data.maximumSize;
  var limit = 0.5;
  var controlCount = data.controls;
  var softBound = data.softBound;
  var sizeCap = data.sizeCap;
  var visibleTraitCount = 14;
  var closestCount = 8;

  function decodeFloat32(text) {
    var bytes = Uint8Array.from(atob(text), function (character) {
      return character.charCodeAt(0);
    });
    return new Float32Array(bytes.buffer);
  }

  function decodeInt16(text) {
    var bytes = Uint8Array.from(atob(text), function (character) {
      return character.charCodeAt(0);
    });
    return new Int16Array(bytes.buffer);
  }

  var basis = decodeFloat32(data.basis);
  var characterRatings = decodeInt16(data.characterRatings);
  var ratings = new Float64Array(traitCount);
  var lockedTraits = new Uint8Array(traitCount);
  var flippedTraits = new Uint8Array(traitCount);
  var keyTraits = [];
  var lockedArchetypes = new Array(controlCount).fill(false);
  var heldArchetypes = new Array(controlCount).fill(0);
  var shownTraits = [];
  var addedTraits = [];

  // ---- linear algebra ----

  function scores(vector, count) {
    var result = new Float64Array(count);
    for (var trait = 0; trait < traitCount; trait += 1) {
      var value = vector[trait];
      if (value === 0) {
        continue;
      }
      var row = trait * dimensionCount;
      for (var dimension = 0; dimension < count; dimension += 1) {
        result[dimension] += basis[row + dimension] * value;
      }
    }
    return result;
  }

  function solveSmall(matrix, rightSide) {
    var size = rightSide.length;
    var augmented = [];
    for (var row = 0; row < size; row += 1) {
      augmented.push(matrix[row].slice());
      augmented[row].push(rightSide[row]);
    }
    for (var column = 0; column < size; column += 1) {
      var pivot = column;
      for (var candidate = column + 1; candidate < size; candidate += 1) {
        if (Math.abs(augmented[candidate][column]) > Math.abs(augmented[pivot][column])) {
          pivot = candidate;
        }
      }
      var swap = augmented[column];
      augmented[column] = augmented[pivot];
      augmented[pivot] = swap;
      var lead = augmented[column][column];
      if (Math.abs(lead) < 1e-12) {
        lead = 1e-12;
      }
      for (var other = 0; other < size; other += 1) {
        if (other === column) {
          continue;
        }
        var factor = augmented[other][column] / lead;
        for (var entry = column; entry <= size; entry += 1) {
          augmented[other][entry] -= factor * augmented[column][entry];
        }
      }
    }
    var solution = [];
    for (var index = 0; index < size; index += 1) {
      var diagonal = augmented[index][index];
      if (Math.abs(diagonal) < 1e-12) {
        diagonal = 1e-12;
      }
      solution.push(augmented[index][size] / diagonal);
    }
    return solution;
  }

  // Move the free traits as little as possible, in the soft-bound z space, so
  // that the score on each listed dimension reaches the matching goal.
  // Traits that reach the edge of their range are held there.
  function adjust(dimensions, goalScores, excluded) {
    var size = dimensions.length;
    var blocked = new Uint8Array(traitCount);
    for (var attempt = 0; attempt < 25; attempt += 1) {
      var now = scores(ratings, controlCount);
      var change = [];
      var largest = 0;
      for (var counter = 0; counter < size; counter += 1) {
        change.push(goalScores[counter] - now[dimensions[counter]]);
        largest = Math.max(largest, Math.abs(change[counter]));
      }
      if (largest < 1e-6) {
        return;
      }
      var free = [];
      var slopes = [];
      for (var trait = 0; trait < traitCount; trait += 1) {
        if (!lockedTraits[trait] && !blocked[trait] && trait !== excluded) {
          var scaled = ratings[trait] / softBound;
          free.push(trait);
          slopes.push(softBound * (1 - scaled * scaled));
        }
      }
      if (!free.length) {
        return;
      }
      var gram = [];
      for (var row = 0; row < size; row += 1) {
        gram.push(new Array(size).fill(0));
      }
      for (var position = 0; position < free.length; position += 1) {
        var base = free[position] * dimensionCount;
        var squared = slopes[position] * slopes[position];
        for (var first = 0; first < size; first += 1) {
          var loading = basis[base + dimensions[first]] * squared;
          for (var second = first; second < size; second += 1) {
            gram[first][second] += loading * basis[base + dimensions[second]];
          }
        }
      }
      for (var lower = 0; lower < size; lower += 1) {
        for (var upper = 0; upper < lower; upper += 1) {
          gram[lower][upper] = gram[upper][lower];
        }
        gram[lower][lower] += 1e-12;
      }
      var weights = solveSmall(gram, change);
      for (var item = 0; item < free.length; item += 1) {
        var index = free[item];
        var offset = index * dimensionCount;
        var zStep = 0;
        for (var dimension = 0; dimension < size; dimension += 1) {
          zStep += basis[offset + dimensions[dimension]] * weights[dimension];
        }
        zStep *= slopes[item];
        var zNow = Math.atanh(Math.max(-0.999999, Math.min(0.999999, ratings[index] / softBound)));
        var proposed = softBound * Math.tanh(zNow + zStep);
        if (proposed >= limit || proposed <= -limit) {
          ratings[index] = proposed > 0 ? limit : -limit;
          blocked[index] = 1;
        } else {
          ratings[index] = proposed;
        }
      }
    }
  }

  function toScore(component) {
    return component * maximumSize / 100;
  }

  function toComponent(score) {
    return 100 * score / maximumSize;
  }

  function setArchetype(dimension, component) {
    var now = scores(ratings, controlCount);
    var goalScores = [];
    var dimensions = [];
    for (var index = 0; index < controlCount; index += 1) {
      dimensions.push(index);
      var target = now[index];
      if (index === dimension) {
        target = toScore(component);
      } else if (lockedArchetypes[index]) {
        target = toScore(heldArchetypes[index]);
      }
      goalScores.push(target);
    }
    adjust(dimensions, goalScores, -1);
    if (lockedArchetypes[dimension]) {
      heldArchetypes[dimension] = component;
    }
  }

  function setTrait(trait, value) {
    ratings[trait] = Math.max(-limit, Math.min(limit, value));
    var dimensions = [];
    var goalScores = [];
    for (var index = 0; index < controlCount; index += 1) {
      if (lockedArchetypes[index]) {
        dimensions.push(index);
        goalScores.push(toScore(heldArchetypes[index]));
      }
    }
    if (dimensions.length) {
      adjust(dimensions, goalScores, trait);
    }
  }

  // ---- overall size cap ----

  function relativeSize() {
    var total = 0;
    for (var trait = 0; trait < traitCount; trait += 1) {
      total += ratings[trait] * ratings[trait];
    }
    return 100 * Math.sqrt(total) / maximumSize;
  }

  // Apply a move toward a requested value. If it would make the character
  // larger than the cap (and larger than it already is), go only as far as
  // the cap allows, found by bisection. Returns the value actually used.
  function limitedMove(apply, from, to) {
    var saved = Float64Array.from(ratings);
    var sizeBefore = relativeSize();
    var allowed = function () {
      var size = relativeSize();
      return size <= sizeCap || size <= sizeBefore + 1e-9;
    };
    apply(to);
    if (allowed()) {
      return to;
    }
    var low = 0;
    var high = 1;
    for (var step = 0; step < 14; step += 1) {
      var middle = (low + high) / 2;
      ratings.set(saved);
      apply(from + (to - from) * middle);
      if (allowed()) {
        low = middle;
      } else {
        high = middle;
      }
    }
    var reached = from + (to - from) * low;
    ratings.set(saved);
    apply(reached);
    return reached;
  }

  // ---- archetype assignment (method 600, rotated frames) ----

  function poleName(dimension, positive) {
    return positive ? data.poles[dimension][1] : data.poles[dimension][0];
  }

  function cssName(name) {
    return name.toLowerCase().replace(/ /g, "-");
  }

  function slugFor(members) {
    var sorted = members.slice().sort(function (first, second) {
      return second.dimension - first.dimension;
    });
    return sorted.map(function (member) {
      return poleName(member.dimension, member.positive).replace(/ /g, "-");
    }).join("-");
  }

  function pageAddress(kind, slug) {
    var address = root + "archetypome/" + kind + "/" + slug + "/";
    if (offline) {
      address += "index.html";
    }
    return address;
  }

  // Method 600 (rotated frames): for every combination of one to six
  // archetype dimensions, with the character's own signs, rotate inside those
  // dimensions so the equal-weight diagonal is an axis (the other axes come
  // from the population, data.frames). The ratio is the energy along that
  // axis over the largest energy on any other axis of the frame; the best
  // ratio wins, and below 1 is a non-archetype. The sub-archetype is the same
  // search among the dimensions the archetype leaves unused.
  var combinations = [];
  (function () {
    for (var mask = 1; mask < 64; mask += 1) {
      var members = [];
      for (var dimension = 0; dimension < 6; dimension += 1) {
        if (mask & (1 << dimension)) {
          members.push(dimension);
        }
      }
      combinations.push(members);
    }
  })();

  function bestFrame(cosines, excluded, floor) {
    var best = null;
    var bySize = [null, null, null, null, null, null];
    combinations.forEach(function (members) {
      var size = members.length;
      var blocked = members.some(function (dimension) {
        return excluded[dimension];
      });
      if (blocked) {
        return;
      }
      var magnitude = 0;
      var pattern = 0;
      members.forEach(function (dimension, bit) {
        magnitude += Math.abs(cosines[dimension]);
        if (cosines[dimension] > 0) {
          pattern += 1 << bit;
        }
      });
      var energy = magnitude * magnitude / size;
      var competing = floor;
      for (var other = 0; other < 6; other += 1) {
        if (members.indexOf(other) < 0 && !excluded[other]) {
          competing = Math.max(competing, cosines[other] * cosines[other]);
        }
      }
      if (size > 1) {
        var axes = data.frames[members.join("") + ":" + pattern];
        for (var column = 0; column < size - 1; column += 1) {
          var along = 0;
          for (var row = 0; row < size; row += 1) {
            along += cosines[members[row]] * axes[row * (size - 1) + column];
          }
          competing = Math.max(competing, along * along);
        }
      }
      var ratio = energy / Math.max(competing, 1e-12);
      var entry = {
        members: members.map(function (dimension) {
          return { dimension: dimension, positive: cosines[dimension] > 0, energy: cosines[dimension] * cosines[dimension] };
        }).sort(function (first, second) {
          return first.energy - second.energy;
        }),
        energy: energy,
        ratio: ratio,
      };
      if (!bySize[size - 1] || ratio > bySize[size - 1].ratio) {
        bySize[size - 1] = entry;
      }
      if (!best || ratio > best.ratio) {
        best = entry;
      }
    });
    return { best: best && best.ratio >= 1 ? best : null, bySize: bySize };
  }

  function rotatedArchetype(allScores) {
    var length = 0;
    for (var index = 0; index < allScores.length; index += 1) {
      length += allScores[index] * allScores[index];
    }
    length = Math.sqrt(length);
    if (length < 1e-9) {
      return { set: false };
    }
    var cosines = [];
    for (var dimension = 0; dimension < allScores.length; dimension += 1) {
      cosines.push(allScores[dimension] / length);
    }
    var floor = 0;
    for (var outside = 6; outside < cosines.length; outside += 1) {
      floor = Math.max(floor, cosines[outside] * cosines[outside]);
    }
    var none = [false, false, false, false, false, false];
    var main = bestFrame(cosines, none, floor);
    var sub = null;
    if (main.best) {
      var used = none.slice();
      main.best.members.forEach(function (member) {
        used[member.dimension] = true;
      });
      sub = bestFrame(cosines, used, floor).best;
    }
    return { set: true, archetype: main.best, sub: sub, bySize: main.bySize, floor: floor };
  }

  function pills(members, extraClass) {
    var names = members.map(function (member) {
      return poleName(member.dimension, member.positive);
    });
    var parts = names.map(function (name, position) {
      var blend = position + 1 < names.length ? ' style="--next: var(--' + cssName(names[position + 1]) + ')"' : "";
      return '<span class="part a-' + cssName(name) + '"' + blend + ">" + name + "</span>";
    }).join("");
    return '<a class="parts' + (extraClass || "") + '" href="' + pageAddress("archetypes", slugFor(members)) + '">' + parts + "</a>";
  }

  // ---- drawing ----

  var archetypeSliders = [];
  var archetypeOutputs = [];
  var archetypePairs = [];
  for (var index = 0; index < controlCount; index += 1) {
    archetypeSliders.push(document.getElementById("archetype-" + index));
    archetypeOutputs.push(document.getElementById("archetype-value-" + index));
    archetypePairs.push(document.getElementById("archetype-pair-" + index));
  }
  var archetypeLine = document.getElementById("builder-archetype");
  var advancedLine = document.getElementById("builder-advanced");
  var factsLine = document.getElementById("builder-facts");
  var traitList = document.getElementById("builder-traits");
  var closestList = document.getElementById("builder-closest");

  function drawArchetypes(allScores) {
    for (var dimension = 0; dimension < controlCount; dimension += 1) {
      var component = toComponent(allScores[dimension]);
      if (document.activeElement !== archetypeSliders[dimension]) {
        archetypeSliders[dimension].value = component.toFixed(1);
      }
      var neutral = Math.abs(component) < 0.05;
      var position = Math.max(-100, Math.min(100, parseFloat(archetypeSliders[dimension].value)));
      archetypeOutputs[dimension].parentNode.style.setProperty("--p", ((position + 100) / 200).toFixed(4));
      var size = Math.abs(component);
      // Shown rounded to the nearest whole number; the values themselves stay exact.
      archetypeOutputs[dimension].textContent = size < 0.5 ? "" : Math.round(size).toString();
      archetypePairs[dimension].setAttribute("data-side", neutral ? "neutral" : component > 0 ? "right" : "left");
    }
  }

  function drawSummary(allScores) {
    var result = rotatedArchetype(allScores);
    var html = '<span class="kind">Archetype</span>';
    if (!result.set) {
      html += '<span class="parts"><span class="part none">Not set yet</span></span>';
    } else if (!result.archetype) {
      html += '<span class="parts"><span class="part none">Non-archetype</span></span>';
    } else {
      html += '<div class="tier">' + pills(result.archetype.members) + "</div>";
      if (result.sub) {
        html += '<div class="tier secondary"><span class="with">with the sub-archetype</span>' + pills(result.sub.members) + "</div>";
      }
      html += '<div class="ratio-line">Archetype ratio <b>' + result.archetype.ratio.toFixed(1) + "</b></div>";
    }
    archetypeLine.innerHTML = html;
    if (window.stackCapsules) {
      window.stackCapsules(archetypeLine);
    }
    var lines = [];
    if (result.set) {
      var bestRatio = result.archetype ? result.archetype.ratio : -1;
      result.bySize.forEach(function (entry, position) {
        if (!entry) {
          return;
        }
        var mark = entry.ratio === bestRatio ? " ◂" : "";
        lines.push("<span>Best " + (position + 1) + "-way: " + pills(entry.members, " inline") + " ratio <b>" + entry.ratio.toFixed(1) + "</b>, energy " + (100 * entry.energy).toFixed(1) + "%" + mark + "</span>");
      });
      lines.push("<span>Largest energy outside the six: " + (100 * result.floor).toFixed(1) + "%</span>");
    }
    advancedLine.innerHTML = '<div class="tierlist">' + lines.join("") + "</div>";
    var size = 0;
    for (var trait = 0; trait < traitCount; trait += 1) {
      size += ratings[trait] * ratings[trait];
    }
    size = Math.sqrt(size);
    var locked = 0;
    for (var counter = 0; counter < traitCount; counter += 1) {
      locked += lockedTraits[counter];
    }
    var relative = 100 * size / maximumSize;
    var sizeNote = "";
    if (relative >= sizeCap - 0.5) {
      sizeNote = ' <span class="beyond">(at the ' + sizeCap + "% limit)</span>";
    } else if (relative > 100) {
      sizeNote = ' <span class="beyond">(bigger than any of the ' + characterCount.toLocaleString() + " characters)</span>";
    }
    factsLine.innerHTML = "<span>Relative size <b>" + relative.toFixed(0) + "%</b>" + sizeNote + "</span><span>Locked: <b>" + lockedArchetypes.filter(Boolean).length + "</b> dimensions, <b>" + locked + "</b> traits</span>";
  }

  // A flipped trait is shown the other way round: its right pole on the left.
  // The rating itself never changes sign; only the display does.
  function orientation(trait) {
    return flippedTraits[trait] ? -1 : 1;
  }

  function shownPoles(trait) {
    var item = data.traits[trait];
    return flippedTraits[trait] ? [item.right, item.left] : [item.left, item.right];
  }

  function chooseShownTraits() {
    var order = [];
    for (var trait = 0; trait < traitCount; trait += 1) {
      order.push(trait);
    }
    order.sort(function (first, second) {
      return Math.abs(ratings[second]) - Math.abs(ratings[first]);
    });
    var chosen = keyTraits.slice();
    addedTraits.forEach(function (trait) {
      if (chosen.indexOf(trait) < 0) {
        chosen.push(trait);
      }
    });
    for (var counter = 0; counter < traitCount; counter += 1) {
      if (lockedTraits[counter] && chosen.indexOf(counter) < 0) {
        chosen.push(counter);
      }
    }
    for (var position = 0; position < order.length && chosen.length < visibleTraitCount + addedTraits.length + keyTraits.length; position += 1) {
      if (chosen.indexOf(order[position]) < 0 && Math.abs(ratings[order[position]]) > 0.0025) {
        chosen.push(order[position]);
      }
    }
    shownTraits = chosen;
    renderTraitList();
  }

  var flipIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h11M10 2l3 3-3 3M14 11H3M6 8l-3 3 3 3"></path></svg>';
  var lockIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"></rect><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"></path></svg>';

  // One trait control, compact:
  //   left adjective ... flip, lock, trait page ... right adjective
  //   slider, with the amount shown inside its thumb
  // Clicking either adjective makes the trait a key trait, kept at the top.
  function shownValue(trait) {
    return 200 * orientation(trait) * ratings[trait];
  }

  function traitSide(trait) {
    var value = shownValue(trait);
    if (Math.abs(value) < 0.5) {
      return "neutral";
    }
    return value > 0 ? "right" : "left";
  }

  function renderTraitList() {
    if (!shownTraits.length) {
      traitList.innerHTML = '<li class="empty">Set the archetypes, start from a character, or find a trait below, and its traits appear here.</li>';
      return;
    }
    traitList.innerHTML = shownTraits.map(function (trait) {
      var item = data.traits[trait];
      var poles = shownPoles(trait);
      var isKey = keyTraits.indexOf(trait) >= 0;
      var keyTitle = isKey ? "Key trait: click to unpin" : "Click to make this a key trait, kept at the top";
      var keyButton = function (word, side) {
        return '<button type="button" class="trait-pole ' + side + '" data-key-trait="' + trait + '" aria-pressed="' + (isKey ? "true" : "false") + '" title="' + keyTitle + '">' + word + "</button>";
      };
      return '<li class="trait-control' + (isKey ? " key" : "") + '" data-trait="' + trait + '" data-side="' + traitSide(trait) + '">' +
        '<div class="trait-poles">' + keyButton(poles[0], "left") +
        '<span class="trait-tools">' +
        '<button type="button" class="lock flip" data-flip-trait="' + trait + '" aria-pressed="' + (flippedTraits[trait] ? "true" : "false") + '" aria-label="Show ' + poles[1] + " on the left" + '" title="Flip">' + flipIcon + "</button>" +
        '<button type="button" class="lock" data-lock-trait="' + trait + '" aria-pressed="' + (lockedTraits[trait] ? "true" : "false") + '" aria-label="Lock ' + poles[0] + " to " + poles[1] + '" title="Lock">' + lockIcon + "</button>" +
        '<a class="lock trait-page" href="' + pageAddress("traits", flippedTraits[trait] && item.reverseSlug ? item.reverseSlug : item.slug) + '" title="Trait page" aria-label="Trait page for ' + poles[0] + " and " + poles[1] + '">↗</a>' +
        "</span>" + keyButton(poles[1], "right") + "</div>" +
        '<div class="slider-wrap">' +
        '<input type="range" class="slider trait-slider thumb-slider" min="-100" max="100" step="1" value="' + shownValue(trait).toFixed(0) + '" id="trait-' + trait + '" aria-label="' + poles[0] + " to " + poles[1] + '">' +
        '<output class="thumb-value" id="trait-value-' + trait + '" aria-hidden="true"></output></div></li>';
    }).join("");
    drawTraits();
  }

  function placeThumbValue(trait) {
    var slider = document.getElementById("trait-" + trait);
    var output = document.getElementById("trait-value-" + trait);
    if (!slider || !output) {
      return;
    }
    var value = parseFloat(slider.value);
    output.parentNode.style.setProperty("--p", ((value + 100) / 200).toFixed(4));
    output.textContent = Math.abs(value) < 0.5 ? "" : Math.abs(value).toFixed(0);
  }

  function drawTraits() {
    shownTraits.forEach(function (trait) {
      var slider = document.getElementById("trait-" + trait);
      if (slider && document.activeElement !== slider) {
        slider.value = shownValue(trait).toFixed(0);
      }
      placeThumbValue(trait);
      var control = slider ? slider.closest(".trait-control") : null;
      if (control) {
        control.setAttribute("data-side", traitSide(trait));
      }
    });
  }

  function drawClosest() {
    var distances = [];
    for (var character = 0; character < characterCount; character += 1) {
      var total = 0;
      var offset = character * traitCount;
      for (var trait = 0; trait < traitCount; trait += 1) {
        var difference = ratings[trait] - characterRatings[offset + trait] / 1000;
        total += difference * difference;
      }
      distances.push([Math.sqrt(total), character]);
    }
    distances.sort(function (first, second) {
      return first[0] - second[0];
    });
    var quantiles = data.pairQuantiles;
    var rows = distances.slice(0, closestCount).map(function (entry, position) {
      var distance = entry[0];
      var below = 0;
      while (below < quantiles.length && quantiles[below] < distance) {
        below += 1;
      }
      var percentile = 100 * (1 - below / (quantiles.length - 1));
      percentile = Math.max(0, Math.min(100, percentile));
      var person = data.characters[entry[1]];
      return '<li><a class="row" href="' + pageAddress("characters", person.slug) + '" style="--v:' + percentile.toFixed(1) + '"><span class="fill"></span><span class="label"><span class="rank">' + (position + 1) + '.</span> <b>' + person.name + '</b> <span class="from">' + person.story + '</span></span><span class="num">' + percentile.toFixed(1) + "%</span></a></li>";
    });
    closestList.innerHTML = rows.join("");
  }

  var closestTimer = null;
  function update(full) {
    var allScores = scores(ratings, dimensionCount);
    drawArchetypes(allScores);
    drawSummary(allScores);
    drawTraits();
    if (closestTimer) {
      clearTimeout(closestTimer);
    }
    closestTimer = setTimeout(drawClosest, full ? 0 : 120);
  }

  // ---- list lengths follow the archetype column on wide screens ----

  var mainColumn = document.querySelector(".column-main");
  var traitsPanel = document.querySelector(".builder-traits-panel");
  var closestPanel = closestList.closest(".panel");
  var threeColumns = window.matchMedia("(min-width: 1360px)");
  var twoColumns = window.matchMedia("(min-width: 900px)");
  var fitting = false;

  function averageHeight(list, selector, fallback) {
    var items = list.querySelectorAll(selector);
    if (!items.length) {
      return fallback;
    }
    var first = items[0].getBoundingClientRect();
    var last = items[items.length - 1].getBoundingClientRect();
    return (last.bottom - first.top) / items.length;
  }

  function fitLists() {
    if (fitting || !mainColumn) {
      return;
    }
    fitting = true;
    var traitsWanted = 14;
    var closestWanted = 8;
    if (twoColumns.matches) {
      var target = mainColumn.getBoundingClientRect().height;
      var traitHeight = averageHeight(traitList, ".trait-control", 92);
      var traitOverhead = traitsPanel.getBoundingClientRect().height - traitList.getBoundingClientRect().height;
      var rowHeight = averageHeight(closestList, "li", 40);
      var closestOverhead = closestPanel.getBoundingClientRect().height - closestList.getBoundingClientRect().height;
      if (threeColumns.matches) {
        closestWanted = Math.floor((target - closestOverhead) / rowHeight);
        traitsWanted = Math.floor((target - traitOverhead) / traitHeight);
      } else {
        var closestHeight = closestOverhead + 8 * rowHeight + 30;
        traitsWanted = Math.floor((target - closestHeight - traitOverhead) / traitHeight);
      }
      closestWanted = Math.max(8, Math.min(100, closestWanted));
      traitsWanted = Math.max(14, Math.min(60, traitsWanted));
    }
    var changed = false;
    if (traitsWanted !== visibleTraitCount) {
      visibleTraitCount = traitsWanted;
      chooseShownTraits();
      drawTraits();
      changed = true;
    }
    if (closestWanted !== closestCount) {
      closestCount = closestWanted;
      drawClosest();
      changed = true;
    }
    fitting = false;
    if (changed) {
      window.requestAnimationFrame(fitLists);
    }
  }

  var fitTimer = null;
  function scheduleFit() {
    if (fitTimer) {
      clearTimeout(fitTimer);
    }
    fitTimer = setTimeout(fitLists, 150);
  }
  window.addEventListener("resize", scheduleFit);
  if (window.ResizeObserver && mainColumn) {
    new ResizeObserver(scheduleFit).observe(mainColumn);
  }

  // ---- sharing ----

  function encodeState() {
    var bytes = new Int16Array(traitCount);
    for (var trait = 0; trait < traitCount; trait += 1) {
      bytes[trait] = Math.max(-500, Math.min(500, Math.round(ratings[trait] * 1000)));
    }
    var text = "";
    var raw = new Uint8Array(bytes.buffer);
    for (var index = 0; index < raw.length; index += 1) {
      text += String.fromCharCode(raw[index]);
    }
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeState(text) {
    var padded = text.replace(/-/g, "+").replace(/_/g, "/");
    while (padded.length % 4) {
      padded += "=";
    }
    var bytes = decodeInt16(padded);
    if (bytes.length !== traitCount) {
      return false;
    }
    for (var trait = 0; trait < traitCount; trait += 1) {
      ratings[trait] = bytes[trait] / 1000;
    }
    return true;
  }

  function writeAddress() {
    try {
      var address = new URL(window.location.href);
      address.searchParams.set("c", encodeState());
      var name = document.getElementById("builder-name").value.trim();
      if (name) {
        address.searchParams.set("name", name);
      } else {
        address.searchParams.delete("name");
      }
      var flips = [];
      for (var trait = 0; trait < traitCount; trait += 1) {
        if (flippedTraits[trait]) {
          flips.push(trait);
        }
      }
      if (keyTraits.length) {
        address.searchParams.set("key", keyTraits.join("."));
      } else {
        address.searchParams.delete("key");
      }
      if (flips.length) {
        address.searchParams.set("flip", flips.join("."));
      } else {
        address.searchParams.delete("flip");
      }
      address.searchParams.delete("from");
      window.history.replaceState(null, "", address.toString());
      return address.toString();
    } catch (error) {
      return window.location.href;
    }
  }

  function loadCharacter(index) {
    var offset = index * traitCount;
    for (var trait = 0; trait < traitCount; trait += 1) {
      ratings[trait] = characterRatings[offset + trait] / 1000;
      lockedTraits[trait] = 0;
    }
    for (var dimension = 0; dimension < controlCount; dimension += 1) {
      lockedArchetypes[dimension] = false;
      setLockButton(document.querySelector('[data-lock-archetype="' + dimension + '"]'), false);
      archetypePairs[dimension].classList.remove("locked");
    }
    addedTraits = [];
    chooseShownTraits();
    update(true);
  }

  function setLockButton(button, pressed) {
    if (button) {
      button.setAttribute("aria-pressed", pressed ? "true" : "false");
    }
  }

  // ---- events ----

  archetypeSliders.forEach(function (slider, dimension) {
    slider.addEventListener("input", function () {
      var from = toComponent(scores(ratings, controlCount)[dimension]);
      var requested = parseFloat(slider.value);
      var reached = limitedMove(function (value) {
        setArchetype(dimension, value);
      }, from, requested);
      if (Math.abs(reached - requested) > 0.05) {
        slider.value = reached.toFixed(1);
      }
      update(false);
    });
    slider.addEventListener("change", function () {
      chooseShownTraits();
      update(true);
      writeAddress();
    });
  });

  document.querySelectorAll("[data-lock-archetype]").forEach(function (button) {
    button.addEventListener("click", function () {
      var dimension = parseInt(button.getAttribute("data-lock-archetype"), 10);
      lockedArchetypes[dimension] = !lockedArchetypes[dimension];
      heldArchetypes[dimension] = toComponent(scores(ratings, controlCount)[dimension]);
      setLockButton(button, lockedArchetypes[dimension]);
      archetypePairs[dimension].classList.toggle("locked", lockedArchetypes[dimension]);
      update(true);
    });
  });

  traitList.addEventListener("input", function (event) {
    var slider = event.target;
    if (!slider.classList.contains("trait-slider")) {
      return;
    }
    var trait = parseInt(slider.id.replace("trait-", ""), 10);
    var sign = orientation(trait);
    var requested = sign * parseFloat(slider.value);
    var reached = limitedMove(function (value) {
      setTrait(trait, value / 200);
    }, 200 * ratings[trait], requested);
    if (Math.abs(reached - requested) > 0.5) {
      slider.value = (sign * reached).toFixed(0);
    }
    update(false);
  });

  traitList.addEventListener("change", function (event) {
    if (event.target.classList.contains("trait-slider")) {
      update(true);
      writeAddress();
    }
  });

  traitList.addEventListener("click", function (event) {
    var keyButton = event.target.closest("[data-key-trait]");
    if (keyButton) {
      var keyTrait = parseInt(keyButton.getAttribute("data-key-trait"), 10);
      var place = keyTraits.indexOf(keyTrait);
      if (place >= 0) {
        keyTraits.splice(place, 1);
      } else {
        keyTraits.push(keyTrait);
      }
      chooseShownTraits();
      drawTraits();
      fitLists();
      writeAddress();
      return;
    }
    var flip = event.target.closest("[data-flip-trait]");
    if (flip) {
      var flipped = parseInt(flip.getAttribute("data-flip-trait"), 10);
      flippedTraits[flipped] = flippedTraits[flipped] ? 0 : 1;
      renderTraitList();
      fitLists();
      writeAddress();
      return;
    }
    var button = event.target.closest("[data-lock-trait]");
    if (!button) {
      return;
    }
    var trait = parseInt(button.getAttribute("data-lock-trait"), 10);
    lockedTraits[trait] = lockedTraits[trait] ? 0 : 1;
    setLockButton(button, lockedTraits[trait] === 1);
    update(true);
  });

  var traitSearch = document.getElementById("builder-trait-search");
  traitSearch.addEventListener("change", function () {
    var text = traitSearch.value.trim().toLowerCase();
    var found = -1;
    for (var trait = 0; trait < traitCount; trait += 1) {
      var item = data.traits[trait];
      if ((item.left + " ⇔ " + item.right).toLowerCase() === text || item.left.toLowerCase() === text || item.right.toLowerCase() === text) {
        found = trait;
        break;
      }
    }
    if (found >= 0) {
      if (addedTraits.indexOf(found) < 0) {
        addedTraits.unshift(found);
      }
      traitSearch.value = "";
      chooseShownTraits();
      update(true);
    }
  });

  // ---- start from a character: search by name or story ----

  function folded(value) {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  var searchableCharacters = data.characters.map(function (person, index) {
    return {
      index: index,
      name: folded(person.name),
      story: folded(person.story),
    };
  });
  var characterSearch = document.getElementById("builder-start");
  var characterResults = document.getElementById("builder-start-results");
  var resultCount = 12;
  var activeResult = 0;
  var currentResults = [];

  function startFrom(character) {
    var person = data.characters[character];
    loadCharacter(character);
    document.getElementById("builder-name").value = person.name + " (variation)";
    characterSearch.value = "";
    hideResults();
    writeAddress();
  }

  function hideResults() {
    characterResults.hidden = true;
    characterResults.innerHTML = "";
    currentResults = [];
  }

  function showResults() {
    var text = folded(characterSearch.value.trim());
    if (!text) {
      hideResults();
      return;
    }
    var words = text.split(/\s+/);
    var scored = [];
    searchableCharacters.forEach(function (entry) {
      var haystack = entry.name + " " + entry.story;
      for (var position = 0; position < words.length; position += 1) {
        if (haystack.indexOf(words[position]) < 0) {
          return;
        }
      }
      var rank = 3;
      if (entry.name.indexOf(text) === 0) {
        rank = 0;
      } else if (entry.name.indexOf(text) >= 0) {
        rank = 1;
      } else if (entry.story.indexOf(text) >= 0) {
        rank = 2;
      }
      scored.push([rank, entry.name, entry.index]);
    });
    scored.sort(function (first, second) {
      return first[0] - second[0] || (first[1] < second[1] ? -1 : first[1] > second[1] ? 1 : 0);
    });
    currentResults = scored.slice(0, resultCount).map(function (item) {
      return item[2];
    });
    activeResult = 0;
    if (!currentResults.length) {
      characterResults.innerHTML = '<li class="none">No character matches</li>';
      characterResults.hidden = false;
      return;
    }
    var more = scored.length > resultCount ? '<li class="none">' + (scored.length - resultCount) + " more; keep typing</li>" : "";
    characterResults.innerHTML = currentResults.map(function (character, position) {
      var person = data.characters[character];
      return '<li role="option" data-character="' + character + '"' + (position === 0 ? ' class="active" aria-selected="true"' : "") + "><b>" + person.name + '</b> <span class="from">' + person.story + "</span></li>";
    }).join("") + more;
    characterResults.hidden = false;
  }

  function markActive() {
    characterResults.querySelectorAll("[data-character]").forEach(function (item, position) {
      item.classList.toggle("active", position === activeResult);
      item.setAttribute("aria-selected", position === activeResult ? "true" : "false");
    });
  }

  characterSearch.addEventListener("input", showResults);
  characterSearch.addEventListener("focus", showResults);
  characterSearch.addEventListener("keydown", function (event) {
    if (event.key === "ArrowDown" && currentResults.length) {
      activeResult = Math.min(activeResult + 1, currentResults.length - 1);
      markActive();
      event.preventDefault();
    } else if (event.key === "ArrowUp" && currentResults.length) {
      activeResult = Math.max(activeResult - 1, 0);
      markActive();
      event.preventDefault();
    } else if (event.key === "Enter" && currentResults.length) {
      startFrom(currentResults[activeResult]);
      event.preventDefault();
    } else if (event.key === "Escape") {
      hideResults();
    }
  });
  characterResults.addEventListener("mousedown", function (event) {
    var item = event.target.closest("[data-character]");
    if (item) {
      event.preventDefault();
      startFrom(parseInt(item.getAttribute("data-character"), 10));
    }
  });
  characterSearch.addEventListener("blur", function () {
    setTimeout(hideResults, 150);
  });

  document.getElementById("builder-clear").addEventListener("click", function () {
    for (var trait = 0; trait < traitCount; trait += 1) {
      ratings[trait] = 0;
      lockedTraits[trait] = 0;
    }
    for (var dimension = 0; dimension < controlCount; dimension += 1) {
      lockedArchetypes[dimension] = false;
      setLockButton(document.querySelector('[data-lock-archetype="' + dimension + '"]'), false);
      archetypePairs[dimension].classList.remove("locked");
    }
    addedTraits = [];
    keyTraits = [];
    flippedTraits.fill(0);
    document.getElementById("builder-name").value = "";
    chooseShownTraits();
    update(true);
    writeAddress();
  });

  document.getElementById("builder-strongest").addEventListener("click", function () {
    addedTraits = [];
    chooseShownTraits();
    update(true);
  });

  var copyButton = document.getElementById("builder-copy");
  copyButton.addEventListener("click", function () {
    var address = writeAddress();
    var done = function () {
      copyButton.textContent = "Link copied";
      setTimeout(function () {
        copyButton.textContent = "Copy link";
      }, 1600);
    };
    try {
      navigator.clipboard.writeText(address).then(done, function () {
        copyButton.textContent = "Copy from the address bar";
      });
    } catch (error) {
      copyButton.textContent = "Copy from the address bar";
    }
  });

  document.getElementById("builder-name").addEventListener("change", writeAddress);

  // ---- keeping a character: save in this browser, download, open ----

  var storageKey = "telegnomics.builder.saved";
  var statusLine = document.getElementById("builder-status");
  var savedList = document.getElementById("builder-saved");
  var savedCount = document.getElementById("builder-saved-count");
  var statusTimer = null;

  function showStatus(message) {
    statusLine.textContent = message;
    if (statusTimer) {
      clearTimeout(statusTimer);
    }
    statusTimer = setTimeout(function () {
      statusLine.textContent = "";
    }, 2400);
  }

  function characterName() {
    return document.getElementById("builder-name").value.trim() || "Unnamed character";
  }

  function fileStem() {
    var stem = characterName().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return (stem || "character") + "-telegnomics-character";
  }

  function flippedList() {
    var list = [];
    for (var trait = 0; trait < traitCount; trait += 1) {
      if (flippedTraits[trait]) {
        list.push(trait);
      }
    }
    return list;
  }

  function currentState() {
    return {
      name: characterName(),
      saved: new Date().toISOString(),
      c: encodeState(),
      key: keyTraits.slice(),
      flip: flippedList(),
    };
  }

  function applyState(state) {
    if (!state || !decodeState(state.c)) {
      return false;
    }
    flippedTraits.fill(0);
    (state.flip || []).forEach(function (trait) {
      if (trait >= 0 && trait < traitCount) {
        flippedTraits[trait] = 1;
      }
    });
    keyTraits = (state.key || []).filter(function (trait) {
      return trait >= 0 && trait < traitCount;
    });
    lockedTraits.fill(0);
    addedTraits = [];
    document.getElementById("builder-name").value = state.name === "Unnamed character" ? "" : state.name || "";
    chooseShownTraits();
    update(true);
    writeAddress();
    fitLists();
    return true;
  }

  function readSaved() {
    try {
      var stored = JSON.parse(window.localStorage.getItem(storageKey) || "[]");
      return Array.isArray(stored) ? stored : [];
    } catch (error) {
      return [];
    }
  }

  function writeSaved(list) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(list));
      return true;
    } catch (error) {
      return false;
    }
  }

  function drawSaved() {
    var list = readSaved();
    savedCount.textContent = list.length ? "(" + list.length + ")" : "";
    if (!list.length) {
      savedList.innerHTML = '<li class="none">Nothing saved yet.</li>';
      return;
    }
    savedList.innerHTML = list.map(function (entry, position) {
      var when = entry.saved ? new Date(entry.saved).toLocaleString() : "";
      return '<li><button type="button" class="saved-open" data-saved="' + position + '"><b>' + entry.name.replace(/</g, "&lt;") + '</b> <span class="from">' + when + "</span></button>" +
        '<button type="button" class="linkbutton saved-delete" data-delete="' + position + '" aria-label="Delete ' + entry.name.replace(/"/g, "") + '">Delete</button></li>';
    }).join("");
  }

  document.getElementById("builder-save").addEventListener("click", function () {
    var list = readSaved();
    var state = currentState();
    var existing = -1;
    list.forEach(function (entry, position) {
      if (entry.name === state.name) {
        existing = position;
      }
    });
    if (existing >= 0) {
      list.splice(existing, 1);
    }
    list.unshift(state);
    if (writeSaved(list)) {
      showStatus(existing >= 0 ? "Saved over " + state.name : "Saved " + state.name);
      document.getElementById("builder-saved-box").open = true;
    } else {
      showStatus("This browser would not save it; download a JSON file instead");
    }
    drawSaved();
  });

  savedList.addEventListener("click", function (event) {
    var open = event.target.closest("[data-saved]");
    var remove = event.target.closest("[data-delete]");
    var list = readSaved();
    if (open) {
      var entry = list[parseInt(open.getAttribute("data-saved"), 10)];
      if (applyState(entry)) {
        showStatus("Opened " + entry.name);
      }
    } else if (remove) {
      var position = parseInt(remove.getAttribute("data-delete"), 10);
      var name = list[position] ? list[position].name : "";
      list.splice(position, 1);
      writeSaved(list);
      drawSaved();
      showStatus("Deleted " + name);
    }
  });

  function download(content, fileName, type) {
    var blob = new Blob([content], { type: type });
    var link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    setTimeout(function () {
      URL.revokeObjectURL(link.href);
      link.remove();
    }, 0);
  }

  function dimensionLabel(dimension) {
    if (dimension < 6) {
      return [data.poles[dimension][0], data.poles[dimension][1]];
    }
    return ["essential dimension " + (dimension + 1) + " negative", "essential dimension " + (dimension + 1) + " positive"];
  }

  function archetypeText(allScores) {
    var result = rotatedArchetype(allScores);
    function named(entry) {
      return entry.members.map(function (member) {
        return poleName(member.dimension, member.positive);
      }).join("-");
    }
    return {
      archetype: result.archetype ? named(result.archetype) : "Non-archetype",
      subArchetype: result.sub ? named(result.sub) : "",
      archetypeRatio: result.archetype ? Number(result.archetype.ratio.toFixed(2)) : 0,
    };
  }

  function exportRecord() {
    var allScores = scores(ratings, dimensionCount);
    var labels = archetypeText(allScores);
    var components = [];
    for (var dimension = 0; dimension < controlCount; dimension += 1) {
      var poles = dimensionLabel(dimension);
      components.push({
        dimension: dimension + 1,
        negative: poles[0],
        positive: poles[1],
        component: Math.round(10 * toComponent(allScores[dimension])) / 10,
      });
    }
    var traits = [];
    for (var trait = 0; trait < traitCount; trait += 1) {
      traits.push({
        left: data.traits[trait].left,
        right: data.traits[trait].right,
        rating: Math.round(1000 * ratings[trait]) / 1000,
      });
    }
    return {
      format: "telegnomics-character",
      version: 1,
      name: characterName(),
      saved: new Date().toISOString(),
      base: data.base,
      build: data.build,
      archetype: labels.archetype,
      subArchetype: labels.subArchetype,
      relativeSize: Math.round(relativeSize()),
      components: components,
      traits: traits,
      keyTraits: keyTraits.slice(),
      flippedTraits: flippedList(),
      link: writeAddress(),
    };
  }

  function csvField(value) {
    var text = String(value);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  document.getElementById("builder-json").addEventListener("click", function () {
    download(JSON.stringify(exportRecord(), null, 2) + "\n", fileStem() + ".json", "application/json");
  });

  document.getElementById("builder-csv").addEventListener("click", function () {
    var record = exportRecord();
    var rows = [["section", "item", "left_pole", "right_pole", "value", "amount", "toward"]];
    rows.push(["character", "name", "", "", record.name, "", ""]);
    rows.push(["character", "archetype", "", "", record.archetype, "", ""]);
    rows.push(["character", "sub_archetype", "", "", record.subArchetype, "", ""]);
    rows.push(["character", "relative_size_percent", "", "", record.relativeSize, "", ""]);
    rows.push(["character", "base", "", "", record.base, "", ""]);
    rows.push(["character", "build", "", "", record.build, "", ""]);
    record.components.forEach(function (entry) {
      var toward = entry.component > 0 ? entry.positive : entry.component < 0 ? entry.negative : "";
      rows.push(["dimension", entry.dimension, entry.negative, entry.positive, entry.component, Math.abs(entry.component), toward]);
    });
    record.traits.forEach(function (entry, trait) {
      var toward = entry.rating > 0 ? entry.right : entry.rating < 0 ? entry.left : "";
      rows.push(["trait", trait + 1, entry.left, entry.right, entry.rating, Math.round(200 * Math.abs(entry.rating)), toward]);
    });
    var content = rows.map(function (row) {
      return row.map(csvField).join(",");
    }).join("\n") + "\n";
    download(content, fileStem() + ".csv", "text/csv");
  });

  document.getElementById("builder-open").addEventListener("change", function (event) {
    var file = event.target.files[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var record = JSON.parse(reader.result);
        if (record.format !== "telegnomics-character" || !Array.isArray(record.traits) || record.traits.length !== traitCount) {
          showStatus("That file is not a character from this builder");
          return;
        }
        for (var trait = 0; trait < traitCount; trait += 1) {
          if (record.traits[trait].left !== data.traits[trait].left || record.traits[trait].right !== data.traits[trait].right) {
            showStatus("That file uses a different list of traits");
            return;
          }
        }
        for (var index = 0; index < traitCount; index += 1) {
          ratings[index] = Math.max(-limit, Math.min(limit, Number(record.traits[index].rating) || 0));
        }
        applyState({
          name: record.name,
          c: encodeState(),
          key: record.keyTraits || [],
          flip: record.flippedTraits || [],
        });
        showStatus("Opened " + record.name);
      } catch (error) {
        showStatus("Could not read that file");
      }
    };
    reader.readAsText(file);
  });

  drawSaved();

  // ---- start ----

  var parameters = new URLSearchParams(window.location.search);
  var started = false;
  if (parameters.get("c")) {
    started = decodeState(parameters.get("c"));
  }
  if (!started && parameters.get("from")) {
    var slug = parameters.get("from");
    if (data.oldSlugs && data.oldSlugs[slug] !== undefined) {
      slug = data.characters[data.oldSlugs[slug]].slug;
    }
    for (var character = 0; character < characterCount; character += 1) {
      if (data.characters[character].slug === slug) {
        loadCharacter(character);
        document.getElementById("builder-name").value = data.characters[character].name + " (variation)";
        started = true;
        break;
      }
    }
  }
  if (parameters.get("key")) {
    parameters.get("key").split(".").forEach(function (piece) {
      var trait = parseInt(piece, 10);
      if (trait >= 0 && trait < traitCount && keyTraits.indexOf(trait) < 0) {
        keyTraits.push(trait);
      }
    });
  }
  if (parameters.get("flip")) {
    parameters.get("flip").split(".").forEach(function (piece) {
      var trait = parseInt(piece, 10);
      if (trait >= 0 && trait < traitCount) {
        flippedTraits[trait] = 1;
      }
    });
  }
  if (parameters.get("name")) {
    document.getElementById("builder-name").value = parameters.get("name");
  }
  chooseShownTraits();
  update(true);
  setTimeout(fitLists, 50);
})();
