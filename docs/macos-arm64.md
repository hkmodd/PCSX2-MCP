# Apple Silicon operator guide

For the validated executable, exact session selection and live coverage, start with the [research handoff](research-handoff.md).

## Choose the endpoint

Stock PCSX2 exposes PINE for memory and game metadata. In a separate profile enable PINE IPC and choose a private slot, for example 28119. With the default slot 28011 the filename is `pcsx2.sock`. Other slots append a decimal suffix, e.g. `pcsx2.sock.28119`. macOS uses the emulator's `TMPDIR`, Linux its `XDG_RUNTIME_DIR`, with `/tmp` as fallback. Windows uses loopback TCP. Keep the entire socket pathname within 103 UTF-8 bytes on Darwin or 107 on Linux, leaving room for the terminator in `sockaddr_un.sun_path`. Give the emulator and adapter the same endpoint. An explicit `pine_endpoint` overrides `PCSX2_PINE_ENDPOINT` and automatic discovery. An override selects an existing listener.

The pinned Devel build also provides a loopback TCP DebugServer for CPU state, stops and snapshots. It accepts one client and requires a trusted local machine. Use a disposable VM for commands that can change guest state.

## Build the adapter

Start at the root of a fresh checkout containing the relevant contribution. Use Node 22.16.0 and its npm.

```sh
REPO="$PWD"
(cd pcsx2-mcp-server && npm ci && npm run build && node --test)
command -v node
```

With only the adapter, the packaged diagnostic is skipped. Use the actual absolute Node executable and absolute path to the freshly built JS in `~/.codex/config.toml`, for example:

```toml
[mcp_servers.pcsx2]
command = "/opt/homebrew/bin/node"
args = ["/absolute/path/PCSX2-MCP/pcsx2-mcp-server/dist/index.js"]

[mcp_servers.pcsx2.env]
PS2RECOMP_ROOT = "/absolute/path/to/PS2Recomp"
```

Alternatively run `codex mcp add pcsx2 --env "PS2RECOMP_ROOT=/absolute/path/to/PS2Recomp" -- "$(command -v node)" "$REPO/pcsx2-mcp-server/dist/index.js"` in place of editing TOML. The optional project root works with spaces and native Windows paths. Start a new Codex session, check `codex mcp list`, then call `pcsx2_connect`. For stock PINE choose `{"mode":"pine","pine_port":28119,"pine_endpoint":"/absolute/short/socket/path"}`. For the patched debugger choose `{"mode":"debug","debug_port":21519}`. Select `auto` with both overrides only when both listeners belong to the same PID. A successful stdio handshake alone establishes no emulator connection.

## Build the pinned native app

Use Apple Silicon, Xcode with the macOS SDK and Metal compiler, Python 3, Git, CMake and Ninja. From the selected developer directory verify the actual compiler:

```sh
uname -m
xcode-select -p
xcodebuild -version
xcrun --sdk macosx --show-sdk-path
xcrun --sdk macosx clang++ --version
xcrun --sdk macosx metal -v
```

If Metal is missing in full Xcode, use `xcodebuild -downloadComponent MetalToolchain`, then repeat the SDK-specific check. For Homebrew tooling use `brew install cmake ninja nasm pkgconf`. The PCSX2 pin supplies its dependency versions and macOS bootstrap (Qt including Network/Widgets, FFmpeg, SDL, shaderc, MoltenVK, KDDockWidgets and supporting libraries). Build in a new directory. A prepared compatible ARM64 prefix can be supplied as DEPS. To bootstrap a prefix, run the pinned universal dependency script in a fresh workspace as shown; this downloads and builds both architecture slices and may require Rosetta for x86 host tools. The packaged test below used a prepared ARM64 prefix and Homebrew Qt. Bootstrap on a bare machine remains to be verified.

```sh
WORK="$(mktemp -d)"
SRC="$WORK/pcsx2"
OUT="$WORK/build"
git clone https://github.com/PCSX2/pcsx2.git "$SRC"
git -C "$SRC" checkout --detach da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5
DEPS="$WORK/deps"
(cd "$WORK" && bash "$SRC/.github/workflows/scripts/macos/build-dependencies-universal.sh" "$DEPS")
```

From the MCP checkout, integrate once into the fresh PCSX2 source. The installer checks the revision and the source locations it patches. For a build using a prepared prefix set `DEPS` to that prefix before configuring. Homebrew Qt and other ARM64 libraries can supplement it via `CMAKE_PREFIX_PATH`.

