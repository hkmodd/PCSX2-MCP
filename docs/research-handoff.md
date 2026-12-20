# Apple Silicon research debugger handoff

The corrected build passed Gate B on the real EE interpreter with a disposable branch fixture. Use this build for the tested operations in a freshly selected research session. The [32-tool matrix](feature-acceptance.md) records the qualification of each operation and submode. The [MCP catalog](mcp-schemas.json) gives the exact arguments. Server `pcsx2-ultimate-debugger` v2.0.0 returns text content blocks, some containing JSON. Check `isError` before using a result.

## Frozen build and evidence

| Item | Identifier |
|---|---|
| PCSX2 | v2.9.152 Devel, arm64, EE interpreter, `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5` |
| Native correction / Gate B validation record | `9eeef9f83bed61c3b5581119ce761f8afda0ee37` / `0b9e8e2dcd31d503d6152088226cb2c39fa5cd02` |
| Bundle | `release/gate-b-untaken-fix/PCSX2-MCP-Experimental.app`, identifier `local.pcsx2.mcp.experimental`, locally ad hoc signed |
| Local review stack, in order | [Unix PINE](../contributions/pine.md) `upstream-review/pine@18fd358`, [TCP reliability](../contributions/reliability.md) `upstream-review/reliability@ab69b9d`, [native ARM64](../contributions/native.md) `feature/macos-arm64@315afed` |
| Research fixes, tests and evidence after PR 3 | `review/full-feature-acceptance`. Use this branch to build the research adapter. |

- **Live reads.** Two coherent EE captures, fixture RAM and same-process PINE agreed. The GUI corroborated all four words of 26 visible GPRs. The upper halves were zero. EE disassembly address/opcode pairs, expression evaluation, strings, wildcard search, unchanged memory diff and the IOP thread PC had fixture or independent checks. [Gate A](gate-a-read-only.md)
- **Live control.** The GUI sentinel survived an owned hit, automatic cleanup, reuse of its private target address by a new owner, stale-owner rejection and explicit removal. Straight-line, taken BEQ and untaken BNE stops had the expected PCs and delay-slot effects. Timeout of a nonreturning call and disconnect each produced a distinct stop event at the same PC. Current frames and partial backtrace reporting were checked. The first package failed the BNE test. [First campaign](gate-b-live.md) · [Corrected campaign](gate-b-recovery.md)
- **Offline or open.** Both PS2Recomp tools passed file-backed tests. Adapter tests cover write and state-slot request handling. Real guest writes, completed save/load, MCP pause, runtime conditions, returning-call step-over, other branch/interrupt cases and nonzero upper GPR halves lack live qualification here. Deeper frames and complete thread/module inventories lack an independent oracle. VU0/GS enumeration established readability only. Private watchpoint add/remove and VU1 inspection are unsupported on this pin. Interpreter watch hit metrics are unreliable. [Per-tool results](feature-acceptance.md)

## Local setup

From the fork root, select the signed executable and the built stdio adapter:

```sh
REPO="$(pwd -P)"
APP="$REPO/release/gate-b-untaken-fix/PCSX2-MCP-Experimental.app"
BIN="$APP/Contents/MacOS/PCSX2-MCP-Experimental"
NODE="$REPO/release/tooling/node-v22.16.0-darwin-arm64/bin/node"
ADAPTER="$REPO/pcsx2-mcp-server/dist/index.js"
codesign --verify --deep --strict "$APP" &&
  test "$(lipo -archs "$BIN")" = arm64 &&
  printf '%s  %s\n' 4e155b3fa5372a0bfee6391b98a31e37a0800ee9d20dc6581e11c440a87e280f "$BIN" | shasum -a 256 -c -
```

The packaged app needs the host libraries described in the [build guide](macos-arm64.md). The app, Node distribution, npm dependencies and generated JS are outside Git. If the adapter is missing or stale, use ARM64 Node 22.16.0 and its npm. If the local Node path is missing, set `NODE` to an installed absolute path for that version. Rebuild the adapter from the acceptance checkout:

```sh
export PATH="$(dirname "$NODE"):$PATH"
"$NODE" -p 'process.version + " " + process.arch'
(cd "$REPO/pcsx2-mcp-server" && npm ci && npm run build &&
  "$NODE" --test test/catalog.test.mjs test/ps2recomp.test.mjs test/backtrace.test.mjs)
```

These three tests use stdio, local files and synthetic replies. If the signed app is missing, restore a private copy and repeat the identity checks. The build guide can produce a replacement. A different hash needs its own provenance and validation before inheriting a live result.

## Select a fresh session

1. Obtain authorization for the fresh boot, observation scope and any planned control. Choose unused endpoints, a new data parent with a writable `PCSX2` child, isolated settings, BIOS, memory cards and save-state directories. Verify portable mode is off. Configure the EE interpreter and a private PINE slot in that profile. Use the GUI or boot log to corroborate backend and guest identity. Keep the existing research process untouched.
2. Example launch below assumes the new profile is ready, the operator provided the absolute path in `IMAGE`, and ports/slot 21522/28122 have been checked. Create `SOCKDIR` fresh. Set `DATA` to the new profile's parent. The debugger launch requests an entry breakpoint. If the scope allows only manual pause, omit `-debugger` and have the operator pause in the GUI.

