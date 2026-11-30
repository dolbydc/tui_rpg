---
name: Research Lab
terrain: metal
size: medium
label: Lab
music: music/lab.wav
exits:
  south: central-hab
items:
  - specimen jar
hidden_items:
  - item: blood panel printout
    hidden: in the blood analyser's output tray, unread, under a stack of Yuki's plates
    found: Elias Okonkwo's pre-EVA blood panel. The plasma is threaded with dark, branching filaments, and a line in red at the bottom says the count has doubled since the draw
    check: { stat: wits, why: make sense of the analyser's queue }
  - item: Foundation directive
    hidden: open on Director Hale's terminal, behind a spreadsheet of power budgets
    found: an Foundation directive, eyes only, ordering the station director to "secure one viable specimen for return aboard the Kestrel, without disclosure to station personnel". Hale has replied "Done. Stowed in the cargo locker."
    check: { stat: wits, why: get past Hale's terminal lock without him noticing }
# How its picture must look (only for pictures; the narrator never sees this).
art: "a research lab in a ground-based habitat module on Mars; in the foreground on a white bench, a large clear glovebox with limp rubber gloves, and inside it under a glass bell jar a fist-sized lump of glossy black glassy honeycomb, beaded with water droplets; beside the glovebox, in a rack, a small sealed glass specimen jar holding a black glassy sliver; behind them white benches, tall humming freezers and a blood analyser with a blinking screen; square-cornered rectangular doors only on the inner walls; a small rectangular window in the outer wall, well away from any door, showing red Martian dust and rocks"
---
White benches, humming freezers and a sealed glovebox, its gloves hanging limp. Inside the glovebox, under a
bell jar, sits a fist-sized lump of black glassy honeycomb, beaded with moisture it shouldn't have. A smaller
sealed specimen jar holding a sliver of it stands in the rack beside it, labelled in Yuki's hand: DO NOT OPEN.
The blood analyser blinks with a queue of results nobody has read. The only way out is south, to the hab.
