// Draws the page around the terminal from the game's view (src/electron/page.ts): the picture of the place,
// and the panels. Everything from the game goes in as text, never as markup.

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";

/** An element with a class, text and children. */
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((c) => c !== undefined && c !== null && c !== false));
  return node;
}

function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  node.append(...children);
  return node;
}

/** "●●○" as spans: `on` filled, the rest empty. */
function pips(on, total, kind, filled, empty) {
  const span = el("span", "pips");
  for (let i = 0; i < total; i++) span.append(el("span", i < on ? `on ${kind}` : "off", i < on ? filled : empty));
  return span;
}

function meter(kind, label, value, max, extraClass = "") {
  const fill = el("div", "fill");
  fill.style.width = `${Math.max(0, Math.min(1, max ? value / max : 0)) * 100}%`;
  return el("div", `meter ${kind} ${extraClass}`, el("span", "", label), el("div", "bar", fill), el("span", "value", `${value}/${max}`));
}

/** The picture across the top: shown when there's one, or one on its way; otherwise the story has the height. */
export function drawScene(player) {
  const scene = $("scene");
  const place = player?.place;
  scene.hidden = !place || (!place.url && !place.drawing);
  if (scene.hidden) return;
  scene.classList.toggle("drawing", !place.url);
  const img = $("scene-image");
  if (place.url && img.getAttribute("src") !== place.url) img.src = place.url;
  if (!place.url) img.removeAttribute("src");
  img.alt = place.name;
  $("scene-name").textContent = place.name;
  // Whoever the player is talking with stands large over the picture, the one who just replied to the fore.
  const talking = player.people.filter((p) => p.talking);
  scene.classList.toggle("talking", talking.length > 0);
  $("scene-talk").style.setProperty("--talkers", String(Math.max(1, talking.length)));
  $("scene-talk").replaceChildren(
    ...talking.map((p) =>
      el(
        "figure",
        ["talker", p.speaking ? "speaking" : "", talking.length > 1 && !p.speaking ? "listening" : ""].filter(Boolean).join(" "),
        // Cut out of their background if that's been done, so it's them standing here, not where they were drawn.
        p.cutout
          ? Object.assign(document.createElement("img"), { className: "cut", src: p.cutout, alt: p.appearance })
          : p.url
          ? Object.assign(document.createElement("img"), { src: p.url, alt: p.appearance })
          : el("div", p.drawing ? "talker-blank drawing" : "talker-blank", p.drawing ? "" : p.label.replace(/^the /i, "").charAt(0).toUpperCase()),
        el("figcaption", "", p.label),
      ),
    ),
  );
  drawAvatar(player);
  // Portraits of everyone else here, small over the picture: those drawn, or on their way.
  $("scene-people").replaceChildren(
    ...player.people
      .filter((p) => !p.talking && (p.url || p.drawing))
      .map((p) => el("li", "", portrait(p), el("span", "name", p.label))),
  );
}

/** The player's own portrait, bottom right over the picture: drawn, on its way, or not there (no looks given). */
function drawAvatar(player) {
  const avatar = player.avatar;
  const box = $("scene-avatar");
  box.hidden = !avatar;
  $("scene").classList.toggle("has-avatar", Boolean(avatar));
  if (!avatar) return;
  $("avatar-name").textContent = player.character.name;
  box.title = avatar.appearance;
  const frame = $("avatar-frame");
  const shown = frame.querySelector("img");
  if (avatar.url && shown?.getAttribute("src") === avatar.url) return;
  frame.replaceChildren(
    avatar.url
      ? Object.assign(document.createElement("img"), { src: avatar.url, alt: avatar.appearance })
      : el("div", avatar.drawing ? "avatar-blank drawing" : "avatar-blank", avatar.drawing ? "" : player.character.name.charAt(0).toUpperCase()),
  );
}

/** A person's portrait: their picture, a shimmer while it's drawn, or their initial. */
function portrait(person) {
  if (person.url) return Object.assign(document.createElement("img"), { className: "portrait", src: person.url, alt: person.appearance });
  if (person.drawing) return el("div", "portrait drawing");
  return el("div", "portrait", person.label.replace(/^the /i, "").charAt(0).toUpperCase());
}

export function drawSidebar(player) {
  $("sidebar").hidden = !player;
  if (!player) return;
  drawMaps(player);
  drawCharacter(player);
  drawPeople(player.people);
  drawList($("inventory"), player.inventory, (item) => el("li", "", item), "Nothing");
  drawList($("quests"), player.quests, (q) => el("li", q.done ? "done" : "", q.title), "None yet");
}

