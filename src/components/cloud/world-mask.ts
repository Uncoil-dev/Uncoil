// A 360 x 134 land mask of the world for the region map. Equirectangular, longitude -180..180 and
// latitude 76N..58S (Antarctica and the far north are cropped), rasterised once from Natural
// Earth's public-domain 1:50m land outlines. Each row is run lengths in base 36, alternating sea
// and land, starting with sea.

export const MAP_NORTH = 76;
export const MAP_SOUTH = -58;

const RUNS = [
  "1r b 6 2 2 2 2 5 1 6 m 13 25 5 r o n 8 1 1 x",
  "1m 1 7 2 o 1 u 11 24 3 s o 1 1 1v",
  "1k 8 a 1 4 3 3 4 3 2 2 7 l z 23 3 o q 1 a 6 2 1 1 d 2 11",
  "1j 6 1 9 1 3 4 4 2 1 4 4 1 4 4 2 j y 23 2 e 4 2 1 3 1 1 1c c 3 1 1 y",
  "3 9w 1",
  "k 8 2 1 x d 7 4 3 k f r 1 1 1 1 1a 2 1 5 10 6 1 2e k",
  "h o 7 6 1 1 1 2 4 f 4 1 2 4 6 2 6 a d 2 1 r 15 g r 4 4 5 1 2n 2 7 2",
  "2 5f l 6 2 7 1 1 d 1 4 1 3 1 2u",
  "5 5a q 3 1 3 o 2 2y",
  "9 54 k 2 6 3 3s",
  "1 3 4 55 9 3 a 5 3w",
  "6 1 c 21 2 4 4 2 3 8 e b i 8 p a 3 b 2 3y 1",
  "j 1z 4 2 c 7 e a l 2 q c 2 4d 1",
  "f 20 9 2 4 1 8 2 h 8 1c c 3 3y 1 d 1 1 1",
  "e 20 g 6 n 7 1b c 5 3r 3 2 2 9 7",
  "f d 1 3 2 1f h 8 o 3 1c d 4 4 1 1 1 3i 7 6 1 2 9",
  "i 8 2 1 c 18 h 8 5 1 1x e 6 2 1 3d 1 1 1 3 5 3 h",
  "n 3 1 1 g 17 f a 1 4 1m 1 a 3 2 6 7 39 i 3 i",
  "m 2 2 1 h 17 g f 1k 4 e 5 1 1 3 1 1 38 h 6 h",
  "k 2 n 1 2 18 b f 1k 3 b 3 2 4 4 39 i 7 h",
  "j 1 q 1c 9 h 1j 3 a 4 1 1 7 37 k 6 i",
  "1e 1c 2 m 1d 4 1 3 a 1 6 3 1 39 j 5 j",
  "1b 1 2 1c 3 n 1a 4 3 3 7 3q 1 1 d 4 k",
  "1c 1 3 1a 3 n 1a 4 2 6 3 3u d 2 m",
  "1g 1c 1 n 1g 5 3 3t 1 1 d 2 m",
  "1g 1w 3 1 1g 1 5 3u 2 2 10",
  "1h 2 1 1l 3 2 4 2 1 1 1i 3w 2 2 10",
  "1j 1 1 1i 1 4 5 5 1e 40 2 1 11",
  "1k 1n 9 1 1 1 1f 3x 3 1 11",
  "1k 1n 4 1 1m 12 2 b 4 2d 4 1 11",
  "1k 1r 1o e 1 g 3 2 3 a 5 2c 17",
  "1k 1k 2 2 1r d 3 e 9 9 4 2d 6 1 11",
  "1k 1i 1q 3 3 9 3 4 3 b c 8 3 2c 6 4 z",
  "1k 1h 1q c 8 3 4 a e 6 5 26 9 1 1 2 10",
  "1k 1h 1q b b 3 3 9 4 4 5 8 5 24 1e",
  "1k 1e 1t a 7 2 5 2 2 5 2 2 1 l 3 1w 1 7 b 2 12",
  "1k 1e 1t 9 8 2 6 1 3 3 3 n 4 1u 2 2 2 3 c 2 12",
  "1l 1a 1 1 1u 9 g 1 4 3 3 m 5 1s 7 3 c 1 13",
  "1m 1a 1v 8 e 2 7 1 4 m 5 1t 1 2 5 2 a 2 13",
  "1m 1a 1y 1 6 a i 1 2 2 2 2d 5 3 7 5 13",
  "1n 19 1y 1 4 c p 2c 6 3 5 7 13",
  "1o 17 1y h q 2c b 6 17",
  "1q 13 1z j o 2e 9 4 1a",
  "1r 11 1z o 5 3 c 2e 9 2 1c",
  "1r 2 1 x 1z q 4 7 7 2g 8 1 1d",
  "1s 1 2 w 1z t 1 2t 1n",
  "1t 2 1 h 4 1 7 2 1z 1m 3 1z 1m",
  "1u 1 1 f e 2 1y 1n 3 1y 1n",
  "1t 3 1 e e 3 1v 1b 2 d 4 1w 1n",
  "1v 2 1 d f 2 1u 1c 2 e 7 1r 1o",
  "1w 1 2 c g 1 1t 1e 2 d 9 1p 1o",
  "1w 2 2 a 2b 1e 2 f 3 2 a 1f 3 1 1m",
  "1y 1 2 9 2a 1g 3 k 9 1d 3 1 1n",
  "22 8 e 1 1 3 1r 1g 3 l a 18 6 1 1n",
  "23 7 9 1 9 2 1o 1i 2 k b 2 1 e 5 g 2 1 1x",
  "22 9 7 3 9 3 1n 1h 3 j e e 6 e 21",
  "o 1 1e 9 5 4 e 3 1i 1h 4 h f c 9 c 3 2 1x",
  "24 9 2 5 e 6 1g 1i 3 g g b a c 3 1 1y",
  "27 d 20 1j 3 d i a c c d 2 1m",
  "29 b 20 1j 4 a k 9 c 2 2 a c 2 1m",
  "2f 9 1v 1l 3 9 m 6 i b b 1 1n",
  "2g 9 1u 1m 2 6 p 6 i b c 1 1m",
  "2j 5 1v 1n 1 4 s 5 i 2 1 8 b 1 2 1 1k",
  "2l 3 1v 1o w 5 j 1 2 7 1z",
  "2m 2 b 1 2 1 1h 1n 7 1 p 4 j 1 3 6 d 1 2 1 1i",
  "2m 3 7 a 2 1 1c 1n 1 6 p 4 i 1 5 3 g 1 1k",
  "2o 1 3 1 3 4 1 a 1b 1t p 3 1 1 h 1 6 1 c 1 1p",
  "2p 3 2 i 1b 1r r 1 2 1 h 2 n 3 1i",
  "2r 1 2 j 1b 1q u 2 h 1 m 1 1 3 1h",
  "2v j 1b e 1 19 v 2 i 2 e 2 6 2 1i",
  "2v o 17 a 5 18 1a 1 4 3 d 3 1p",
  "2v p 18 1 d 1 2 13 1c 2 3 2 b 4 1q",
  "2v q 1p 11 1e 2 2 2 a 4 1r",
  "2u r 1p 10 1g 2 2 2 7 7 1q",
  "2t t 1o y 1j 3 1 1 5 9 1q",
  "2s t 1o y 1k 4 6 9 3 3 1k",
  "2s w 1l x 1m 3 6 9 9 1 4 1 1b",
  "2r 10 1i x 1n 3 6 7 2 3 a 2 1a",
  "2r 11 1i v 1o 5 4 7 2 3 e 5 13",
  "2r 16 1e t 1q 4 8 2 3 1 1 1 4 1 3 1 2 b 10",
  "2r 17 1e r 1s 3 u 9 z",
  "2r 1a 1b r 1t 2 w 8 4 2 s",
  "2s 19 1b r 1v 2 q 1 4 8 8 1 o",
  "2s 19 1c q 1w 6 p 9 x",
  "2t 18 1c q 24 1 1 1 2 1 2 1 2 1 d 3 3 2 w",
  "2u 16 1d r 2c 1 m 2 v",
  "2u 16 1e q 32 1 t",
  "2v 14 1f q 2i 1 1 1 9 1 11",
  "2v 13 1f s 8 1 29 6 5 1 11",
  "2w 11 1g s 7 2 28 6 6 2 10",
  "2w 11 1f t 7 2 24 2 2 6 6 3 z",
  "2x 10 1f t 6 3 23 b 5 4 z",
  "2z y 1f s 4 6 21 f 3 4 z",
  "31 w 1f q 6 5 21 i 1 5 y",
  "32 u 1g p 7 5 21 o y",
  "32 u 1h m 9 5 20 q x",
  "32 u 1h m 9 5 1x v v",
  "32 t 1j l 8 5 1v y g 1 e",
  "32 s 1k m 7 5 1u 10 u",
  "32 p 1n l 9 4 1u 11 t",
  "31 o 1q k 9 3 1u 13 s",
  "31 n 1r i c 1 1w 13 r",
  "31 m 1s i 28 14 r",
  "31 n 1r i 29 13 r",
  "31 m 1t g 2b 13 q",
  "31 l 1v e 2c 12 r",
  "30 m 1v e 2c 12 r",
  "30 k 1y c 2e 11 r",
  "31 j 1y b 2f a 8 i s",
  "30 j 1z 9 2g 9 b 2 1 d t",
  "30 e 1 3 21 1 2o 3 g 1 1 e t",
  "2z g 5g b n 1 6",
  "2z g 5h a o 1 5",
  "2y h 5h a p 1 4",
  "2y g 5l 1 1 2 s 3 2",
  "2z b 6k 3 3",
  "2y c 6l 2 3",
  "2y 9 5u 3 o 4 4",
  "2z 9 5t 3 n 3 6",
  "2z 8 5v 1 n 3 7",
  "2z 8 6h 3 9",
  "2y 7 6i 4 9",
  "2x 8 6j 2 a",
  "2y 8 6u",
  "2x 8 6v",
  "2x 7 6w",
  "2x 6 6x",
  "2y 5 9 2 6m",
  "2y 5 6x",
  "2z 2 1 2 6w",
  "32 4 t 1 60",
  "a0",
  "a0",
  "a0",
] as const;

export const MAP_W = 360;
export const MAP_H = RUNS.length;

const LAND = new Uint8Array(MAP_W * MAP_H);
RUNS.forEach((row, y) => {
  let x = 0;
  row.split(" ").forEach((run, i) => {
    const n = parseInt(run, 36);
    if (i % 2) LAND.fill(1, y * MAP_W + x, y * MAP_W + x + n);
    x += n;
  });
});

/** Whether a map cell is land. Cells outside the map are sea. */
export function isLand(x: number, y: number) {
  return y >= 0 && y < MAP_H && x >= 0 && x < MAP_W && LAND[y * MAP_W + x] === 1;
}

/** A latitude and longitude as a fractional map cell. */
export function toMapCell(lat: number, lon: number) {
  return { x: ((lon + 180) / 360) * MAP_W, y: ((MAP_NORTH - lat) / (MAP_NORTH - MAP_SOUTH)) * MAP_H };
}
