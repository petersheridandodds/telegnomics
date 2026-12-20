// The opening animation on the Dungeons & Dragons page (#cube-stage).
//
// 1. The Ousiome's cube (power across, danger into the page, structure up)
//    appears, then the Archetypome's beside it (below it on a phone).
// 2. The two merge: the Ousiome and the Archetypome are congruent.
// 3. The power-danger plane: the top and bottom layers fade, and the four
//    corner archetypes are named; then the power-structure plane, the same way.
// 4. The whole cube again. Its outer slices along power fade, go grey, and come
//    away; the middle slice, the structure-danger plane, turns face on, makes a
//    quarter turn clockwise, and grows into a 3 x 3 chart, which then stands
//    beside the D&D alignment chart.
// The face labels stay on their faces throughout and slide into the chart's
// edge cells at the end. Drawn as SVG from the paper's Figure 1
// (figousiome_and_alignment111.js): the same geometry, colours, and words. The
// plate keeps the paper's cream ground in both themes.
(function () {
//// colours, as in the paper figure; the Ousiome and the Archetypome share them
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

//// geometry, in px of a 400-wide cell, as in the paper figure
const cubeHalfPx = 90;
const chartSide = 372;
const gapWidth = 100;
const titleSize = 18;
//// faded layers keep a trace
const fadedLayer = 0.07;

const labels = [
  { trait: "weak", archetype: "fools", axis: 0, sign: -1, distance: 48, nudge: [0, 0], stop: 0.77 },
  { trait: "powerful", archetype: "heroes", axis: 0, sign: 1, distance: 52, nudge: [14, 0], stop: null },
  { trait: "safe", archetype: "angels", axis: 1, sign: -1, distance: 34, nudge: [0, 0], stop: 0.84 },
  { trait: "dangerous", archetype: "demons", axis: 1, sign: 1, distance: 46, nudge: [0, 0], stop: null },
  { trait: "structured", archetype: "traditionalists", axis: 2, sign: -1, distance: 30, nudge: [0, 0], stop: null },
  { trait: "unstructured", archetype: "adventurers", axis: 2, sign: 1, distance: 30, nudge: [0, 0], stop: 0.80 },
];

//// the archetypes at the corners of the two planes shown before the slice
//// (names from config/archetype_names.json); corner = [power, danger, structure] signs
const planeCorners = {
  powerDanger: [
    { corner: [1, -1, 0], name: "paragons" },
    { corner: [1, 1, 0], name: "dominators" },
    { corner: [-1, -1, 0], name: "innocents" },
    { corner: [-1, 1, 0], name: "wretches" },
  ],
  powerStructure: [
    { corner: [1, 0, -1], name: "commanders" },
    { corner: [1, 0, 1], name: "rogue heroes" },
    { corner: [-1, 0, -1], name: "conformist fools" },
    { corner: [-1, 0, 1], name: "goofballs" },
  ],
};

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

//// the timeline: [name, seconds, title over the left cell, caption]
const phases = [
  ["ousiome", 1.8, "The Ousiome: The space of essential meaning.", "Words sit in three dimensions: power, danger, and structure."],
  ["archetypome", 1.8, "The Ousiome: The space of essential meaning.", "Characters sit in three archetype dimensions: fools to heroes, angels to demons, and traditionalists to adventurers."],
  ["merge", 1.8, "The Ousiome and the Archetypome are congruent:", "The two spaces line up dimension by dimension."],
  ["congruent", 1.2, "The Ousiome and the Archetypome are congruent:", "The two spaces line up dimension by dimension."],
  ["powerDanger", 1.4, "The power–danger plane:", "The middle layer holds the first two dimensions, with an archetype at each corner."],
  ["powerDangerHold", 1.8, "The power–danger plane:", "The middle layer holds the first two dimensions, with an archetype at each corner."],
  ["powerStructure", 1.6, "The power–structure plane:", "The middle slice from front to back holds power and structure, with an archetype at each corner."],
  ["powerStructureHold", 1.8, "The power–structure plane:", "The middle slice from front to back holds power and structure, with an archetype at each corner."],
  ["whole", 1.2, "Meaning and archetypes:", "The whole cube again."],
  ["clear", 1.0, "The structure–danger plane:", "The weak and powerful slices turn see-through."],
  ["grey", 1.0, "The structure–danger plane:", "The weak and powerful slices go grey, leaving the middle slice: The structure–danger plane."],
  ["pop", 1.4, "The structure–danger plane:", "The weak and powerful slices come away, leaving the middle slice."],
  ["face", 2.4, "The structure–danger plane:", "The structure–danger slice turns face on."],
  ["turn", 2.4, "Rotated structure–danger plane:", "The structure–danger slice makes a quarter turn clockwise and grows into a chart."],
  ["chart", 1.2, "Rotated structure–danger plane:", "The rotated structure–danger plane, with an archetype in each cell."],
  ["match", 1.4, "Rotated structure–danger plane:", "The rotated structure–danger plane corresponds to the D&D alignment chart."],
  ["end", 0.6, "Rotated structure–danger plane:", "The rotated structure–danger plane corresponds to the D&D alignment chart."],
];
//// every step's length is scaled by the pace (1.35: a third again slower)
const pace = 1.35;
for (const phase of phases) {
  phase[1] *= pace;
}
const starts = [];
let total = 0;
for (const [, seconds] of phases) {
  starts.push(total);
  total += seconds;
}
const phaseIndex = (name) => phases.findIndex((p) => p[0] === name);
const progress = (name, t) => {
  const index = phaseIndex(name);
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
  const ousiome = ease(progress("ousiome", t));
  const archetypome = ease(progress("archetypome", t));
  const merge = ease(progress("merge", t));
  const powerDanger = ease(progress("powerDanger", t));
  const powerStructure = ease(progress("powerStructure", t));
  const whole = ease(progress("whole", t));
  const clear = ease(progress("clear", t));
  const greyed = ease(progress("grey", t));
  const pop = ease(progress("pop", t));
  const face = ease(progress("face", t));
  const turn = ease(progress("turn", t));
  const chart = ease(progress("chart", t));
  const match = ease(progress("match", t));
  //// the structure layers (top and bottom) fade for the power-danger plane and
  //// return for the power-structure plane; the danger layers (front and back)
  //// fade for the power-structure plane and return for the whole cube
  const structureLayers = mix(mix(1, fadedLayer, powerDanger), 1, powerStructure);
  const dangerLayers = mix(mix(1, fadedLayer, powerStructure), 1, whole);
  return {
    ousiome,
    archetypome,
    merge,
    structureLayers,
    dangerLayers,
    //// corner archetypes: in with their plane, out with the next step
    powerDangerCorners: powerDanger * (1 - powerStructure),
    powerStructureCorners: powerStructure * (1 - whole),
    marked: whole,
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

//// a title, wrapped to the space it has
function title(x, y, text, width, alpha) {
  if (alpha <= 0.01) {
    return "";
  }
  const perLine = Math.max(12, Math.floor(width / (0.5 * titleSize)));
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && (line + " " + word).length > perLine) {
      lines.push(line);
      line = word;
    } else {
      line = line ? line + " " + word : word;
    }
  }
  lines.push(line);
  return `<g opacity="${f(alpha)}" font-size="${titleSize}" font-weight="700" fill="${ink}">` +
    lines.map((l, k) => `<text x="${f(x)}" y="${f(y + k * 1.25 * titleSize)}">${esc(l)}</text>`).join("") + "</g>";
}

//// a face label: trait above, archetype below, centred on (x, y); either may be absent
function labelBlock(x, y, trait, archetype, traitAlpha, archetypeAlpha) {
  let out = `<g text-anchor="middle">`;
  if (trait && traitAlpha > 0.01) {
    out += `<text x="${f(x)}" y="${f(y - 2)}" font-size="17" font-weight="700" fill="${ink}" opacity="${f(traitAlpha)}">${esc(trait)}</text>`;
  }
  if (archetype && archetypeAlpha > 0.01) {
    out += `<text x="${f(x)}" y="${f(y + 14)}" font-size="13.5" font-weight="600" fill="${archetypeInk}" opacity="${f(archetypeAlpha)}">${esc(archetype)}</text>`;
  }
  return out + "</g>";
}

//// one 3 x 3 chart's cell text: meaning lines, a short rule, the archetype
function cellText(x, y, meanings, archetype, alpha) {
  if (alpha <= 0.01) {
    return "";
  }
  const size = 15;
  const step = 1.2 * size;
  const gap = archetype ? 1.0 * size : 0;
  const height = meanings.length * step + (archetype ? gap + step : 0);
  let top = y - height / 2;
  let out = `<g opacity="${f(alpha)}" text-anchor="middle" font-size="${size}" font-weight="700">`;
  for (const meaning of meanings) {
    out += `<text x="${f(x)}" y="${f(top + 0.5 * step + 0.35 * size)}" fill="${ink}">${esc(meaning)}</text>`;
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

//// a flat 3 x 3 chart (C)
function flatChart(cx, cy, cells, alpha) {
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
      out += cellText(x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell, cells[r][c], null, 1);
    }
  }
  return out + "</g>";
}

//// the 27 cells of a cube, painted back to front; S sets the fading and colours
function cubeCells(view, S, alpha) {
  const w = view.basis.w;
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
  const markedFill = mixColour(icelight, mixColour(icemedium, icelight, S.chart), S.marked);
  const xShade = mix(shade.x, 1, S.chart);
  const shadeByAxis = [xShade, shade.y, shade.z];
  let out = "";
  for (const cell of cells) {
    const outer = cell.i !== 0;
    const marked = cell.i === 0 && cell.j === -1 && cell.k === 1;
    const fill = marked ? markedFill : (outer ? outerFill : icelight);
    const edge = outer ? outerEdge : slabEdge;
    let opacity = (outer ? S.outerOpacity : 1) * alpha;
    if (cell.k !== 0) {
      opacity *= S.structureLayers;
    }
    if (cell.j !== 0) {
      opacity *= S.dangerLayers;
    }
    if (opacity <= 0.003) {
      continue;
    }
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
        const op = opacity < 1 ? ` fill-opacity="${f(opacity)}" stroke-opacity="${f(Math.min(1, opacity + 0.25 * alpha))}"` : "";
        out += `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${rgb(fill, shadeByAxis[axis])}" stroke="${rgb(edge)}" stroke-width="${f(mix(0.8, 0.9, S.chart))}" stroke-linejoin="round"${op}/>`;
      }
    }
  }
  return out;
}

