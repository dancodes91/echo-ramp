import { mapSize } from '../content';

/** Stylised continent outlines. Dots are generated once, not a geographic dataset. */
const CONTINENTS: Array<Array<[number, number]>> = [
  [
    [78, 86],
    [150, 48],
    [214, 72],
    [236, 128],
    [188, 176],
    [128, 188],
    [86, 156],
    [64, 118],
  ],
  [
    [168, 204],
    [214, 196],
    [252, 236],
    [236, 318],
    [188, 336],
    [156, 276],
  ],
  [
    [348, 78],
    [418, 62],
    [452, 104],
    [408, 136],
    [352, 124],
  ],
  [
    [356, 156],
    [430, 146],
    [474, 206],
    [448, 286],
    [384, 304],
    [342, 232],
  ],
  [
    [468, 64],
    [620, 52],
    [708, 96],
    [676, 164],
    [548, 168],
    [476, 128],
  ],
  [
    [524, 178],
    [576, 170],
    [594, 232],
    [544, 248],
    [514, 214],
  ],
  [
    [632, 248],
    [692, 242],
    [708, 282],
    [646, 292],
  ],
];

function inside(x: number, y: number, poly: Array<[number, number]>) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.0001) + xi;
    if (crosses) {
      hit = !hit;
    }
  }
  return hit;
}

export function worldDots(step = 16): Array<[number, number]> {
  const dots: Array<[number, number]> = [];
  for (let y = 40; y < mapSize.height - 24; y += step) {
    for (let x = 48; x < mapSize.width - 24; x += step) {
      if (CONTINENTS.some((shape) => inside(x, y, shape))) {
        dots.push([x, y]);
      }
    }
  }
  return dots;
}