function drawList(list, items, row, empty) {
  list.replaceChildren(...(items.length ? items.map(row) : [el("li", "empty", empty)]));
}

function drawCharacter({ character: c, turn, time, avatar }) {
  const face = avatar?.url ? Object.assign(document.createElement("img"), { className: "portrait who-avatar", src: avatar.url, alt: avatar.appearance }) : undefined;
  $("character").replaceChildren(
    ...[
    el("div", "who", face, el("strong", "", c.name), el("span", "muted", `(${c.pronouns})`)),
    c.appearance ? el("div", "appearance who-looks", c.appearance) : el("div", "appearance who-looks muted", "/appearance to describe how you look"),
    meter("hp", "HP", c.hp, c.maxHp, c.hp * 3 <= c.maxHp ? "low" : ""),
    meter("xp", `Level ${c.level}`, c.xp, c.nextLevelXp),
    c.canLevelUp ? el("span", "chip", "Level up ready: /levelup <stat>") : undefined,
    el(
      "div",
      "stats",
      ...c.stats.map((s) => el("div", "stat", el("span", "name", s.name), el("span", "value", String(s.value)), el("span", "bonus", s.bonus))),
    ),
    el(
      "div",
      "turn",
      el("span", "", el("span", "label", time.day), time.clock),
      el("span", "", el("span", "label", "Turn"), String(turn.number)),
    ),
    el(
      "div",
      "turn",
      el("span", "", el("span", "label", "Actions"), pips(turn.actionsLeft, turn.actionsPerTurn, "action", "●", "○")),
      el("span", "", el("span", "label", "Drive"), pips(turn.drive, Math.max(turn.drivePerQuest, turn.drive), "drive", "◆", "◇")),
    ),
    ].filter(Boolean),
  );
}

function drawPeople(people) {
  $("people-panel").hidden = people.length === 0;
  $("people").replaceChildren(
    ...people.map((p) =>
      el(
        "li",
        "",
        portrait(p),
        el("div", "", el("div", "label", p.label, ...(p.companion ? [el("span", "with-you", "with you")] : [])), el("div", "appearance", p.appearance)),
      ),
    ),
  );
}

/** Map units to pixels in the panel: the same however much of the map there is (a lone place isn't blown up). */
const MAP_SCALE = 1;

/** The map, in the panel and (when opened) full-size. */
function drawMaps(player) {
  drawMap($("map"), player.map, MAP_SCALE);
  $("map-level").textContent = player.map.level ? `· ${player.map.level}` : "";
  drawMap($("full-map"), player.fullMap, 1.6);
  $("full-map-level").textContent = player.fullMap.level ? `· ${player.fullMap.level}` : "";
}

/**
 * Each terrain's look: a base colour and a little texture over it, a square (one tile) of it repeated. Walls are
 * drawn in `wall`. Kept here, not in CSS, since the textures are SVG patterns.
 */
const TERRAIN = {
  room: { base: "#6e5134", wall: "#2b1d12", texture: (t) => [line(0, t / 2, t, t / 2, "#5c432a", 1.2), line(t / 2, 0, t / 2, t / 2, "#5c432a", 1), line(t / 4, t / 2, t / 4, t, "#5c432a", 1)] },
  corridor: { base: "#55576a", wall: "#20212c", texture: (t) => [dot(t * 0.3, t * 0.35, 1.1, "#45475a"), dot(t * 0.75, t * 0.7, 1.1, "#45475a")] },
  metal: { base: "#4b5a6c", wall: "#1a2230", texture: (t) => [rect(1.5, 1.5, t - 3, t - 3, "none", "#3c4858", 1), dot(3.5, 3.5, 0.9, "#6c7c90")] },
  rock: { base: "#4d443b", wall: "#1f1a16", texture: (t) => [dot(t * 0.25, t * 0.3, 1.6, "#3e362f"), dot(t * 0.7, t * 0.6, 1.2, "#5d5348"), dot(t * 0.45, t * 0.85, 1, "#3e362f")] },
  street: { base: "#5e5a55", wall: "#2a2826", texture: (t) => [rect(1, 1, t / 2 - 2, t / 2 - 2, "#67635d"), rect(t / 2 + 1, t / 2 + 1, t / 2 - 2, t / 2 - 2, "#67635d")] },
  grass: { base: "#3f6634", wall: "#1d3018", texture: (t) => [line(t * 0.3, t * 0.55, t * 0.36, t * 0.35, "#5a8648", 1.2), line(t * 0.7, t * 0.9, t * 0.76, t * 0.7, "#5a8648", 1.2)] },
  forest: { base: "#2c4a26", wall: "#14240f", texture: (t) => [dot(t * 0.5, t * 0.5, t * 0.34, "#22401d"), dot(t * 0.42, t * 0.42, t * 0.14, "#3d6334")] },
  water: { base: "#2b4f72", wall: "#132638", texture: (t) => [path(`M ${t * 0.1} ${t * 0.5} q ${t * 0.2} -${t * 0.18} ${t * 0.4} 0 t ${t * 0.4} 0`, "#3f6a92", 1.3)] },
  sand: { base: "#9a6438", wall: "#4a2c16", texture: (t) => [dot(t * 0.25, t * 0.3, 1, "#865530"), dot(t * 0.7, t * 0.65, 1.2, "#ab7444"), dot(t * 0.45, t * 0.85, 0.8, "#865530")] },
};
const look = (terrain) => TERRAIN[terrain] ?? TERRAIN.room;

