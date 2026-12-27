// Pure PCM synthesis in seconds. Each cue is rendered once and reused.
const rate = 32000;
const cues = {
  add: [0.075, 0.16, 49],
  pause: [0.135, 0.18, 50],
  rewind: [0.275, 0.19, 51],
  device: [0.205, 0.21, 52],
  conflict: [0.285, 0.19, 53],
  clear: [0.48, 0.22, 54],
} as const;
export type Cue = keyof typeof cues;
function renderCue(id: Cue) {
  const [seconds, level, initial] = cues[id];
  const out = new Float32Array(Math.round(rate * seconds));
  let seed: number = initial;
  function layer(
    start: number,
    length: number,
    freq: number,
    end: number,
    volume: number,
    attack: number,
    decay: number,
    texture = 0,
  ) {
    let phase = 0,
      smooth = 0,
      prior = 0;
    const n = Math.round(length * rate),
      offset = Math.round(start * rate);
    for (let i = 0; i < n && offset + i < out.length; i++) {
      const x = i / n,
        t = i / rate;
      const env =
        Math.min(1, t / attack, (length - t) / 0.013) * Math.exp(-decay * x);
      phase += (2 * Math.PI * freq * (end / freq) ** x) / rate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      smooth += 0.38 * (seed / 2147483648 - 1 - smooth);
      prior += 0.09 * (smooth - prior);
      const sample =
        (1 - texture) * Math.sin(phase) + texture * 2 * (smooth - prior);
      out[offset + i] += sample * volume * env;
    }
  }
  switch (id) {
    case "add": // Soft contact
      layer(0, 0.062, 1010, 500, 1, 0.0018, 4.5);
      layer(0, 0.036, 1950, 1390, 0.26, 0.001, 4, 0.5);
      break;
    case "pause": // Damped release
      layer(0, 0.125, 615, 308, 1, 0.004, 2.9);
      layer(0.036, 0.082, 308, 272, 0.46, 0.003, 3);
      break;
    case "rewind": // Swelling backspin
      layer(0, 0.259, 320, 1180, 0.75, 0.201, 0.06);
      layer(0.03, 0.23, 401, 1400, 0.27, 0.164, 0.2);
      layer(0.012, 0.243, 150, 800, 0.32, 0.16, 0.05, 1);
      layer(0.25, 0.025, 960, 622, 0.58, 0.001, 3);
      break;
    case "device": // Relay and latch
      layer(0, 0.055, 475, 230, 1, 0.001, 4, 0.18);
      layer(0.011, 0.138, 147, 191, 0.23, 0.025, 1.3, 0.25);
      layer(0.108, 0.091, 705, 275, 0.91, 0.001, 4, 0.2);
      layer(0.108, 0.051, 2010, 1140, 0.45, 0.002, 4, 0.62);
      break;
    case "conflict": // Brief rough double pulse
      for (const t of [0, 0.132]) {
        layer(t, 0.126, 292, 225, 0.88, 0.005, 2.1);
        layer(t, 0.117, 317, 251, 0.58, 0.004, 2.9);
        layer(t, 0.074, 588, 442, 0.29, 0.002, 3);
      }
      break;
    case "clear": // Glass resonance
      layer(0, 0.134, 525, 854, 0.47, 0.012, 1.6);
      layer(0.049, 0.427, 1046, 1046, 0.85, 0.006, 4);
      layer(0.049, 0.332, 1575, 1570, 0.36, 0.007, 4);
      layer(0.049, 0.195, 2510, 2510, 0.085, 0.003, 6);
      break;
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= level / peak;
  return out;
}

// The public SDK accepts audio URLs. Wrap mono samples in a small PCM WAV.
export function wave(cue: Cue) {
  const samples = renderCue(cue);
  const bytes = new ArrayBuffer(44 + 2 * samples.length);
  const data = new DataView(bytes);
  const tag = (at: number, text: string) =>
    new Uint8Array(bytes, at, text.length).set(new TextEncoder().encode(text));
  tag(0, "RIFF");
  data.setUint32(4, bytes.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  tag(36, "data");
  data.setUint32(40, bytes.byteLength - 44, true);
  samples.forEach((s, i) =>
    data.setInt16(44 + i * 2, Math.round(s * 32767), true),
  );
  return bytes;
}
