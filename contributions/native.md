# Experimental R5900 debugger for PCSX2 v2.9.152

Stack this contribution on the transport reliability changes. The pinned integration services guest requests in the outer CPU loop, keeps its EE execution targets separate from GUI breakpoint rows, and adds pcsx2_get_stop_event and pcsx2_snapshot. Step targets use MIPSAnalyst branch metadata. The latest stop record includes the observed PC and EE registers. The adapter retains the PS2Recomp tools and existing disassembly command.

## Reproduce the offline checks

Use a fresh PCSX2 checkout at da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5. From the MCP repository run the following with SRC set to that checkout, OUT set to a new build directory and DEPS set to the prepared ARM64 dependency prefix.

```sh
python3 pcsx2-plugin/pinned/install.py "$SRC"
cmake -S "$SRC" -B "$OUT" -G Ninja -DCMAKE_BUILD_TYPE=Devel -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_SYSROOT="$(xcrun --sdk macosx --show-sdk-path)" \
  -DCMAKE_PREFIX_PATH="$DEPS;/opt/homebrew/opt/qt;/opt/homebrew" \
  -DUSE_LINKED_FFMPEG=ON -DENABLE_TESTS=OFF -DCMAKE_DISABLE_PRECOMPILE_HEADERS=ON -DSKIP_POSTPROCESS_BUNDLE=ON
cmake --build "$OUT" --target pcsx2-qt
APP="$OUT/pcsx2-qt/PCSX2-MCP-Experimental.app"
codesign --force --sign - --timestamp=none --entitlements "$SRC/pcsx2/Resources/PCSX2.entitlements" "$APP"
codesign --verify --deep --strict "$APP"
export PCSX2_MCP_TEST_BIN="$APP/Contents/MacOS/PCSX2-MCP-Experimental"
TEST_DIR="$(mktemp -d)"
for src in pcsx2-plugin/pinned/test-*.cpp; do
  c++ -std=c++20 "$src" -o "$TEST_DIR/unit" && "$TEST_DIR/unit" || exit 1
done
cd pcsx2-mcp-server
npm ci && npm run build && node --test test
```

The ARM64 Devel bundle linked and passed strict ad hoc signature verification. Three C++ test programs passed. Node 22.16 passed 13 tests including the packaged no-VM diagnostic and PS2Recomp regression. Windows and Linux execution remain unverified. The pinned integration supports EE interpreter execution targets. Private watchpoint creation and deletion remain unsupported. Stop history retains the latest event. A blocked host wait can defer timeout handling.

Before release, validate mapped guest reads, taken and untaken branches, manual interruption, GUI collision and cleanup, actual stop PCs and snapshot consistency in a disposable VM. Guest validation remains pending.
