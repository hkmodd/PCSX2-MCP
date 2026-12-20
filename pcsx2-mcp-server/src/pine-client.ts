/**
 * Pine IPC Client — PCSX2's built-in IPC protocol (TCP port 28011)
 * Can read/write memory, get game info, save/load states
 * Works with vanilla PCSX2 — no patches required
 *
 * Protocol reference: PCSX2/pcsx2/PINE.cpp (ParseCommand)
 *
 * PACKET FORMAT:
 *   Request:  [4-byte LE size (includes these 4 bytes)] [command bytes...]
 *   Response: [4-byte LE size (includes these 4 bytes)] [1-byte result: 0=OK, 0xFF=FAIL] [data...]
 *
 * STRING RESPONSE FORMAT (MsgTitle, MsgID, MsgUUID, MsgGameVersion, MsgVersion):
 *   After the result byte: [4-byte LE string length (includes null)] [string bytes + null]
 *
 * STATUS RESPONSE FORMAT (MsgStatus):
 *   After the result byte: [4-byte LE uint32 status]
 *
 * MEMORY READ RESPONSE FORMAT:
 *   After the result byte: [value in LE, sized by read type]
 */

import { RequestStream } from './request-stream.js';
import { pineEndpoint, endpointName, type PineEndpoint } from './pine-endpoint.js';

// ============================================================
//  Opcodes — MUST match PCSX2's PINE.cpp IPCCommand enum exactly
// ============================================================
export enum PineCmd {
  MsgRead8       = 0x00,
  MsgRead16      = 0x01,
  MsgRead32      = 0x02,
  MsgRead64      = 0x03,
  MsgWrite8      = 0x04,
  MsgWrite16     = 0x05,
  MsgWrite32     = 0x06,
  MsgWrite64     = 0x07,
  MsgVersion     = 0x08,
  MsgSaveState   = 0x09,  // was 0x0C — WRONG!
  MsgLoadState   = 0x0A,  // was 0x0D — WRONG!
  MsgTitle       = 0x0B,  // was 0x0E — WRONG!
  MsgID          = 0x0C,  // was 0x0F — WRONG!
  MsgUUID        = 0x0D,  // was 0x10 — WRONG!
  MsgGameVersion = 0x0E,  // was 0x11 — WRONG!
  MsgStatus      = 0x0F,  // was 0x12 — WRONG!
}

export enum EmuStatus { Running = 0, Paused = 1, Shutdown = 2 }

export class PineClient {
  private endpoint: PineEndpoint;
  private stream?: RequestStream;

  constructor(host?: string, port = 28011, endpoint?: PineEndpoint) {
    this.endpoint = endpoint ?? (host === undefined ? pineEndpoint(port) : { host, port });
  }

  async connect(): Promise<void> {
    this.disconnect();
    this.stream = new RequestStream(this.endpoint, data => {
      if (data.length < 4) return undefined;
      const length = data.readUInt32LE();
      if (length < 5 || length > 650000) throw new Error('Invalid PINE response length');
      return length;
    }, 650000, 5000);
    try { await this.stream.open(); }
    catch (error) { throw new Error(endpointName(this.endpoint) + ': ' + error); }
  }
  isConnected() { return this.stream?.connected ?? false; }
  disconnect() { this.stream?.close(); }

  private async sendCommand(payload: Buffer): Promise<Buffer> {
    if (!this.stream) throw new Error('PINE disconnected');
    const header = Buffer.alloc(4);
    header.writeUInt32LE(payload.length + 4);
    const op = payload[0];
    const mutation = (op >= PineCmd.MsgWrite8 && op <= PineCmd.MsgWrite64) ||
      op === PineCmd.MsgSaveState || op === PineCmd.MsgLoadState;
    const reply = await this.stream.request(Buffer.concat([header,payload]), frame => {
      const data = frame.subarray(4);
      if (data[0] === 0xff && data.length === 1) return data;
      if (data[0] !== 0) throw new Error('Invalid PINE result code');
      if (mutation || op <= PineCmd.MsgRead64 || op === PineCmd.MsgStatus) {
        const size = mutation ? 0 : op === PineCmd.MsgStatus ? 4 : 2 ** op;
        if (data.length !== 1 + size) throw new Error('Invalid PINE payload length');
        if (op === PineCmd.MsgStatus && data.readUInt32LE(1) > EmuStatus.Shutdown)
          throw new Error('Invalid PINE VM state');
      } else if (data.length < 6 || data.readUInt32LE(1) !== data.length - 5 || data.at(-1) !== 0) {
        throw new Error('Invalid PINE string reply');
      }
      return data;
    }, mutation ? 'PINE command ' + op : undefined);
    if (reply[0] !== 0) throw new Error('PINE command rejected: ' + reply[0]);
    return reply;
  }

