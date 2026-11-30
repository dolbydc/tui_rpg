// What the window's page draws around the terminal: the picture of the place, and the panels beside it
// (map, character, inventory, quests, who's here). Everything is worked out here, in the main process, so the
// page only puts it on screen: files become URLs, stats get their bonuses, the map becomes shapes.
import { pathToFileURL } from "node:url";
import {
  clock,
  formatBonus,
  isOpen,
  statBonus,
  type AreaSize,
  type Game,
  type GameView,
  type MapCell,
  type MapView,
  type Minds,
  type Terrain,
} from "../engine/api.js";

export interface PageView {
  title: string;
  /** Undefined until there's a game (at the menu, or while a character is made): the page shows just the terminal. */
  player?: {
    /** `drawing`: its picture is on its way. */
    place: { name: string; url?: string; drawing?: boolean };
    /** Who's here, with their portrait, or `drawing` while it's on its way. */
    people: {
      label: string;
      appearance: string;
      url?: string;
      drawing?: boolean;
      companion?: boolean;
      /** Their portrait cut out of its background, for showing them large over the picture. */
      cutout?: string;
      /** Being talked with: their portrait is shown large over the picture. `speaking`: they just replied. */
      talking?: boolean;
      speaking?: boolean;
    }[];
    /** The player's own portrait, shown at the bottom right of the picture: `drawing` while it's on its way. */
    avatar?: { url?: string; drawing?: boolean; appearance: string };
    character: {
      name: string;
      pronouns: string;
      appearance?: string;
      hp: number;
      maxHp: number;
      level: number;
      xp: number;
      nextLevelXp: number;
      /** Enough experience for /levelup. */
      canLevelUp: boolean;
      stats: { name: string; value: number; bonus: string }[];
    };
    turn: { number: number; actionsLeft: number; actionsPerTurn: number; drive: number; drivePerQuest: number };
    /** "Day 1 · night", "20:00". */
    time: { day: string; clock: string };
    inventory: string[];
    quests: { title: string; done: boolean }[];
    /** How the campaign ended, once it's over: shown across the picture. */
    ending?: { title: string; outcome: "victory" | "defeat"; text: string };
    /** The map round the player, for the panel. */
    map: MapShapes;
    /** All of this level, for the map opened full-size. */
    fullMap: MapShapes;
    /** The game's minds, for the window that shows them at work (when the engine sends them). */
    minds?: MindsShapes;
  };
}

/** The player, the narrator and every NPC, as the minds window shows them; ids match Activity's agents. */
export interface MindsShapes {
  agents: {
    id: string;
    name: string;
    role: "player" | "narrator" | "npc";
    place?: string;
    withPlayer: boolean;
    companion: boolean;
    url?: string;
  }[];
  links: { a: string; b: string; weight: number }[];
}

/**
 * The map as a grid of tiles, in SVG user units (the page scales it to fit): each place takes a square block of
 * the grid, and within it is drawn as what it is. A room, a module or a cave is a walled floor sized to the
 * place; a corridor runs to the sides it leads off; open ground (a street, grass, woods, sand) fills its block and
 * runs into the open ground beside it, and a building beside open ground stands on it. Ways between places are
 * passages from one floor to the next, with a door where one goes through a wall; ways to places not yet seen
 * lead off into the fog.
 */
