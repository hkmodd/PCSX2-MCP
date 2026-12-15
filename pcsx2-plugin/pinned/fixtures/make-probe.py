"""Write a freestanding little-endian MIPS ELF for the disposable debugger test."""
from pathlib import Path
import struct
import sys

entry = 0x00100000
# No assembler scheduling or linker relaxation. Every delay slot is explicit.
words = [
    0x00000000,  # +00 nop
    0x00000000,  # +04 nop (private target)
    0x10000002,  # +08 beq zero,zero,+14
    0x24100011,  # +0c addiu s0,zero,0x11 (taken delay slot)
    0x00000000,  # +10 nop (skipped)
    0x14000003,  # +14 bne zero,zero,+24 (untaken)
    0x24110022,  # +18 addiu s1,zero,0x22 (untaken delay slot)
    0x0c04000a,  # +1c jal 0x00100028 (never returns)
    0x00000000,  # +20 nop
    0x00000000,  # +24 unreachable return site
    0x0804000a,  # +28 j 0x00100028
    0x00000000,  # +2c nop
    0x00000000,  # +30 unreachable
    0x00000000,  # +34 GUI sentinel
]
code = struct.pack(f'<{len(words)}I', *words)
ident = b'\x7fELF\x01\x01\x01'.ljust(16, b'\x00')
header = struct.pack('<16sHHIIIIIHHHHHH', ident, 2, 8, 1, entry, 52, 0,
                     0x20920001, 52, 32, 1, 0, 0, 0)
segment = struct.pack('<8I', 1, 0x1000, entry, entry, len(code), len(code), 5, 0x1000)
with Path(sys.argv[1]).open('xb') as output:
    output.write((header + segment).ljust(0x1000, b'\x00') + code)
