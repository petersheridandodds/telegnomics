// The cube-to-chart animation on the Dungeons & Dragons page (#cube-stage).
//
// The cube of meaning and archetypes (power across, danger into the page,
// structure up) loses its outer slices; the middle slice, the structure-danger
// plane, turns face on, makes a quarter turn clockwise, and grows into a 3 x 3
// chart, which then stands beside the D&D alignment chart. The labels stay on
// their faces throughout and slide into the chart's edge cells at the end.
// Drawn as SVG from the paper's Figure 1 (figousiome_and_alignment111.js):
// the same geometry, colours, and words. The plate keeps the paper's cream
// ground in both themes.
(function () {
//// colours, as in the paper figure
const icelight = [223, 242, 244];
const icemedium = [132, 184, 204];
const icedark = [103, 153, 191];
const lightgrey = [230, 230, 230];
const grey = [191, 191, 191];
const chartEdge = [26, 26, 26];
const shade = { x: 0.93, y: 0.86, z: 1.0 };
const ink = "#262626";
const archetypeInk = "#8c8c8c";
const chartArchetypeInk = "#595959";

//// geometry, in px of the left cell (400 wide), as in the paper figure
const cubeHalfPx = 90;
const chartSide = 372;
const cellCentre = [200, 250];
const gapWidth = 100;

const labels = [
  { trait: "weak", archetype: "fools", axis: 0, sign: -1, distance: 48, nudge: [0, 0], stop: 0.77, outer: true },
  { trait: "powerful", archetype: "heroes", axis: 0, sign: 1, distance: 52, nudge: [14, 0], stop: null, outer: true },
  { trait: "safe", archetype: "angels", axis: 1, sign: -1, distance: 34, nudge: [0, 0], stop: 0.84 },
  { trait: "dangerous", archetype: "demons", axis: 1, sign: 1, distance: 46, nudge: [0, 0], stop: null },
  { trait: "structured", archetype: "traditionalists", axis: 2, sign: -1, distance: 30, nudge: [0, 0], stop: null },
  { trait: "unstructured", archetype: "adventurers", axis: 2, sign: 1, distance: 30, nudge: [0, 0], stop: 0.80 },
];

const chartB = {
  meanings: [
    [["structured", "safe"], ["safe"], ["unstructured", "safe"]],
    [["structured"], ["neutral"], ["unstructured"]],
    [["structured", "dangerous"], ["dangerous"], ["unstructured", "dangerous"]],
  ],
  archetypes: [
    ["saints", "angels", "playful angels"],
    ["traditionalists", null, "adventurers"],
    ["martinets", "demons", "chaos agents"],
  ],
};
const chartC = [
  [["lawful", "good"], ["good"], ["chaotic", "good"]],
  [["lawful"], ["neutral"], ["chaotic"]],
  [["lawful", "evil"], ["evil"], ["chaotic", "evil"]],
];

//// the timeline: [name, seconds, caption]
const phases = [
  ["hold", 1.4, "The cube of meaning and archetypes: power across, danger into the page, structure up."],
  ["clear", 1.0, "The outer slices turn see-through."],
  ["grey", 1.0, "The weak and powerful slices go grey: the middle slice is the structure–danger plane."],
  ["pop", 1.4, "The outer slices come away, leaving the middle slice."],
  ["face", 2.4, "The slice turns to face us."],
  ["turn", 2.4, "A quarter turn clockwise, and the slice grows into a chart."],
  ["chart", 1.2, "The rotated structure–danger plane, with its archetypes."],
  ["match", 1.4, "It corresponds to the D&D alignment chart."],
  ["end", 0.6, "It corresponds to the D&D alignment chart."],
];
const starts = [];
let total = 0;
for (const [, seconds] of phases) {
  starts.push(total);
  total += seconds;
}
const progress = (name, t) => {
  const index = phases.findIndex((p) => p[0] === name);
  return Math.min(1, Math.max(0, (t - starts[index]) / phases[index][1]));
};
const ease = (s) => (s < 0.5 ? 2 * s * s : 1 - ((-2 * s + 2) ** 2) / 2);
const mix = (a, b, s) => a + (b - a) * s;
const mixColour = (a, b, s) => a.map((value, k) => Math.round(mix(value, b[k], s)));
const rgb = (c, f = 1) => `rgb(${c.map((v) => Math.round(v * f)).join(",")})`;

//// the view
const deg = Math.PI / 180;
function viewBasis(azDegrees, elDegrees) {
  const az = azDegrees * deg;
  const el = elDegrees * deg;
  const u = [Math.cos(az), Math.sin(az), 0];
  const v = [-Math.sin(az) * Math.sin(el), Math.cos(az) * Math.sin(el), Math.cos(el)];
  const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return { u, v, w };
}
function project(p, view) {
  const { u, v } = view.basis;
  const pu = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
  const pv = p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
  const t = view.turn * deg;
  const ru = pu * Math.cos(t) - pv * Math.sin(t);
  const rv = pu * Math.sin(t) + pv * Math.cos(t);
  return [view.cx + view.scale * ru, view.cy - view.scale * rv];
}

const svg = document.getElementById("cube-stage");
if (!svg) {
  return;
}
const stepText = document.getElementById("cube-step");
const playButton = document.getElementById("cube-play");
const scrub = document.getElementById("cube-scrub");
const replayButton = document.getElementById("cube-replay");
//// the D&D page used to be the scrolling analysis: send its old ?step= links there
const analysisAddress = svg.getAttribute("data-analysis");
if (analysisAddress && /[?&]step=/.test(location.search)) {
  location.replace(analysisAddress + location.search);
  return;
}
const narrow = matchMedia("(max-width: 700px)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const f = (x) => x.toFixed(2);

//// the state of everything at time t
function stateAt(t) {
  const clear = ease(progress("clear", t));
  const greyed = ease(progress("grey", t));
  const pop = ease(progress("pop", t));
  const face = ease(progress("face", t));
  const turn = ease(progress("turn", t));
  const chart = ease(progress("chart", t));
  const match = ease(progress("match", t));
  return {
    outerOpacity: mix(mix(1, 0.4, clear), 0, pop),
    outerGrey: greyed,
    explode: 2.2 * pop,
    outerLabels: 1 - pop,
    az: mix(20, 90, face),
    el: mix(30, 0, face),
    clearance: face,
    turn: -90 * turn,
    //// grows late in the turn, so the turning square never overflows its cell
    grow: turn * turn,
    inside: turn * turn * turn,
    chart,
    match,
  };
}

//// the label block (two lines) centred on (x, y)
function labelBlock(x, y, trait, archetype, alpha) {
  if (alpha <= 0.01) {
    return "";
  }
  return `<g opacity="${f(alpha)}" text-anchor="middle"><text x="${f(x)}" y="${f(y - 2)}" font-size="17" font-weight="700" fill="${ink}">${esc(trait)}</text><text x="${f(x)}" y="${f(y + 14)}" font-size="13.5" font-weight="600" fill="${archetypeInk}">${esc(archetype)}</text></g>`;
}

//// one 3 x 3 chart's cell text: meaning lines, a short rule, the archetype
function cellText(x, y, meanings, archetype, alpha) {
  if (alpha <= 0.01) {
    return "";
  }
  const size = 15;
  const step = 1.2 * size;
  const lines = meanings.map((m) => ({ text: m, colour: ink }));
  const gap = archetype ? 1.0 * size : 0;
  const height = lines.length * step + (archetype ? gap + step : 0);
  let top = y - height / 2;
  let out = `<g opacity="${f(alpha)}" text-anchor="middle" font-size="${size}" font-weight="700">`;
  for (const line of lines) {
    out += `<text x="${f(x)}" y="${f(top + 0.5 * step + 0.35 * size)}" fill="${line.colour}">${esc(line.text)}</text>`;
    top += step;
  }
  if (archetype) {
    out += `<line x1="${f(x - 13)}" y1="${f(top + gap / 2)}" x2="${f(x + 13)}" y2="${f(top + gap / 2)}" stroke="${archetypeInk}" stroke-width="0.7"/>`;
    top += gap;
    out += `<text x="${f(x)}" y="${f(top + 0.5 * step + 0.35 * size)}" fill="${chartArchetypeInk}">${esc(archetype)}</text>`;
  }
  return out + "</g>";
}

//// side faces along the top and right of a flat square, split cell by cell
function dropFace(corners, depth, fillFor, stroke, width) {
  if (depth <= 0.05) {
    return "";
  }
  const angle = -45 * deg;
  const ox = depth * Math.cos(angle);
  const oy = depth * Math.sin(angle);
  let area = 0;
  corners.forEach(([x1, y1], i) => {
    const [x2, y2] = corners[(i + 1) % 4];
    area += x1 * y2 - x2 * y1;
  });
  const orientation = area > 0 ? 1 : -1;
  let out = "";
  corners.forEach(([x1, y1], i) => {
    const [x2, y2] = corners[(i + 1) % 4];
    const length = Math.hypot(x2 - x1, y2 - y1) || 1;
    const nx = (orientation * (y2 - y1)) / length;
    const ny = (orientation * -(x2 - x1)) / length;
    if (nx * Math.cos(angle) + ny * Math.sin(angle) <= 1e-6) {
      return;
    }
    for (let s = 0; s < 3; s++) {
      const [ax, ay] = [x1 + (s / 3) * (x2 - x1), y1 + (s / 3) * (y2 - y1)];
      const [bx, by] = [x1 + ((s + 1) / 3) * (x2 - x1), y1 + ((s + 1) / 3) * (y2 - y1)];
      out += `<polygon points="${f(ax)},${f(ay)} ${f(bx)},${f(by)} ${f(bx + ox)},${f(by + oy)} ${f(ax + ox)},${f(ay + oy)}" fill="${fillFor(i, s)}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`;
    }
  });
  return out;
}

//// a flat 3 x 3 chart (B's final state, and C)
function flatChart(cx, cy, cells, archetypes, alpha) {
  const x0 = cx - chartSide / 2;
  const y0 = cy - chartSide / 2;
  const cell = chartSide / 3;
  const corners = [[x0, y0], [x0 + chartSide, y0], [x0 + chartSide, y0 + chartSide], [x0, y0 + chartSide]];
  let out = `<g opacity="${f(alpha)}">`;
  out += dropFace(corners, 9, () => rgb(icelight), rgb(chartEdge), 0.9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out += `<rect x="${f(x0 + c * cell)}" y="${f(y0 + r * cell)}" width="${f(cell)}" height="${f(cell)}" fill="${rgb(icelight)}" stroke="${rgb(chartEdge)}" stroke-width="0.9"/>`;
    }
  }
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out += cellText(x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell, cells[r][c], archetypes ? archetypes[r][c] : null, 1);
    }
  }
  return out + "</g>";
}

