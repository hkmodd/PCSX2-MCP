# Gate A on Apple Silicon, 2026-12-15

The disposable homebrew guest reached its terminal loop. The operator paused it in the GUI. Three independent sources agreed on the selected memory: the fixture, the native debugger, and PINE from the same process. Backtrace validation failed on both CPUs. The [32-tool matrix](feature-acceptance.md) records the scope of each result.

## Session receipt

| Field | Observation |
|---|---|
| Fork | `4bfcb0dbf07fc16d9fc0f345e7b633f71a47f7dd`, packaged native source `f6c4304` |
| Emulator | PCSX2 v2.9.152 Devel arm64, upstream `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5`. Boot log confirms the EE recompiler was disabled. |
| Bundle relative to fork | `release/full-feature-f6c4304/PCSX2-MCP-Experimental.app`, PID 99554 |
| Executable SHA-256 | `1565ecdf232843a0e12cd81a781c2a40bb30c6d8db6ab5fd42506504da3ed8ef` |
| Disposable ELF | [data-probe generator](../pcsx2-plugin/pinned/fixtures/make-data-probe.py), SHA-256 `bdd6b6ca7a2117f68b97f98aab1905cb6a90e43df5910fb800cbff3c837582cd` |
| Guest identity | PINE ID `data-probe`, UUID `cb021a18`, blank game-version field. Boot log records ELF CRC `CB021A18` and entry `0x00100000`. |
| Endpoints | Native TCP `127.0.0.1:21519`, PINE Unix `/tmp/hkga.HnQrCt/pcsx2.sock.28119`. Both file descriptors belonged to PID 99554. |
| Native boundary | Session `e5534d8f-b1a8-4f5b-914f-94ce5b559006`, generation `1`, epoch `5`, paused, quiescent, fresh valid EE PC `0x00100020`, cycles `2873350080`, active operation null. Same status before and after the supplemental memory diff. |
| GUI inventory | The operator confirmed a manual pause and an empty Breakpoints table. Both native inventory reads also returned zero rows. |

## Guest comparisons

- All 32 GPRs had 32 hexadecimal digits. The fixture establishes the low words of zero, t0, t1, t2, s0, ra and PC. These matched, including t2 = 42, ra = 0x0010001c, and s0 = 0x66 from the return delay slot. All 32 GPRs had zero upper halves in this guest. LO had a nonzero upper half. This leaves nonzero upper GPR halves for a different fixture.
- The separate EE register read matched the snapshot across all 35 GPR-category rows including PC, HI and LO, plus all 32 rows in each of CP0, FPR and FCR. Both paths use the native debugger. VU0f returned 33 rows, VU0i 32 and GS 19. Their individual values lack an independent fixture oracle. The IOP exposed 35 rows including its PC.
- Both complete snapshots matched, including cycles, registers, identity and both memory ranges. All 56 executable bytes at 0x00100000 matched ELF file offset 4096. All 32 data bytes at 0x00110000 matched ELF offset 8192 after accounting for the fixture's own store of 42 little endian at offset zero. Native memory reads and same-process PINE reads matched each range byte for byte.
- All 14 disassembled EE addresses and opcode words matched the ELF. Expression `t1 + t2` returned 84. The ASCII string was `PCSX2-MCP`. A bounded wildcard search found it at 0x00110004 and an absent pattern returned no matches. Two calls to the selected native adapter's memory diff saved and consumed a host-side 32-byte baseline and reported no changes.
- IOP reported 10 threads. TID 1 had PC 0x0000ae94, matching the IOP register read. EE returned no threads. IOP reported 24 module names and versions. Full BIOS thread/module membership lacks an independent inventory.
- **Backtrace FAIL.** EE frame 0 matched the EE PC, and IOP frame 0 matched the IOP PC. EE frame 2 and IOP frames 2 and 3 displayed PC 0xffffffff with decoded instructions. That address is unaligned. Consumers should discard these frames. A fix should stop unwinding or explicitly identify an invalid frame before disassembly.
- The operator supplied a debugger screenshot with R5900 (EE) and GPR selected. All four words of all 26 fully visible GPR rows (zero through t9) match the saved snapshot. EE t2 reads `00000000 00000000 00000000 0000002a` (W Z Y X). The highlighted disassembly address `0x00100020` and opcode `0x08040008` match the native PC and fixture self-jump. All 56 sampled executable bytes match the GUI memory pane. The screenshot does not show the PC register row, cycle counter, other register banks or the Breakpoints table. The GUI breakpoint count comes from the operator's separate observation.

## Error paths and coverage limits

An unknown expression register, invalid IOP bank and snapshot straddling the upper EE main RAM boundary returned explicit MCP errors. A fresh stdio adapter queried without a backend returned a connection error. The native read-only stop-event query rejected both a deliberately stale session and a deliberately stale generation. The primary native client was closed deliberately while idle before the wire-level checks. Connection loss mid-request and partial replies were outside this guest run.

The empty watchpoint inventory is observable. The pinned server lacks private watchpoint insertion/removal support and a dedicated watchpoint capability query. Neither triggering nor hit counts were exercised. The latest stop-event record was empty after the manual GUI pause. Startup and running status were not sampled. No guest control, writes or save-state commands were used.

The main transcript contains 33 timed MCP tool results (four expected errors, 0.235–24.672 ms) and two native guard rejections. The supplemental transcript contains five successful MCP results. Neither run timed out. Private evidence includes the timed requests/results, fixtures and hashes, launching arguments and isolated data root, endpoint ownership, comparison summary and emulator log. Raw registers, memory, ELF and session-local files are excluded from Git.

**Gate B remains separately authorizable.** Recheck process identity, endpoints, generation, quiescence, PC and GUI inventory before considering any mutation. This fixture is parked at a self-jump, with a delay-slot NOP. A sequential fall-through address after the delay slot is unreachable from this boundary. Use the [disposable validation procedure](disposable-validation.md) to select a reachable test point under fresh authorization. Backtrace output past a valid frame is unsuitable as a stop oracle.
