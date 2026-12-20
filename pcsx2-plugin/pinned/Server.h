// SPDX-License-Identifier: MIT
#pragma once
#include <functional>
namespace MCP {
void start(std::function<void()> wake);
void service();
void stop();
int diagnostic(int argc, char **argv);
} // namespace MCP
