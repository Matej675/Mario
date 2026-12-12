// Tablet side of the phone link. Owns the PeerJS peer, accepts one phone (newest wins),
// keeps the latest input, measures round-trip time and notices when the phone goes quiet.
import Peer, { type DataConnection } from 'peerjs';
import { decodeInput, peerIdForCode, peerOptions, randomCode, seqNewer, type HostToPhone, type InputPacket, type PhoneToHost } from '../../shared/protocol';

export type LinkState = 'starting' | 'waiting' | 'connected' | 'lost' | 'offline';

const STORE_KEY = 'tiltrally2-code';
const LOST_AFTER_MS = 450;     // no input for this long = controller lost

export class HostLink {
  code = '';
  state: LinkState = 'starting';
  error = '';
  rtt = 0;                      // ms
  inputHz = 0;
  /** Latest input from the phone (zeros when nothing has arrived). */
  readonly input: InputPacket = { seq: 0, steer: 0, throttle: 0, brake: 0 };
  lastInputAt = 0;
  onState: (s: LinkState) => void = () => {};
  onMessage: (m: PhoneToHost) => void = () => {};

  private ctl: DataConnection | null = null;
  private inp: DataConnection | null = null;
  private phoneId = '';
  private haveSeq = false;
  private pingId = 0;
  private pingSent = new Map<number, number>();
  private countWindow = 0;
  private countStart = performance.now();

  start(attempt = 0): void {
    let saved = '';
    try { saved = localStorage.getItem(STORE_KEY) || ''; } catch { /* private mode */ }
    this.code = attempt === 0 && /^[A-Z0-9]{4}$/.test(saved) ? saved : randomCode();
    const peer = new Peer(peerIdForCode(this.code), peerOptions());
    peer.on('open', () => {
      try { localStorage.setItem(STORE_KEY, this.code); } catch { /* ignore */ }
      this.error = '';
      this.set(this.ctl?.open ? 'connected' : 'waiting');
    });
    peer.on('connection', c => this.accept(c));
    peer.on('disconnected', () => {
      // lost the signalling server: existing phone connections keep working, but re-register for new ones
      setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500);
    });
    peer.on('error', (e: { type: string }) => {
      if (e.type === 'unavailable-id' && attempt < 6) { peer.destroy(); this.start(attempt + 1); return; }
      if (e.type === 'peer-unavailable') return;
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        this.error = 'Can’t reach the pairing service. Retrying…';
        if (this.state === 'starting' || this.state === 'waiting') this.set('offline');
        setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000);
      } else if (e.type === 'browser-incompatible') { this.error = 'This browser can’t do WebRTC.'; this.set('offline'); }
    });
    setInterval(() => this.ping(), 250);
  }

  get controllerUrl(): string {
    const u = new URL('controller.html', location.href);
    u.search = location.search; u.hash = this.code;
    return u.href;
  }

  /** True while the phone is connected and sending input. */
  get live(): boolean { return this.state === 'connected'; }

  send(m: HostToPhone): void {
    if (this.ctl?.open) { try { this.ctl.send(m); } catch { /* channel closing */ } }
  }

  /** Call every frame: detects a silent controller. */
  tick(now: number): void {
    if (this.state === 'connected' && now - this.lastInputAt > LOST_AFTER_MS) this.set('lost');
    if (now - this.countStart > 1000) { this.inputHz = this.countWindow * 1000 / (now - this.countStart); this.countWindow = 0; this.countStart = now; }
  }

  private accept(c: DataConnection): void {
    const kind = c.label === 'in' ? 'in' : 'ctl';
    c.on('open', () => {
      if (c.peer !== this.phoneId) {         // a new phone replaces the old one
        this.closePhone();
        this.phoneId = c.peer; this.haveSeq = false;
      }
      if (kind === 'in') { this.inp?.close(); this.inp = c; } else { this.ctl?.close(); this.ctl = c; }
    });
    c.on('data', d => kind === 'in' ? this.onInput(d) : this.onCtl(d));
    c.on('close', () => {
      if (c === this.ctl) { this.ctl = null; this.set('lost'); }
      if (c === this.inp) this.inp = null;
    });
    c.on('error', () => { /* close follows */ });
  }

  private closePhone(): void {
    try { this.ctl?.close(); } catch { /* ignore */ }
    try { this.inp?.close(); } catch { /* ignore */ }
    this.ctl = this.inp = null;
  }

  private onInput(d: unknown): void {
    const p = decodeInput(d);
    if (!p) return;
    if (this.haveSeq && !seqNewer(p.seq, this.input.seq)) return;    // stale (arrived out of order)
    this.haveSeq = true;
    Object.assign(this.input, p);
    this.lastInputAt = performance.now();
    this.countWindow++;
    if (this.state !== 'connected' && this.ctl?.open) this.set('connected');
  }

  private onCtl(d: unknown): void {
    if (!d || typeof d !== 'object') return;
    const m = d as PhoneToHost;
    if (m.t === 'pong') {
      const sent = this.pingSent.get(m.id);
      if (sent !== undefined) { const r = performance.now() - sent; this.rtt = this.rtt ? this.rtt * 0.8 + r * 0.2 : r; this.pingSent.delete(m.id); }
      return;
    }
    this.onMessage(m);
  }

  private ping(): void {
    if (!this.ctl?.open) return;
    const id = ++this.pingId;
    this.pingSent.set(id, performance.now());
    if (this.pingSent.size > 20) this.pingSent.delete(this.pingSent.keys().next().value as number);
    this.send({ t: 'ping', id });
  }

  private set(s: LinkState): void {
    if (s === this.state) return;
    this.state = s;
    if (s !== 'connected') { this.input.throttle = 0; this.input.brake = 0; }
    this.onState(s);
  }
}
