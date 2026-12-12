// Phone side of the link: connects to the tablet's code, streams input at 60 Hz, reconnects on its own.
import Peer, { type DataConnection } from 'peerjs';
import { encodeInput, INPUT_HZ, peerIdForCode, peerOptions, type HostToPhone, type PhoneToHost } from '../shared/protocol';

export type PhoneLinkState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export class PhoneLink {
  state: PhoneLinkState = 'idle';
  error = '';
  onState: (s: PhoneLinkState) => void = () => {};
  onMessage: (m: HostToPhone) => void = () => {};
  /** Filled in by the UI every frame; sent 60×/s. */
  readonly input = { steer: 0, throttle: 0, brake: 0 };

  private peer: Peer | null = null;
  private ctl: DataConnection | null = null;
  private inp: DataConnection | null = null;
  private code = '';
  private seq = 0;
  private everConnected = false;
  private retryTimer = 0;
  private sendTimer = 0;

  connect(code: string): void {
    this.code = code;
    this.set('connecting');
    if (!this.peer || this.peer.destroyed) {
      const peer = new Peer(peerOptions());
      this.peer = peer;
      peer.on('open', () => this.open());
      peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1000));
      peer.on('error', (e: { type: string }) => {
        if (e.type === 'peer-unavailable') {
          if (this.everConnected) this.retry();
          else this.fail(`No game found with code ${this.code}. Check the tablet shows the same letters.`);
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
          if (this.everConnected) this.retry(); else this.fail('Can’t reach the pairing service. Check the internet connection.');
        } else if (e.type === 'browser-incompatible') this.fail('This browser can’t do WebRTC.');
      });
    } else if (this.peer.open) this.open();
    if (!this.sendTimer) this.sendTimer = window.setInterval(() => this.sendInput(), 1000 / INPUT_HZ);
  }

  send(m: PhoneToHost): void { if (this.ctl?.open) { try { this.ctl.send(m); } catch { /* closing */ } } }

  private open(): void {
    if (!this.peer?.open) return;
    try { this.ctl?.close(); this.inp?.close(); } catch { /* ignore */ }
    const host = peerIdForCode(this.code);
    const ctl = this.peer.connect(host, { label: 'ctl', reliable: true, serialization: 'json' });
    const inp = this.peer.connect(host, { label: 'in', reliable: false, serialization: 'raw' });
    this.ctl = ctl; this.inp = inp;
    const timeout = window.setTimeout(() => {
      if (!ctl.open) { if (this.everConnected) this.retry(); else this.fail('The tablet didn’t answer. Make sure the game is open on it, then try again.'); }
    }, 10000);
    ctl.on('open', () => {
      clearTimeout(timeout);
      this.everConnected = true;
      this.send({ t: 'hello', v: 2, ua: navigator.userAgent.slice(0, 80) });
      this.set('connected');
    });
    ctl.on('data', d => {
      const m = d as HostToPhone;
      if (m && typeof m === 'object' && m.t === 'ping') this.send({ t: 'pong', id: m.id });
      else if (m && typeof m === 'object') this.onMessage(m);
    });
    ctl.on('close', () => { if (this.ctl === ctl) this.retry(); });
    ctl.on('error', () => { /* close follows */ });
    inp.on('error', () => { /* ignore */ });
  }

  private sendInput(): void {
    const c = this.inp;
    if (!c?.open) return;
    this.seq = (this.seq + 1) & 0xffff;
    try { c.send(encodeInput({ seq: this.seq, ...this.input })); } catch { /* buffer full or closing */ }
  }

  private retry(): void {
    this.set('reconnecting');
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      if (!this.peer || this.peer.destroyed) { this.peer = null; this.connect(this.code); }
      else if (this.peer.disconnected) this.peer.reconnect();
      else this.open();
    }, 1200);
  }

  private fail(msg: string): void { this.error = msg; this.set('failed'); }

  private set(s: PhoneLinkState): void { if (s !== this.state) { this.state = s; this.onState(s); } }
}