const line = (x1, y1, x2, y2, stroke, width) => svg("line", { x1, y1, x2, y2, stroke, "stroke-width": width, "stroke-linecap": "round" });
const dot = (cx, cy, r, fill) => svg("circle", { cx, cy, r, fill });
const rect = (x, y, width, height, fill, stroke, strokeWidth) => svg("rect", { x, y, width, height, fill, ...(stroke && { stroke, "stroke-width": strokeWidth }) });
const path = (d, stroke, width) => svg("path", { d, fill: "none", stroke, "stroke-width": width, "stroke-linecap": "round" });

/** Thickness of a wall, in map units. */
const WALL = 4;

/**
 * The map as a grid of tiles: open ground, then the walls, then the floors over them (so where floors meet, the
 * wall between them is covered, and where a passage runs into a room, its wall opens), then the grid, the doors,
 * the names, who's where, and the fog where exits lead off.
 */
function drawMap(root, map, scale) {
  const t = map.tile;
  const [x0, y0, width, height] = map.viewBox.split(" ").map(Number);
  root.setAttribute("viewBox", map.viewBox);
  root.setAttribute("width", String(Math.round(width * scale)));
  root.setAttribute("height", String(Math.round(height * scale)));

  const id = (name) => `${root.id}-${name}`;
  const used = new Set([...map.grounds, ...map.floors].map((a) => a.terrain));
  const defs = svg(
    "defs",
    {},
    ...[...used].map((terrain) =>
      svg("pattern", { id: id(terrain), width: t, height: t, patternUnits: "userSpaceOnUse" }, rect(0, 0, t, t, look(terrain).base), ...look(terrain).texture(t)),
    ),
    svg("pattern", { id: id("grid"), width: t, height: t, patternUnits: "userSpaceOnUse" }, path(`M ${t} 0 V ${t} H 0`, "rgb(0 0 0 / 0.28)", 1)),
  );
  const area = (a, attrs = {}) => svg("rect", { x: a.x, y: a.y, width: a.w, height: a.h, ...attrs });
  const fill = (a) => area(a, { fill: `url(#${id(a.terrain)})` });

  const ground = svg("rect", { class: "map-ground", x: x0, y: y0, width, height, rx: 10 });
  const grounds = map.grounds.map((a) => area(a, { fill: `url(#${id(a.terrain)})`, class: "map-open" }));
  const walls = map.floors
    .filter((a) => a.walled)
    .map((a) => svg("rect", { x: a.x - WALL, y: a.y - WALL, width: a.w + 2 * WALL, height: a.h + 2 * WALL, fill: look(a.terrain).wall, rx: a.terrain === "rock" ? t * 0.8 : 1.5 }));
  const floors = map.floors.map((a) => (a.terrain === "rock" ? area(a, { fill: `url(#${id(a.terrain)})`, rx: t * 0.6 }) : fill(a)));
  // Where one stretch of open ground ends and the next begins: a faint line round each.
  const edges = map.floors.filter((a) => !a.walled && a.w === a.h).map((a) => area(a, { class: "map-edge" }));
  // The grid over everything drawn, and nothing else: clipped to the ground and floors.
  const clip = svg("clipPath", { id: id("drawn") }, ...[...map.grounds, ...map.floors].map((a) => area(a)));
  defs.append(clip);
  const grid = svg("rect", { x: x0, y: y0, width, height, fill: `url(#${id("grid")})`, "clip-path": `url(#${id("drawn")})` });

  const doors = map.doors.map((d) => {
    const long = d.width - 6;
    const [w, h] = d.across === "h" ? [long, WALL * 1.6] : [WALL * 1.6, long];
    return svg("rect", { class: d.terrain === "metal" ? "map-door metal" : "map-door", x: d.x - w / 2, y: d.y - h / 2, width: w, height: h, rx: 1.5 });
  });
  const padlock = (x, y) =>
    svg(
      "g",
      { class: "map-lock", transform: `translate(${x} ${y})` },
      svg("title", {}, "Locked"),
      svg("circle", { class: "map-lock-bg", r: 11 }),
      svg("path", { class: "map-lock-shackle", d: "M -4 -1 V -4 A 4 4 0 0 1 4 -4 V -1" }),
      svg("rect", { class: "map-lock-body", x: -5.5, y: -1, width: 11, height: 8, rx: 1.5 }),
    );
  const locks = [...map.doors.filter((d) => d.locked), ...map.gates].map((d) => padlock(d.x, d.y));
  const unknowns = map.unknowns.map((u) =>
    svg("g", { class: "map-unknown" }, svg("circle", { class: "unknown", cx: u.x, cy: u.y, r: t * 0.75 }), svg("text", { class: "unknown-mark", x: u.x, y: u.y + 5, "text-anchor": "middle" }, "?")),
  );

  const marks = map.places.map((p) => {
    const g = svg("g", { class: p.here ? "map-place here" : "map-place" });
    g.append(svg("text", { class: "map-label", x: p.x, y: p.top + t * 0.85 }, p.label));
    if (p.here) {
      g.append(svg("circle", { class: "here-glow", cx: p.x, cy: p.y + t * 0.3, r: t * 0.9 }));
      g.append(svg("circle", { class: "map-me", cx: p.x, cy: p.y + t * 0.3, r: t * 0.5 }));
      // Everyone else here, in a row beneath the player.
      const others = p.people.slice(1);
      others.forEach((who, i) => {
        const cx = p.x + (i - (others.length - 1) / 2) * t * 0.95;
        const cy = p.y + t * 1.35;
        g.append(svg("circle", { class: "map-person", cx, cy, r: t * 0.38 }), svg("text", { class: "map-person-mark", x: cx, y: cy + 3.5 }, who));
      });
    }
    // Things lying about, as small gold diamonds; stairs, top right of the floor.
    for (let i = 0; i < Math.min(p.items, 4); i++) {
      const cx = p.x + (i - (Math.min(p.items, 4) - 1) / 2) * t * 0.6;
      const cy = p.y - t * 0.5;
      g.append(svg("path", { class: "item-dot", d: `M ${cx} ${cy - 4} L ${cx + 4} ${cy} L ${cx} ${cy + 4} L ${cx - 4} ${cy} Z` }));
    }
    const stairs = (p.stairs.up ? "▲" : "") + (p.stairs.down ? "▼" : "");
    if (stairs) g.append(svg("text", { class: "stairs-text", x: p.x + t * 1.4, y: p.y + t * 0.6 }, svg("title", {}, p.stairs.up && p.stairs.down ? "Up and down" : p.stairs.up ? "Up" : "Down"), stairs));
    return g;
  });

  root.replaceChildren(defs, ground, ...grounds, ...walls, ...floors, grid, ...edges, ...doors, ...unknowns, ...marks, ...locks);
}