export interface MapShapes {
  /** "minX minY width height", for the SVG's viewBox: the whole map, or as much of it round the player as fits. */
  viewBox: string;
  /** A grid square's size. */
  tile: number;
  /** "1 below ground", "2 up"; undefined on the ground. */
  level?: string;
  /** What's drawn, bottom first: the open ground buildings stand on, then floors (places and the passages between). */
  grounds: Area[];
  floors: (Area & { walled: boolean })[];
  /** A door in a wall, across a passage: `across` the way it runs ("h": a door in a wall running east-west). */
  doors: { x: number; y: number; across: "h" | "v"; width: number; terrain: Terrain; locked?: boolean }[];
  /** A padlock where a locked way runs between two stretches of open ground (no wall to put a door in). */
  gates: { x: number; y: number }[];
  /** Where an exit leads off into somewhere not yet seen. */
  unknowns: { x: number; y: number }[];
  places: {
    /** Its block's centre. */
    x: number;
    y: number;
    /** The top of its floor, for its name. */
    top: number;
    label: string;
    here: boolean;
    terrain: Terrain;
    /** Who's there, where the player is: "@" for the player, an initial or "?" for each other person. */
    people: string[];
    items: number;
    stairs: { up: boolean; down: boolean };
  }[];
}

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
  terrain: Terrain;
}

/** A grid square, in map units; each place's block is BLOCK squares a side. */
const TILE = 18;
const BLOCK = 8;
/** Passages and corridors are this many squares wide. */
const PASSAGE = 2;
/** How far a walled floor sits in from its block's edge, by size. */
const INSET: Record<AreaSize, number> = { small: 2, medium: 1, large: 0 };
/** Room round the edge, for the fog marks of exits off it. */
const MARGIN = TILE * 2;
/** The most places shown across and down; a bigger map is shown round the player, as the terminal's is. */
const SHOWN = { across: 3, down: 3 };

type Side = "n" | "e" | "s" | "w";
const STEP: Record<Side, { x: number; y: number }> = { n: { x: 0, y: -1 }, e: { x: 1, y: 0 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 } };
const OPPOSITE: Record<Side, Side> = { n: "s", e: "w", s: "n", w: "e" };

function sideOf(from: { x: number; y: number }, to: { x: number; y: number }): Side | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return undefined;
  return dx === 1 ? "e" : dx === -1 ? "w" : dy === 1 ? "s" : "n";
}

const key = (p: { x: number; y: number }) => `${p.x},${p.y}`;

