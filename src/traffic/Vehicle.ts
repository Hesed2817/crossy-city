import type { VehiclePart, VehicleType } from './VehicleTypes';

/**
 * One vehicle: plain data plus its position update. It owns no meshes (the factory
 * draws it into shared instanced batches), so pooling it is just reusing the object.
 */
export class Vehicle {
  type: VehicleType = 'car';
  parts: readonly VehiclePart[] = [];
  length = 0;
  width = 0;
  /** +1 travels +X, −1 travels −X. */
  direction: 1 | -1 = 1;
  /** Centre position along the lane's looping track at distance 0, in [0, trackLength). */
  trackPos = 0;
  /** World position of the vehicle's centre on the road surface. */
  x = 0;
  /** X at the previous update, for swept collision tests. */
  prevX = 0;
  y = 0;
  z = 0;
  /** True until the first update after setup, so `prevX` never comes from an old lane. */
  private placed = false;

  setup(
    type: VehicleType,
    parts: readonly VehiclePart[],
    length: number,
    width: number,
    direction: 1 | -1,
    trackPos: number,
    y: number,
    z: number,
  ): void {
    this.type = type;
    this.parts = parts;
    this.length = length;
    this.width = width;
    this.direction = direction;
    this.trackPos = trackPos;
    this.placed = false;
    this.y = y;
    this.z = z;
  }

  /** Moves the vehicle along its track (lane re-phasing); it is then re-placed, not swept. */
  shiftTrack(delta: number, trackLength: number): void {
    this.trackPos = (((this.trackPos + delta) % trackLength) + trackLength) % trackLength;
    this.placed = false;
  }

  /**
   * Places the vehicle after the lane has moved `distance` units. The track loops
   * between −halfLength and +halfLength; travelling −X runs the same track mirrored.
   * Only X ever changes, so vehicles can't drift out of their lane.
   */
  update(distance: number, halfLength: number): void {
    const track = halfLength * 2;
    const along = (((this.trackPos + distance) % track) + track) % track;
    this.prevX = this.x;
    this.x = this.direction > 0 ? along - halfLength : halfLength - along;
    if (!this.placed) {
      this.prevX = this.x;
      this.placed = true;
    }
  }
}
