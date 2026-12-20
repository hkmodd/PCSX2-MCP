// SPDX-License-Identifier: MIT
#include "Backtrace.h"
#include <cassert>
#include <map>

int main() {
  using Word = std::uint32_t;
  constexpr Word entry = 0x00100000, link = 0x00100108;
  std::map<Word, Word> memory{{entry,0}, {entry+4,0}, {link-8,0x0c040000},
                              {link-4,0}, {link,0}};
  auto read = [&](Word pc) -> std::optional<Word> {
    auto it = memory.find(pc);
    return it == memory.end() ? std::nullopt : std::optional(it->second);
  };
  auto caller = [&](Word pc, Word ra) {return MCP::matchesLeafLink(pc,entry,ra,read);};
  assert(caller(entry,link) && caller(entry+8,link));
  for (auto bad : {0u,4u,0xffffffffu,link+1,link+4}) assert(!caller(entry,bad));
  assert(!caller(entry-4,link) && !caller(entry+68,link));
  for (Word missing : {link,link-4,link-8,entry}) {
    auto node = memory.extract(missing);
    assert(!caller(entry+4,link));
    memory.insert(std::move(node));
  }
  memory[link-8] = 0x0c04000a; // Gate A: link belongs to a completed call elsewhere
  assert(!caller(entry,link));
  memory[link-8] = 0x0320f809; // indirect call without a proven destination
  assert(!caller(entry,link));
  memory[link-8] = 0x0c040000;
  memory[link-4] = 0x27bdfff0; // SP changed in call delay slot
  assert(!caller(entry,link));
  memory[link-4] = 0;
  for (auto insn : {0x27bdfff0u,0xafbf000cu,0x03e00008u,0x0c040000u}) {
    memory[entry] = insn;
    assert(!caller(entry+4,link));
  }

  memory[entry] = 0;
  auto symbol = [&](Word pc) -> std::optional<Word> {
    if (pc >= entry && pc < entry+12) return entry;
    if (pc >= link-8 && pc <= link) return link-8;
    return {};
  };
  assert(MCP::inspectBacktrace(entry,link,2,read,symbol)->linkHint);
  assert(!MCP::inspectBacktrace(entry,link,1,read,symbol)->linkHint);
  assert(!MCP::inspectBacktrace(entry,0xffffffff,4,read,symbol)->linkHint);
  assert(!MCP::inspectBacktrace(entry+0x40,link,4,read,symbol)); // unmapped
  unsigned reads = 0;
  auto guardedRead = [&](Word a){ ++reads; return read(a); };
  assert(!MCP::inspectBacktrace(0xffffffff,link,4,guardedRead,symbol));
  assert(reads == 0);
  assert(!MCP::inspectBacktrace(entry,link,0,guardedRead,symbol));
  assert(reads == 0);
  auto noSymbol = [](Word) -> std::optional<Word> { return {}; };
  const auto stripped = MCP::inspectBacktrace(entry,link,32,guardedRead,noSymbol);
  assert(stripped && stripped->instruction == 0 && !stripped->entry && !stripped->linkHint);
  assert(reads == 1); // No stack scan or speculative caller instruction read
}
