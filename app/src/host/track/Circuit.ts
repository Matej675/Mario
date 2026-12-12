// The race track: assembles the spline, terrain, road, barriers and scenery, and answers the game's
// questions about it (surface under a wheel, grid positions, where to put the car back).
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { SurfaceId } from '../../config/handling';
import type { Preset } from '../../config/graphics';
import type { Assets } from '../assets/Assets';
import type { Track } from './TestPad';
import { TrackSpline, type TrackQuery } from './TrackSpline';
import { Terrain } from './Terrain';
import { buildRoad, addRoadPhysics } from './RoadMesh';
import { wallRuns, buildWalls, addWallPhysics } from './Barriers';
import { Scenery } from './Scenery';
import { LAYOUT } from './layout';
import { loadGroundTextures, terrainMaterial, roadMaterial, edgeMaterial, wallMaterial } from '../render/GroundMaterials';

export class Circuit implements Track {
  readonly group = new THREE.Group();
  readonly spline = new TrackSpline();
  readonly terrain: Terrain;
  scenery!: Scenery;
  spawn: { pos: THREE.Vector3; yaw: number };
  private q: TrackQuery = { i: 0, s: 0, lateral: 0, dist: 0, y: 0 };
  private materials: THREE.MeshStandardMaterial[] = [];

  constructor() {
    this.terrain = new Terrain(this.spline);
    this.spawn = this.gridSlot(0);
  }

  async build(assets: Assets, world: RAPIER.World, scene: THREE.Scene, preset: Preset): Promise<void> {
    const t = this.spline;
    const T = await loadGroundTextures(assets, preset.anisotropy);
    const noTile = preset.antiTiling;
    const terrainMat = terrainMaterial(T, this.terrain.splat, new THREE.Vector2(this.terrain.cx, this.terrain.cz), noTile);
    const roadMat = roadMaterial(T, { half: t.half, length: t.length, startLine: LAYOUT.startLine, gridSlots: LAYOUT.gridSlots }, noTile);
    const edgeMat = edgeMaterial(T, t.length, noTile);
    const wallMat = wallMaterial(T);
    this.materials = [terrainMat, roadMat, edgeMat];

    this.terrain.build(terrainMat, scene);
    this.terrain.addPhysics(world);

    const road = buildRoad(t);
    const roadMesh = new THREE.Mesh(road.road, roadMat), edgeMesh = new THREE.Mesh(road.edges, edgeMat);
    roadMesh.receiveShadow = edgeMesh.receiveShadow = true;
    this.group.add(roadMesh, edgeMesh);
    addRoadPhysics(world, road);

    const runs = wallRuns(t);
    const walls = new THREE.Mesh(buildWalls(t, runs), wallMat);
    walls.castShadow = walls.receiveShadow = true;
    this.group.add(walls);
    addWallPhysics(world, t, runs);
    scene.add(this.group);

    this.scenery = new Scenery(t, this.terrain, scene);
    await this.scenery.build(assets, world, runs, { treeDensity: preset.treeDensity });
  }

  /** Graphics preset changed after loading. */
  applyPreset(p: Preset): void {
    for (const m of this.materials) { m.defines = p.antiTiling ? { NO_TILE: '' } : {}; m.customProgramCacheKey = () => m.name + (p.antiTiling ? '+nt' : ''); m.needsUpdate = true; }
    this.scenery?.setTreeDensity(p.treeDensity);
  }

  /** Start position `slot` (0 = pole). Staggered two by two, matching the boxes painted on the road. */
  gridSlot(slot: number): { pos: THREE.Vector3; yaw: number } {
    const side = slot % 2 === 0 ? -1 : 1;
    const s = LAYOUT.startLine - 6 - slot * 8 - side * 2 - 2.4;
    return this.placeAt(s, side * 2.8);
  }

  private placeAt(s: number, lateral: number): { pos: THREE.Vector3; yaw: number } {
    const t = this.spline, i = t.idx(Math.round(s));
    const x = t.px[i] + t.rx[i] * lateral, z = t.pz[i] + t.rz[i] * lateral;
    return { pos: new THREE.Vector3(x, t.py[i] + 0.62, z), yaw: Math.atan2(-t.fx[i], -t.fz[i]) };
  }

  surfaceAt(x: number, z: number): SurfaceId {
    const t = this.spline, q = t.query(x, z, this.q);
    if (q.dist === Infinity) return 'grass';
    const edge = t.half + LAYOUT.curbs.width;
    if (q.dist <= t.half) return 'asphalt';
    const left = q.lateral < 0;
    if (q.dist <= edge) return (left ? t.curbL : t.curbR)[q.i] ? 'curb' : q.dist < t.half + 0.8 ? 'asphalt' : 'grass';
    const g = left ? t.gravelL[q.i] : t.gravelR[q.i];
    if (g > 0 && q.dist <= edge + g) return 'gravel';
    return 'grass';
  }

  /** Back on the track at the nearest point, pointing the way the race goes. */
  resetPoint(x: number, z: number): { pos: THREE.Vector3; yaw: number } {
    const t = this.spline, q = t.query(x, z, this.q);
    if (q.dist === Infinity) return this.spawn;
    return this.placeAt(q.s, THREE.MathUtils.clamp(q.lateral, -(t.half - 2.5), t.half - 2.5));
  }

  update(camPos?: THREE.Vector3): void { if (camPos) this.scenery?.update(camPos); }
}