```sh
python3 pcsx2-plugin/pinned/install.py "$SRC"
cmake -S "$SRC" -B "$OUT" -G Ninja -DCMAKE_BUILD_TYPE=Devel \
  -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_SYSROOT="$(xcrun --sdk macosx --show-sdk-path)" \
  -DCMAKE_PREFIX_PATH="$DEPS;/opt/homebrew/opt/qt;/opt/homebrew" \
  -DUSE_LINKED_FFMPEG=ON -DENABLE_TESTS=OFF -DCMAKE_DISABLE_PRECOMPILE_HEADERS=ON \
  -DSKIP_POSTPROCESS_BUNDLE=ON
cmake --build "$OUT" --target pcsx2-qt
APP="$OUT/pcsx2-qt/PCSX2-MCP-Experimental.app"
BIN="$APP/Contents/MacOS/PCSX2-MCP-Experimental"
codesign --force --sign - --timestamp=none --entitlements "$SRC/pcsx2/Resources/PCSX2.entitlements" "$APP"
codesign --verify --deep --strict "$APP"
lipo -archs "$BIN"
otool -L "$BIN"
shasum -a 256 "$BIN"
for src in pcsx2-plugin/pinned/test-*.cpp; do
  c++ -std=c++20 "$src" -o "$WORK/unit" && "$WORK/unit" || exit 1
done
(cd pcsx2-mcp-server && PCSX2_MCP_TEST_BIN="$BIN" node --test)
```

The diagnostic starts only QCoreApplication and the native server. It verifies a real loopback exchange with no VM or firmware. The locally signed bundle has identifier `local.pcsx2.mcp.experimental` and depends on host libraries. Distribution, notarization and older macOS deployment require independent testing.

## Isolate a future session

Select unused ports. For either application create a fresh data parent and a short owner-only socket directory. Use the full path to the intended executable. With stock PCSX2 set BIN to the stock executable only in an explicitly disposable setup. With the experimental app use the BIN above.

```sh
DATA="$(mktemp -d)"
SOCKDIR="$(mktemp -d /tmp/pmcp.XXXXXX)"
mkdir -p "$DATA/PCSX2"
# Stock PINE-only launch
TMPDIR="$SOCKDIR" "$BIN" -datapath "$DATA"
# Alternative patched DebugServer launch, with its own unused directories
TMPDIR="$SOCKDIR" PCSX2_MCP_PORT=21519 "$BIN" -datapath "$DATA"
```

Run one of the launches. Configure PINE and any required legally obtained BIOS only in that disposable profile. Use fresh memory cards and save-state directories. The pin appends `PCSX2` to the data parent. Portable mode overrides the data path. Verify the selected process with `lsof -nP -a -p "$PID" -iTCP -sTCP:LISTEN` and `lsof -nP -a -p "$PID" -U`. The expected socket for this example is `$SOCKDIR/pcsx2.sock.28119`. The DebugServer listener is disabled unless PCSX2_MCP_PORT is a valid port.

## Read status and manage ownership

1. Call `pcsx2_connect` in debug mode, then `pcsx2_status {}`. Its JSON text contains `debug` and `pine`. Native status includes process session UUID, decimal-string VM generation and epoch, lifecycle state, paused/quiescent flags, PC validity/freshness, and active step/resume request or null. Generation advances at invalidation. Epoch advances at state publication and invalidation. Compare for equality, never assume a delta of one. A transport reconnect requires a new handshake.
2. Require the current session/generation/epoch and a paused, quiescent EE boundary. Only then does the pin return a fresh PC and cycle sample. A startup/running status can be observed when the CPU thread services Qt events. A host wait can defer observation or cause a read timeout. Treat unavailable status as an error. Historical legacy servers expose a subset of fields. GUI or log indicators alone cannot establish MCP quiescence.
3. `pcsx2_snapshot {"ranges":[{"address":"0x00100000","length":16}]}` samples EE banks, PC, cycles and mapped RAM together. Compare raw GPR values as 32 hex digits (most significant word first). Use one paused snapshot for coherence. A later PINE read requires the same PID and an unchanged boundary.
4. `pcsx2_set_breakpoint {"address":"0x00100004","temporary":true}` returns JSON text with normalized address and exact owner UUID. `pcsx2_list_breakpoints {}` labels native debugger rows as gui and private rows as mcp. For a retained target call `pcsx2_remove_breakpoint` with **both** the returned address and owner. A new owner at the same address invalidates the old handle. GUI rows, including disabled rows, collide on insertion. Private removal can safely proceed even if a GUI row subsequently overlaps it.
5. The latest `pcsx2_get_stop_event {}` includes the actual reason, sequence, session, generation, PC, cycles and captured registers. An owned target hit includes owner and cleanup disposition. Confirm stop and inventory separately. `pcsx2_clear_all_breakpoints {}` returns the removed private rows and zero watchpoints. Disconnect or lifecycle invalidation retires private rows. Exact-ownership mutations require the pinned capability. Legacy address-only removal would permit deletion of a replacement row.
6. A dispatched mutation with a lost or malformed reply has unknown outcome. Never replay it. Reconnect, query identity, status, last event and inventory. Abort on unresolved ownership or a stale generation. Execution targets operate in the booted EE interpreter at outer instruction boundaries. Nested delay slots are excluded. Resume acknowledgement alone establishes no stop. Step deadlines are cooperative, and a blocked host wait can postpone cancellation. See the [disposable guest protocol](disposable-validation.md) for the separate live gate.
