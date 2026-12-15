// SPDX-License-Identifier: MIT
#pragma once
#include <cstdint>
namespace MCP {
template <class Info>
std::uint32_t stepTarget(std::uint32_t pc, const Info &info, bool over) {
  if (info.isSyscall)
    return info.branchTarget;
  if (!info.isBranch)
    return pc + 4;
  // GetOpcodeInfo folds BNE/BNEL rs,rs to isConditional=false but keeps
  // the encoded taken target. Both instructions fall through to PC+8.
  const auto op = info.encodedOpcode >> 26;
  const auto rs = (info.encodedOpcode >> 21) & 31;
  const auto rt = (info.encodedOpcode >> 16) & 31;
  if (((op == 0x05 || op == 0x15) && rs == rt) ||
      (info.isConditional && !info.conditionMet) ||
      (over && info.isLinkedBranch))
    return pc + 8;
  return info.branchTarget;
}
} // namespace MCP
