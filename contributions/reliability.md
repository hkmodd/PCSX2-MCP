# Serialize legacy requests and retire failed transports

Stack on contrib/pine-transport. New clients send monotonically increasing IDs and new DebugServers echo them. Old servers remain usable with one outstanding request. On timeout, malformed framing or closure retire the socket, reject queued work and identify a dispatched mutation as outcome unknown. Reconnect explicitly. Native writes send complete frames. The PS2Recomp tools retain their names and rendering. PS2RECOMP_ROOT overrides the Windows default or current working directory on POSIX.

From pcsx2-mcp-server run npm ci, npm run build and node --test test/*.test.mjs (on Windows use node --test test). Node 22.16 on macOS ARM64 passed 12 tests including both PS2Recomp calls through the SDK. No emulator required. Real emulator and native Windows/Linux checks remain pending. A legacy server cannot authenticate a reply ID or identify which VM was selected. A successful transport acknowledgement alone cannot verify a stop.