function draw(t) {
  const S = stateAt(t);
  const stacked = narrow.matches;
  const width = stacked ? 400 : 400 + gapWidth + 400;
  const height = stacked ? 500 + 80 + 470 : 465;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const [cx, cy] = cellCentre;
  const halfPx = mix(cubeHalfPx, chartSide / 2, S.grow);
  const view = { basis: viewBasis(S.az, S.el), turn: S.turn, scale: halfPx, cx, cy };
  const w = view.basis.w;
  let out = "";

  //// titles
  const titleA = S.chart > 0.5 ? "Rotated structure–danger plane:" : "Meaning and archetypes:";
  const letterA = S.chart > 0.5 ? "B" : "A";
  out += `<g font-size="18" font-weight="700" fill="${ink}"><rect x="8" y="14" width="22" height="22" fill="#d9d9d9" stroke="#000" stroke-width="1"/><text x="19" y="31" text-anchor="middle" font-size="15">${letterA}</text><text x="40" y="31">${titleA}</text></g>`;

  //// the cube's 27 cells (the outer 18 popping off along x)
  const c = 2 / 3;
  const cells = [];
  for (const i of [-1, 0, 1]) {
    if (i !== 0 && S.outerOpacity <= 0.005) {
      continue;
    }
    for (const j of [-1, 0, 1]) {
      for (const k of [-1, 0, 1]) {
        cells.push({ i, j, k, center: [i * c * (1 + S.explode), j * c, k * c], half: c / 2 });
      }
    }
  }
  cells.sort((a, b) => (a.center[0] * w[0] + a.center[1] * w[1] + a.center[2] * w[2]) - (b.center[0] * w[0] + b.center[1] * w[1] + b.center[2] * w[2]));
  const outerFill = mixColour(icelight, lightgrey, S.outerGrey);
  const outerEdge = mixColour(icedark, grey, S.outerGrey);
  const slabEdge = mixColour(icedark, chartEdge, S.chart);
  const markedFill = mixColour(icemedium, icelight, S.chart);
  const xShade = mix(shade.x, 1, S.chart);
  const shadeByAxis = [xShade, shade.y, shade.z];

  //// the slice's drop face, once it is flat
  if (S.el < 0.01) {
    const slabCorners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    const corners = slabCorners.map(([b, cc]) => project([0, b, cc], view));
    const fillFor = (edge, s) => {
      const [b1, c1] = slabCorners[edge];
      const [b2, c2] = slabCorners[(edge + 1) % 4];
      const tt = (s + 0.5) / 3;
      const b = b1 + tt * (b2 - b1);
      const cc = c1 + tt * (c2 - c1);
      return rgb(b < -1 / 3 && cc > 1 / 3 ? markedFill : icelight, xShade);
    };
    out += dropFace(corners, 9 * (halfPx / (chartSide / 2)) * Math.min(1, S.grow * 1.5), fillFor, rgb(slabEdge), mix(0.8, 0.9, S.chart));
  }

  for (const cell of cells) {
    const outer = cell.i !== 0;
    const marked = cell.i === 0 && cell.j === -1 && cell.k === 1;
    const fill = marked ? markedFill : (outer ? outerFill : icelight);
    const edge = outer ? outerEdge : slabEdge;
    const opacity = outer ? S.outerOpacity : 1;
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        if (sign * w[axis] <= 1e-6) {
          continue;
        }
        const [a, b] = [0, 1, 2].filter((k) => k !== axis);
        const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sa, sb]) => {
          const p = cell.center.slice();
          p[axis] += sign * cell.half;
          p[a] += sa * cell.half;
          p[b] += sb * cell.half;
          return project(p, view);
        });
        const op = opacity < 1 ? ` fill-opacity="${f(opacity)}" stroke-opacity="${f(Math.min(1, opacity + 0.25))}"` : "";
        out += `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${rgb(fill, shadeByAxis[axis])}" stroke="${rgb(edge)}" stroke-width="${f(mix(0.8, 0.9, S.chart))}" stroke-linejoin="round"${op}/>`;
      }
    }
  }

  //// labels with leader lines, attached to their faces
  const centre = project([0, 0, 0], view);
  const leaders = [];
  const texts = [];
  for (const L of labels) {
    //// the slice's labels hand over to B's own cell text early in the chart step
    const alpha = (L.outer ? S.outerLabels : 1) * (1 - Math.min(1, 3 * S.chart));
    if (alpha <= 0.01) {
      continue;
    }
    const facePoint = [0, 0, 0];
    facePoint[L.axis] = L.sign;
    const [fx, fy] = project(facePoint, view);
    const length = Math.hypot(fx - centre[0], fy - centre[1]) || 1;
    const dx = (fx - centre[0]) / length;
    const dy = (fy - centre[1]) / length;
    //// the outline's reach along this direction
    let reach = 0;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const slabOnly = S.outerOpacity < 0.2;
          const p = [slabOnly ? sx / 3 : sx, sy, sz];
          const [qx, qy] = project(p, view);
          reach = Math.max(reach, (qx - centre[0]) * dx + (qy - centre[1]) * dy);
        }
      }
    }
    const halfWidth = 0.27 * 17 * Math.max(L.trait.length, 0.8 * L.archetype.length);
    const clearance = S.clearance * (Math.abs(dx) * halfWidth + Math.abs(dy) * 15);
    const outsideX = centre[0] + dx * (reach + L.distance + clearance) + L.nudge[0] * (1 - S.clearance);
    const outsideY = centre[1] + dy * (reach + L.distance + clearance) + L.nudge[1] * (1 - S.clearance);
    const edgeCell = [0, 0, 0];
    edgeCell[L.axis] = L.sign * (2 / 3);
    const [insideX, insideY] = project(edgeCell, view);
    const lx = Math.min(Math.max(mix(outsideX, insideX, S.inside), halfWidth + 4), 400 - halfWidth - 4);
    const ly = mix(outsideY, insideY, S.inside);
    const visible = L.sign * w[L.axis] > 0.05;
    const stop = L.stop !== null ? L.stop : (visible ? 0.55 : 0.82);
    const leaderAlpha = alpha * (1 - Math.min(1, Math.max(0, (S.inside - 0.25) / 0.35)));
    if (leaderAlpha > 0.01) {
      const sx = fx + (lx - fx) * stop;
      const sy = fy + (ly - 8 - fy) * stop;
      const dash = visible ? "" : ` stroke-dasharray="3,2.5"`;
      leaders.push(`<g opacity="${f(leaderAlpha)}"><line x1="${f(fx)}" y1="${f(fy)}" x2="${f(sx)}" y2="${f(sy)}" stroke="#8c8c8c" stroke-width="1"${dash}/><circle cx="${f(fx)}" cy="${f(fy)}" r="2.6" fill="${visible ? ink : "#FFFFF5"}" stroke="${ink}" stroke-width="0.9"/></g>`);
    }
    texts.push(labelBlock(lx, ly, L.trait, L.archetype, alpha));
  }
  out += leaders.join("") + texts.join("");

  //// B's own cell text, fading in over the finished chart
  if (S.chart > 0.01) {
    const x0 = cx - chartSide / 2;
    const y0 = cy - chartSide / 2;
    const cell = chartSide / 3;
    for (let r = 0; r < 3; r++) {
      for (let col = 0; col < 3; col++) {
        out += cellText(x0 + (col + 0.5) * cell, y0 + (r + 0.5) * cell, chartB.meanings[r][col], chartB.archetypes[r][col], Math.max(0, (S.chart - 0.3) / 0.7));
      }
    }
  }

  //// the tilde and C
  if (S.match > 0.01) {
    const slide = 24 * (1 - S.match);
    const [tx, ty] = stacked ? [200, 511] : [400 + gapWidth / 2, cy];
    //// on a phone, with C below B, the tilde turns upright to join them
    const tildeTurn = stacked ? ` transform="rotate(90 ${f(tx)} ${f(ty)})"` : "";
    out += `<text x="${f(tx)}" y="${f(ty + 16)}" text-anchor="middle" font-size="52" fill="${ink}" opacity="${f(S.match)}"${tildeTurn}>∼</text>`;
    const [ccx, ccy] = stacked ? [200 + 0, 500 + 80 + 220 + slide] : [400 + gapWidth + 200 + slide, cy];
    const titleY = stacked ? ccy - chartSide / 2 - 28 : 31;
    const titleX = stacked ? 8 : 400 + gapWidth + 8;
    out += `<g opacity="${f(S.match)}" font-size="18" font-weight="700" fill="${ink}"><rect x="${titleX}" y="${titleY - 17}" width="22" height="22" fill="#d9d9d9" stroke="#000" stroke-width="1"/><text x="${titleX + 11}" y="${titleY}" text-anchor="middle" font-size="15">C</text><text x="${titleX + 32}" y="${titleY}">D&amp;D alignment chart:</text></g>`;
    out += flatChart(ccx, ccy, chartC, null, S.match);
  }

  svg.innerHTML = `<g>${out}</g>`;
  const index = Math.max(0, starts.findLastIndex((s) => s <= t));
  stepText.textContent = phases[Math.min(index, phases.length - 1)][2];
  scrub.value = String(Math.round((1000 * t) / total));
}