/** The map as tiles: round the player, as much as SHOWN allows (`crop`), or all of the level. */
export function mapShapes(map: MapView, crop = true): MapShapes {
  const cells = new Map(map.cells.map((c) => [key(c.position), c]));
  // Which sides of each place have a way out, and to where.
  const ways = new Map<string, { side: Side; to: { x: number; y: number }; locked?: boolean }[]>();
  for (const { from, to, locked } of map.links) {
    const side = sideOf(from, to);
    if (!side) continue;
    if (cells.has(key(from))) ways.set(key(from), [...(ways.get(key(from)) ?? []), { side, to, ...(locked && { locked }) }]);
    if (cells.has(key(to))) ways.set(key(to), [...(ways.get(key(to)) ?? []), { side: OPPOSITE[side], to: from, ...(locked && { locked }) }]);
  }
  const half = BLOCK / 2;
  const sides = (cell: MapCell) => new Set((ways.get(key(cell.position)) ?? []).map((w) => w.side));
  /** How far a place's floor reaches from its block's centre towards a side, in squares. */
  const reach = (cell: MapCell, side: Side): number => {
    if (isOpen(cell.terrain)) return half;
    if (cell.terrain === "corridor") return corridorSides(sides(cell)).has(side) ? half : PASSAGE / 2;
    return half - INSET[cell.size];
  };
  /** A rectangle in squares, from a block's top-left, as map units. */
  const at = (cell: MapCell, x: number, y: number, w: number, h: number, terrain = cell.terrain): Area => ({
    x: (cell.position.x * BLOCK + x) * TILE,
    y: (cell.position.y * BLOCK + y) * TILE,
    w: w * TILE,
    h: h * TILE,
    terrain,
  });

  const grounds: Area[] = [];
  const floors: MapShapes["floors"] = [];
  const doors: MapShapes["doors"] = [];
  const gates: MapShapes["gates"] = [];
  const unknowns: MapShapes["unknowns"] = [];
  const p0 = half - PASSAGE / 2;
  /** The open ground each building stands on. */
  const groundOf = new Map<string, Terrain>();

  // A building or a cave mouth beside open ground stands on it; so does a cave beside something standing on it
  // (a pit out on the plain, reached by rover).
  const neighbours = (cell: MapCell) => (ways.get(key(cell.position)) ?? []).flatMap((w) => cells.get(key(w.to)) ?? []);
  for (const cell of map.cells) {
    const open = neighbours(cell).find((c) => isOpen(c.terrain));
    if (!isOpen(cell.terrain) && open) groundOf.set(key(cell.position), open.terrain);
  }
  for (const cell of map.cells) {
    if (cell.terrain !== "rock" || groundOf.has(key(cell.position))) continue;
    const outside = neighbours(cell).find((c) => groundOf.has(key(c.position)));
    if (outside) groundOf.set(key(cell.position), groundOf.get(key(outside.position))!);
  }

  for (const cell of map.cells) {
    const walled = !isOpen(cell.terrain);
    if (!walled) {
      floors.push({ ...at(cell, 0, 0, BLOCK, BLOCK), walled });
      continue;
    }
    const ground = groundOf.get(key(cell.position));
    if (ground) grounds.push(at(cell, 0, 0, BLOCK, BLOCK, ground));
    if (cell.terrain === "corridor") {
      const arms = corridorSides(sides(cell));
      floors.push({ ...at(cell, p0, p0, PASSAGE, PASSAGE), walled });
      if (arms.has("n")) floors.push({ ...at(cell, p0, 0, PASSAGE, p0), walled });
      if (arms.has("s")) floors.push({ ...at(cell, p0, half + PASSAGE / 2, PASSAGE, p0), walled });
      if (arms.has("w")) floors.push({ ...at(cell, 0, p0, p0, PASSAGE), walled });
      if (arms.has("e")) floors.push({ ...at(cell, half + PASSAGE / 2, p0, p0, PASSAGE), walled });
    } else {
      const inset = INSET[cell.size];
      floors.push({ ...at(cell, inset, inset, BLOCK - 2 * inset, BLOCK - 2 * inset), walled });
    }
  }

  // The ways between places: each pair once (as the engine gives them), and each way off into the unknown.
  for (const { from, to, locked } of map.links) {
    const side = sideOf(from, to);
    const a = cells.get(key(from));
    if (!side || !a) continue;
    const b = cells.get(key(to));
    const step = STEP[side];
    const startAt = reach(a, side);
    const endAt = b ? BLOCK - reach(b, OPPOSITE[side]) : half + 1;
    // Between two places standing on the same open ground, the way is across it.
    const shared = b && groundOf.get(key(a.position)) === groundOf.get(key(b.position)) ? groundOf.get(key(a.position)) : undefined;
    const terrain: Terrain = shared ?? (b ? between(a.terrain, b.terrain) : isOpen(a.terrain) ? a.terrain : between(a.terrain, a.terrain));
    // From a's centre, `startAt` to `endAt` squares along the way, PASSAGE wide.
    const along = (d: number) => half + d;
    if (endAt > startAt) {
      const [lo, hi] = [along(startAt), along(endAt)];
      const rect =
        step.x !== 0
          ? step.x > 0
            ? at(a, lo, p0, hi - lo, PASSAGE, terrain)
            : at(a, BLOCK - hi, p0, hi - lo, PASSAGE, terrain)
          : step.y > 0
          ? at(a, p0, lo, PASSAGE, hi - lo, terrain)
          : at(a, p0, BLOCK - hi, PASSAGE, hi - lo, terrain);
      // Open ground between a building and the open ground it stands on is already there, underfoot.
      const building = b && isOpen(a.terrain) ? b : a;
      if (groundOf.get(key(building.position)) !== terrain) floors.push({ ...rect, walled: !isOpen(terrain) });
    }
    // A door where the way goes through a wall: a room's or module's (a corridor runs into a room's door; caves have none).
    const centre = { x: (from.x * BLOCK + half) * TILE, y: (from.y * BLOCK + half) * TILE };
    const point = (d: number) => ({ x: centre.x + step.x * d * TILE, y: centre.y + step.y * d * TILE });
    const across = step.x !== 0 ? "v" : "h";
    const doorAt = (cell: MapCell, d: number) => {
      const p = point(d);
      doors.push({ ...p, across, width: PASSAGE * TILE, terrain: cell.terrain, ...(locked && { locked }) });
    };
    const hasDoor = (cell: MapCell) => !isOpen(cell.terrain) && cell.terrain !== "corridor" && cell.terrain !== "rock";
    const doored = [hasDoor(a) && (doorAt(a, startAt), true), b && hasDoor(b) && (doorAt(b, endAt), true)].some(Boolean);
    if (locked && !doored) {
      // A lock with no door drawn for it (between corridors, caves or open ground): a padlock midway.
      gates.push(point((startAt + endAt) / 2));
    }
    if (!b) unknowns.push(point(half + 1.5));
  }

  const places = map.cells.map((cell) => {
    const centre = { x: (cell.position.x * BLOCK + half) * TILE, y: (cell.position.y * BLOCK + half) * TILE };
    const top = isOpen(cell.terrain) || cell.terrain === "corridor" ? centre.y - TILE * 2.2 : centre.y - (half - INSET[cell.size]) * TILE;
    return {
      ...centre,
      top,
      label: cell.label,
      here: cell.here,
      terrain: cell.terrain,
      people: cell.here ? ["@", ...cell.people.map((p) => p ?? "?")] : [],
      items: cell.items,
      stairs: cell.stairs,
    };
  });

  const xs = map.cells.flatMap((c) => [c.position.x * BLOCK * TILE, (c.position.x + 1) * BLOCK * TILE]).concat(unknowns.map((u) => u.x));
  const ys = map.cells.flatMap((c) => [c.position.y * BLOCK * TILE, (c.position.y + 1) * BLOCK * TILE]).concat(unknowns.map((u) => u.y));
  const size = BLOCK * TILE;
  const [minX, maxX, minY, maxY] = xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : [0, size, 0, size];
  const here = places.find((p) => p.here) ?? { x: minX + size / 2, y: minY + size / 2 };
  const x = window1d(minX, maxX, here.x, crop ? SHOWN.across * size : Infinity);
  const y = window1d(minY, maxY, here.y, crop ? SHOWN.down * size : Infinity);
  return {
    viewBox: [x.from - MARGIN, y.from - MARGIN, x.size + 2 * MARGIN, y.size + 2 * MARGIN].join(" "),
    tile: TILE,
    ...(map.level !== 0 && { level: map.level < 0 ? `${-map.level} below ground` : `${map.level} up` }),
    grounds,
    floors,
    doors,
    gates,
    unknowns,
    places,
  };
}

