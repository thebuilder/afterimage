# Moiré

- **The idea.** Two transparent discs of fine rings where the picture you see is the interference between them and not on either disc.
- **In the first three seconds.** Crisp, coloured and precise: cobalt and vermilion acrylic glowing on a light table, with broad dark fringes already turning slowly through both.
- **What the pointer does.** The pointer slides the top disc, and moiré magnifies the motion, so a hand moving a few centimetres reshapes the whole figure. A press dents the acrylic, and a target of new fringes springs open under the finger.
- **Where a headline would sit.** The empty light table on the left. The discs are pinned right of centre.
- **Its nearest neighbour.** Overprint, the other effect about inks layered on a light ground. Overprint is a printed picture with misregistered colours; here nothing is drawn at all, and the only picture is what two simple patterns make between them.
- **What could ruin it.** Fine rings alias into false moiré of the screen's own, so every line is box-filtered over its pixel footprint. Two flat discs could look like a diagram, so they are objects: tinted acrylic with glowing cut edges, a degree scale, brass pins and shadows of their own rings on the table.

## Implementation

Moiré is a magnifier for motion: shifting one pattern by a single line width moves every fringe by a whole fringe, so a tiny input reads as a big, smooth change.

Each disc's rings are a square wave in the distance to its centre divided by the pitch. Instead of thresholding, the shader integrates the wave over the pixel's footprint: the difference of the wave's running integral at either side divided by the width. Up close that gives crisp antialiased edges; where rings fall below a pixel it settles to an even tone, so the screen grid never adds its own moiré. The same integral with a wider footprint draws the soft shadows of the rings on the table. Table light is multiplied by the lower ink and acrylic, then by the upper, so overlapping lines go nearly black and fringes appear where the sets fall in and out of step. The rings cover half of every cycle, which is where the fringes are strongest. The dye carries light sideways and lets it out at the cut edges, which glow. A press pushes the upper rings aside round the finger, on a spring that overshoots as it lets go. The top disc is drawn a hair out of scale, which adds circular fringes to the hyperbolic ones the offset makes.

- cpu · disc layout from aspect; top disc follows the pointer at a fraction of its travel on a stiff, slightly underdamped spring, or a slow loop when idle; a springy dent under a press
- fragment · light table with the shadows of both ring sets, two box-filtered ring discs multiplied through tinted acrylic, glowing cut edges, graduated margin, brass pins, window sheen
