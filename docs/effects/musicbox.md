# Silent Night

- **The idea.** A music box that plays Silent Night from the real pins on its cylinder, and you turn it.
- **In the first three seconds.** A golden cylinder set with pins rolls against a steel comb in blue velvet. Teeth lift, slip and flash, and tree lights glow far behind.
- **What the pointer does.** The pins are the notes, so your hand plays the tune: slow, fast, backwards, or straight on the comb. You see why each note sounds.
- **Where a headline would sit.** The shaded velvet in the lower left, plain cloth in front of the brass plate.
- **Its nearest neighbour.** Rondo is a drawn sequencer, Side A plays a record and Carriage Return has keys. Here the score is a solid thing that you turn by hand.
- **What could ruin it.** Brass that looks like a toy, so it mirrors the machine around it; a tinny tone, so each tooth has the overtones of a real steel bar; and sound that starts by itself, so it waits for a press.

## Implementation

There is no player behind the music. The angle of the cylinder is the only clock, and a note sounds when its pin passes its tooth, so speed, rests and playing backwards need no code of their own.

Scratches spread a reflection but do not tear its outline, so the trace uses the plain surface and only the blur uses the scratched one.

- start · the carol as 172 pins on one turn of the cylinder, more pins for tunes that are not playing, a comb of 46 teeth, a gear train with a crank and a fan, and folded velvet
- each frame · the hand or the spring turns the cylinder; pins bend teeth, teeth slip and ring, and sweeping the comb plucks what you pass
- three.js · every metal traces its reflection against the cylinder, the comb, the bedplate and the velvet before it asks the room, over turned, lapped and swirled finishes
- sound · Web Audio tones built from the partials of a clamped steel bar, with the resonance of the box and a small room
- post · depth of field, edge smoothing, bloom, ACES tone mapping, sRGB and dither
