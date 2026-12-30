/**
 * Central configuration for Crossy City.
 * All tunable numbers and every colour used in the scene live here.
 */

/** Stylised low-poly palette (hex strings, converted to Color3 in world/materials.ts). */
export const PALETTE = {
  sky: '#9ad7f5',
  grass: '#8fd16a',
  grassDark: '#77bb55',
  road: '#4a4e5c',
  roadMarking: '#f5f1e3',
  roadMarkingYellow: '#ffd23f',
  sidewalk: '#d9d4c7',
  curb: '#b8b2a3',
  treeTrunk: '#8a5a3b',
  treeLeaves: '#4fb34a',
  treeLeavesLight: '#6fcf57',
  lampPost: '#3d4250',
  lampLight: '#fff3b0',
  bench: '#c7773f',
  bush: '#3f9a45',
  flowerRed: '#ff5a6e',
  flowerYellow: '#ffd23f',
  flowerWhite: '#fff7f0',
  plaza: '#e7dfcf',
  plazaDark: '#d3c5ad',
  plazaGrout: '#b9ad99',
  planter: '#a08f7c',
  fountainStone: '#cfd8dc',
  water: '#5ec8f0',
  hydrant: '#e53935',
  bin: '#4c8c6b',
  buildings: ['#ff8a65', '#4fc3f7', '#ffd54f', '#ba68c8', '#81c784', '#f06292', '#90a4ae'],
  buildingRoof: '#eceff1',
  window: '#e3f6ff',
  // Player outfit: warm, saturated colours that pop against grass and asphalt.
  playerSkin: '#f2c29b',
  playerHair: '#3b2416',
  playerShirt: '#ff3d57',
  playerPants: '#2f4fd8',
  playerShoes: '#fafafa',
  playerCap: '#ffb400',
  playerEyes: '#1d1d24',
  playerBlobShadow: '#10131c',
} as const;

export type MaterialKey = Exclude<keyof typeof PALETTE, 'buildings' | 'sky'>;

export const ENGINE_CONFIG = {
  antialias: true,
  /** Caps the device pixel ratio so high-DPI phones don't render at 3–4× resolution. */
  maxDevicePixelRatio: 2,
} as const;

export const CAMERA_CONFIG = {
  /** Offset from the focus point to the camera (behind, to the right and above). */
  offset: { x: 6, y: 16, z: -12 },
  /**
   * Framing: world units visible across the screen width in portrait and down the
   * screen height in landscape. The larger of the two wins, so framing changes
   * continuously as the aspect ratio changes (no jump at square).
   */
  portraitViewWidth: 11,
  landscapeViewHeight: 15,
  /** Where the player sits vertically on screen (0 = bottom edge, 1 = top edge). */
  playerScreenY: 0.32,
  /** Follow speed (1/s, exponential). Higher = tighter. */
  forwardDamping: 5,
  lateralDamping: 2.5,
  /** Sideways distance (tiles) the player can move before the camera pans. */
  lateralDeadZone: 1.5,
  minZ: 0.1,
  maxZ: 200,
} as const;

export const LIGHT_CONFIG = {
  hemisphericIntensity: 0.55,
  hemisphericGround: '#8a8fa8',
  directionalIntensity: 0.7,
  /** Direction the sun shines towards. */
  sunDirection: { x: -0.7, y: -1, z: 0.3 },
  shadowMapSize: 2048,
  /**
   * Half-size (world units) of the area that gets shadows, centred on the camera's view.
   * Fixed rather than fitted to every caster, so shadow resolution stays constant however
   * far the world extends.
   */
  shadowExtent: 26,
  /** How far back along its direction the sun sits from the view centre. */
  sunDistance: 50,
  shadowDarkness: 0.45,
} as const;

/**
 * Procedural world. Rows run along X; forward is +Z; row r covers z ∈ [r, r + 1].
 * The world is generated in segments (park, road, plaza) so the city stays coherent:
 * a road segment is always sidewalk → lanes → sidewalk.
 */
