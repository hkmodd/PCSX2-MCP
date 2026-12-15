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
