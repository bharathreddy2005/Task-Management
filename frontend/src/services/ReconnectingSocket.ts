/** Reconnect transient failures with bounded backoff; let callers reload persisted state. */
export class ReconnectingSocket {
  private socket: WebSocket | null = null;
  private stopped = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private attempts = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  private url: string;
  constructor(url: string) { this.url = url; this.connect(); }
  get readyState() { return this.socket?.readyState ?? WebSocket.CLOSED; }
  send(data: string) {
    if (this.socket?.readyState !== WebSocket.OPEN) throw new Error('Connection is offline');
    this.socket.send(data);
  }
  close() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.heartbeat);
    this.socket?.close();
  }
  private connect() {
    if (this.stopped) return;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    socket.onopen = (event) => {
      this.attempts = 0;
      clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ event: 'ping' }));
      }, 25000);
      this.onopen?.(event);
      window.dispatchEvent(new Event('app:socket_reconnected'));
    };
    socket.onmessage = event => this.onmessage?.(event);
    socket.onerror = event => this.onerror?.(event);
    socket.onclose = event => {
      clearInterval(this.heartbeat);
      this.onclose?.(event);
      if (this.stopped || [4001, 4003, 1008].includes(event.code)) return;
      const delay = Math.min(30000, 1000 * 2 ** this.attempts++) + Math.random() * 300;
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };
  }
}
