import { Engine } from '@babylonjs/core/Engines/engine';
import { ENGINE_CONFIG } from '../config/gameConfig';

/**
 * Creates the WebGL engine for the given canvas.
 * Rendering resolution follows the device pixel ratio, capped to keep phones fast.
 */
export function createEngine(canvas: HTMLCanvasElement): Engine {
  const engine = new Engine(
    canvas,
    ENGINE_CONFIG.antialias,
    {
      preserveDrawingBuffer: false,
      stencil: true,
      powerPreference: 'high-performance',
    },
    false,
  );

  applyPixelRatio(engine);
  return engine;
}

/** Matches render resolution to the (capped) device pixel ratio. Call again on resize. */
export function applyPixelRatio(engine: Engine): void {
  const dpr = Math.min(window.devicePixelRatio || 1, ENGINE_CONFIG.maxDevicePixelRatio);
  engine.setHardwareScalingLevel(1 / dpr);
}
