/**
 * Road rules shared by the markings (RowGenerator) and the traffic (TrafficManager),
 * so the paint on the road always agrees with which way the cars drive.
 */

import { hashSeed } from './random';

export type LaneDirection = 1 | -1;

/**
 * Index of the lane after which the double yellow centre line runs, or -1 for a
 * one-lane road. Lanes are numbered from the near side (lowest Z).
 */
export function centreDividerAfter(lanes: number): number {
  return lanes >= 2 ? Math.floor(lanes / 2) - 1 : -1;
}

/**
 * Travel direction along X. Right-hand traffic: viewed from above with +Z forward,
 * lanes on the near side of the centre line travel +X, lanes beyond it travel −X.
 * A one-lane road picks a direction from its segment seed.
 */
export function laneDirection(lane: number, lanes: number, segmentSeed: number): LaneDirection {
  const divider = centreDividerAfter(lanes);
  if (divider < 0) return (hashSeed(segmentSeed, 9) & 1) === 0 ? 1 : -1;
  return lane <= divider ? 1 : -1;
}