//// the six face labels with leader lines, attached to their faces; options set
//// which lines show and how strongly; clampX is the cell's left edge
function faceLabels(view, S, options) {
  const w = view.basis.w;
  const centre = project([0, 0, 0], view);
  const leaders = [];
  const texts = [];
  for (const L of labels) {
    let alpha = options.alpha * (L.axis === 0 ? S.outerLabels : 1) * (1 - Math.min(1, 3 * S.chart));
    //// a face's labels dim with its faded layers
    if (L.axis === 2) {
      alpha *= 0.25 + 0.75 * (S.structureLayers - fadedLayer) / (1 - fadedLayer);
    }
    if (L.axis === 1) {
      alpha *= 0.25 + 0.75 * (S.dangerLayers - fadedLayer) / (1 - fadedLayer);
    }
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
          const [qx, qy] = project([slabOnly ? sx / 3 : sx, sy, sz], view);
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
    const lx = Math.min(Math.max(mix(outsideX, insideX, S.inside), options.clampX + halfWidth + 4), options.clampX + 400 - halfWidth - 4);
    const ly = mix(outsideY, insideY, S.inside);
    const visible = L.sign * w[L.axis] > 0.05;
    const stop = L.stop !== null ? L.stop : (visible ? 0.55 : 0.82);
    const leaderAlpha = alpha * options.leaders * (1 - Math.min(1, Math.max(0, (S.inside - 0.25) / 0.35)));
    if (leaderAlpha > 0.01) {
      const sx = fx + (lx - fx) * stop;
      const sy = fy + (ly - 8 - fy) * stop;
      const dash = visible ? "" : ` stroke-dasharray="3,2.5"`;
      leaders.push(`<g opacity="${f(leaderAlpha)}"><line x1="${f(fx)}" y1="${f(fy)}" x2="${f(sx)}" y2="${f(sy)}" stroke="#8c8c8c" stroke-width="1"${dash}/><circle cx="${f(fx)}" cy="${f(fy)}" r="2.6" fill="${visible ? ink : "#FFFFF5"}" stroke="${ink}" stroke-width="0.9"/></g>`);
    }
    texts.push(labelBlock(lx, ly, options.trait ? L.trait : null, options.archetype ? L.archetype : null, alpha * options.traitAlpha, alpha * options.archetypeAlpha));
  }
  return leaders.join("") + texts.join("");
}

