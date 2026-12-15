# Gate B corrected-package retest on Apple Silicon

## Provenance and entry

The [original Gate B campaign](gate-b-live.md) used executable SHA-256 `c5129ab8d7eeab8c1dfbf60dccf154defa47a82272b94af38c43e2a98409e4ef`. Its third step timed out at 0x00100028 instead of stopping at 0x0010001c. This retest used `release/gate-b-untaken-fix/PCSX2-MCP-Experimental.app`, executable SHA-256 `4e155b3fa5372a0bfee6391b98a31e37a0800ee9d20dc6581e11c440a87e280f`. The two packages and their test records are retained separately.

- Fork source `9eeef9f83bed61c3b5581119ce761f8afda0ee37`, PCSX2 v2.9.152 Devel arm64 at `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5`. Strict deep bundle signature verification passed. The pinned source used to build the package contained the same Step.h as the fork.
- The [step target calculation](../pcsx2-plugin/pinned/Step.h) returns PC+8 for BNE or BNEL with identical source registers even when the pinned decoder has folded its conditional flag. The nonbranch path still returns PC+4. Taken BEQ still uses the encoded destination. Branch-likely target selection is covered offline; the live delay-slot fixture uses ordinary BNE.
- A fresh adapter checkout passed `npm ci --offline --cache "$CACHE"` and `npm run build`. With the corrected package's executable, `PCSX2_MCP_TEST_BIN="$BIN" node --test` passed **29/29**, zero skips, including schema discovery, both packaged no-VM tests and PS2Recomp. All five `pcsx2-plugin/pinned/test-*.cpp` programs built with `clang++ -std=c++20 -Wall -Wextra -Werror` and exited 0.
- The [generator](../pcsx2-plugin/pinned/fixtures/make-probe.py) produced ELF SHA-256 `8a643fce1f7945c353f0d038013865de56456998088ebd2b232bfa964e7e65fd`; the file matched the previous campaign's fixture byte for byte. New configuration, BIOS copies, cards, and an empty save-state directory were prepared. PID 5872 owned the new native listener at 127.0.0.1:21521 and the private PINE socket ending in pcsx2.sock.28121.
- The boot log recorded interpreter execution, ELF entry 0x00100000 and CRC 66e6444b. Same-process PINE corroborated the probe identity and all 56 RX bytes. All 14 native disassembly addresses and words matched the ELF. Repeated entry snapshots agreed. The native inventories returned zero breakpoints and zero watches before the GUI checkpoint.
- Fresh session `a9c4fd62-2073-41b7-8117-e65d20f5ee7d`, generation 1, entry epoch 7, PC 0x00100000, cycles 44,470,415, paused/quiescent, fresh valid PC, no active operation. The control client was pinned to this session and generation.

## Ownership checks

The operator screenshots independently showed the initial empty GUI inventory and then one enabled unconditional Execute sentinel at 0x00100034 with zero hits. The native inventory matched. The driver verified an owned stop at 0x00100004 with the newly issued O = `884d85cf-ad11-4f01-a0b6-e7ad0e596f4b` and cleanup `removed_owned_target`. An explicit remove with O failed as stale. At the same paused boundary, the retained replacement R = `d6e4acd3-f7a1-425b-806b-22242042e3a6` survived the second stale-O probe. Removing with R succeeded and left just the GUI sentinel. Session, epoch, PC, cycles, event and snapshot were unchanged during these paused ownership operations.

## Branch and timeout checks

The taken BEQ at 0x00100008 produced a step-complete event at 0x00100014. Its delay slot changed s0 from 0x0008ff10 to 0x11. The untaken BNE (word 0x14000003) at 0x00100014 produced a new step-complete event at **0x0010001c**. Its ordinary delay slot changed s1 from 1 to **0x22**, with s0 still 0x11. The JAL at the new PC had not executed; ra remained 0x00082608. Independent GUI screenshots showed the same PCs, register effects and sentinel. The corrected step completed in 466.253 ms at the MCP client.

For the nonreturning JAL at 0x0010001c, one step-over returned the explicit native MCP error `Error: timeout` after 4115.185 ms. The stop record separately reported `timeout` at 0x00100028; ra was 0x00100024, the unused return site. Status and snapshots confirmed a quiescent pause and an idle coordinator. The GUI showed the same loop PC and the sole sentinel. This passes the deadline test; the call did not return.

## Stop record and final state

| Sequence | Reason | EE PC | Epoch | EE cycles |
|---:|---|---|---:|---:|
| 1 | `gui_breakpoint` | `0x00100000` | 7 | 44,470,415 |
| 2 | `owned_breakpoint` | `0x00100004` | 9 | 44,470,415 |
| 3 | `step_complete` | `0x00100008` | 11 | 44,470,415 |
| 4 | `step_complete` | `0x00100014` | 13 | 44,470,426 |
| 5 | `step_complete` | `0x0010001c` | 15 | 44,470,426 |
| 6 | `timeout` | `0x00100028` | 17 | 284,972,241 |
| 7 | `disconnected` | `0x00100028` | 19 | 418,210,200 |

For the final case the client issued one continue from the verified timeout boundary, received its ACK and immediately closed the stdio transport. The operator observed an automatic pause within five seconds without intervening. The emulator log placed the final pause request 2.387 seconds after its resume request. Following the operator's confirmation, one read-only reconnect to the same guarded session/generation retrieved **sequence 7**, distinct from the timeout at the same PC. The reason was `disconnected`. There was no active operation. Epoch was 19, cycles 418,210,200, and status confirmed a fresh valid paused/quiescent PC. The delay before reconnect includes time spent waiting for the operator and does not measure cancellation latency.

At every stop, the event registers, PC, cycles, session, generation and epoch matched the stop snapshots; the two snapshots matched in full, including the 56 approved bytes. EE cycle samples are not retired-instruction counts. Both native and operator final inventories had exactly the original enabled GUI sentinel. No private owners remained. The disposable VM was left paused. Private checksums cover the transcript and six screenshots; raw guest data is excluded from Git.

**Verdict: LIVE PASS for the Gate B fixture and pinned EE interpreter.** Two continues, three single steps and one step-over were issued, each once. This validates the tested debugger operations for a separately selected and authorized NFS HP2 research session. The game itself was not run in this campaign. Cooperative timeouts in other workloads, interrupts and other branch forms, runtime conditions, watchpoint hits and successful step-over of a returning call remain outside this result. See the [tool matrix](feature-acceptance.md) and [session selection guide](full-feature-campaign.md).
