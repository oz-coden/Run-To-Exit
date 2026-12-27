import type { AssetHandle, Game, SceneContext } from "@simpludify/web";
import type { Run } from "../model";
import type { PlaybackChange } from "../playback";
import { wave, type Cue } from "./cues";

export function playbackCue(
  change: PlaybackChange,
  run: Run,
  paused: boolean,
): Cue | undefined {
  if (change === "rewind") return "rewind";
  if (change === "controls" && paused) return "pause";
  if (change !== "step" && change !== "limit") return;
  if (run.conflict) return "conflict";
  if (run.state.cleared) return "clear";
  if (change === "limit") return "pause";
  for (let i = run.important.length - 1; i >= 0; i--) {
    const e = run.important[i];
    if (e.step !== run.state.step) break;
    if (e.kind === "operate" || e.kind === "door") return "device";
  }
}

const key = "run-to-exit.sound";
export function createEffects(game: Game, context: SceneContext) {
  const bank = new Map<Cue, AssetHandle<"audio">>();
  const group = game.audio.group("effects");
  let level = 0.65;
  try {
    const saved = localStorage.getItem(key);
    if (saved === "0" || saved === "0.3" || saved === "0.65" || saved === "1")
      level = Number(saved);
  } catch {
    /* Storage is optional. */
  }
  group.volume = level;
  let available = typeof AudioContext !== "undefined";
  function play(cue: Cue | undefined) {
    if (!cue || !available || !level || context.signal.aborted) return;
    try {
      let asset = bank.get(cue);
      if (!asset) {
        const url = URL.createObjectURL(
          new Blob([wave(cue)], { type: "audio/wav" }),
        );
        const release = () => URL.revokeObjectURL(url);
        try {
          asset = context.assets.load({ kind: "audio", url });
          void asset.ready.then(release, release);
        } catch (error) {
          release();
          throw error;
        }
        bank.set(cue, asset);
      }
      if (game.audio.state !== "running") void game.audio.unlock();
      game.audio.play(asset, { owner: context.scene, maxVoices: 1 });
    } catch {
      available = false;
    }
  }
  return {
    play,
    get level() {
      return level;
    },
    set level(value: number) {
      group.volume = level = value;
      try {
        localStorage.setItem(key, String(level));
      } catch {
        /* In-memory volume still works. */
      }
      play("add");
    },
  };
}
