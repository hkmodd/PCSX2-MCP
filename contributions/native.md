# Draft PR 3 — Native debugger correctness and macOS ARM64

**Review base:** PR 2 (request/reply reliability). The pinned installer integrates with PCSX2 v2.9.152 at `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5`. It services guest requests in the outer Qt CPU loop. It samples full EE registers, supports paused RAM snapshots and reports the latest native stop. The interpreter checks distinct private targets and computes step destinations from PCSX2's MIPS branch metadata.

## Changes for review

- Return private owner UUIDs through MCP, validate successful mutation replies while their dispatch outcome is known, and require the exact address/UUID pair for removal. Use the pinned lookup that includes disabled GUI rows. Inventory labels distinguish GUI and connection-private rows. A scoped clear returns the rows actually removed; a temporary hit records its cleanup disposition.
- Expose native lifecycle, session, generation, epoch, active operation and PC validity. A sampled fresh PC requires a paused outer CPU boundary. Transport or native errors propagate to the caller.
- Add packaged no-VM checks, synthetic fault and stdio tests, and an independently reproducible disposable guest procedure. Maintain the existing disassembly and both PS2Recomp tools.

## Reproduce and review evidence

Follow the [build and test commands](../docs/macos-arm64.md). The [acceptance record](../docs/macos-acceptance.md) distinguishes compilation, synthetic transports and the packaged diagnostic. The [live protocol](../docs/disposable-validation.md) remains pending. Private watchpoints, recompiler control and hard wall-clock cancellation are outside the pinned implementation. Stop history retains the most recent event.

Keep this PR in draft until the disposable guest checks pass. Preserve upstream authorship, the root GPLv3 license and existing notices. The README describes the linked plugin as GPL and the adapter as MIT, while plugin files carry MIT SPDX headers. Ask the maintainer to clarify per-file licensing before distributing a binary. This contribution contains source and a public synthetic fixture generator.
