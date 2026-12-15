/**
 * PCSX2 Debug Server Client
 * Talks to the custom C++ JSON/TCP server inside PCSX2 (port 21512)
 * 
 * This REPLACES the GDB client — gives us EVERYTHING:
 *   - Full 128-bit registers (all 7 categories)
 *   - Native PCSX2 disassembly
 *   - Expression evaluation with symbol lookup
 *   - Conditional breakpoints
 *   - Memory watchpoints (read/write/onChange)
 *   - Step and step-over (delay slot aware)
 *   - Thread list, module list
 *   - String reading, address validation
 * 
 * Protocol: newline-delimited JSON over TCP
 * Request:  {"cmd":"...", ...}\n
 * Response: {"ok":true, ...}\n
 */

import { parseStatus, parseOwner, parseCleanup } from './debug-contract.js';
import { z } from 'zod';
import { RequestStream } from './request-stream.js';

export interface DebugRegister {
  name: string;
  value: string;  // 32-char hex string (128-bit)
  display: string; // PCSX2's formatted display
}

export interface RegisterCategory {
  size: number;  // bits per register
  count: number;
  regs: DebugRegister[];
}


export interface DisasmInstruction {
  address: string;
  opcode: string;
  disasm: string;
}

export interface BreakpointInfo {
  address: string;
  kind?: 'gui' | 'mcp';
  owner?: string;
  enabled: boolean;
  temporary: boolean;
  stepping: boolean;
  has_condition: boolean;
  condition?: string;
  description?: string;
}

export interface MemcheckInfo {
  start: string;
  end: string;
  hits: number;
  last_pc: string;
  last_addr: string;
  description?: string;
}

export interface ThreadInfo {
  id: number;
  pc: string;
  status: number;
  wait_type: number;
}

export interface StepResult {
  old_pc: string;
  new_pc: string;
  disasm: string;
  opcode: string;
}

export interface EvalResult {
  ok: boolean;
  result?: number;
  hex?: string;
  error?: string;
}

type CpuTarget = 'ee' | 'iop';

const pcHex = z.string().regex(/^0x[0-9a-f]{8}$/i);
const stepReply = z.object({
  ok:z.literal(true), old_pc:pcHex, new_pc:pcHex, opcode:pcHex, disasm:z.string(),
}).passthrough();

export class DebugServerClient {
  private stream?: RequestStream;
  private exactOwnership = false;
  private sequence = 0;
  private correlated = false;
  constructor(private host = '127.0.0.1', private port = 21512, private timeout = 10000,
              private readonly selection?: {session:string; generation:string}) {}

  async connect() {
    this.disconnect();
    this.exactOwnership = false;
    this.correlated = false;
    this.stream = new RequestStream({host:this.host, port:this.port}, data => {
      const newline = data.indexOf(10);
      return newline < 0 ? undefined : newline + 1;
    }, 1024 * 1024, this.timeout);
    await this.stream.open();
  }

  private send(cmd: Record<string, any>, validate?: (reply: any) => unknown): Promise<any> {
    if (!this.stream) throw new Error('DebugServer disconnected');
    const id = ++this.sequence;
    const mutation = /^(write_|set_|clear_|remove_|resume$|pause$|step)/.test(cmd.cmd);
    if (this.selection && cmd.cmd !== 'status') {
      if (!this.exactOwnership) throw new Error('Selected VM handshake required');
      cmd = {...cmd, expected_session:this.selection.session, expected_generation:this.selection.generation};
    }
    return this.stream.request(Buffer.from(JSON.stringify({...cmd, id}) + '\n'), data => {
      const reply = JSON.parse(data.toString('utf8'));
      if (typeof reply?.ok !== 'boolean' || ((this.correlated || reply.id !== undefined) && reply.id !== id))
        throw new Error('Invalid DebugServer response or correlation ID');
      if (reply.id === id) this.correlated = true;
      if (reply.ok && validate) return validate(reply);
      return reply;
    }, mutation ? cmd.cmd : undefined);
  }

  disconnect() { this.stream?.close(); }
  isConnected() { return this.stream?.connected ?? false; }

  // ===== Status =====

  async getStatus(cpu: CpuTarget = 'ee') {
    const stream = this.stream;
    const resp = await this.send({ cmd: 'status', cpu }, reply => ({ok:true, data:parseStatus(reply.data)}));
    if (!resp.ok) throw new Error(resp.error);
    if (this.stream !== stream) throw new Error('Connection changed during status');
    if (this.selection && (resp.data.session !== this.selection.session ||
        resp.data.generation !== this.selection.generation || resp.data.session_guard !== true ||
        resp.data.ownership !== 'exact')) {
      this.disconnect();
      throw new Error('Selected VM identity or native guard capability mismatch');
    }
    this.exactOwnership = resp.data.ownership === 'exact';
    return resp.data;
  }