```sh
SOCKDIR="$(mktemp -d /tmp/pmcp.XXXXXX)"
TMPDIR="$SOCKDIR" PCSX2_MCP_PORT=21522 "$BIN" -datapath "${DATA:?set isolated data parent}" -debugger "${IMAGE:?set approved image}" &
PID=$!
ps -p "$PID" -o pid=,command=
lsof -nP -a -p "$PID" -iTCP -sTCP:LISTEN
lsof -nP -a -p "$PID" -U
```

3. Require this PID to own both `127.0.0.1:21522` and `$SOCKDIR/pcsx2.sock.28122`. Record the actual absolute socket path (Darwin maximum 103 UTF-8 bytes). The native listener accepts one peer on trusted localhost, without authentication. Avoid auto-discovery. For read-only identity discovery, register a fresh stdio name and start a Codex session with it. These examples assume unused Codex server names and an actual PS2Recomp project root. For override tools the root needs `ps2xRuntime/src/lib/overrides`; lookup also searches `configs` and `config`.

```sh
codex mcp add pcsx2_observe --env "PS2RECOMP_ROOT=${PS2RECOMP_ROOT:?set project root}" -- "$NODE" "$ADAPTER"
codex mcp get pcsx2_observe
```

4. On that observer use `pcsx2_connect {"mode":"debug","debug_port":21522}` then `pcsx2_status {}`. Parse the `debug` object. Record its UUID and decimal generation. Close only your own idle discovery peer after confirming it has no private rows or active operation. Closing an active peer can stop its run and retire its private targets. The observer has no technical read-only restriction. For a separate, authorized PINE observation use an idle observer with `mode:"pine"`, `pine_port:28122` and `pine_endpoint` set to the absolute verified socket path. Check `pcsx2_game_info {}`, selected memory and an unchanged native boundary across comparison. PINE cannot establish native quiescence.

5. Start a **separate selected adapter** for the operator-approved UUID and generation. Set the two shell variables from fresh status. This CLI invocation writes the stdio command, absolute argument and environment into Codex configuration. Use a new Codex session after registration.

```sh
codex mcp add pcsx2_selected \
  --env "PCSX2_MCP_SESSION=${SESSION:?set verified process UUID}" \
  --env "PCSX2_MCP_GENERATION=${GENERATION:?set verified decimal generation}" \
  --env "PS2RECOMP_ROOT=$PS2RECOMP_ROOT" -- "$NODE" "$ADAPTER"
codex mcp get pcsx2_selected
codex mcp list
```

6. Explicitly connect the selected adapter with the same debug-mode call. Verify the pinned identifiers, `session_guard:true`, `ownership:"exact"`, `state:"paused"`, `paused:true`, `quiescent:true`, `pc_valid:true`, `pc_fresh:true` and `active_operation:null` on current status. Verify PC in the GUI. A UUID identifies one process. A generation identifies a VM lifetime within it and can be invalidated by a reset, ELF change or load. Epoch identifies the observed boundary and can advance on ordinary execution transitions. Record all three as returned. Recheck before each dependent measurement. Session/generation are enforced in selected native mode. Epoch/PC, operator permissions and choice of memory manifest are workflow checks.

## Observe, stop and clean up

- Agree on mapped EE ranges from the current ELF. Use `pcsx2_snapshot` with `{"ranges":[{"address":"0x00100000","length":16}]}` only if that example range is valid for this guest. At most 16 ranges of up to 4096 bytes each. Compare two snapshots at the same epoch for PC, cycles, full raw registers and bytes. Use `pcsx2_disassemble` with its existing schema for instruction words; use an independent ELF listing for comparison. Backtrace link hints are unverified.
- Record GUI and native breakpoint/watch inventories and the last event sequence before any authorized run. Obtain the operator's approved target, deadline, allowed number of runs and cleanup scope. For an explicitly authorized private temporary target, retain **both** address and returned owner UUID. GUI-managed rows remain with their operator. Reject collisions. Never use an expired owner or remove by address.
- `pcsx2_continue` has no execution deadline. Use an operator-monitored host deadline for approved experiments; step and step-over use cooperative four-second deadlines. Require a newer `pcsx2_get_stop_event` sequence, correct session/generation, expected reason, actual PC, owner and cleanup as applicable. Verify current paused/quiescent status, epoch and snapshots before further execution. The event holds registers; its memory comparison uses a subsequent snapshot at the same verified boundary. A timeout is a failed target run.
- Temporary hits should report `removed_owned_target`. If an explicitly authorized retained private row still exists, remove it only with its original address and UUID via `pcsx2_remove_breakpoint`. Re-list both inventories and compare with the operator's GUI. Finish paused, quiescent and idle. On disconnect, stale identity or ambiguous mutation, stop dispatching. Reconnect read-only to the verified process, inspect status, latest event and inventory; involve the operator if identity, cleanup or stop is uncertain. Never repeat an unknown-outcome mutation. Events are latest-only and host waits can delay cancellation.

No live research session or ongoing execution authorization is embedded in this handoff. Validation applies to the fixture and interpreter in the reports.