/** A corridor's arms: to each side it has a way out of, and straight on through if it has only one (or none). */
function corridorSides(ways: Set<Side>): Set<Side> {
  if (ways.size === 0) return new Set(["w", "e"]);
  if (ways.size === 1) {
    const [only] = ways;
    return new Set([only, OPPOSITE[only]]);
  }
  return ways;
}

/** What the passage between two places is: the open ground if either is open, else rock, metal or a corridor. */
function between(a: Terrain, b: Terrain): Terrain {
  if (isOpen(b)) return b;
  if (isOpen(a)) return a;
  if (a === "rock" || b === "rock") return "rock";
  if (a === "metal" && b === "metal") return "metal";
  if ((a === "metal" || b === "metal") && (a === "corridor" || b === "corridor")) return "metal";
  return "corridor";
}

/** All of [min, max] if it's no wider than `size`; otherwise `size` of it, centred on `centre` but kept inside. */
function window1d(min: number, max: number, centre: number, size: number): { from: number; size: number } {
  if (max - min <= size) return { from: min, size: max - min };
  return { from: Math.min(Math.max(centre - size / 2, min), max - size), size };
}

export function pageOf(view: GameView): PageView {
  const player = view.player;
  if (!player) return { title: view.title };
  const url = (file?: string) => (file ? { url: pathToFileURL(file).href } : {});
  const { character, status } = player;
  return {
    title: view.title,
    player: {
      place: { name: player.place.name, ...url(player.place.image), ...(player.place.drawing && { drawing: true }) },
      people: player.people.map((p) => ({
        label: capitalize(p.label),
        appearance: p.appearance,
        ...url(p.image),
        ...(p.drawing && !p.image && { drawing: true }),
        ...(p.companion && { companion: true }),
        ...(p.cutout && { cutout: pathToFileURL(p.cutout).href }),
        ...(p.talking && { talking: true }),
        ...(p.speaking && { speaking: true }),
      })),
      ...(player.avatar && {
        avatar: { ...url(player.avatar.image), ...(player.avatar.drawing && !player.avatar.image && { drawing: true }), appearance: character.appearance ?? "" },
      }),
      character: {
        name: character.name,
        pronouns: character.pronouns,
        ...(character.appearance && { appearance: character.appearance }),
        hp: character.hp,
        maxHp: character.maxHp,
        level: character.level,
        xp: character.xp,
        nextLevelXp: status.nextLevelXp,
        canLevelUp: character.xp >= status.nextLevelXp,
        stats: Object.entries(character.stats)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, value]) => ({ name, value, bonus: formatBonus(statBonus(value)) })),
      },
      turn: {
        number: status.turn,
        actionsLeft: status.actionsLeft,
        actionsPerTurn: status.actionsPerTurn,
        drive: status.drive,
        drivePerQuest: status.drivePerQuest,
      },
      time: { day: `Day ${status.time.day} · ${status.time.phase}`, clock: clock(status.time.minutes) },
      inventory: character.inventory,
      quests: player.quests.map((q) => ({ title: q.title, done: q.status === "completed" })),
      ...(player.ending && { ending: { title: player.ending.title, outcome: player.ending.outcome, text: player.ending.text } }),
      map: mapShapes(player.map),
      fullMap: mapShapes(player.map, false),
      ...(view.minds && { minds: mindsShapes(view.minds, character.name, player.place, url) }),
    },
  };
}