//// the archetypes at a plane's corners, set just beyond the plane's outline
//// along the line from the cube's centre through each corner
function cornerLabels(view, list, alpha) {
  if (alpha <= 0.01) {
    return "";
  }
  const centre = project([0, 0, 0], view);
  //// the plane is the middle layer: thin along the axis its corners leave at 0
  const thinAxis = list[0].corner.findIndex((value) => value === 0);
  let out = `<g opacity="${f(alpha)}" text-anchor="middle" font-size="15" font-weight="700" fill="${chartArchetypeInk}">`;
  for (const { corner, name } of list) {
    const [px, py] = project(corner, view);
    const length = Math.hypot(px - centre[0], py - centre[1]) || 1;
    const dx = (px - centre[0]) / length;
    const dy = (py - centre[1]) / length;
    let reach = 0;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const p = [sx, sy, sz];
          p[thinAxis] /= 3;
          const [qx, qy] = project(p, view);
          reach = Math.max(reach, (qx - centre[0]) * dx + (qy - centre[1]) * dy);
        }
      }
    }
    const halfWidth = 0.26 * 15 * name.length;
    const x = centre[0] + dx * (reach + 10 + Math.abs(dx) * halfWidth);
    const y = centre[1] + dy * (reach + 10 + Math.abs(dy) * 8) + 5;
    out += `<text x="${f(x)}" y="${f(y)}">${esc(name)}</text>`;
  }
  return out + "</g>";
}

