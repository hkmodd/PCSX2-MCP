import * as net from 'node:net';

type Framer = (buffer: Buffer) => number | undefined;

// The legacy protocols are ordered. Bind queued work and its one reply to
// this connection instance. A failed exchange permanently retires the stream.
export class RequestStream {
  private socket = new net.Socket();
  private tail: Promise<unknown> = Promise.resolve();
  private ready = false;
  private pending?: { finish(data: Buffer): void; fail(error: Error): void };
  private chunks: Buffer[] = [];
  private size = 0;

  constructor(private endpoint: net.NetConnectOpts, private frame: Framer,
              private limit: number, private timeout: number) {}

  async open() {
    const socket = this.socket;
    socket.on('data', (chunk: Buffer) => {
      try {
        this.size += chunk.length;
        if (!this.pending || this.size > this.limit) throw new Error('Unexpected or oversized response');
        this.chunks.push(chunk);
        // JSON frames end in newline. Binary frames may complete on any byte.
        const data = Buffer.concat(this.chunks, this.size);
        const length = this.frame(data);
        if (length === undefined || length > data.length) return;
        if (length !== data.length) throw new Error('Trailing response data');
        const pending = this.pending;
        this.pending = undefined;
        this.size = 0;
        this.chunks = [];
        pending.finish(data);
      } catch (error) { this.close(error as Error); }
    });
    socket.on('error', error => this.close(error));
    socket.on('close', () => this.close(new Error('Peer closed connection')));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.close(new Error('Connection timeout')), 3000);
      const closed = () => { clearTimeout(timer); reject(new Error('Connection closed during handshake')); };
      socket.once('close', closed);
      socket.once('error', reject);
      socket.connect(this.endpoint, () => {
        clearTimeout(timer);
        socket.off('close', closed);
        socket.off('error', reject);
        this.ready = true;
        resolve();
      });
    });
  }

  get connected() { return this.ready; }

  close(error = new Error('Disconnected')) {
    this.ready = false;
    this.socket.destroy();
    this.pending?.fail(error);
    this.pending = undefined;
    this.size = 0;
    this.chunks = [];
  }

  request<T>(packet: Buffer, decode: (data: Buffer) => T, mutation?: string): Promise<T> {
    const task = this.tail.then(async () => {
      if (!this.ready) throw new Error('Disconnected before dispatch');
      try {
        const data = await new Promise<Buffer>((resolve, reject) => {
          const timer = setTimeout(() => this.close(new Error('Response timeout')), this.timeout);
          this.pending = {
            finish(data) { clearTimeout(timer); resolve(data); },
            fail(error) { clearTimeout(timer); reject(error); }
          };
          this.socket.write(packet);
        });
        return decode(data);
      } catch (error) {
        this.close();
        if (mutation) throw new Error(mutation + ': outcome unknown after dispatch. Do not retry. ' + error);
        throw error;
      }
    });
    this.tail = task.catch(() => {});
    return task;
  }
}
