// SPDX-License-Identifier: MIT
#pragma once
#include <cstdint>
#include <optional>

namespace MCP {
// Check a possible caller link for a leaf reached by a direct JAL.
// Only accept a short NOP prefix: SP and the live link must still be the
// entry values. No thread stack allocation or saved-RA slot is assumed.
template <class ReadWord>
bool matchesLeafLink(std::uint32_t pc, std::uint32_t entry, std::uint32_t ra,
                   ReadWord readWord) {
  if ((pc | entry | ra) & 3 || entry == 0 || pc < entry ||
      pc - entry > 64 || ra < 8 || ra - 8 == pc)
    return false;
  const auto call = readWord(ra - 8);
  if (!call || (*call >> 26) != 3 ||
      (((ra - 4) & 0xf0000000u) | ((*call & 0x03ffffffu) << 2)) != entry)
    return false;
  if (readWord(ra - 4) != 0u || !readWord(ra))
    return false;
  for (auto address = entry; address < pc; address += 4)
    if (readWord(address) != 0u)
      return false;
  return true;
}

struct BacktraceHead {
  std::uint32_t instruction;
  std::optional<std::uint32_t> entry;
  bool linkHint;
};

// Missing unwind metadata yields one observed frame. Never probe a guest
// stack slot from an inferred prologue or dereference an unaligned PC.
template <class ReadWord, class SymbolEntry>
std::optional<BacktraceHead> inspectBacktrace(std::uint32_t pc,
    std::uint32_t ra, int limit, ReadWord readWord, SymbolEntry entryAt) {
  if (limit < 1 || limit > 128 || (pc & 3))
    return {};
  const auto instruction = readWord(pc);
  if (!instruction)
    return {};
  BacktraceHead head{*instruction, entryAt(pc), false};
  if (limit > 1 && head.entry && matchesLeafLink(pc, *head.entry, ra, readWord)) {
    const auto caller = entryAt(ra - 8);
    head.linkHint = caller && caller != head.entry && caller == entryAt(ra);
  }
  return head;
}
} // namespace MCP
