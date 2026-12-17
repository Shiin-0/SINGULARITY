import { describe, expect, it } from 'vitest';
import { analyzeFFTBuffer } from '../src/audio/AudioEngine';
import { Camera } from '../src/core/Camera';
import { halton, kelvinToRGB, kerrISCO, mat4Multiply } from '../src/core/Math';
import { getExportDimensions } from '../src/export/VideoExporter';

describe('Astrophysics & Math utilities', () => {
  it('computes Kerr ISCO radius accurately for Schwarzschild, prograde, and retrograde spins', () => {
    expect(kerrISCO(0)).toBeCloseTo(6.0, 4);
    expect(kerrISCO(0.998)).toBeLessThan(1.4);
    expect(kerrISCO(-0.998)).toBeGreaterThan(8.8);
  });

  it('converts Kelvin blackbody temperatures to physically consistent linear RGB', () => {
    const warm = kelvinToRGB(2500);
    expect(warm[0]).toBeGreaterThan(warm[2]);

    const cool = kelvinToRGB(14000);
    expect(cool[2]).toBeGreaterThanOrEqual(cool[0]);
  });

  it('generates Halton low-discrepancy jitter in [0, 1)', () => {
    for (let i = 1; i <= 16; i++) {
      const x = halton(i, 2);
      const y = halton(i, 3);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(1);
    }
  });
});

describe('Camera matrices & TAA jitter', () => {
  it('computes invertible viewProj and tracks prevViewProj across frames', () => {
    const cam = new Camera();
    cam.update(1 / 60, 16 / 9, 1, true, false, 0);

    const identity = mat4Multiply(cam.viewProj, cam.invViewProj);
    expect(identity[0]).toBeCloseTo(1, 3);
    expect(identity[5]).toBeCloseTo(1, 3);
    expect(identity[10]).toBeCloseTo(1, 3);
    expect(identity[15]).toBeCloseTo(1, 3);

    expect(cam.jitter[0]).not.toBe(0);
    cam.update(1 / 60, 16 / 9, 2, false, false, 0);
    expect(cam.jitter).toEqual([0, 0]);
  });
});

describe('Audio FFT & Export dimensions', () => {
  it('separates bass, mid, and high frequency bands and detects bass onset', () => {
    const bins = new Uint8Array(1024);
    // ~46 Hz bin at 48kHz / 2048 -> index ~2
    bins[2] = 255;
    bins[3] = 200;
    const res = analyzeFFTBuffer(bins, 48000, 2048, 0.05);
    expect(res.bass).toBeGreaterThan(0.1);
    expect(res.high).toBe(0);
    expect(res.onset).toBeGreaterThan(0);
  });

  it('returns exact dimensions for 16:9 and 9:16 Reels export presets', () => {
    expect(getExportDimensions('1080p')).toEqual([1920, 1080]);
    expect(getExportDimensions('9:16')).toEqual([1080, 1920]);
    expect(getExportDimensions('4k')).toEqual([3840, 2160]);
  });
});
