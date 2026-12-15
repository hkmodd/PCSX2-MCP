import { z } from 'zod';

const address = z.string().regex(/^0x[0-9a-f]{8}$/i);
const counter = z.string().regex(/^\d+$/);
const base = z.object({
  alive: z.boolean(), paused: z.boolean(), pc: address.optional(),
  cycles: z.number().int().optional(),
}).passthrough();
const status = base.extend({
  state: z.enum(['initializing', 'running', 'paused', 'resetting', 'stopping', 'shutdown']),
  session: z.string().uuid(), generation: counter, epoch: counter,
  quiescent: z.boolean(), pc_valid: z.boolean(), pc_fresh: z.boolean(),
  ownership: z.literal('exact'),
  active_operation: z.object({type: z.enum(['step','resume']), request_id: z.number().int().optional()}).nullable(),
});

export function parseStatus(value: unknown) {
  const data = base.parse(value);
  // Older servers only report a subset. Preserve those fields verbatim.
  if (!('ownership' in data || 'epoch' in data || 'state' in data)) return data;
  const observed = status.parse(data);
  if (observed.paused !== (observed.state === 'paused') ||
      (observed.quiescent && !observed.paused) ||
      observed.pc_valid !== observed.quiescent || observed.pc_fresh !== observed.pc_valid ||
      observed.pc_valid !== (observed.pc !== undefined) ||
      observed.pc_valid !== (observed.cycles !== undefined))
    throw new Error('Inconsistent native status observation');
  return observed;
}

const owned = z.object({address, owner: z.string().uuid()});
export function parseOwner(reply: unknown, requested: string, expected?: string) {
  const row = owned.parse(reply);
  if (Number(row.address) !== Number(requested) || (expected !== undefined && expected !== row.owner))
    throw new Error('Wrong breakpoint address or owner in reply');
  return row;
}
export function parseCleanup(reply: unknown) {
  return z.object({scope: z.literal('private'), removed: z.array(owned), watchpoints_removed: z.literal(0)}).parse(reply);
}

const frame = z.object({
  entry: address.nullable(), pc: address, sp: address,
  stack_size: z.number().int().nullable(), disasm: z.string(),
});

export function parseBacktrace(reply: unknown, limit: number) {
  const result = z.object({
    frames: z.array(z.unknown()).max(128), partial: z.boolean().optional(),
    frame_count: z.number().int().optional(), reason: z.string().min(1).optional(),
    link_hint: z.object({call_pc: address, return_pc: address}).optional(),
  }).parse(reply);
  const legacy = result.partial === undefined;
  if (!legacy && (result.partial !== true || !result.reason || result.frame_count !== result.frames.length))
    throw new Error('Invalid partial backtrace response');
  if (result.frames.length > limit) throw new Error('Backtrace exceeds requested limit');
  // Older walkers expose neither read validity nor the provenance of a caller.
  const frames = (legacy ? result.frames.slice(0, 1) : result.frames).map(raw => {
    const row = frame.parse(raw);
    if ((Number(row.pc) & 3) !== 0) throw new Error('Unaligned backtrace PC');
    if (legacy) return {...row, entry:null, stack_size:null, disasm:'(legacy instruction unverified)'};
    if (row.entry !== null && (Number(row.entry) & 3) !== 0)
      throw new Error('Unaligned function entry');
    return row;
  });
  const hint = legacy ? undefined : result.link_hint;
  if (hint && ((Number(hint.call_pc) & 3) !== 0 || Number(hint.call_pc) + 8 !== Number(hint.return_pc)))
    throw new Error('Invalid link hint');
  return {frames, ...(hint ? {hint} : {}), reason:legacy ? 'legacy walker; caller and instruction unverified' : result.reason};
}
