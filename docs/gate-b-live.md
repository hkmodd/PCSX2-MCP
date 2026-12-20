# Gate B on Apple Silicon, 2026-12-15

## Executable and fixture

| Item | Verified value |
|---|---|
| Fork and PCSX2 revisions | `fd19612dbc1e45e3897c24d499b94128746349ba` and `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5` |
| Bundle relative to fork | `release/gate-b-fd19612/PCSX2-MCP-Experimental.app`, identifier `local.pcsx2.mcp.experimental` |
| Executable SHA-256 | `c5129ab8d7eeab8c1dfbf60dccf154defa47a82272b94af38c43e2a98409e4ef` |
| Homebrew fixture | `probe.elf` from the [branch fixture generator](../pcsx2-plugin/pinned/fixtures/make-probe.py), SHA-256 `8a643fce1f7945c353f0d038013865de56456998088ebd2b232bfa964e7e65fd`, CRC `66e6444b` |
| Toolchain | Darwin arm64, Xcode 27.2 (27B52), macOS 27.2 SDK, Metal 32023.922, CMake 4.5.1, Ninja 1.13.2, Node 22.16.0 |

Fresh local source clones, empty build directory, prepared dependency prefix and the [pinned build flags](macos-arm64.md). The configure command and `cmake --build build --target pcsx2-qt` exited 0 (951/951). The linker reported deployment-target and text-alignment warnings. A new copy in the ignored release directory includes the prefix dylibs in Contents/Frameworks; its prefix rpath was replaced with `@executable_path/../Frameworks`. Homebrew and OS libraries are still required. The bundle was ad hoc signed with the pinned PCSX2 entitlements. `codesign --verify --deep --strict "$APP"` exited 0; `lipo -archs "$BIN"` returned arm64. Metal22, Metal23 and default metallibs were present.

In the fresh adapter checkout, `npm ci --offline --cache "$CACHE"` and `npm run build` exited 0. With this exact signed executable, `PCSX2_MCP_TEST_BIN="$BIN" node --test` passed **29/29**, zero skips, including discovery of all 32 tools, the two no-VM diagnostics and both PS2Recomp tools. All five `pcsx2-plugin/pinned/test-*.cpp` programs compiled with `clang++ -std=c++20 -Wall -Wextra -Werror` and ran successfully.

## Live entry observations

One launch used `TMPDIR="$SOCKDIR" PCSX2_MCP_PORT=21520 "$BIN" -datapath "$DATA" -debugger "$WORK/probe.elf"`. New private data, firmware copies, memory cards and an empty save-state directory were used. Both the loopback listener on 21520 and the PINE socket ending in `pcsx2.sock.28120` belonged to the new PID 5045. The boot log identified the probe, CRC and disabled EE recompiler. PINE independently reported PCSX2 v2.9.152, ID probe and the matching CRC.

Session `275469c4-15a8-48a9-beb1-850312b51744`, generation 1, entry epoch 7. Both native connections observed paused, quiescent, fresh valid EE PC `0x00100000`, no active operation and 44,470,415 cycles. The second connection was pinned to that session and generation. Native inventory initially showed zero breakpoints and zero watches. Repeated full snapshots were identical. All 56 loaded code bytes matched the ELF at offset 4096 and same-process PINE. All 14 disassembled addresses/opcodes matched the fixture. The initial low words of s0 and s1 were 0x0008ff10 and 0x00000001 respectively.

**Corrected backtrace — LIVE PASS for current-frame reporting at entry.** EE frame zero had PC 0x00100000; IOP frame zero had PC 0x0000ae94. Each matched its CPU's separate register read. Each returned exactly one frame with unknown stack size and an explicit partial reason. Neither output contained a sentinel frame or a link hint. Positive hint rendering, invalid instruction reads and deeper callers have no live oracle from this observation. See the [unwind analysis](backtrace-validation.md).

The operator supplied a screenshot of the EE debugger at entry. The current-instruction arrow, opcode and visible s0/s1 values agree with the snapshot. The lower pane shows memory; the Breakpoints table is outside that capture.

Raw transcripts, snapshots, firmware and cards are private and excluded from Git.

## Owned-target interval

The operator reported adding the GUI breakpoint at 0x00100034. Native inventory before execution contained exactly that enabled GUI row. On one session-selected connection the following commands ran at the addresses specified in the [revised sequence](disposable-validation.md).

| Operation | Live result |
|---|---|
| Install temporary target at 0x00100004 | O = `1d4786e1-4574-422c-8d43-38af6dcae018`. Inventory contained exactly private O and the GUI sentinel. |
| Continue from 0x00100000 | Sequence 2, `owned_breakpoint`, PC 0x00100004, epoch 9, cycles 44,470,415, owner O, cleanup `removed_owned_target`. Only the GUI sentinel remained. |
| Remove expired O | Explicit stale-owner error. |
| Reinstall retained target at 0x00100004 | R = `8e9dc9f7-bc81-44b1-93eb-e498221fc720`. Inventory contained exactly retained R and the sentinel. |
| Remove with O while R exists | Explicit stale-owner error. Both R and the sentinel survived unchanged. |
| Remove with R | Success returned exactly 0x00100004 and R. Only the original enabled GUI row remained in native inventory. |

