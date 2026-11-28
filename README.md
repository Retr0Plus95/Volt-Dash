# Volt Dash

An arcade game on a live circuit board. You are the current. Two modes:

- **Run** (landscape): ride the board to the beat. Hold or tap to jump over IC pins, onto chips and resistors, launch
  off transistors, flip polarity onto the VCC rail, fly through capacitor sections. 11 circuits with fixed courses,
  and **seeded runs**: five sections that get harder, a parts drawer after each (12 parts, 2 sets, one cursed part),
  a parts catalogue, seed codes to share and a daily seed.
- **Trace** (portrait): pulse through the gaps between the parts. 11 levels, Endless and a Daily board.

Plays in any browser on phones and computers, offline once loaded. No server, no tracking, no third-party requests.

## Play

Open `index.html` in a browser. **Run**: hold or tap (or **Space**) to jump. **Trace**: tap, click or press
**Space** to pulse up. **P** pauses, **M** mutes.

## Files

`index.html`, `style.css`, `game.js` (the game), `sw.js` (offline), `manifest.webmanifest` and `icons/` (install to
home screen), `fonts/` (Chakra Petch, SIL Open Font License), `.htaccess` (security headers). Putting it on a
subdomain, and the security review: **[DEPLOY.md](DEPLOY.md)**.

## Run mode

Courses are strung together from patterns by a seed, so the same seed is always the same board. Each circuit's class
picks the patterns, speed and spacing; each circuit has its own beat. Parts from the drawer stack: double jump,
slower falls, higher jumps, a shield per section, hover, slow time near pins, a magnet for batteries, a fuse, more
points; sets (three diodes: Bridge rectifier; magnet and capacitor: LC tank) add bonuses.

## Trace mode

## Trace levels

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

`node tools/run-check.js [seeds]` proves every Run circuit and a set of random seeds can be finished (a solver
plays them without any parts) and that seed codes read back; screenshots in `shots/run/`.
`node tools/fuzz.js [seconds]` clicks, taps, holds, types hostile seeds and plants hostile saves for a while on three
screen sizes and fails on any error. `node tools/build-site.js && node tools/site-check.js` builds and checks the site.

`node tools/levels-check.js [tries]` has the bot play every level and checks each can be finished (the Tesla coil
is meant to be beyond the bot most of the time); screenshots in `shots/levels/`.
`node tools/bot-check.js [runs]` plays the game headlessly with a bot pilot in Chromium (Playwright), saves
screenshots to `shots/` and fails on any page error or if the daily board is not repeatable.
