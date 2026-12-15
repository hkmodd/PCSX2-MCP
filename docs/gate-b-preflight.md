# Gate B offline preflight, 2026-12-15

**Live outcome: UNTESTED.** The operator stopped the campaign before boot and requested review of a revised same-address ownership trial. No live session was acquired, no firmware or memory cards were provisioned for this campaign, and there are no Gate B stop PCs, owner IDs, snapshots, elapsed execution times, PINE comparisons or GUI inventory. The [Gate A receipt](gate-a-read-only.md) remains historical.

| Offline check | Result |
|---|---|
| Source | Clean `review/full-feature-acceptance` at `fe22ae61965c6f920c4aad8388d8084725f49ad7`; PCSX2 source pin `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5`. |
| Existing app | `release/full-feature-f6c4304/PCSX2-MCP-Experimental.app`; `codesign --verify --deep --strict "$APP"` exited 0, `lipo -archs "$BIN"` reported arm64, SHA-256 `1565ecdf232843a0e12cd81a781c2a40bb30c6d8db6ab5fd42506504da3ed8ef`. |
| Branch fixture | `python3 pcsx2-plugin/pinned/fixtures/make-probe.py "$WORK/probe.elf"` and `shasum -a256 "$WORK/probe.elf"` exited 0. SHA-256 `8a643fce1f7945c353f0d038013865de56456998088ebd2b232bfa964e7e65fd`. |
| Adapter | Fresh local checkout, Node 22.16.0. In `pcsx2-mcp-server`, `npm ci --offline --cache "$CACHE"` and `npm run build` exited 0. |
| MCP and diagnostic tests | `PCSX2_MCP_TEST_BIN="$DIAG" node --test` exited 0. **29 passed, 0 failed, 0 skipped**, including both PS2Recomp tools and two no-VM diagnostic tests. The corrected, separately linked ARM64 diagnostic passed `codesign --verify --strict "$DIAG"`; SHA-256 `dd8b00db8ca0bbdaa23e2f525d11216d3c8478bcfdf5b356f4ad4fe999e63aaf`. |
| Native tests | For each `pcsx2-plugin/pinned/test-*.cpp`, `clang++ -std=c++20 -Wall -Wextra -Werror "$test" -o "$exe"` and the resulting program exited 0. Five programs covered backtrace, control, hex, ownership and step. |

The old plan tested stale O only after its automatic removal, when no replacement row existed. The [revised sequence](disposable-validation.md) additionally tests stale O against live replacement R and successful explicit removal by R, all at the same paused boundary. The native hit reason is `owned_breakpoint`. Neither the replacement test nor the new native backtrace handler has a guest result in this campaign. The current reference app predates the native backtrace fix.

**Next operator decision.** Review the two installations, three remove requests, GUI sentinel, timeout and disconnect limits. Name the executable hash in the next approval. Use the existing package for control validation alone, or approve a separately verified corrected package if live native backtrace validation must be included. Start with a new isolated entry stop. The three upstream contributions retain their existing boundaries; native execution control remains pending guest validation.
