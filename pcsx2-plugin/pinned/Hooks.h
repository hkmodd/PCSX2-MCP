// SPDX-License-Identifier: MIT
#pragma once
#include <cstdint>
namespace MCPHooks {
inline bool (*boundary)(std::uint32_t) = nullptr;
inline void (*guestHit)(bool) = nullptr;
inline void (*invalidate)() = nullptr;
} // namespace MCPHooks
