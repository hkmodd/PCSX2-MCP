# Disposable real-guest validation (awaiting approval)

The tests below are proposed. A signed local app and a successful packaged diagnostic establish no guest result. Keep the existing emulator, firmware stores, memory cards, running research sessions and debugger inventory isolated. Obtain separate authorization for this fixture, its GUI sentinel, each run and the disconnect case. Never point either adapter at an existing session.

## Fixture and identity

Generate this repository's freestanding test program in a new directory. It has no disc, dependencies, game code or writes to guest memory. Delay slots change only the fixture's own GPRs. The generator refuses to overwrite a file.

```sh
python3 pcsx2-plugin/pinned/fixtures/make-probe.py "$WORK/probe.elf"
shasum -a 256 "$WORK/probe.elf"
```

Expected SHA-256 is `8a643fce1f7945c353f0d038013865de56456998088ebd2b232bfa964e7e65fd`. The pinned ELF XOR checksum calculated offline is `0x66e6444b`. The little-endian R5900 ELF has one read/execute segment at `0x00100000`, size 56 bytes. Offsets below are hexadecimal relative to that address. Verify its loaded bytes and disassembly against the source before executing.

## Gate B preflight

Gate A used **data-probe**, a different ELF. Its last observed PC 0x00100020, session, generation and epoch are historical. The branch fixture's entry cannot be reached by continuing that self-loop. Leave that process alone. A new boot, the GUI sentinel, native breakpoint operations, six run/step operations below, disconnect, and operator safety pause all require explicit Gate B authorization. Book a separate process, new data parent, fresh short socket directory and unused ports, e.g. native 21520 and PINE slot 28120 after checking availability. Use the [isolated launch instructions](macos-arm64.md) and [session-selected adapter](full-feature-campaign.md).

1. Hash the signed packaged binary and the generated ELF. Record the disposable paths. Configure only its disposable profile for the EE interpreter and private PINE. Launch once with `TMPDIR="$SOCKDIR" PCSX2_MCP_PORT=21520 "$BIN" -datapath "$DATA" -debugger "$WORK/probe.elf"`. The pin's `-debugger` requests an entry breakpoint. If execution misses entry or its temporary row remains, stop. Do not repair by resetting or changing PC.
2. Check process/endpoint ownership independently. Obtain fresh native status, then close only the idle discovery connection after verifying it owns no targets or run. Start a dedicated adapter pinned with the observed `PCSX2_MCP_SESSION` and `PCSX2_MCP_GENERATION`. Call `pcsx2_connect {"mode":"debug","debug_port":21520}` and `pcsx2_status {}`. Require exact identity, `session_guard:true`, exact ownership, paused, quiescent, fresh valid PC **0x00100000**, no active operation. Corroborate entry in the EE GUI, interpreter in the disposable profile/log and CRC in same-process PINE metadata. Keep only the selected native client for mutations.
3. Record GUI/native execution and watch inventories. Require both empty initially. Ask the operator to install the only GUI breakpoint, an enabled unconditional EE sentinel at **0x00100034** (unreachable); compare GUI and `pcsx2_list_breakpoints {}`, including kind, address, enabled state and condition. No other GUI changes during the trial.
4. Take two `pcsx2_snapshot {"ranges":[{"address":"0x00100000","length":56}]}` captures. Compare PC, epoch, cycles and all registers. Verify all bytes against ELF offset 4096 and independently via the private PINE endpoint. Disassemble 14 words, record the initial low words of s0 and s1. For a discriminating delay-slot test require s0 different from 0x11 and s1 different from 0x22 immediately before their respective branches. Stop if indistinguishable; never seed registers via writes.

## Exact operation sequence

All addresses below are EE virtual addresses. Before each mutation re-read status, actual PC, epoch and inventory at the preceding verified boundary. A run changes epoch. Require the same session and generation, an advanced epoch after each run and a stable epoch across read-only checks. Record the current event sequence before **each** run (empty initial record allowed). Compare decimal counters numerically.

