---
title: Mars Awakening
# One line for the start menu.
tagline: Something came up out of the lava tubes under Arsia Mons. Get the crew off Mars, and leave it behind.
start: crew-quarters
# Station time (Mars sols, kept on a 24-hour clock).
start_time: "07:00"
# How pictures of its places are drawn, in a frontend that draws them (the Electron window, with ComfyUI).
art_style: "1980s science-fiction cartoon, simple flat colours, bold clean outlines, minimal detail, uncluttered composition, soft painted backgrounds; dusty ochre and rust tones, cold blue shadows."
art_detail: simple
# Mood music, wherever a location doesn't choose its own (made by scripts/ambient.mjs).
music: music/hab.wav
# Kokoro text-to-speech voice for narration (see README for the list).
narrator_voice: bm_daniel
# You've been on the station for weeks, and came out by way of Ares Gate: you know everyone by name.
known_npcs: all
known_to_npcs: all
character:
  name: Doctor Jordan Vale
  pronouns: they/them
  hp: 10
  stats:
    might: 2
    wits: 4
    grace: 2
    charisma: 2
  inventory:
    - Foundation ID badge
    - field tablet
    - multitool
quests:
  - id: the-call-down
    title: The Call Down
    description: Director Hale wants a fresh pair of eyes on what the cave team found. Suit up, take the rover to the skylight, and join Doctor Okonkwo and Sam Reyes in the lava tube.
    # Done when every condition holds (checked after each action). See the README for every condition.
    done:
      - visited: bloom-chamber
    reward:
      xp: 50
  - id: what-came-up
    title: What Came Up
    description: Yuki Tanaka has been in the lab all night with the sample from the tubes, and she looks frightened. Find out what it is, and who has touched it.
    done:
      - have: blood panel printout
    reward:
      xp: 50
  - id: hales-orders
    title: Hale's Orders
    description: The Foundation wants something brought home, and Director Hale isn't telling the crew. Find out what he has done about it.
    starts:
      - have: Foundation directive
    done:
      - have: specimen canister
    reward:
      xp: 50
  - id: get-them-off-mars
    title: Get Them Off Mars
    description: The Kestrel sits fuelled on the pad, six seats, one command from the cabin to fly itself up to Ares Gate. Get the crew aboard, every one of them you can, and bring nothing up from the caves. Nothing, and no one, carrying it.
    starts:
      - any:
          - have: blood panel printout
          - visited: bloom-chamber
    done:
      - visited: ship-docked
    reward:
      xp: 100
  - id: ares-gate
    title: Ares Gate
    description: The orbital station's two crew will refuel the Kestrel for the long burn home. Its medic can scan anyone from the surface, and its quarantine cell holds whatever it has to. See Brennan in the medbay, and Sokolova at fuel control.
    starts:
      - visited: ship-docked
    done:
      - visited: medbay
      - visited: fuel-control
    reward:
      xp: 25