  private requireOwnership() {
    if (!this.isConnected() || !this.exactOwnership)
      throw new Error('Exact ownership requires a status handshake with the pinned DebugServer');
  }

  // ===== Registers =====

  /** Read all registers (all categories or specific one) */
  async readRegisters(cpu: CpuTarget = 'ee', category?: number): Promise<any> {
    const cmd: any = { cmd: 'read_registers', cpu };
    if (category !== undefined) cmd.category = category;
    const resp = await this.send(cmd);
    if (!resp.ok) throw new Error(resp.error);
    return resp.data;
  }

  /** Write a 128-bit register */
  async writeRegister(category: number, index: number, value: string, cpu: CpuTarget = 'ee'): Promise<void> {
    const resp = await this.send({ cmd: 'write_register', cpu, category, index, value });
    if (!resp.ok) throw new Error(resp.error);
  }

  /** Set the Program Counter */
  async setPC(value: string, cpu: CpuTarget = 'ee'): Promise<void> {
    const resp = await this.send({ cmd: 'set_pc', cpu, value });
    if (!resp.ok) throw new Error(resp.error);
  }

  // ===== Memory =====

  /** Read memory as hex string */
  async readMemory(address: string, length: number, cpu: CpuTarget = 'ee'): Promise<string> {
    const resp = await this.send({ cmd: 'read_memory', cpu, address, length });
    if (!resp.ok) throw new Error(resp.error);
    if (typeof resp.hex !== 'string' || resp.hex.length !== length * 2 || /[^a-f0-9]/i.test(resp.hex))
      throw new Error('Invalid native memory read length or hex');
    return resp.hex;
  }

  /** Read memory as Buffer */
  async readMemoryBuffer(address: string, length: number, cpu: CpuTarget = 'ee'): Promise<Buffer> {
    const hex = await this.readMemory(address, length, cpu);
    return Buffer.from(hex, 'hex');
  }

  /** Write memory from hex string */
  async writeMemory(address: string, data: string, cpu: CpuTarget = 'ee'): Promise<number> {
    const resp = await this.send({ cmd: 'write_memory', cpu, address, data }, reply => {
      if (reply.written !== data.length / 2) throw new Error('Incomplete native write receipt');
      return reply;
    });
    if (!resp.ok) throw new Error(resp.error);
    return resp.written;
  }

  /** Read a null-terminated string */
  async readString(address: string, maxLength = 256, cpu: CpuTarget = 'ee'): Promise<string> {
    const resp = await this.send({ cmd: 'read_string', cpu, address, max_length: maxLength });
    if (!resp.ok) throw new Error(resp.error);
    return resp.string;
  }

  /** Check if an address is valid */
  async isValidAddress(address: string, cpu: CpuTarget = 'ee'): Promise<boolean> {
    const resp = await this.send({ cmd: 'is_valid_address', cpu, address });
    if (!resp.ok) throw new Error(resp.error);
    return resp.valid;
  }

  // ===== Disassembly (NATIVE PCSX2!) =====

  /** Disassemble using PCSX2's own disassembler — perfect output */
  async disassemble(address: string, count = 20, simplify = true, cpu: CpuTarget = 'ee'): Promise<DisasmInstruction[]> {
    const resp = await this.send({ cmd: 'disassemble', cpu, address, count, simplify });
    if (!resp.ok) throw new Error(resp.error);
    return resp.instructions;
  }

  // ===== Expression Evaluation =====

  /** Evaluate a MIPS expression (e.g., "v0 + 0x100", "gp + 0x20") with symbol support */
  async evaluate(expression: string, cpu: CpuTarget = 'ee'): Promise<EvalResult> {
    const resp = await this.send({ cmd: 'evaluate', cpu, expression });
    return resp;
  }

  // ===== Breakpoints =====

  /** Set a breakpoint (optionally with condition expression and description) */
  async setBreakpoint(address: string, options?: { condition?: string; description?: string; temporary?: boolean; cpu?: CpuTarget }) {
    this.requireOwnership();
    const resp = await this.send({cmd:'set_breakpoint', cpu:'ee', ...options, address},
      reply => ({ok:true, row:parseOwner(reply, address)}));
    if (!resp.ok) throw new Error(resp.error);
    return resp.row;
  }

  async removeBreakpoint(address: string, owner: string, cpu: CpuTarget = 'ee') {
    this.requireOwnership();
    if (!owner) throw new Error('Exact breakpoint owner required');
    const resp = await this.send({cmd:'remove_breakpoint', cpu, address, owner},
      reply => ({ok:true, row:parseOwner(reply, address, owner)}));
    if (!resp.ok) throw new Error(resp.error);
    return resp.row;
  }