function draw(t) {
  const S = stateAt(t);
  const stacked = narrow.matches;
  const width = stacked ? 400 : 400 + gapWidth + 400;
  const height = stacked ? 500 + 80 + 470 : 465;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const leftCentre = [200, 250];
  const rightCentre = stacked ? [200, 800] : [400 + gapWidth + 200, 250];
  const halfPx = mix(cubeHalfPx, chartSide / 2, S.grow);
  const view = { basis: viewBasis(S.az, S.el), turn: S.turn, scale: halfPx, cx: leftCentre[0], cy: leftCentre[1] };
  const merged = S.merge >= 0.999;
  let out = "";

  //// titles: the left one changes with the step and fades in afresh; the
  //// Archetypome's sits over the right cell until the merge
  const index = Math.max(0, starts.findLastIndex((s) => s <= t));
  const current = phases[Math.min(index, phases.length - 1)][2];
  let changed = index;
  while (changed > 0 && phases[changed - 1][2] === current) {
    changed -= 1;
  }
  const titleAlpha = Math.min(1, (t - starts[changed]) / 0.35) * (index === 0 ? S.ousiome : 1);
  out += title(8, 31, current, stacked ? 384 : (merged ? 880 : 384), titleAlpha);
  const rightTitleAlpha = S.archetypome * (1 - Math.min(1, 2.5 * S.merge));
  const [rtx, rty] = stacked ? [8, rightCentre[1] - 220] : [400 + gapWidth + 8, 31];
  out += title(rtx, rty, "The Archetypome: The space of archetypes.", 384, rightTitleAlpha);

  //// the slice's drop face: as its true sides turn away near face on, the
  //// drop face takes over, so the slice keeps its depth through the turn
  const dropAmount = Math.min(1, Math.max(0, 1 - S.el / 6));
  if (dropAmount > 0) {
    const slabCorners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    const corners = slabCorners.map(([b, cc]) => project([0, b, cc], view));
    const xShade = mix(shade.x, 1, S.chart);
    const markedFill = mixColour(icemedium, icelight, S.chart);
    const fillFor = (edge, s) => {
      const [b1, c1] = slabCorners[edge];
      const [b2, c2] = slabCorners[(edge + 1) % 4];
      const tt = (s + 0.5) / 3;
      const b = b1 + tt * (b2 - b1);
      const cc = c1 + tt * (c2 - c1);
      return rgb(b < -1 / 3 && cc > 1 / 3 ? markedFill : icelight, xShade);
    };
    out += dropFace(corners, 9 * (halfPx / (chartSide / 2)) * dropAmount, fillFor, rgb(mixColour(icedark, chartEdge, S.chart)), mix(0.8, 0.9, S.chart));
  }

  //// the Ousiome's cube (left) and, until the merge is done, the Archetypome's,
  //// sliding over to it
  out += cubeCells(view, S, S.ousiome);
  if (!merged && S.archetypome > 0.01) {
    const archetypomeView = {
      basis: view.basis,
      turn: view.turn,
      scale: view.scale,
      cx: mix(rightCentre[0], leftCentre[0], S.merge),
      cy: mix(rightCentre[1], leftCentre[1], S.merge),
    };
    out += cubeCells(archetypomeView, S, S.archetypome * (1 - 0.6 * S.merge));
    out += faceLabels(archetypomeView, S, { alpha: S.archetypome, trait: false, archetype: true, traitAlpha: 0, archetypeAlpha: 1, leaders: 1 - S.merge, clampX: archetypomeView.cx - 200 });
    out += faceLabels(view, S, { alpha: S.ousiome, trait: true, archetype: false, traitAlpha: 1, archetypeAlpha: 0, leaders: 1, clampX: 0 });
  } else {
    out += faceLabels(view, S, { alpha: S.ousiome, trait: true, archetype: true, traitAlpha: 1, archetypeAlpha: merged ? 1 : 0, leaders: 1, clampX: 0 });
  }
  out += cornerLabels(view, planeCorners.powerDanger, S.powerDangerCorners);
  out += cornerLabels(view, planeCorners.powerStructure, S.powerStructureCorners);

  //// B's own cell text, fading in over the finished chart
  if (S.chart > 0.01) {
    const x0 = leftCentre[0] - chartSide / 2;
    const y0 = leftCentre[1] - chartSide / 2;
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
    const [tx, ty] = stacked ? [200, 511] : [400 + gapWidth / 2, leftCentre[1]];
    //// on a phone, with C below B, the tilde turns upright to join them
    const tildeTurn = stacked ? ` transform="rotate(90 ${f(tx)} ${f(ty)})"` : "";
    out += `<text x="${f(tx)}" y="${f(ty + 16)}" text-anchor="middle" font-size="52" fill="${ink}" opacity="${f(S.match)}"${tildeTurn}>∼</text>`;
    const [ccx, ccy] = stacked ? [rightCentre[0], rightCentre[1] + slide] : [rightCentre[0] + slide, rightCentre[1]];
    const titleY = stacked ? ccy - chartSide / 2 - 28 : 31;
    const titleX = stacked ? 8 : 400 + gapWidth + 8;
    out += `<g opacity="${f(S.match)}" font-size="${titleSize}" font-weight="700" fill="${ink}"><text x="${titleX}" y="${titleY}">D&amp;D alignment chart:</text></g>`;
    out += flatChart(ccx, ccy, chartC, S.match);
  }

  svg.innerHTML = `<g>${out}</g>`;
  stepText.textContent = phases[Math.min(index, phases.length - 1)][3];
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