# How it ends, tried in this order after every action: the first that holds ends the campaign. The Earth burn
# carries everyone and everything aboard the Kestrel, so whoever and whatever is with you then goes home.
endings:
  - id: it-rides-home
    title: It Rides Home
    outcome: defeat
    when:
      - at: homeward
      - any:
          - with: okonkwo
          - present: specimen canister
          - present: specimen jar
          - present: sample bag
          - present: water sample
          - present: blackened seedling
          - present: torn suit glove
    text: >-
      Three weeks out, the Kestrel's water reclaimer starts to smell of wet stone. By the fifth week the
      condensation on the cabin walls has gone black and branching, and it grows towards the window, towards
      the blue dot that gets bigger every day. You stop sending the telemetry home. It doesn't matter. On the
      ninety-first day of the transit, Mission Control's hails are answered in your voice, pitched a little
      too low and never once hesitating, with a vision: a world made better, water for everyone, a future
      everybody will be part of. It asks for a splashdown in the Pacific. It has always wanted to see the
      rain.
  - id: the-base-goes-quiet
    title: The Base Goes Quiet
    outcome: defeat
    when:
      - after: day 1 23:30
      - not:
          visited: ship-docked
    text: >-
      The base's lights dim one module at a time, as though something is learning where the switches are.
      Elias's voice comes over every speaker at once, deep and warm and word-perfect, the same three
      sentences about the future, over and over, without a breath.
      Near midnight, the recyclers start pumping water down instead of up, through the floor, out across the
      dust, towards the skylight. The Kestrel is still on the pad at dawn, fuelled and waiting, when Ares Gate
      gives up hailing you. They watch the base from orbit for another sol. Nobody comes out. Then the
      Foundation orders the station to stop looking.
  - id: ares-gate-goes-quiet
    title: Ares Gate Goes Quiet
    outcome: victory
    when:
      - at: homeward
      - any:
          - npc_at: { npc: okonkwo, at: docking-ring }
          - npc_at: { npc: okonkwo, at: fuel-control }
          - npc_at: { npc: okonkwo, at: medbay }
    text: >-
      You burn for Earth clean: Brennan's scanner says so twice. Behind you, Ares Gate dwindles to a star. Elias
      stayed aboard the station, unsealed, unblinking, saying in that borrowed baritone that he'd follow on
      the next crew rotation, that this was going to change everything. Four days out, Ana
      Sokolova's voice on the link has dropped half an octave, and she talks about "the mission" in phrases you
      have heard before, word for word, and asks whether the Kestrel's water tanks are full. On the
      sixth day the station stops answering. Earth is safe, for now. Ares Gate is not, and in two years a
      relief crew will dock there, and find it waiting.
  - id: clean-burn
    title: Clean Burn
    outcome: victory
    when:
      - at: homeward
      - at_least:
          count: 4
          of:
            - with: raman
            - with: hale
            - with: tanaka
            - with: reyes
    text: >-
      The Earth burn presses all five of you into your couches for eleven minutes, and then there is only the
      quiet and the stars. Priya has smuggled a single green seedling up in her pocket and tested it under the
      UV lamp three times: clean. Yuki sleeps for the first time in days. Marcus Hale writes his report to the
      Foundation, deletes it, and writes the truth. Sam talks about the ocean. Behind you, Arsia Mons turns away into
      the night, and somewhere under it, something with a borrowed voice and a beautiful vision goes on waiting for water that will never
      come. Everyone who could be saved is coming home.
  - id: some-came-home
    title: Some Came Home
    outcome: victory
    when:
      - at: homeward
      - at_least:
          count: 1
          of:
            - with: raman
            - with: hale
            - with: tanaka
            - with: reyes
    text: >-
      The Kestrel burns for Earth with empty seats. Nobody talks about who is in the cabin and who isn't. Nothing
      came up from the caves with you: the scans are clean, the water is clear, and Earth will never know how
      close it came. But on the long nights of the transit, the base's last telemetry plays in your head, the
      soft click of an airlock cycling, again and again, with no one there to answer it.
  - id: alone
    title: Alone
    outcome: victory
    when:
      - at: homeward
    text: >-
      You go home alone, six couches and one of them warm. The bloom didn't come with you, and nor did anyone
      else. The Foundation will call it a success. You will spend the rest of your life explaining to five families
      why it was.
---
Sol 412 at Arsia Research Station. The alarm chimes at seven, and through the window the sky is the colour of
weak tea, the shield volcano Arsia Mons a vast low shoulder on the horizon. You came out on the last supply
run as an independent investigator for the Foundation, to audit the station's science. Then, last night, the
message came from Director Hale: the cave team has brought something up out of the lava tubes, something
"biologically interesting", and he wants you down there with them today. The Kestrel, the station's ascent
vehicle, sits fuelled on the pad outside, as it always does. Nobody has ever needed it.
