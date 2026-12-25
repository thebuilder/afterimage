# Thermochrome

- **The idea.** A black thermochromic film that holds the heat of a touch as colour, blooming through the spectrum where it is warmed and fading back to black as it cools.
- **In the first three seconds.** Crushed black foil full of broken window light, then an unseen palm presses flat and lifts, leaving a handprint in vivid nested bands, creases and all, that slowly cools from violet to rust and is gone.
- **What the pointer does.** The pointer is a warm fingertip, and how long you linger is the colour. Press and a whole hand goes down where you are. Every mark cools back through the spectrum, so you are drawing with time.
- **Where a headline would sit.** The black film on the left. The unseen hand only presses right of centre, and everything it leaves fades to black, so the left stays clear.
- **Its nearest neighbour.** Misted, the other surface that remembers your touch. Misted wipes fog away to reveal a street behind; here nothing is revealed, the touch itself becomes the image, and its colour tells how warm and how recent it was.
- **What could ruin it.** A plain heat map would read as a thermal camera, so the film is an object: a crumpled metal foil whose every facet mirrors the room, with the colour lying in it. A cartoon hand would cheapen it, so the print has real proportions, pads, joints and palm lines, and blurs as the heat spreads.

## Implementation

Letting the film climb toward a skin temperature, instead of adding heat, means a press can be as long as you like: the print saturates at the colours of a hand and never burns out.

Heat lives in an rgba16float ping-pong buffer capped at 900 pixels on its long edge. Each frame it is mixed toward its neighbours, multiplied down by an exponential cooling term, and nudged to exactly zero. A fingertip deposits heat along the segment from the last pointer position, divided by the segment's length so slow strokes run hot, with a small floor so a swipe still shows. A palm is a distance field: three pads, four fingers that fan out of its knuckle arc, and a thumb leaving low on its side. A second function says how firmly the skin lies at each point, with the pads bulging and the joints, the heart and head lines and the hollow of the palm lifted clear; heat climbs toward skin temperature times that pressure. The present pass runs heat through thirteen stops and round the spectrum a second time at the top. The foil is crushed: Voronoi cells at three sizes each tip a slightly dished plane their own way, so every facet finds a different piece of the room, and the creases between them glint.

- cpu · pointer strokes joined only within one gesture; an unseen hand presses a palm on a timer while nobody touches, and a press lays one under the pointer
- fragment · heat step on a capped grid: diffusion, exponential cooling, segment-shaped fingertip deposit, palm print with pads, joints and palm lines
- fragment · crumpled foil from three sizes of Voronoi facet, each mirroring two windows and a lamp, stained by a thirteen-stop liquid crystal palette
