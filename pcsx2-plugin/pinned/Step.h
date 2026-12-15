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
  if ((info.isConditional && !info.conditionMet) ||
      (over && info.isLinkedBranch))
    return pc + 8;
  return info.branchTarget;
}
} // namespace MCP
