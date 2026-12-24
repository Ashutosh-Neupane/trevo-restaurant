import type { Kot, KotType } from './api';

// ---- local preferences -------------------------------------------------------

export type Density = 'normal' | 'tv';

export const PREF_KEYS = {
  density: 'trevo.kitchen.density',
  sound: 'trevo.kitchen.sound',
  repeatLate: 'trevo.kitchen.repeatLate',
  lastUnit: 'trevo.kitchen.lastUnit',
} as const;

export function readPref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode): the preference just won't persist */
  }
}

/** The table name without the branch in front ("Nepal Street T2" becomes "T2"), so it fits a ticket on a phone. */
export function shortTable(label: string, branch?: string): string {
  if (!branch) return label;
  return label
    .split(' + ')
    .map((t) => (t.startsWith(`${branch} `) && t.length > branch.length + 1 ? t.slice(branch.length + 1) : t))
    .join(' + ');
}

/** "Main Dining" for "Nepal Street Main Dining" or "Main Dining - Nepal Street": the branch is already known on screen. */
export function shortRoom(room: string, branch?: string | null): string {
  if (!branch) return room;
  let r = room;
  if (r.startsWith(`${branch} `) && r.length > branch.length + 1) r = r.slice(branch.length + 1);
  if (r.endsWith(` - ${branch}`) && r.length > branch.length + 3) r = r.slice(0, -(branch.length + 3));
  return r;
}

// ---- time --------------------------------------------------------------------

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatTimeOfDay(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

// ---- notes and allergies -------------------------------------------------------

const ALERT_WORDS = /(allerg\w*|nuts?|peanuts?|gluten|dairy|lactose|shellfish|eggs?|\bno\s+\w+)/gi;

export interface NotePart {
  text: string;
  alert: boolean;
}

/** Splits a free-text note so allergy keywords can be rendered in red. */
export function splitNote(text: string): NotePart[] {
  const parts: NotePart[] = [];
  let last = 0;
  for (const m of text.matchAll(ALERT_WORDS)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), alert: false });
    parts.push({ text: m[0], alert: true });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), alert: false });
  return parts;
}

export const courseOf = (k: Kot): string[] =>
  Array.from(new Set(k.kot_items.map((i) => i.course).filter((c): c is string => Boolean(c))));

// ---- sound ---------------------------------------------------------------------

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Call from a user gesture so browsers allow later sounds. */
export function unlockAudio(): void {
  audio();
}

function tones(notes: { f: number; at: number; dur: number; type?: OscillatorType }[]): void {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime;
  notes.forEach(({ f, at, dur, type = 'sine' }) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, t0 + at);
    gain.gain.exponentialRampToValueAtTime(0.4, t0 + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t0 + at);
    osc.stop(t0 + at + dur + 0.05);
  });
}

export type Chime = 'new' | 'modified' | 'cancelled' | 'late';

export function playChime(kind: Chime): void {
  switch (kind) {
    case 'new':
      tones([{ f: 880, at: 0, dur: 0.25 }, { f: 1174, at: 0.18, dur: 0.4 }]);
      break;
    case 'modified':
      tones([{ f: 660, at: 0, dur: 0.18 }, { f: 660, at: 0.25, dur: 0.18 }, { f: 880, at: 0.5, dur: 0.3 }]);
      break;
    case 'cancelled':
      tones([{ f: 300, at: 0, dur: 0.3, type: 'sawtooth' }, { f: 220, at: 0.3, dur: 0.5, type: 'sawtooth' }]);
      break;
    case 'late':
      tones([{ f: 520, at: 0, dur: 0.15, type: 'square' }, { f: 520, at: 0.3, dur: 0.15, type: 'square' }]);
      break;
  }
}

export const chimeFor = (t: KotType): Chime =>
  t === 'Cancelled' || t === 'Partially cancelled' ? 'cancelled' : t === 'Order Modified' ? 'modified' : 'new';
