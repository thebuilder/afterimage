# Cloudburst

- **The idea.** A busy city square seen from high up, and your hand is the rain: wherever the shower goes, umbrellas burst open.
- **In the first three seconds.** Low sun rakes a wave-patterned square, people cross it with long shadows, and a shower drifts through them. Behind its edge colours pop open one after the other, and the stone it leaves turns dark and shines.
- **What the pointer does.** The shower is where your hand is, at once. People feel it, lift their umbrellas and open them, those without one run for it with a bag over their head, pigeons take off. Press and it pours. Move on and the square dries, and the umbrellas fold again.
- **Where a headline would sit.** Over the open paving at the lower left.
- **Its nearest neighbour.** Starlings and Shoal are flocks you scatter. Here every figure is somebody with somewhere to go, and answers the weather with a colour.
- **What could ruin it.** People like game pieces, sliding or all in step. So they walk with knees and elbows, each at a pace of their own, avoid one another, stop to talk, and share an umbrella when one of two has forgotten theirs.

## Notes

- `square.ts` holds the square in metres: the house, kiosk, fountain and lamps as one mesh, and the circles people walk round. The eye never moves, so the paving is drawn once per picture size into two textures and only lit, wetted and mirrored each frame.
- A small map of the ground remembers what is wet. Its other two channels say how hard it rains and how much cloud there is, and people and walls read the weather from it. Working it out again per pixel is slower.
- `crowd.ts` has no DOM and no three.js in it, so it runs in node. Test it there for people who get nowhere: the arches jammed in several ways before they became one way in and the next one out. Someone with company never uses them, and everybody comes and goes behind a pillar.
- Bodies face the way they have been going lately, not their last sidestep, or the whole crowd trembles.
- Walking, umbrellas and wings are posed in the vertex shader from eight numbers per person. The umbrella opens on a spring.
- The mirrored picture in the puddles is drawn at about half the height, so a colour stays at the feet of whoever carries it. At full height the reflections lie metres away and read as spilled paint.
- Wet stone: keep the black and white of the waves apart, let a few stones catch the sun, and put clear reflections only in the puddles. One even film reads as mud or fog.
- Folds and plaster read the noise at a fixed blur (`textureLod`). Its anisotropic filter on hundreds of small, steep shapes cost about a quarter of the frame.
- Shadows and the mirrored picture take turns, one per frame.
