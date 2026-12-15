"""Generate an ELF with separate executable and writable segments. Run offline."""
from pathlib import Path
import struct
import sys

entry = 0x00100000
scratch = 0x00110000
words = [
    0x3c080011,  # +00 lui t0,0x11
    0x2409002a,  # +04 addiu t1,zero,42
    0xad090000,  # +08 sw t1,0(t0)  (change)
    0xad090000,  # +0c sw t1,0(t0)  (same)
    0x8d0a0000,  # +10 lw t2,0(t0)
    0x0c04000a,  # +14 jal +28
    0x00000000,  # +18 nop
    0x00000000,  # +1c return site
    0x08040008,  # +20 j +20
    0x00000000,  # +24 nop
    0x03e00008,  # +28 jr ra
    0x24100066,  # +2c addiu s0,zero,0x66
    0x00000000,  # +30 unreachable
    0x00000000,  # +34 GUI sentinel
]
code = struct.pack(f'<{len(words)}I', *words)
data = bytes(4) + b'PCSX2-MCP\0' + bytes(18)
ident = b'\x7fELF\x01\x01\x01'.ljust(16, b'\0')
header = struct.pack('<16sHHIIIIIHHHHHH', ident, 2, 8, 1, entry, 52, 0,
                     0x20920001, 52, 32, 2, 0, 0, 0)
text_segment = struct.pack('<8I', 1, 0x1000, entry, entry, len(code), len(code), 5, 0x1000)
data_segment = struct.pack('<8I', 1, 0x2000, scratch, scratch, len(data), len(data), 6, 0x1000)
with Path(sys.argv[1]).open('xb') as output:
    output.write((header + text_segment + data_segment).ljust(0x1000, b'\0'))
    output.write(code.ljust(0x1000, b'\0'))
    output.write(data)
