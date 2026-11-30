---
name: Crew Quarters Module
terrain: metal
size: medium
label: Quarters
music: music/hab.wav
exits:
  east: central-hab
items:
  - ration bar
hidden_items:
  - item: Elias's notebook
    hidden: shoved under the mattress of Elias Okonkwo's bunk, which hasn't been slept in
    found: >-
      a geologist's field notebook. The early pages are neat strata sketches. The last dozen are the same spiral drawn over and over, pressed so hard the pen tore the paper, and one line, in a hand that isn't quite his: "it is warm under the ice and it wants to see the rain"
    check: { stat: wits, why: notice which bunk hasn't been slept in, and why }
# How its picture must look (only for pictures; the narrator never sees this).
art: "a ground-based habitat module on the surface of Mars: flat floor, six beds three on each side of the habitat, square-cornered rectangular doors like an industrial building's, only on the inner walls, leading into the next module, the ceiling is a mess of wiring and hvac conduit; a rectangular window in the outer wall, well away from any door, showing the barren red Martian plain under a butterscotch sky"
---
A long, low module of six fold-down bunks behind thin privacy curtains, each with a reading light and a small
shelf of photographs from home. Through the one window, a slot of thick glass, the red plain runs flat and
empty to the horizon, except for one sole volcanic vent tube just visible on the horizon, there are rover tracks
leading away from the module to the tube. The air handler ticks. Two bunks are empty: the cave team's. One of them has been made
with military neatness and never slept in. A door leads east into the central hab.
