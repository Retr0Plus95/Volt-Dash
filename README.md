# Volt Dash

A one-tap arcade game on a live circuit board. You are the current: pulse through the gaps between real-looking
components without shorting the board. Plays in any browser on phones and computers; one self-contained `index.html`.

## Play

Open `index.html` in a browser. Tap, click or press **Space** to pulse up. **P** pauses, **M** mutes.

## Modes

- **Levels**: 11 real circuits in four classes. Reach each level's points to unlock the next.

  | # | Level | Circuit | Class | Points |
  |---|---|---|---|---|
  | 1 | Flashlight | Battery, switch and an LED | Easy | 40 |
  | 2 | Blinky | A 555 timer flashing an LED | Easy | 60 |
  | 3 | Night light | Light sensor switching a transistor | Easy | 80 |
  | 4 | Doorbell | A buzzer singing through an LC tank | Easy | 100 |
  | 5 | AM radio | A tuned coil pulling in a station | Normal | 120 |
  | 6 | Phone charger | A buck converter, 5 V at 3 A | Normal | 140 |
  | 7 | Guitar pedal | Op-amp fuzz with clipping diodes | Normal | 160 |
  | 8 | Arduino | A microcontroller on a 16 MHz clock | Normal | 180 |
  | 9 | Drone | Flight controller and motor drivers | Hard | 220 |
  | 10 | Electric car | The inverter driving a 400 V motor | Hard | 260 |
  | 11 | Tesla coil | Half a million volts, singing | Extreme | 300 |

  Each level has its own solder-mask colour, silkscreen artwork of its circuit, live clock signals and LEDs, and its
  own mix of parts and hazards. The class (`CLASSES` in `index.html`) sets speed, gap size, how often special gates
  come and how hard the quiz is. **Adding a level is one line in `LEVELS`.**
- **Endless**: the board travels through every circuit as you go, getting harder up to gate 45.
- **Daily circuit**: the same board for everyone each day.

## What's on the board

- **Volts and multiplier**: close passes (+1.6 V) and 9V batteries (+3 V) raise your volts; they drain slowly.
  4 V = ×2, 7 V = ×3, 10 V = ×4 points per gate.
- **Parts react as you pass**: resistors glow hot and drain 0.5 V (V = I×R) unless you pass close, capacitors
  add 0.8 V, coils pull the spark in with their magnetic field, chips light their pins.
- **Diodes**: cross the middle line going up. **Spark gaps**: one half arcs at a time; fly the quiet half.
  **Transistors**: touch the B pad to switch the gate on. **LC gates** swing. **Inductor zones** make the
  current lag behind your taps.
- **Circuit quiz**: a small schematic and a question (Ohm's law, then series, parallel, dividers, power); fly
  through the right answer for an overdrive boost that smashes through parts.
- **Capacitor pickups**: 5 absorb one short.
- **Daily circuit**: the same board for everyone each day, with a Copy score button.

## Tests

`node tools/levels-check.js [tries]` has the bot play every level and checks each can be finished (the Tesla coil
is meant to be beyond the bot most of the time); screenshots in `shots/levels/`.
`node tools/bot-check.js [runs]` plays the game headlessly with a bot pilot in Chromium (Playwright), saves
screenshots to `shots/` and fails on any page error or if the daily board is not repeatable.
