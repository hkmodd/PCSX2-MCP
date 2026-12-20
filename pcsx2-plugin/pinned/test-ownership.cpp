#include "OwnedTargets.h"
#include <cassert>
#include <string>
struct Target {
  using Owner = std::string;
  Owner owner;
};
int main() {
  OwnedTargets<Target> rows;
  std::map<unsigned, Target> gui{{4, {"gui"}}};
  assert(rows.emplace(4, Target{"first"}).second);
  assert(!rows.emplace(4, Target{"duplicate"}).second);
  assert(!rows.remove(4, "other", true));
  assert(rows.remove(4, "first", true));
  rows.emplace(4, Target{"second"});
  assert(!rows.remove(4, "first", true));
  rows.clear();
  assert(gui.at(4).owner == "gui" && !rows.remove(4, "", false));
}