export const WORLD_CONFIG = {
  seed: 20261227,
  /** Rows per chunk. A chunk is the unit of mesh building and recycling. */
  rowsPerChunk: 12,
  /**
   * Rows kept generated ahead of / behind the furthest row reached. Ahead covers the
   * top corner of a tall portrait view (~27 rows) with margin. Behind covers the bottom
   * corner of a portrait view (~13 rows), camera lag, and the backward-step allowance.
   */
  rowsAhead: 36,
  rowsBehind: 22,
  /** Terrain slabs span x ∈ [-halfWidth, halfWidth]: wider than any camera view. */
  halfWidth: 36,
  /** Props and patterns are only placed within this |x|, where the camera can see them. */
  decorHalfWidth: 26,
  /** Columns from the playable edge to where side decoration (buildings, park) begins. */
  sideMargin: 1.2,
  /** Surface (top) heights per row kind. Slabs extend down to `slabBottom`. */
  heights: { park: 0, road: 0.02, sidewalk: 0.15, plaza: 0.07 },
  slabBottom: -0.25,
  /** Rows up to spawn.row + this are guaranteed open grass. */
  safeRowsAhead: 4,

  /** Weighted segment selection (relative weights; they need not sum to 100). */
  segmentWeights: { park: 45, road: 35, plaza: 20 },
  /** Longest run of consecutive segments of the same kind. */
  maxConsecutive: { park: 2, road: 2, plaza: 1 },
  /** Inclusive row-count ranges per segment kind. */
  parkLength: [2, 5],
  plazaLength: [2, 4],
  /** Weighted lane counts for road segments. */
  laneWeights: { 1: 15, 2: 45, 3: 20, 4: 20 },
  /** Chance a road segment gets a zebra crossing. */
  crossingChance: 0.5,
  /** Chance a park segment has buildings beside it instead of more park. */
  parkBuildingChance: 0.4,
  /** Obstacle-tile densities inside the playable band (decorative for now). */
  parkTreeDensity: 0.1,
  parkBushDensity: 0.05,
  plazaPlanterDensity: 0.05,
  plazaFountainChance: 0.3,
  /** Never more than this many obstacle tiles in one row. */
  maxObstaclesPerRow: 4,

  /** Building floors on each side. The right side is kept low so it never hides the player. */
  buildingFloors: { left: [2, 6], right: [1, 3] },
  floorHeight: 1.1,
  curbHeight: 0.15,
} as const;

/**
 * Tile grid shared by every grid-based system. Column = X, row = Z (+Z is forward).
 * Tile centres sit on half-integers so they line up with the grass checker tiles.
 */
export const GRID_CONFIG = {
  tileSize: 1,
  origin: { x: 0.5, z: 0.5 },
} as const;

export const PLAYER_CONFIG = {
  /** Starting tile: on the grass, just in front of the near sidewalk. */
  spawn: { col: 0, row: -6 },
  /** Lateral limits (inclusive), kept inside the visible area in portrait and landscape. */
  minCol: -7,
  maxCol: 7,
  /** How many rows the player may step back from the furthest row reached. */
  maxBackwardSteps: 3,
  /** Moves that can wait while a hop is in progress. */
  maxQueuedMoves: 1,
  hopDuration: 0.16,
  hopHeight: 0.4,
} as const;

/** Hop animation shaping. All timings except `landDuration` are fractions of a hop. */
export const PLAYER_ANIMATION = {
  /** Fraction of the hop spent crouching before take-off. */
  anticipation: 0.2,
  /** Vertical squash at the bottom of the crouch. */
  crouch: 0.18,
  /** Vertical stretch while rising. */
  stretch: 0.14,
  /** Seconds the landing squash lasts (after the hop, so it never delays movement). */
  landDuration: 0.12,
  landSquash: 0.14,
  /** Forward lean at take-off, radians. */
  lean: 0.22,
  armSwing: 0.9,
  legSwing: 0.45,
  /** Exponential turn speed (1/s). */
  turnDamping: 24,
  /** Idle breathing scale and speed. */
  idleBreath: 0.018,
  idleSpeed: 3.2,
  /** Ground shadow radius and how much it shrinks at the top of a hop. */
  blobRadius: 0.3,
  blobShrink: 0.35,
} as const;

