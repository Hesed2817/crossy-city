import { AUDIO_CONFIG } from '../config/gameConfig';
import type { Game, GameOverEvent } from '../core/Game';
import type { GameStateName } from '../core/GameState';

/** What the player can switch: music, sound effects, and everything at once. */
export interface SoundSettings {
  music: boolean;
  effects: boolean;
  muted: boolean;
}

const DEFAULT_SETTINGS: SoundSettings = { music: true, effects: true, muted: false };

function loadSettings(): SoundSettings {
  try {
    const raw = window.localStorage.getItem(AUDIO_CONFIG.settingsKey);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SoundSettings>;
    return {
      music: typeof parsed.music === 'boolean' ? parsed.music : true,
      effects: typeof parsed.effects === 'boolean' ? parsed.effects : true,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings: SoundSettings): void {
  try {
    window.localStorage.setItem(AUDIO_CONFIG.settingsKey, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the settings still apply for this session.
  }
}

function audioUrl(file: string): string {
  return `${import.meta.env.BASE_URL}audio/${file}`;
}

/**
 * Music and sound effects, driven by game events (no per-frame work).
 *
 * - Music loops while a run is being played, fading in when it starts and out when
 *   it ends; it is silent on the menu.
 * - The moment the run ends: a crash for a vehicle hit, a scream for the lava.
 * - When the game-over screen appears: the "dun dun duuuh" sting, synthesised here
 *   (as is the low thud under the crash), so it needs no file.
 *
 * Browsers only allow sound after the player interacts with the page, so the audio
 * context is created on the first tap, click or key press. Files are fetched up front
 * and decoded then. A missing or undecodable file just stays silent.
 */
export class AudioManager {
  private readonly settings: SoundSettings;
  private readonly unsubscribe: Array<() => void> = [];
  private readonly listeners = new Set<(settings: Readonly<SoundSettings>) => void>();
  /** Raw file bytes, fetched at start-up so decoding can begin on the first gesture. */
  private readonly pending = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  /** True while a run is being played, i.e. when music should be heard. */
  private wantMusic = false;
  private disposed = false;

  constructor(game: Game) {
    this.settings = loadSettings();
    const { music, screams, crash } = AUDIO_CONFIG.files;
    for (const file of [music, ...screams, crash]) this.pending.set(file, this.fetchFile(file));

    this.unsubscribe.push(
      game.onStateChange(this.handleState),
      game.onGameOver(this.handleGameOver),
      game.onGameOverSettled(this.handleGameOverSettled),
    );
    // Capture phase: runs before the game's own key handler, so the very first key
    // press both unlocks audio and starts the run (and its music).
    window.addEventListener('pointerdown', this.unlock, { capture: true });
    window.addEventListener('keydown', this.unlock, { capture: true });
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  get current(): Readonly<SoundSettings> {
    return this.settings;
  }

  /** Notified whenever a setting changes (for the menu and HUD buttons). */
  onChange(listener: (settings: Readonly<SoundSettings>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setMusic(on: boolean): void {
    this.update({ music: on });
  }

  setEffects(on: boolean): void {
    this.update({ effects: on });
  }

  setMuted(muted: boolean): void {
    this.update({ muted });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.listeners.clear();
    window.removeEventListener('pointerdown', this.unlock, { capture: true });
    window.removeEventListener('keydown', this.unlock, { capture: true });
    document.removeEventListener('visibilitychange', this.handleVisibility);
    void this.context?.close();
    this.context = null;
  }

  private update(change: Partial<SoundSettings>): void {
    Object.assign(this.settings, change);
    saveSettings(this.settings);
    this.applyVolumes();
    if (this.settings.music && !this.settings.muted) this.startMusic();
    else this.stopMusic(0.15);
    for (const listener of this.listeners) listener(this.settings);
  }

  private async fetchFile(file: string): Promise<ArrayBuffer | null> {
    try {
      const response = await fetch(audioUrl(file));
      return response.ok ? await response.arrayBuffer() : null;
    } catch {
      return null;
    }
  }

  /** First user gesture: create (or resume) the audio context and decode everything. */
  private readonly unlock = (): void => {
    if (this.disposed) return;
    if (this.context) {
      if (this.context.state === 'suspended' && !document.hidden) void this.context.resume();
      return;
    }
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    const context = new Context();
    this.context = context;
    this.master = context.createGain();
    this.master.connect(context.destination);
    this.musicBus = context.createGain();
    this.musicBus.connect(this.master);
    this.effectsBus = context.createGain();
    this.effectsBus.connect(this.master);
    this.applyVolumes();
    for (const [file, bytes] of this.pending) void this.decode(context, file, bytes);
  };

  private async decode(context: AudioContext, file: string, bytes: Promise<ArrayBuffer | null>): Promise<void> {
    const data = await bytes;
    if (!data || this.disposed) return;
    try {
      // decodeAudioData detaches its input, so give it a copy (the bytes are kept).
      this.buffers.set(file, await context.decodeAudioData(data.slice(0)));
    } catch {
      return; // unsupported format: this sound stays silent
    }
    if (file === AUDIO_CONFIG.files.music) this.startMusic(); // a run may already be under way
  }

  private applyVolumes(): void {
    const { volume } = AUDIO_CONFIG;
    const s = this.settings;
    this.setGain(this.master, s.muted ? 0 : volume.master);
    this.setGain(this.musicBus, s.music ? volume.music : 0);
    this.setGain(this.effectsBus, s.effects ? volume.effects : 0);
  }

  private setGain(node: GainNode | null, value: number): void {
    if (!node || !this.context) return;
    node.gain.cancelScheduledValues(this.context.currentTime);
    node.gain.setTargetAtTime(value, this.context.currentTime, 0.03);
  }

  private readonly handleState = (state: GameStateName): void => {
    if (state === 'PLAYING') {
      this.wantMusic = true;
      this.startMusic();
    } else if (state === 'READY') {
      // A restart or a return to the menu: silence until the next run begins.
      this.wantMusic = false;
      this.stopMusic(0.2);
    }
  };

  private readonly handleGameOver = (event: GameOverEvent): void => {
    this.wantMusic = false;
    this.stopMusic(AUDIO_CONFIG.musicFadeOut);
    if (event.cause.type === 'lava') this.playScream();
    else this.playCrash();
  };

  private readonly handleGameOverSettled = (): void => {
    this.playSting();
  };

  private readonly handleVisibility = (): void => {
    if (!this.context) return;
    if (document.hidden) void this.context.suspend();
    else void this.context.resume();
  };

  private startMusic(): void {
    const context = this.context;
    const buffer = this.buffers.get(AUDIO_CONFIG.files.music);
    if (!context || !buffer || !this.musicBus || this.musicSource) return;
    if (!this.wantMusic || !this.settings.music || this.settings.muted) return;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, context.currentTime);
    gain.gain.linearRampToValueAtTime(1, context.currentTime + AUDIO_CONFIG.musicFadeIn);
    gain.connect(this.musicBus);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start();
    this.musicSource = source;
    this.musicGain = gain;
  }

  private stopMusic(fade: number): void {
    const context = this.context;
    const source = this.musicSource;
    const gain = this.musicGain;
    this.musicSource = null;
    this.musicGain = null;
    if (!context || !source || !gain) return;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + fade);
    source.stop(now + fade + 0.05);
    source.onended = () => gain.disconnect();
  }

  private playScream(): void {
    const { screams } = AUDIO_CONFIG.files;
    const loaded = screams.filter((file) => this.buffers.has(file));
    if (loaded.length === 0) return;
    const file = loaded[Math.floor(Math.random() * loaded.length)];
    this.play(file, AUDIO_CONFIG.screamVolume, AUDIO_CONFIG.screamRate);
  }

  private playCrash(): void {
    const jitter = AUDIO_CONFIG.crashPitchJitter;
    const rate = 1 + (Math.random() * 2 - 1) * jitter;
    this.play(AUDIO_CONFIG.files.crash, AUDIO_CONFIG.crashVolume, rate);
    this.playThud(rate);
  }

  /** Effects output for a synthesised sound, or null when it shouldn't be heard. */
  private synthOutput(volume: number): { context: AudioContext; out: GainNode } | null {
    const context = this.context;
    if (!context || !this.effectsBus || !this.settings.effects || this.settings.muted) return null;
    const out = context.createGain();
    out.gain.value = volume;
    out.connect(this.effectsBus);
    return { context, out };
  }

  /** A deep, quick pitch-drop "thunk" plus a burst of low noise: the car's mass. */
  private playThud(rate: number): void {
    const { thud } = AUDIO_CONFIG;
    const synth = this.synthOutput(thud.volume);
    if (!synth) return;
    const { context, out } = synth;
    const now = context.currentTime;
    const end = now + thud.duration;

    const body = context.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(thud.from * rate, now);
    body.frequency.exponentialRampToValueAtTime(thud.to, end);
    const bodyGain = context.createGain();
    bodyGain.gain.setValueAtTime(1, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, end);
    body.connect(bodyGain).connect(out);

    const noise = context.createBufferSource();
    noise.buffer = this.noiseBuffer(context, 0.2);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const noiseGain = context.createGain();
    noiseGain.gain.setValueAtTime(0.6, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    noise.connect(filter).connect(noiseGain).connect(out);

    body.start(now);
    body.stop(end + 0.02);
    noise.start(now);
    body.onended = () => out.disconnect();
  }

  /** The "dun dun duuuh": brass-like minor chords, each over a timpani hit. */
  private playSting(): void {
    const { sting } = AUDIO_CONFIG;
    const synth = this.synthOutput(sting.volume);
    if (!synth) return;
    const { context, out } = synth;
    const start = context.currentTime + 0.02;
    let last = start;
    for (const hit of sting.hits) {
      const t = start + hit.at;
      const end = t + hit.length;
      const fall = 'fall' in hit ? hit.fall : 1;
      last = Math.max(last, end + 0.4);

      // Brass: detuned sawtooths through a low-pass that opens on the attack.
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 2;
      filter.frequency.setValueAtTime(300, t);
      filter.frequency.linearRampToValueAtTime(2400, t + 0.05);
      filter.frequency.exponentialRampToValueAtTime(700, end + 0.3);
      const amp = context.createGain();
      amp.gain.setValueAtTime(0.0001, t);
      amp.gain.exponentialRampToValueAtTime(0.32, t + 0.03);
      amp.gain.setValueAtTime(0.32, end - 0.05);
      amp.gain.exponentialRampToValueAtTime(0.0001, end + 0.35);
      filter.connect(amp).connect(out);

      // Root, minor third, fifth and the octave below.
      for (const ratio of [1, 1.189, 1.498, 0.5]) {
        for (const detune of [-7, 7]) {
          const osc = context.createOscillator();
          osc.type = 'sawtooth';
          osc.detune.value = detune;
          osc.frequency.setValueAtTime(hit.root * ratio, t);
          // The long last note sags as it fades: the "duuuh".
          if (fall !== 1) osc.frequency.exponentialRampToValueAtTime(hit.root * ratio * fall, end + 0.3);
          osc.connect(filter);
          osc.start(t);
          osc.stop(end + 0.4);
        }
      }
      // A slow vibrato on the long note.
      if (hit.length > 1) {
        const lfo = context.createOscillator();
        const depth = context.createGain();
        lfo.frequency.value = 5.5;
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(0.06, t + 0.6);
        lfo.connect(depth).connect(amp.gain);
        lfo.start(t);
        lfo.stop(end + 0.4);
      }

      // Timpani: a low sine that drops a little, plus a soft noise thump.
      const drum = context.createOscillator();
      drum.type = 'sine';
      drum.frequency.setValueAtTime(hit.root * 0.5 * 1.15, t);
      drum.frequency.exponentialRampToValueAtTime(hit.root * 0.5, t + 0.15);
      const drumGain = context.createGain();
      drumGain.gain.setValueAtTime(0.0001, t);
      drumGain.gain.exponentialRampToValueAtTime(0.9, t + 0.008);
      drumGain.gain.exponentialRampToValueAtTime(0.0001, t + (hit.length > 1 ? 1.4 : 0.45));
      drum.connect(drumGain).connect(out);
      drum.start(t);
      drum.stop(t + 1.5);
    }
    window.setTimeout(() => out.disconnect(), (last - context.currentTime + 0.5) * 1000);
  }

  private noise: AudioBuffer | null = null;

  private noiseBuffer(context: AudioContext, seconds: number): AudioBuffer {
    if (this.noise && this.noise.duration >= seconds) return this.noise;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }

  /** One-shot effect. Silent if effects are off, muted, not yet unlocked or not loaded. */
  private play(file: string, volume: number, rate = 1): void {
    const context = this.context;
    const buffer = this.buffers.get(file);
    if (!context || !buffer || !this.effectsBus || !this.settings.effects || this.settings.muted) return;
    const gain = context.createGain();
    gain.gain.value = volume;
    gain.connect(this.effectsBus);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(gain);
    source.onended = () => gain.disconnect();
    source.start();
  }
}