/** The player and the narrator, then every NPC, where they are and whether they're with the player. */
function mindsShapes(
  minds: Minds,
  playerName: string,
  place: { id: string; name: string },
  url: (file?: string) => { url?: string },
): MindsShapes {
  return {
    agents: [
      { id: "player", name: playerName, role: "player", place: place.name, withPlayer: true, companion: false },
      { id: "narrator", name: "Narrator", role: "narrator", withPlayer: false, companion: false },
      ...minds.agents.map((a) => ({
        id: a.id,
        name: a.name,
        role: "npc" as const,
        place: a.placeName,
        withPlayer: a.placeId === place.id,
        companion: a.companion,
        ...url(a.image),
      })),
    ],
    links: minds.links,
  };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** `game`, telling `onView` the game as it stands after each campaign opened, each turn, and each change between. */
export function watchViews(game: Game, onView: (view: GameView) => void): Game {
  game.subscribe((event) => {
    if (event.kind === "view") onView(event.view);
  });
  return {
    library: () => game.library(),
    async open(campaignId, mode) {
      const opened = await game.open(campaignId, mode);
      onView(opened.view);
      return opened;
    },
    async submit(text) {
      const outcome = await game.submit(text);
      onView(outcome.menu || outcome.quit ? { title: outcome.view.title } : outcome.view);
      return outcome;
    },
    subscribe: (listener) => game.subscribe(listener),
    close: () => game.close(),
  };
}
