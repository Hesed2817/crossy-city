import { Vehicle } from './Vehicle';

/** Reuses Vehicle objects across lanes so the endless world doesn't churn allocations. */
export class VehiclePool {
  private readonly free: Vehicle[] = [];
  private created = 0;

  acquire(): Vehicle {
    const vehicle = this.free.pop();
    if (vehicle) return vehicle;
    this.created++;
    return new Vehicle();
  }

  release(vehicle: Vehicle): void {
    this.free.push(vehicle);
  }

  get createdCount(): number {
    return this.created;
  }

  get freeCount(): number {
    return this.free.length;
  }
}
