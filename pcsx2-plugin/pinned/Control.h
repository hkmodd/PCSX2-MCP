// SPDX-License-Identifier: MIT
#pragma once
#include <chrono>
#include <cstdint>

namespace MCP {
enum class Boundary { Execute, Service, StepComplete, Timeout, Disconnected };

struct StepControl {
  using Clock = std::chrono::steady_clock;
  bool step;
  bool skip;
  std::uint32_t from;
  std::uint32_t target;
  Clock::time_point deadline;

  Boundary check(std::uint32_t pc, Clock::time_point now, bool disconnected,
                 bool queued) {
    if (disconnected)
      return Boundary::Disconnected;
    if (step && now >= deadline)
      return Boundary::Timeout;
    if (queued)
      return Boundary::Service;
    if (skip) {
      skip = false;
      if (pc == from)
        return Boundary::Execute;
    }
    return step && target == pc ? Boundary::StepComplete : Boundary::Execute;
  }
};
} // namespace MCP
