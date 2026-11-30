---
name: The Concourse
terrain: corridor
size: large
label: Hub
exits:
  dock: dock-three
  canteen: canteen
  hydroponics: hydroponics-bay
  up: admin-deck
  down: ore-processing
# Administration is management only: a maglock on the stairwell door.
locks:
  up:
    describe: a Combine maglock on the stairwell door, its reader glowing red, that only opens for management badges
    key: management keycard
    check: { stat: wits, why: spoof the maglock's reader with a contractor's badge and a lot of patience }
    holders:
      - hask
items:
  - crumpled shift roster
---
The station's main thoroughfare, a long curving corridor of scuffed deck plate under sodium lamps
dimmed for the night cycle. Workers in grey coveralls shuffle between shifts without looking up.
Someone has scratched a circle with a line through it into a bulkhead, over and over. A lift
cage clanks down to ore processing; a stairwell climbs to administration, behind a maglocked door marked MANAGEMENT ONLY. The canteen and the old
hydroponics bay open off to either side. The hydroponics bay is full of dead plants that have been left to rot.
