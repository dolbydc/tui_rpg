---
name: Ares Gate Medbay
terrain: metal
size: small
label: Medbay
map: { x: 1, y: -1, z: 5 }
music: music/station.wav
exits:
  south: docking-ring
  cell: quarantine-cell
# The quarantine cell's door: sealed from the medbay's panel, and never from inside.
locks:
  cell:
    describe: a magnetic seal on the quarantine cell's door, worked from the panel in the medbay and never from inside
    locked: false
    holders:
      - brennan
---
A tiny white module, every surface a cupboard. A body scanner hoop hangs in the middle of it like a
basketball net. Behind a thick window is the quarantine cell, with its own air supply and a bunk strapped to
the wall; its door seals from a panel out here. The docking ring is south.
