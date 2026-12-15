// SPDX-License-Identifier: MIT
#pragma once
#include <cstdint>
#include <map>

// Private rows are physically separate from CBreakPoints' GUI vectors.
template <class Target>
class OwnedTargets : public std::map<std::uint32_t, Target> {
public:
  bool remove(std::uint32_t pc, const typename Target::Owner &expected,
              bool checkOwner) {
    auto found = this->find(pc);
    if (found == this->end() || (checkOwner && found->second.owner != expected))
      return false;
    this->erase(found);
    return true;
  }
};