/** Shared colours for vehicle parts that aren't paint. */
export const VEHICLE_PALETTE = {
  glass: '#33425e',
  tyre: '#24262d',
  chassis: '#3d4250',
  headlight: '#fff3b0',
  taillight: '#ff4b4b',
  cargo: '#f1f3f5',
  roof: '#f5f5f5',
} as const;

/**
 * Vehicle catalogue: dimensions (world units, 1 = one tile), paint colours, relative
 * spawn weight and speed factor. Lanes are 1 tile wide; vehicles fit inside them.
 */
export const VEHICLE_CONFIG = {
  car: {
    weight: 58,
    length: 1.5,
    width: 0.72,
    height: 0.62,
    wheelRadius: 0.14,
    speedFactor: 1,
    colors: ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#f78c2a', '#9b5de5', '#f2f2f2'],
  },
  van: {
    weight: 18,
    length: 1.85,
    width: 0.76,
    height: 0.95,
    wheelRadius: 0.15,
    speedFactor: 0.92,
    colors: ['#f2f2f2', '#4d96ff', '#6bcb77'],
  },
  bus: {
    weight: 10,
    length: 3.2,
    width: 0.84,
    height: 1.1,
    wheelRadius: 0.17,
    speedFactor: 0.75,
    colors: ['#ffb400', '#e63946'],
  },
  truck: {
    weight: 14,
    length: 2.9,
    width: 0.86,
    height: 1.15,
    wheelRadius: 0.17,
    speedFactor: 0.7,
    colors: ['#3a86ff', '#e63946', '#2a9d8f', '#f4a261'],
  },
} as const;

export const TRAFFIC_CONFIG = {
  /**
   * Vehicles loop along a closed track of this half-length, centred on x = 0. It reaches
   * beyond every camera view, so the wrap-around is never visible.
   */
  trackHalfLength: 30,
  /** Base lane speed range (units/s); multiplied by the slowest vehicle type in the lane. */
  speedRange: [1.8, 3.6],
  /**
   * Free space between consecutive vehicles, per lane type (units), before difficulty.
   * Larger = sparser. Difficulty divides these by its density multiplier, and the
   * fairness floor (`DIFFICULTY_CONFIG.fairness`) keeps them from getting too small.
   */
  gaps: {
    single: [6, 13],
    outer: [4.5, 10],
    inner: [4, 9],
  },
  /** Lanes whose vehicles are rendered: rows around the camera's view centre. */
  renderRowsBehind: 18,
  renderRowsAhead: 30,
} as const;

/** Collision shapes and the hit reaction. Footprints are on the ground plane (X × Z). */
export const COLLISION_CONFIG = {
  /**
   * Player body footprint while facing forward/backward (half-extents). Width is
   * across the shoulders (X), depth front-to-back (Z); they swap when facing sideways.
   * Slightly inside the arms so grazing contact with a fingertip doesn't count.
   */
  player: { halfWidth: 0.19, halfDepth: 0.12 },
  /**
   * Shrinks each vehicle's footprint from its overall length and width so the body
   * counts, not protruding lights or the wheel bulge.
   */
  vehicleMargin: { length: 0.04, width: 0.03 },
  /**
   * A vehicle that jumps further than this between frames has wrapped around its loop
   * or just been placed; it is tested at its current position only, without sweeping.
   */
  maxSweepDistance: 2,
  /** Obstacle kinds in the row data that block a tile. Anything else is decoration. */
  blocking: { tree: true, bush: true, planter: true, fountain: true },
  hit: {
    /** Seconds the knock-back and fall take; the pose then holds. */
    duration: 0.45,
    /** Distance thrown along the vehicle's travel when hit by its front or back. */
    knockback: 0.75,
    /** Distance bounced back when hopping into a vehicle's side. */
    bounce: 0.35,
    /** Peak height of the knock-back arc. */
    lift: 0.3,
    /** How far the character tips over (radians). */
    fallAngle: Math.PI / 2,
    /** Lifts the fallen body so it lies on the ground rather than in it. */
    lieHeight: 0.14,
    /** Impact squash at the moment of contact. */
    squash: 0.3,
    /** Stop the lane that hit the player, so the vehicle doesn't drive through them. */
    haltLane: true,
  },
} as const;

