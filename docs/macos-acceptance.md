# macOS ARM64 acceptance — 2026-12-15

The reviewed upstream main tip was `8f9bf45ed828a7c9a5d9ea77d599dca817d80cff`. The fork's feature branch started clean at `4aa655bdc67640800ff0b03e2f4c66b6e7c38e46`. The review branches retain the published commits as ancestors. Review the cumulative contributions in this order.

| Contribution | PR base | Local review head | Original patch | Independent result |
|---|---|---|---|---|
| [1. Unix PINE](../contributions/pine.md) | upstream main | upstream-review/pine, `18fd358` | `c879391` | 4/4 Node tests |
| [2. TCP reliability and PS2Recomp](../contributions/reliability.md) | PR 1 | upstream-review/reliability, `ab69b9d` | `c5dd01e` | 12/12 Node tests |
| [3. Draft native debugger](../contributions/native.md) | PR 2 | feature/macos-arm64, tested source `c34fc9a` | `4aa655b` | 20/20 Node tests with bundle, 3/3 standalone C++ programs |

## Reproduction on Apple Silicon

- Fresh fork checkout, fresh detached PCSX2 v2.9.152 source at `da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5`, new Ninja build directory. Used a prepared dependency prefix, ARM64 Homebrew libraries, Qt 6.12.1, Xcode 27.2 (27B52), macOS 27.2 SDK, AppleClang 21.0.0.21000401, Metal 32023.922, CMake 4.5.1 and Ninja 1.13.2.
- Followed the [operator build commands](macos-arm64.md), using `cmake --build "$OUT" --target pcsx2-qt -j8`. Install, configure, all 951 Ninja steps, ad hoc signing, strict codesign verification and `lipo -archs` exited 0 in the clean reproduction. Architecture was arm64. Bundle ID was `local.pcsx2.mcp.experimental`. SHA-256 of the signed reproduction executable was `fd85c01c32aaac9d3e58489f850cb0cc548ee83512ce4d487b737b7f2439bea6`. Build paths and ad hoc signing can change the binary hash.
- An earlier build attempt in the restricted environment could not write Metal's Clang module cache. Using the normal compiler cache completed that build. The independent clean build subsequently completed in one build invocation. The PCSX2 pin warns that ARM64 recompilers are unavailable. The linker warns that several host libraries require newer macOS versions than the nominal deployment target. This is a host-linked development bundle.
- In each adapter checkout used Node 22.16.0, `npm ci --offline --cache "$CACHE"` with cached lockfile packages, `npm run build` and `node --test`. All commands exited 0. PR 3 without the binary passed 19 and skipped the one packaged test. With `PCSX2_MCP_TEST_BIN` set, it passed all 20 with zero skipped. Each `c++ -std=c++20` compile and each test-control, test-ownership and test-step executable exited 0.
- The packaged test launched the actual signed binary with `--mcp-diagnostic`. It observed shutdown, no live VM, zero generation/epoch, a session UUID, no active operation, invalid/nonfresh PC, empty last event and rejected guest operations. The entry point exits before normal QtHost startup.
- Synthetic TCP and MCP stdio tests cover lifecycle phases, fragmented/delayed replies, timeouts, lost connection, successful owner propagation, rejected stale owners after reuse, overlap in inventory, exact private cleanup and ambiguous mutation replies. The C++ ownership test uses the same native private registry. The SDK discovered both PS2Recomp tools and the existing disassembly tool. Lookup and sorted override listing passed with an absolute project path containing spaces.
- Generated the disposable fixture, verified its file SHA-256, and checked its little-endian R5900 ELF layout offline. The project includes only its generator.

## Outstanding verification

Hosted macOS/Linux/Windows adapter jobs await publication. Local tests exercised actual Unix and TCP streams on macOS and platform selection with synthetic inputs. Bare-system dependency bootstrap, relocatable packaging, stock-emulator PINE, GUI startup, real guest lifecycle, register and memory samples, actual branch stops, private/GUI coexistence, and disconnect/timeout behavior against a running interpreter remain open. No published artifact or live result is claimed. Use the [separately approved disposable test](disposable-validation.md) as the draft PR's release gate.
