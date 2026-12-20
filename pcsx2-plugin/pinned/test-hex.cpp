#include "Hex.h"
#include <cassert>
int main() {
  using MCP::fitsRegister;
  assert(fitsRegister("0123456789abcdeffedcba9876543210", 128));
  assert(fitsRegister("0X000000000000000000000000ffffffff", 32));
  assert(!fitsRegister("100000000", 32));
  assert(!fitsRegister("10000000000000000", 64));
  assert(!fitsRegister("0x", 128));
  assert(!fitsRegister("000x", 32));
  assert(!fitsRegister("-1", 32));
  assert(!fitsRegister("000000000000000000000000000000001", 128));
}