/** Score: one point per newly reached row beyond the starting row. */
export const SCORING_CONFIG = {
  pointsPerRow: 1,
} as const;

/**
 * Difficulty levels. A level starts at `minScore`. Traffic for a road lane is set by the
 * score at which the player reaches that lane (its row − the starting row), so the
 * same seed always produces the same traffic whatever path the player takes.
 *
 * Between level starts the multipliers are interpolated row by row (`smooth`), so the
 * level number changes in steps but the traffic itself ramps up gradually.
 *
 * - speedMultiplier: scales every lane's base speed (vehicle-type speed factors are kept).
 * - densityMultiplier: divides the spawning gaps (1.25 = gaps 20% shorter).
 */
export const DIFFICULTY_CONFIG = {
  smooth: true,
  levels: [
    { level: 1, name: 'Beginner', minScore: 0, speedMultiplier: 1.0, densityMultiplier: 1.0 },
    { level: 2, name: 'Easy', minScore: 20, speedMultiplier: 1.08, densityMultiplier: 1.06 },
    { level: 3, name: 'Moderate', minScore: 50, speedMultiplier: 1.16, densityMultiplier: 1.12 },
    { level: 4, name: 'Challenging', minScore: 90, speedMultiplier: 1.25, densityMultiplier: 1.2 },
    { level: 5, name: 'Hard', minScore: 140, speedMultiplier: 1.33, densityMultiplier: 1.28 },
    { level: 6, name: 'Expert', minScore: 200, speedMultiplier: 1.4, densityMultiplier: 1.35 },
  ],
  /** Limits that hold at every level, so harder never means impossible. */
  fairness: {
    /** No lane is faster than this (units/s), whatever the multiplier. */
    maxLaneSpeed: 5.2,
    /** Density is never multiplied beyond this. */
    maxDensityMultiplier: 1.4,
    /** Absolute smallest gap between two vehicles (units). */
    minGap: 3.5,
    /**
     * A gap must take at least this long to pass any point (seconds), so faster lanes
     * get proportionally longer gaps: gap ≥ speed × minGapSeconds.
     */
    minGapSeconds: 1.1,
    /**
     * Roads with more lanes than this get only this fraction of the extra density, as
     * the player has to find a gap in every lane in turn.
     */
    wideRoadLanes: 2,
    wideRoadDensityShare: 0.5,
    /** When a lane is created on the player's row, the player is centred in a gap at least this wide. */
    spawnClearance: 1.6,
  },
} as const;

/** Interface timing and persistence. Visual styling lives in src/styles/ui.css. */
export const UI_CONFIG = {
  /** Seconds (game time) the knocked-down player stays on screen before the game-over panel. */
  gameOverDelay: 0.55,
  /** localStorage key for the best score. */
  bestScoreKey: 'crossy-city:best-score',
} as const;

/**
 * The lava flood: a molten front that creeps up the street from behind once the run
 * starts and burns the player if it reaches them, so standing still is never safe.
 * Distances are in rows (1 row = 1 world unit along Z), speeds in rows per second.
 */