  async listBreakpoints(cpu: CpuTarget = 'ee'): Promise<BreakpointInfo[]> {
    const resp = await this.send({ cmd: 'list_breakpoints', cpu });
    if (!resp.ok) throw new Error(resp.error);
    return resp.breakpoints;
  }

  // ===== Memory Watchpoints =====

  /** Set a memory watchpoint (read/write/access/onchange) with optional condition */
  async setMemcheck(address: string, end: string, options?: {
    type?: 'read' | 'write' | 'readwrite' | 'onchange';
    action?: 'break' | 'log' | 'both';
    condition?: string;
    description?: string;
    cpu?: CpuTarget;
  }): Promise<void> {
    const resp = await this.send({
      cmd: 'set_memcheck',
      cpu: options?.cpu || 'ee',
      address,
      end,
      type: options?.type || 'write',
      action: options?.action || 'break',
      condition: options?.condition,
      description: options?.description,
    });
    if (!resp.ok) throw new Error(resp.error);
  }

  async removeMemcheck(address: string, end: string, cpu: CpuTarget = 'ee'): Promise<void> {
    const resp = await this.send({ cmd: 'remove_memcheck', cpu, address, end });
    if (!resp.ok) throw new Error(resp.error);
  }

  async listMemchecks(cpu: CpuTarget = 'ee'): Promise<MemcheckInfo[]> {
    const resp = await this.send({ cmd: 'list_memchecks', cpu });
    if (!resp.ok) throw new Error(resp.error);
    return resp.memchecks;
  }

  // ===== Execution Control =====

  async pause(cpu: CpuTarget = 'ee'): Promise<string> {
    const resp = await this.send({ cmd: 'pause', cpu }, r => ({ok:true, pc:pcHex.parse(r.pc)}));
    if (!resp.ok) throw new Error(resp.error);
    return resp.pc;
  }

  async resume(cpu: CpuTarget = 'ee'): Promise<void> {
    const resp = await this.send({ cmd: 'resume', cpu });
    if (!resp.ok) throw new Error(resp.error);
  }

  async stopEvent() {
    const reply = await this.send({cmd:'get_stop_event'});
    if (!reply.ok) throw new Error(reply.error);
    return reply.event;
  }

  async snapshot(ranges: {address:string; length:number}[]) {
    const reply = await this.send({cmd:'snapshot',ranges});
    if (!reply.ok) throw new Error(reply.error);
    return reply.data;
  }

  private async runStep(cmd: 'step' | 'step_over', cpu: CpuTarget) {
    const reply = await this.send({cmd, cpu}, result => {
      // The historical server omits opcode from step_over.
      if (!this.exactOwnership && cmd === 'step_over')
        return stepReply.partial({opcode:true}).parse(result);
      const step = stepReply.parse(result);
      if (this.exactOwnership && (result.event?.reason !== 'step_complete' ||
          result.event.pc !== step.new_pc))
        throw new Error('Unverified step boundary');
      return step;
    });
    if (!reply.ok) throw new Error(reply.error);
    return reply;
  }

  /** Single-step one instruction (delay slot aware) */
  async step(cpu: CpuTarget = 'ee'): Promise<StepResult> {
    return this.runStep('step', cpu);
  }

  /** Step over a JAL/JALR — effectively "next" */
  async stepOver(cpu: CpuTarget = 'ee'): Promise<StepResult> {
    return this.runStep('step_over', cpu);
  }

  // ===== Thread/Module Info =====

  async getThreads(cpu: CpuTarget = 'ee'): Promise<ThreadInfo[]> {
    const resp = await this.send({ cmd: 'get_threads', cpu });
    if (!resp.ok) throw new Error(resp.error);
    return resp.threads;
  }

  async getModules(cpu: CpuTarget = 'iop'): Promise<Array<{ name: string; version: number }>> {
    const resp = await this.send({ cmd: 'get_modules', cpu });
    if (!resp.ok) throw new Error(resp.error);
    return resp.modules;
  }

  /** Get call stack backtrace using PCSX2's MipsStackWalk */
  async getBacktrace(cpu: CpuTarget = 'ee', maxFrames = 32): Promise<Array<{ entry: string; pc: string; sp: string; stack_size: number; disasm: string }>> {
    const resp = await this.send({ cmd: 'get_backtrace', cpu, max_frames: maxFrames });
    if (!resp.ok) throw new Error(resp.error);
    return resp.frames;
  }

  // ===== Bulk Operations =====

  async clearAllBreakpoints() {
    this.requireOwnership();
    const resp = await this.send({cmd:'clear_breakpoints', scope:'private'},
      reply => ({ok:true, cleanup:parseCleanup(reply)}));
    if (!resp.ok) throw new Error(resp.error);
    return resp.cleanup;
  }
}
