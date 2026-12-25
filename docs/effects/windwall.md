# Windwall

- **The idea.** A mirrored facade at dusk whose thousands of hinged plates hold the sunset between them, and lose it wherever the wind lifts them.
- **In the first three seconds.** Scale and light at once: a wall running away down the street with a whole sunset broken into tiles across it, and gusts travelling through as bands of blue and lamplight.
- **What the pointer does.** Your hand is wind. The flaps under it lift, turn from sunset to night blue and let warm light out from behind; move and the gust drags after you, press and a ring of opening flaps runs off along the wall.
- **Where a headline would sit.** The lower left, far down the street, where the flaps are small, dark and hazy.
- **Its nearest neighbour.** Truchet, the other field of small repeated parts that answers in waves. Truchet is a flat diagram of light; here the parts are metal plates in perspective that show only what they reflect.
- **What could ruin it.** Thousands of small mirrors could shimmer, so each has a soft pressed belly, the city they reflect is drawn large and soft, and haze takes the far end. It is one pass that walks nine cells at most.

## Implementation

A wall of mirrors shows the wind as light: tilt a flap by a few degrees and it stops looking at the horizon and starts looking at the sky.

The wall is the plane z = 0 with one flap to a cell, and the camera looks along it from the street. A ray enters the slab a flap could swing through, then steps from cell to cell the way a voxel traversal does. In each it intersects the plate at that flap's current angle and adds what it finds under what is already there, weighted by how much of the pixel the plate covers, so edges stay smooth without extra samples. From outside, the plate is polished metal with a pressed belly, a small random lean and faint brushing; its normal reflects the view into a function that draws the sky from ember to blue, two rows of roofs and a wet road. From below it is satin, lit by the tube behind it. The swing is a function of the cell alone: torn gusts with a sharp front, flutter, a Gaussian lift under the hand that trails its motion, and a ring from the last press.

- single pass · perspective ray to the wall, a short walk through the cells a flap could reach, ray and plate hits composited front to back, reflection of a procedural dusk street, lamps in the gaps
