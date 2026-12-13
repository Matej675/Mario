// Wire protocol between the phone (controller) and the tablet (host).
//
// Two PeerJS data connections per phone:
//  - "in"  : unordered, binary, ~60 packets/s. Latest input wins; stale packets are dropped by sequence number.
//  - "ctl" : ordered + reliable JSON for everything that must arrive (pause, reset, camera, haptics, status).

export const PEER_PREFIX = 'tiltrally2-';
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INPUT_HZ = 60;

export function peerIdForCode(code: string): string {
  return PEER_PREFIX + code.toLowerCase();
}

export function normaliseCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export function randomCode(): string {
  let s = '';
  const buf = new Uint32Array(4);
  crypto.getRandomValues(buf);
  for (const v of buf) s += CODE_ALPHABET[v % CODE_ALPHABET.length];
  return s;
}

/** `?peer=host:port` lets you point both pages at your own PeerJS server (used for local testing). */
export function peerOptions(): Record<string, unknown> {
  const q = new URLSearchParams(location.search).get('peer');
  const base = {
    debug: 0,
    config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] },
  };
  if (!q) return base;
  const [host, port] = q.split(':');
  return { ...base, host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost' };
}

// ---------------------------------------------------------------- binary input packet (8 bytes)
export interface InputPacket {
  seq: number;       // 0..65535, wraps
  steer: number;     // -1 (full left) .. 1 (full right)
  throttle: number;  // 0..1
  brake: number;     // 0..1
}

export function encodeInput(p: InputPacket): ArrayBuffer {
  const buf = new ArrayBuffer(8);
  const v = new DataView(buf);
  v.setUint16(0, p.seq & 0xffff);
  v.setInt16(2, Math.round(Math.max(-1, Math.min(1, p.steer)) * 32767));
  v.setUint8(4, Math.round(Math.max(0, Math.min(1, p.throttle)) * 255));
  v.setUint8(5, Math.round(Math.max(0, Math.min(1, p.brake)) * 255));
  return buf;
}

export function decodeInput(data: unknown): InputPacket | null {
  let buf: ArrayBuffer | null = null;
  if (data instanceof ArrayBuffer) buf = data;
  else if (ArrayBuffer.isView(data)) buf = (data.buffer as ArrayBuffer).slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (!buf || buf.byteLength < 6) return null;
  const v = new DataView(buf);
  return { seq: v.getUint16(0), steer: v.getInt16(2) / 32767, throttle: v.getUint8(4) / 255, brake: v.getUint8(5) / 255 };
}

/** True if sequence number a is newer than b, with 16-bit wrap-around. */
export function seqNewer(a: number, b: number): boolean {
  const d = (a - b) & 0xffff;
  return d !== 0 && d < 0x8000;
}

// ---------------------------------------------------------------- control messages (JSON)
export type PhoneToHost =
  | { t: 'hello'; v: 2; ua: string }
  | { t: 'pause' }
  | { t: 'reset' }
  | { t: 'cam' }
  | { t: 'cfg'; steerAtSpeed: number; power: number }   // car preferences from the phone's settings (0..1)
  | { t: 'pong'; id: number };

export type HostToPhone =
  | { t: 'ping'; id: number }
  | { t: 'bz'; p: number | number[] }
  | { t: 'st'; mode: HostMode; kmh: number; gear: string; rpm: number; msg: string; rtt: number };

export type HostMode = 'lobby' | 'drive' | 'paused';