Entry event sequence 1 recorded the boot-to-entry GUI breakpoint. The new event at sequence 2 had a different PC despite the equal cycle sample. The first target was observed about 469 ms after dispatch. The protocol exposes no instruction-boundary count. The double snapshots at the stop matched its captured registers and cycles and the fixture bytes. The event, full snapshot and status were stable throughout ownership changes while paused.

The operator screenshot after removal of R independently shows the current-instruction arrow at 0x00100004 and exactly one enabled Execute row at 0x00100034, with blank condition and zero hits.

## Actual execution results

**Gate B FAIL.** Four execution-changing calls were dispatched (one continue and three single steps). The third step missed its required stop. The step-over and disconnect-cancellation trials are **UNTESTED**. No execution commands were issued after the timeout.

| Event sequence | Reason | Actual EE PC | Epoch | Cycles | Independent observation |
|---|---|---|---:|---:|---|
| 1 | gui_breakpoint (entry) | 0x00100000 | 7 | 44,470,415 | GUI entry, same-process PINE, ELF |
| 2 | owned_breakpoint | 0x00100004 | 9 | 44,470,415 | GUI arrow, one sentinel, matching O and cleanup |
| 3 | step_complete | 0x00100008 | 11 | 44,470,415 | GUI highlight at BEQ; s0 still 0x0008ff10 |
| 4 | step_complete | 0x00100014 | 13 | 44,470,426 | Taken BEQ slot set s0 to 0x11. GUI confirms PC and value; s1 remained 1 |
| 5 | timeout | 0x00100028 | 15 | 285,095,448 | Expected 0x0010001c. Final GUI confirms loop PC, s0 = 0x11, s1 = 0x22, and the sole enabled sentinel with zero hits |

The first two step stops were observed about 470 and 473 ms after dispatch. The final step returned the explicit native MCP error `Error: timeout` after 4111.732 ms, within the five-second observation deadline. The driver stopped. One session-selected, read-only reconnection retrieved event 5, status, two identical snapshots and the final inventory. PC, cycles, registers and epoch agreed, active operation was null, and the VM was paused/quiescent. RA was 0x00100024: the untaken branch's delay slot ran, the following JAL also executed, and the fixture reached its self-loop. This is a failed step. The unexpected step timeout does not qualify the separately specified step-over timeout case.

At every observed stop, repeated snapshots agreed with the 56-byte ELF manifest, native stop registers and identity. The session and generation did not change. The final screenshot independently preserves the single operator-owned Execute row at 0x00100034. O and R were absent. The operator's row was left in place. Initial zero rows were observed natively; the initial GUI screenshot showed the memory pane. Private evidence has checksums of the two transcripts and five operator screenshots.

## Diagnosis and offline correction

At the pinned revision `MIPSAnalyst::GetOpcodeInfo` sets `conditionMet=false` **and** `isConditional=false` for BNE with identical source registers, retaining the encoded taken destination. The bridge's old `stepTarget` then returned 0x00100024. This fixture can never reach that return site. Its architectural fall-through is PC+8 = 0x0010001c. The old synthetic test represented an ordinary conditional branch and missed the constant-folded metadata. [Pinned analyzer](https://github.com/PCSX2/pcsx2/blob/da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5/pcsx2/DebugTools/MIPSAnalyst.cpp), [target selection](../pcsx2-plugin/pinned/Step.h), [regression](../pcsx2-plugin/pinned/test-step.cpp).

The new regression reproduced the old error offline (assertion exit 134). The correction selects PC+8 for BNE/BNEL with identical operands, preserving the direct-jump and always-taken BEQ cases. All five C++ programs passed after the change. The translation unit was recompiled and the native executable relinked in the clean campaign build tree (2/2). A separate signed arm64 follow-up package is available at `release/gate-b-untaken-fix/PCSX2-MCP-Experimental.app`, executable SHA-256 `4e155b3fa5372a0bfee6391b98a31e37a0800ee9d20dc6581e11c440a87e280f`. Strict signature verification and all 29 Node/MCP tests with that package passed, including no-VM diagnostics. The original signed campaign executable retained its recorded hash. No guest has been booted with the follow-up package.

**Handoff at the end of the first campaign.** Require fresh authorization and a new disposable entry session before repeating the [revised sequence](disposable-validation.md) with the follow-up hash. Confirm the corrected untaken stop and s1, the planned nonreturning step-over timeout, disconnect cancellation and final inventory. Full native execution-control acceptance and research use remain pending.

The [separately authorized recovery campaign](gate-b-recovery.md) subsequently passed on the corrected package.
