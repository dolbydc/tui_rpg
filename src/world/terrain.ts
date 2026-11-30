// What a place is like underfoot, and how big it is, for drawing it on a grid map: a room with walls, a corridor,
// a cave, a deck of metal plate; or open ground (a street, grass, woods, water, sand) that runs into the open ground
// beside it. A location can say (`terrain`, `size` in its frontmatter); otherwise it's read from its name and
// description, roughly, by the words in them.

import type { AreaSize, Terrain } from "../domain/types.js";

/** Open ground has no walls: it runs into the open ground beside it, and a building stands on it. */
export function isOpen(terrain: Terrain): boolean {
  return terrain === "street" || terrain === "grass" || terrain === "forest" || terrain === "water" || terrain === "sand";
}

interface Described {
  name: string;
  description: string;
  terrain?: Terrain;
  size?: AreaSize;
}

/** Words that say what a place is, most telling first: the first that matches wins. The name counts before the description. */
const TERRAIN_WORDS: [Terrain, RegExp][] = [
  ["corridor", /\b(corridor|hallway|passage(way)?|gangway|concourse|thoroughfare|walkway|landing)\b/],
  ["rock", /\b(cave|cavern|tunnel|lava tube|tube|mine|shaft|bore|grotto|crevasse|pit|cavity)\b/],
  ["water", /\b(lake|river|sea|ocean|harbou?r|pond|marsh|swamp|shore|beach)\b/],
  ["forest", /\b(forest|woods?|thornwood|grove|thicket|trees|jungle|orchard)\b/],
  ["sand", /\b(desert|dunes?|regolith|plain|crater|wasteland|badlands|perimeter|apron)\b/],
  ["street", /\b(square|street|road|plaza|market|alley|courtyard|yard|bridge|quay|town|village)\b/],
  ["grass", /\b(field|meadow|garden|green|pasture|farm|hill|moor|heath|clearing)\b/],
  ["metal", /\b(module|hab|station|deck|bulkhead|airlock|hatch|cabin|ship|console|bay|ring|rover|steel|plate|dock)\b/],
  ["room", /\b(room|inn|tavern|hall|cellar|kitchen|chapel|church|shop|office|house|cottage|bedroom|library|lab|cell|study)\b/],
];

const SMALL = /\b(tiny|cramped|small|narrow|closet|cupboard|cell|booth|box|cabin|alcove|nook|stall|rover)\b/;
const LARGE = /\b(huge|vast|enormous|great|wide|sprawling|cavern|plain|square|field|forest|hall|perimeter|plaza|chamber|concourse|dock)\b/;

/** What a place is like underfoot and how big it is: as it says, or as its name and description suggest. */
export function terrainOf(place: Described): { terrain: Terrain; size: AreaSize } {
  const name = place.name.toLowerCase();
  const text = place.description.toLowerCase();
  const read = (re: RegExp) => re.test(name) || re.test(text);
  const terrain =
    place.terrain ??
    TERRAIN_WORDS.find(([, re]) => re.test(name))?.[0] ??
    TERRAIN_WORDS.find(([, re]) => re.test(text))?.[0] ??
    "room";
  const size = place.size ?? (SMALL.test(name) ? "small" : LARGE.test(name) ? "large" : read(SMALL) ? "small" : read(LARGE) ? "large" : "medium");
  return { terrain, size };
}
