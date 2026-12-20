# Use PCSX2's native PINE endpoint on each platform

pcsx2_connect keeps pine_port as the slot. Windows defaults to loopback TCP. Darwin uses TMPDIR and Linux uses XDG_RUNTIME_DIR, with /tmp as fallback. Non-default slots append a decimal suffix. An absolute pine_endpoint or tcp://host:port takes precedence over PCSX2_PINE_ENDPOINT. Choose a private, short directory shared with the emulator.

Reproduce from pcsx2-mcp-server with Node 22, npm ci, npm run build and node --test test/pine.test.mjs. On macOS ARM64 all four tests passed against synthetic peers, including actual Unix and TCP streams. Windows/Linux defaults were tested as data. Native Windows/Linux and real PCSX2 comparison are pending. The packet encoders and decoders are shared across transports.

Base main and v1.0.0 matched the reviewed 8f9bf45ed828a7c9a5d9ea77d599dca817d80cff after fetching origin.

## PR 1 review

Base this change on hkmodd/main. The adapter matrix runs the locked dependencies on Node 22.16.0 on macOS, Linux and Windows. Each host exercises real TCP framing against a fixture. POSIX hosts also bind a local Unix socket. From this PR checkout run `cd pcsx2-mcp-server && npm ci && npm run build && node --test`. The native emulator and debugger are outside this contribution. Hosted job results and a stock-emulator PINE comparison remain pending.
