---
name: Canteen Two
terrain: metal
size: large
label: Canteen
exits:
  out: concourse
items:
  - ration bar
# Not seen until the player searches. Where it's hidden and what they notice are told to the narrator
# only when it's found, so they don't belong in the description below.
hidden_items:
  - item: union leaflet
    hidden: folded small and wedged under a table leg
    found: a smudged, banned leaflet calling for a work stoppage until the Bore 4 crew are brought up, signed "I.V."
  - item: management keycard
    hidden: in the lost property tray behind the dispenser, under a pile of grubby gloves
    found: a management keycard on a Combine lanyard, the photo scratched off; somebody took it off a manager who came down here once and never came back for it
    check: { stat: wits, why: go through the canteen's lost property without anyone minding  }
---
Long steel tables bolted to the deck, and a dispenser that charges by the gram. The paste it serves
is grey and smells faintly of the recycler. A screen on the wall loops a Combine safety message with
the sound off. The workers here talk in low voices and stop when a stranger comes in.