export const LAVA_CONFIG = {
  /** At the start of a run the front sits this far behind the spawn tile's centre. */
  startDistance: 6.5,
  /** After the first hop: seconds before the lava moves, then seconds to reach full speed. */
  startDelay: 1.2,
  rampTime: 2.5,
  /** Creep speed grows with the score, from `baseSpeed` up to `maxSpeed`. */
  baseSpeed: 0.45,
  speedPerPoint: 0.0025,
  maxSpeed: 1.0,
  /**
   * The front never trails the furthest row reached by more than this: a player who
   * sprints ahead finds it rushing after them at `catchUpSpeed`. So the time budget for
   * standing still is at most maxLag / speed (about 12 s at the start, 5.5 s at the top).
   */
  maxLag: 5.5,
  catchUpSpeed: 3,
  /** The player burns when the front is this close behind the centre of their body. */
  reach: 0.2,
  /** Once the player is caught, the lava rolls on this far past them, then stops. */
  engulfDistance: 0.9,
  engulfSpeed: 1.6,
  /** HUD warning steps: distance (rows) from the player to the front for danger 1, 2, 3. */
  danger: [3.5, 2.5, 1.5],
  /** Height of the molten surface: above kerbs and car wheels. */
  surfaceHeight: 0.4,
  burn: {
    /** Seconds the burn reaction takes; the pose then holds. */
    duration: 1.15,
    /** The startled leap: peak height above the ground, and how long the rise takes. */
    jumpHeight: 0.75,
    jumpTime: 0.32,
    /** How far below the lava surface the feet end up. */
    sinkDepth: 0.62,
    /** Strength of the charred tint at the end (0–1). */
    char: 0.82,
  },
  colors: {
    /**
     * Heat ramp for the molten texture, coldest first: cooled black crust, dull red skin,
     * orange melt, yellow and finally near-white in the hottest cracks.
     * Each stop is [heat 0–1, colour].
     */
    ramp: [
      [0, '#120604'],
      [0.18, '#2a0b05'],
      [0.34, '#5e1405'],
      [0.52, '#b82a02'],
      [0.68, '#ff5a00'],
      [0.84, '#ffa21a'],
      [0.95, '#ffe066'],
      [1, '#fff6c8'],
    ],
    hot: '#ffc53d',
    bubble: '#ff8a1c',
    ember: '#ffd84a',
    smoke: '#5e5955',
    char: '#1d1410',
  },
  /** Visual particles (counts are per frame, drawn as one thin-instance batch each). */
  bubbles: 30,
  embers: 36,
  smokePuffs: 14,
} as const;

/**
 * Sound. Files live in public/audio/ (see public/audio/CREDITS.md for sources and
 * licences). Volumes are 0–1 and multiply: master × (music | effects) × per-sound.
 */
export const AUDIO_CONFIG = {
  /** localStorage key for the player's sound settings. */
  settingsKey: 'crossy-city:audio',
  volume: { master: 0.9, music: 0.42, effects: 0.85 },
  /** Seconds to fade the music in when a run starts, and out when it ends. */
  musicFadeIn: 1.2,
  musicFadeOut: 0.5,
  files: {
    music: 'music-shine-blitz.ogg',
    /**
     * One is picked at random for each burn: the three deepest of the pack
     * (about 124, 190 and 285 Hz); the shrill ones were left out.
     */
    screams: ['scream-1.ogg', 'scream-2.ogg', 'scream-3.ogg'],
    crash: 'crash.ogg',
  },
  screamVolume: 0.7,
  /** Played a little slower than recorded: deeper and fuller, never shrill. */
  screamRate: 0.9,
  crashVolume: 1.7,
  /** Random pitch spread (±) so repeated crashes don't sound identical. */
  crashPitchJitter: 0.06,
  /** The synthesised low "thunk" under the crash recording: a car's weight. */
  thud: { volume: 1.4, from: 130, to: 38, duration: 0.32 },
  /**
   * The synthesised "dun dun duuuh" game-over sting: two short brass stabs and a
   * long falling one, each a minor chord over a timpani hit. Frequencies in Hz,
   * times in seconds from the start of the sting.
   */
  sting: {
    volume: 0.55,
    hits: [
      { at: 0, length: 0.2, root: 146.83 },
      { at: 0.3, length: 0.2, root: 146.83 },
      { at: 0.62, length: 1.7, root: 110, fall: 0.94 },
    ],
  },
} as const;
