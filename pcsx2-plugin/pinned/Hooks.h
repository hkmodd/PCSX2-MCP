// SPDX-License-Identifier: MIT
#pragma once
#include <atomic>
#include <cstdint>
namespace MCPHooks {
// Advances on VM state publication, even while the transport is disconnected.
inline std::atomic<std::uint64_t> epoch{0};
inline bool (*boundary)(std::uint32_t) = nullptr;
inline void (*guestHit)(bool) = nullptr;
inline void (*invalidate)() = nullptr;
} // namespace MCPHooks
