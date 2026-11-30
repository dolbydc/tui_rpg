---
name: The Hollow Lantern
terrain: room
size: medium
label: Inn
exits:
  out: village-square
  down: inn-cellar
# The cellar trapdoor: Marta keeps it locked since the lantern went, the key on a nail behind the bar.
locks:
  down:
    describe: a heavy oak trapdoor shut with an old iron lock
    key: iron cellar key
    check: { stat: might, why: wrench the old iron lock off the trapdoor }
    holders:
      - marta
items:
  - tin cup
  - iron cellar key
---
A low-beamed common room smelling of peat smoke and spilled ale. A handful of locals hunch over
their cups and fall quiet when the door opens. In the corner by the door leans a long iron-tipped
pole, the one used to lift the lantern's cage onto its hook outside, gathering dust. Behind the bar a
heavy oak trapdoor leads down to the cellar, an old iron lock through its hasp.
