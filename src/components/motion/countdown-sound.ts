/**
 * The Countdown's optional drum roll, synthesised with Web Audio: a tick per
 * entry, a roll that speeds up and swells, and a crash for number one. It is
 * off unless the visitor turns it on, and silent where Web Audio is missing.
 */
type Sound = {
  context: AudioContext;
  noise: AudioBuffer;
  roll: GainNode | null;
};

let sound: Sound | null = null;

function audio(): Sound | null {
  if (!sound) {
    const Context =
      typeof window === 'undefined'
        ? undefined
        : (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext);
    if (!Context) return null;
    const context = new Context();
    const length = context.sampleRate * 2;
    const noise = context.createBuffer(1, length, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    sound = { context, noise, roll: null };
  }
  if (sound.context.state === 'suspended') void sound.context.resume();
  return sound;
}

function hit(
  { context, noise }: Sound,
  at: number,
  gain: number,
  frequency: number,
  decay: number,
  destination: AudioNode = context.destination,
) {
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = 0.8;
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.exponentialRampToValueAtTime(gain, at + 0.004);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  source.connect(filter).connect(envelope).connect(destination);
  source.start(at, Math.random() * 1.5);
  source.stop(at + decay + 0.03);
}

function thump({ context }: Sound, at: number, gain: number, pitch: number) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.frequency.setValueAtTime(pitch, at);
  oscillator.frequency.exponentialRampToValueAtTime(pitch * 0.45, at + 0.18);
  envelope.gain.setValueAtTime(gain, at);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
  oscillator.connect(envelope).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + 0.3);
}

export const drum = {
  /** Wake the audio on the click that turns the sound on. */
  prime() {
    audio();
  },
  tick() {
    const s = audio();
    if (!s) return;
    const at = s.context.currentTime;
    hit(s, at, 0.16, 2400, 0.08);
    thump(s, at, 0.22, 170);
  },
  roll(ms: number) {
    const s = audio();
    if (!s) return;
    drum.cancel();
    const bus = s.context.createGain();
    bus.connect(s.context.destination);
    s.roll = bus;
    const start = s.context.currentTime;
    const length = ms / 1000;
    for (let at = start; at < start + length;) {
      const done = (at - start) / length;
      hit(s, at, 0.04 + 0.3 * done * done, 1700 + 500 * done, 0.07, bus);
      at += 0.095 - 0.062 * done;
    }
  },
  crash() {
    const s = audio();
    if (!s) return;
    drum.cancel();
    const { context, noise } = s;
    const at = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 4800;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.42, at);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);
    source.connect(filter).connect(envelope).connect(context.destination);
    source.start(at);
    source.stop(at + 2);
    thump(s, at, 0.7, 95);
  },
  /** Silence a roll still sounding, as when the countdown is skipped. */
  cancel() {
    if (!sound?.roll) return;
    sound.roll.gain.setTargetAtTime(0, sound.context.currentTime, 0.02);
    sound.roll = null;
  },
};