//// playback
let time = 0;
let playing = !reduced.matches;
let last = null;
function setPlaying(value) {
  playing = value;
  playButton.textContent = playing ? "Pause" : "Play";
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  last = null;
  if (playing) {
    requestAnimationFrame(tick);
  }
}
function tick(now) {
  if (!playing) {
    return;
  }
  if (last !== null) {
    time = Math.min(total, time + (now - last) / 1000);
  }
  last = now;
  draw(time);
  if (time >= total) {
    setPlaying(false);
    return;
  }
  requestAnimationFrame(tick);
}
playButton.addEventListener("click", () => {
  if (!playing && time >= total) {
    time = 0;
  }
  setPlaying(!playing);
});
replayButton.addEventListener("click", () => {
  time = 0;
  setPlaying(true);
});
scrub.addEventListener("input", () => {
  setPlaying(false);
  time = (Number(scrub.value) / 1000) * total;
  draw(time);
});
narrow.addEventListener("change", () => draw(time));
if (reduced.matches) {
  time = total;
}
draw(time);
document.fonts?.ready.then(() => draw(time));
//// play once the figure comes into view
if (playing) {
  playing = false;
  const watcher = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      watcher.disconnect();
      setPlaying(true);
    }
  }, { threshold: 0.4 });
  watcher.observe(svg);
} else {
  setPlaying(false);
}
})();
