// "Alpenring": a compact circuit in an alpine valley. Edit the points to reshape the track; everything
// else (road, curbs, gravel traps, barriers, terrain, scenery) is generated from them.
//
// points: [x, z, height] in metres, in driving order. Driving starts along +X on the main straight.
export const LAYOUT = {
  width: 12,
  points: [
    [-160, 0, 0], [-40, 0, 0], [60, 0, 0.5], [130, 0, 1.2],
    // T1: hairpin right
    [172, 6, 1.8], [192, 32, 2.2], [182, 60, 2.5], [152, 68, 2.8],
    [110, 64, 3.2],
    // T2-T3: chicane
    [86, 72, 3.6], [62, 62, 3.8], [36, 70, 4.0],
    [5, 82, 4.5],
    // T4: long left sweeper, climbing
    [-30, 96, 5.2], [-52, 124, 6.0], [-52, 158, 7.0],
    // T5: right, over the crest
    [-70, 190, 7.6], [-104, 204, 8.0],
    // T6: tightening left
    [-145, 202, 7.6], [-172, 180, 7.0], [-180, 146, 6.0],
    // fast downhill run
    [-192, 104, 4.4], [-202, 62, 2.6],
    // T7: last corner onto the straight
    [-200, 28, 1.2], [-186, 8, 0.4],
  ] as [number, number, number][],
  curbs: {
    /** Curb on the inside of any corner tighter than this radius (m). */
    insideRadius: 110,
    /** Curb on the outside, at the exit, of corners tighter than this. */
    outsideRadius: 75,
    exitLength: 18,
    width: 1.3,
  },
  gravel: {
    /** Gravel trap outside corners tighter than this radius (m). */
    radius: 55,
    before: 15,
    after: 35,
    width: 20,
  },
  /** Grass run-off (m) beyond the curb line where there is no gravel, before the wall. */
  runoff: 9,
  /** Lap distance ranges [from, to] (m) with no gravel (start straight, pits). */
  noGravel: [[-30, 300]] as [number, number][],
  /** Start / finish line and the grid (lap distance, m). */
  startLine: 70,
  gridSlots: 8,
};
