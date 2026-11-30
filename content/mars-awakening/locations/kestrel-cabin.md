---
name: Kestrel Cabin
terrain: metal
size: small
label: Kestrel
music: music/ship.wav
exits:
  out: launch-pad
  launch: ship-docked
# Launching takes everyone aboard, and everything stowed here, up to Ares Gate.
carries:
  - launch
hidden_items:
  - item: specimen canister
    hidden: in the cargo locker behind the couches, wrapped in a thermal blanket and sealed with Director Hale's personal code
    found: a steel specimen canister, frosted, the size of a thermos. A window in its side shows black glassy comb inside, and the inside of the window is wet
    check: { stat: wits, why: find what's been stowed in the cramped cargo locker, and get it open }
---
Six acceleration couches in two cramped rows, harnesses dangling, under a curved console glowing with
checklists. Everything is ready: the autopilot needs one command, LAUNCH, and it will fly whoever is aboard
up to Ares Gate in orbit, with no way back down. Behind the couches is a cargo locker. The hatch leads out to
the pad.
