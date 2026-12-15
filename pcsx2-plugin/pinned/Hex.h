// SPDX-License-Identifier: MIT
#pragma once
#include <algorithm>
#include <string_view>

namespace MCP {
inline bool hexDigits(std::string_view text) {
  return !text.empty() && text.find_first_not_of("0123456789abcdefABCDEF") == text.npos;
}

// Leading zeroes may pad narrower banks in the debugger's 128-bit wire format.
inline bool fitsRegister(std::string_view value, unsigned bits) {
  if (value.starts_with("0x") || value.starts_with("0X"))
    value.remove_prefix(2);
  if (!bits || value.size() > 32 || !hexDigits(value))
    return false;
  const auto first = value.find_first_not_of('0');
  return first == value.npos || value.size() - first <= bits / 4;
}
}
