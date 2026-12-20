#include "Control.h"
#include <cassert>
int main() {
  using namespace MCP;
  const auto now = StepControl::Clock::time_point{};
  const auto end = now + std::chrono::milliseconds(4);
  StepControl c{true, true, 4, 8, end};
  assert(c.check(4, now, false, true) == Boundary::Service && c.skip);
  assert(c.check(4, now, false, false) == Boundary::Execute && !c.skip);
  assert(c.check(8, end, false, false) == Boundary::Timeout);
  assert(c.check(8, now, true, false) == Boundary::Disconnected);
  assert(c.check(8, now, false, false) == Boundary::StepComplete);
  c.step = false;
  assert(c.check(8, end, false, false) == Boundary::Execute);
}