| Start PC | Single operation | Required result |
|---|---|---|
| 0x00100000 | `pcsx2_set_breakpoint {"address":"0x00100004","temporary":true,"description":"gate-b-straight"}` | Valid exact address and fresh UUID O. List shows O as temporary MCP plus the GUI sentinel. Preserve original GUI inventory. |
| 0x00100000 | `pcsx2_continue {}` | New `owned_breakpoint` at 0x00100004, owner O, cleanup `removed_owned_target`. Only the sentinel remains. |
| 0x00100004 | `pcsx2_remove_breakpoint {"address":"0x00100004","owner":"<actual O>"}` | Expected explicit stale-owner rejection. List still has only the same sentinel, status and snapshot unchanged. This tests an expired ID after automatic cleanup. |
| 0x00100004 | `pcsx2_step {"count":1}` | NOP → 0x00100008, new `step_complete`. |
| 0x00100008 | `pcsx2_step {"count":1}` | Taken BEQ (0x10000002) → 0x00100014. Delay slot at 0x0010000c (0x24100011) sets s0 low word to 0x11. |
| 0x00100014 | `pcsx2_step {"count":1}` | Untaken BNE (0x14000003) → 0x0010001c. Delay slot at 0x00100018 (0x24110022) sets s1 low word to 0x22; s0 stays 0x11. |
| 0x0010001c | `pcsx2_step_over {}` | JAL (0x0c04000a) links to 0x00100024, enters the self-jump at 0x00100028. Require a native **error** and new `timeout` event after the four-second cooperative deadline, paused at **0x00100028**, ra low word 0x00100024. Reaching the return site or returning step success fails this case. |
| 0x00100028 | `pcsx2_continue {}` once, then immediately close this adapter's stdio transport after its ACK | GUI operator observes automatic pause within five seconds without intervening. Reconnect once with the same selection, call status and fetch event. Require a newer `disconnected` event at 0x00100028, paused/quiescent, no active operation. |

The branch destinations follow the encoded displacement from PC+4. An untaken ordinary branch continues at PC+8 after its slot. The JAL delay slot and self-jump delay slot are NOPs. These are instruction and register oracles independent of the bridge's predicted step target. A branch step includes its slot; there is no retired-instruction budget or assertion here.

**Stop receipt at every run.** Call `pcsx2_get_stop_event {}` and require the newer sequence, expected reason/PC, same session/generation and current paused epoch. Require a fresh valid status with no active operation. Take two snapshots with the exact 56-byte manifest from preflight. Compare both snapshots in full, their registers/PC/cycles to the event, and bytes to the ELF. Compare status cycles modulo 2³² with snapshot cycles. Have the operator verify highlighted EE PC and the prescribed register changes. Record elapsed host times, lists and all errors privately. The event carries registers; memory comes from the subsequent verified unchanged boundary.

**Deadlines and abort.** Use an independent monotonic host clock from each dispatch. Continue has no native execution deadline. For the straight-line target allow at most five seconds, polling the read-only stop record at most 20 times, 250 ms apart, with one outstanding request. Have an operator monitoring the GUI independently of the waiting client. For step/step-over allow five seconds to observe the stop (four-second cooperative native timeout). For disconnect cancellation start the five-second observation window at the ACK and close immediately. A ten-second transport timeout, ambiguous reply, skipped event, stale identity, unexpected PC/reason or unverified cleanup ends the campaign. If still running at the deadline the operator manually pauses and records failure; a later pause does not certify automatic cancellation or timeout. Never reissue a lost mutation, clear by address, or substitute another target.

**Verdict.** Declare native control validated *for this fixture and backend* only when every expected stop, exact O cleanup, stale-owner rejection, both branch effects, timeout, cancellation and repeated stop snapshots pass, and the final MCP inventory and GUI independently retain precisely the sentinel. Record inventories before inviting the operator to remove their sentinel; if authorized, verify both are empty afterwards. End paused. An ambiguous run is inconclusive and blocks acceptance. A confirmed unexpected result is FAIL. No part of this sequence has been run under Gate B.
