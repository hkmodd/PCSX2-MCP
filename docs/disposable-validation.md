# Disposable real-guest validation (awaiting approval)

The tests below are proposed. A signed local app and a successful packaged diagnostic establish no guest result. Keep the existing emulator, firmware stores, memory cards, running research sessions and debugger inventory isolated. Obtain separate authorization for this fixture, its GUI sentinel, each run and the disconnect case. Never point either adapter at an existing session.

## Fixture and identity

Generate this repository's freestanding test program in a new directory. It has no disc, dependencies, game code or writes to guest memory. Delay slots change only the fixture's own GPRs. The generator refuses to overwrite a file.

```sh
python3 pcsx2-plugin/pinned/fixtures/make-probe.py "$WORK/probe.elf"
shasum -a 256 "$WORK/probe.elf"
```

Expected SHA-256 is `8a643fce1f7945c353f0d038013865de56456998088ebd2b232bfa964e7e65fd`. The pinned ELF XOR checksum calculated offline is `0x66e6444b`. The little-endian R5900 ELF has one read/execute segment at `0x00100000`, size 56 bytes. Offsets below are hexadecimal relative to that address. Verify its loaded bytes and disassembly against the source before executing.

1. Use the private data parent, socket directory and binary in the [operator guide](macos-arm64.md). Launch with no game, verify PID, executable hash, private paths, loopback listener and startup status. Set up PINE and the isolated BIOS in this profile. Use the debugger's **Pause On Start** / break-on-entry facility when booting the fixture. The command-line form for a separately approved fresh process is `TMPDIR="$SOCKDIR" PCSX2_MCP_PORT=21519 "$BIN" -datapath "$DATA" -debugger "$WORK/probe.elf"`. Record the new PID/session after any process change. Sample `pcsx2_status` during startup and record which phases were actually observed. A missed transient or a timeout is an observation to record.
2. Require a manual debugger pause confirmation, native `state:"paused"`, `quiescent:true`, valid fresh EE PC at entry, stable epoch, and no active operation. An entry breakpoint created internally by PCSX2 can be temporary. Record the inventory and stop if it would collide. Have the operator add one unrelated, enabled GUI execution breakpoint at +34, record the table and verify `pcsx2_list_breakpoints` shows it as gui.
3. Call `pcsx2_snapshot {"ranges":[{"address":"0x00100000","length":56}]}` twice. Verify complete register banks including 32 128-bit GPR values, PC, cycles, and bytes. Use a second adapter process with `mode:"pine"` and the explicit private endpoint to call `pcsx2_read_memory {"address":"0x00100000","length":56,"format":"hex"}`. The normal auto connection prefers DebugServer for memory. Compare both reads with the file at offset 4096 and verify both listeners with lsof on the same PID. Verify the GUI PC/registers.
4. Add exactly one temporary private breakpoint at +04 (`0x00100004`), retain its returned UUID and compare list output with the GUI sentinel. Record the last event sequence. Call `pcsx2_continue {}` once. Require a newer `pcsx2_get_stop_event {}` with reason `owned_breakpoint`, PC +04, matching owner, `removed_owned_target` and coherent registers. Confirm a fresh paused snapshot and unchanged GUI sentinel. If the event is absent at the operator deadline of five seconds, manually pause for safety and record failure. The continue command has no native execution deadline.
5. Call `pcsx2_step {"count":1}` once per row. After each, require a new `step_complete` event, actual PC, paused/quiescent status, session/generation continuity and a snapshot. Record epochs and cycles.

| Start | Instruction | Expected boundary | Delay-slot evidence |
|---|---|---|---|
| +04 | nop | +08 | sequential PC |
| +08 | beq zero,zero,+14 | +14 | s0 low word equals 00000011 |
| +14 | bne zero,zero,+24 | +1c | s1 low word equals 00000022 |

6. At +1c call `pcsx2_step_over {}` once. The callee loops at +28 and never reaches the link return address +24. Expect **failure** `timeout` after the native four-second deadline, with a newer stop event and an actual paused PC in the loop. A transport timeout at ten seconds means outcome unknown. Capture identity and the last event read-only and stop the campaign. Polling, Qt dispatch and host waits can delay both deadlines.
7. For cancellation, only after the previous observation is conclusive and the VM is paused in the loop, obtain approval for one resume from that stop. Record starting sequence. After the resume acknowledgement, explicitly close only this adapter's stdio client/DebugServer connection. Reconnect once after manual confirmation of pause. Require the same session, a newer `disconnected` event, actual paused PC, no active operation, zero private targets and the original GUI sentinel. If the VM keeps running, have the operator pause manually and record cancellation failure. A later manual pause cannot prove automatic cancellation.
8. Compare final GUI inventory row-for-row with the sentinel baseline. Only the operator removes the GUI sentinel after recording the result. Preserve the actual PCs, reasons, sequences, timeouts, owners, cleanup results, lifecycle records and fixture digest. Any identity change, collision, unverified pause or ambiguous reply ends the test. Each step is single-attempt; no automatic replay.