  // ============================================================
  //  Memory Read
  // ============================================================
  async read8(addr: number): Promise<number> {
    const buf = Buffer.alloc(5); buf[0] = PineCmd.MsgRead8; buf.writeUInt32LE(addr, 1);
    const r = await this.sendCommand(buf);
    return r[1]; // result[0]=OK, result[1]=value
  }

  async read16(addr: number): Promise<number> {
    const buf = Buffer.alloc(5); buf[0] = PineCmd.MsgRead16; buf.writeUInt32LE(addr, 1);
    const r = await this.sendCommand(buf);
    return r.readUInt16LE(1);
  }

  async read32(addr: number): Promise<number> {
    const buf = Buffer.alloc(5); buf[0] = PineCmd.MsgRead32; buf.writeUInt32LE(addr, 1);
    const r = await this.sendCommand(buf);
    return r.readUInt32LE(1);
  }

  async read64(addr: number): Promise<bigint> {
    const buf = Buffer.alloc(5); buf[0] = PineCmd.MsgRead64; buf.writeUInt32LE(addr, 1);
    const r = await this.sendCommand(buf);
    return r.readBigUInt64LE(1);
  }

  async readMemory(addr: number, length: number): Promise<Buffer> {
    const result = Buffer.alloc(length);
    for (let i = 0; i < length; i++) { result[i] = await this.read8(addr + i); }
    return result;
  }

  // ============================================================
  //  Memory Write
  // ============================================================
  async write8(addr: number, val: number): Promise<void> {
    const buf = Buffer.alloc(6); buf[0] = PineCmd.MsgWrite8; buf.writeUInt32LE(addr, 1); buf[5] = val;
    await this.sendCommand(buf);
  }

  async write16(addr: number, val: number): Promise<void> {
    const buf = Buffer.alloc(7); buf[0] = PineCmd.MsgWrite16; buf.writeUInt32LE(addr, 1); buf.writeUInt16LE(val, 5);
    await this.sendCommand(buf);
  }

  async write32(addr: number, val: number): Promise<void> {
    const buf = Buffer.alloc(9); buf[0] = PineCmd.MsgWrite32; buf.writeUInt32LE(addr, 1); buf.writeUInt32LE(val, 5);
    await this.sendCommand(buf);
  }

  async write64(addr: number, val: bigint): Promise<void> {
    const buf = Buffer.alloc(13); buf[0] = PineCmd.MsgWrite64; buf.writeUInt32LE(addr, 1); buf.writeBigUInt64LE(val, 5);
    await this.sendCommand(buf);
  }

  async writeMemory(addr: number, data: Buffer): Promise<void> {
    for (let i = 0; i < data.length; i++) { await this.write8(addr + i, data[i]); }
  }

  // ============================================================
  //  String Queries (Title, ID, UUID, GameVersion, Version)
  //
  //  PCSX2 response format (after size header):
  //    [1 byte: IPC_OK] [4 bytes LE: string length incl. null] [string bytes + null]
  //
  //  Our `sendCommand` returns data starting from the result byte,
  //  so the string length is at offset 1, and string data at offset 5.
  // ============================================================
  private async getString(cmd: PineCmd): Promise<string> {
    const buf = Buffer.alloc(1); buf[0] = cmd;
    const r = await this.sendCommand(buf);
    return r.subarray(5, -1).toString('utf8');
  }

  async getTitle(): Promise<string> { return this.getString(PineCmd.MsgTitle); }
  async getID(): Promise<string> { return this.getString(PineCmd.MsgID); }
  async getUUID(): Promise<string> { return this.getString(PineCmd.MsgUUID); }
  async getGameVersion(): Promise<string> { return this.getString(PineCmd.MsgGameVersion); }
  async getVersion(): Promise<string> { return this.getString(PineCmd.MsgVersion); }

  // ============================================================
  //  Emulator Status
  //
  //  PCSX2 response: [1 byte: IPC_OK] [4 bytes LE: EmuStatus enum]
  // ============================================================
  async getStatus(): Promise<EmuStatus> {
    const buf = Buffer.alloc(1); buf[0] = PineCmd.MsgStatus;
    const r = await this.sendCommand(buf);
    return r.readUInt32LE(1);
  }

  // ============================================================
  //  Save/Load State
  // ============================================================
  async saveState(slot: number): Promise<void> {
    const buf = Buffer.alloc(2); buf[0] = PineCmd.MsgSaveState; buf[1] = slot;
    await this.sendCommand(buf);
  }

  async loadState(slot: number): Promise<void> {
    const buf = Buffer.alloc(2); buf[0] = PineCmd.MsgLoadState; buf[1] = slot;
    await this.sendCommand(buf);
  }
}