/** Clicking the map opens it full-size; a click or Esc closes it (and Esc doesn't reach the game, which it would quit). */
export function setUpMapOverlay(onClose) {
  const overlay = $("map-overlay");
  const close = () => {
    overlay.hidden = true;
    onClose();
  };
  $("map-panel").addEventListener("click", () => (overlay.hidden = false));
  overlay.addEventListener("click", close);
  window.addEventListener(
    "keydown",
    (event) => {
      if (overlay.hidden || event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    },
    { capture: true },
  );
}

/** The ending, once the campaign has one: shown across the window, until a click folds it to a banner. */
let endingShown;
export function drawEnding(player) {
  const box = $("ending");
  const ending = player?.ending;
  box.hidden = !ending;
  if (!ending) {
    endingShown = undefined;
    return;
  }
  const key = `${ending.outcome}:${ending.title}`;
  // A new ending opens out; the same one, drawn again after a turn, stays as the player left it.
  const folded = endingShown === key && box.classList.contains("folded");
  endingShown = key;
  box.className = folded ? `${ending.outcome} folded` : ending.outcome;
  $("ending-verdict").textContent = ending.outcome === "victory" ? "★ Victory" : "✗ Defeat";
  $("ending-title").textContent = ending.title;
  $("ending-text").textContent = ending.text;
}

export function setUpEnding(done) {
  $("ending").addEventListener("click", () => {
    $("ending").classList.toggle("folded");
    done();
  });
}
