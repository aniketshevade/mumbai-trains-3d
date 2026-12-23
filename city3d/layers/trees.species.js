// The trees of Mumbai, shared by the worker (colours, sizes) and the models (crown lumps). Heights in metres for the nominal tree.
export const S = { rain: 0, banyan: 1, peepal: 2, gulmohar: 3, copper: 4, mango: 5, coconut: 6, royal: 7, ashoka: 8, mangrove: 9, teak: 10, mixed: 11, shrub: 12 };
// h nominal height; r crown radius, lo/hi crown bottom/top; tint: December leaves, dusty; leaf: atlas tile (0 broad, 1 fine, 2 long, 3 frond)
export const SPECIES = [
  { h: 11, r: 7.2, lo: 5.2, hi: 11, tint: [104, 128, 56], leaf: 1 },     // rain tree: a wide flat umbrella
  { h: 10, r: 6.6, lo: 3.2, hi: 10, tint: [68, 98, 46], leaf: 0 },       // banyan: broad, dark, roots hanging
  { h: 11, r: 4.6, lo: 3.8, hi: 11, tint: [124, 142, 62], leaf: 0 },     // peepal: light, airy
  { h: 9, r: 5.6, lo: 5.0, hi: 9, tint: [106, 132, 54], leaf: 1 },       // gulmohar
  { h: 9, r: 4.6, lo: 3.4, hi: 9.2, tint: [84, 112, 44], leaf: 1 },      // copper pod
  { h: 9, r: 4.4, lo: 2.2, hi: 9, tint: [58, 90, 44], leaf: 2 },         // mango
  { h: 11, r: 4.0, lo: 8.4, hi: 12.4, tint: [118, 140, 58], leaf: 3 },   // coconut
  { h: 12, r: 3.2, lo: 9.6, hi: 13.4, tint: [92, 122, 58], leaf: 3 },    // royal palm
  { h: 10, r: 1.25, lo: 1.0, hi: 10.2, tint: [62, 94, 42], leaf: 2 },    // ashoka
  { h: 4, r: 3.4, lo: 0, hi: 4, tint: [66, 98, 58], leaf: 0 },           // mangrove
  { h: 10, r: 3.6, lo: 3.0, hi: 10, tint: [94, 108, 52], leaf: 0 },     // teak, going yellow
  { h: 10, r: 4.4, lo: 2.8, hi: 10, tint: [92, 114, 48], leaf: 0 },      // mixed forest
  { h: 2, r: 1.5, lo: 0, hi: 2, tint: [112, 122, 60], leaf: 0 },         // shrub
];
