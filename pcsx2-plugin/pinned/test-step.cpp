#include "Step.h"
#include <cassert>
struct Info {
  bool isSyscall{}, isBranch{}, isConditional{}, conditionMet{},
      isLinkedBranch{};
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
  i.isSyscall = true;
  assert(step(true) == 0x2000);
}
