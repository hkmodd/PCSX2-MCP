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
