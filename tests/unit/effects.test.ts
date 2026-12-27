import { expect, it } from "vitest";
import { wave, type Cue } from "../../src/audio/cues";
import { playbackCue } from "../../src/audio/effects";
import { startRun, stepRun } from "../../src/model";
import { stage, solution, collisionExample } from "../../src/stage";

it("synthesizes six deterministic sub-second mono effects with headroom", () => {
  const lengths = new Set<number>();
  for (const id of [
    "add",
    "pause",
    "rewind",
    "device",
    "conflict",
    "clear",
  ] as Cue[]) {
    const bytes = wave(id);
    expect(bytes).toEqual(wave(id));
    const view = new DataView(bytes);
    expect(view.getUint32(40, true)).toBe(bytes.byteLength - 44);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(32000);
    const samples = new Int16Array(bytes, 44);
    expect(samples.length).toBeLessThan(16000);
    const peak = Math.max(...samples.map(Math.abs));
    expect(peak).toBeGreaterThan(4000);
    expect(peak).toBeLessThan(8000);
    lengths.add(samples.length);
  }
  expect(lengths.size).toBe(6);
});
it("plays at most one signal per step, with no footsteps or replay sounds", () => {
  const run = startRun(stage, solution);
  expect(playbackCue("controls", run, false)).toBeUndefined();
  expect(playbackCue("controls", run, true)).toBe("pause");
  expect(playbackCue("rewind", run, true)).toBe("rewind");
  expect(playbackCue("step", stepRun(run), true)).toBe("device");
  expect(playbackCue("step", stepRun(run), true)).toBeUndefined();
  for (let i = 0; i < 7; i++) stepRun(run);
  expect(playbackCue("step", run, true)).toBe("clear");
  expect(playbackCue("revised", run, true)).toBeUndefined();
  expect(
    playbackCue("step", stepRun(startRun(stage, collisionExample)), true),
  ).toBe("conflict");
});
