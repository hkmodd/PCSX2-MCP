#include "Step.h"
#include <cassert>
#include <initializer_list>
struct Info {
  bool isSyscall{}, isBranch{}, isConditional{}, conditionMet{},
      isLinkedBranch{};
  unsigned encodedOpcode = 0;
  unsigned branchTarget = 0x2000;
};
int main() {
  Info i;
  auto step = [&](bool over = false) {
    return MCP::stepTarget(0x1000, i, over);
  };
  assert(step() == 0x1004);
  i.isBranch = true;
  assert(step() == 0x2000);
  i.isConditional = true;
  assert(step() == 0x1008);
  i.conditionMet = true;
  assert(step() == 0x2000);
  i.isConditional = false;
  i.isLinkedBranch = true;
  assert(step() == 0x2000 && step(true) == 0x1008);
  // At the pin, GetOpcodeInfo clears isConditional for identical operands.
  // Exercise the false fold with the live fixture word and its likely form.
  for (const auto word : {0x14000003u, 0x54000003u, 0x14630003u}) {
    Info folded;
    folded.encodedOpcode = word;
    folded.isBranch = true;
    folded.branchTarget = 0x00100024;
    for (bool over : {false,true})
      assert(MCP::stepTarget(0x00100014,folded,over) == 0x0010001c);
  }
  Info always;
  always.encodedOpcode = 0x10000002;
  always.isBranch = true;
  always.conditionMet = true;
  always.branchTarget = 0x00100014;
  assert(MCP::stepTarget(0x00100008,always,false) == 0x00100014);
  i.isSyscall = true;
  assert(step(true) == 0x2000);
}
