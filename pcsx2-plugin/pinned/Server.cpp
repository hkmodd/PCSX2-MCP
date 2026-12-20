// SPDX-License-Identifier: MIT
// Compiled instead of the legacy socket server for the pinned Qt host.
#define PCSX2_MCP_PINNED
#include "Server.h"
#include "../DebugServer.cpp"
#include "Backtrace.h"
#include "Control.h"
#include "DebugTools/Debug.h"
#include "DebugTools/MIPSAnalyst.h"
#include "Hooks.h"
#include "Hex.h"
#include "OwnedTargets.h"
#include "R5900.h"
#include "Step.h"
#include "VMManager.h"
#include <QCoreApplication>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPointer>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTimer>
#include <QUuid>
#include <chrono>
#include <deque>
#include <map>
#include <optional>

namespace MCP {
using Object = QJsonObject;
using Clock = std::chrono::steady_clock;
static QString hex(u32 pc) {
  return QString("0x%1").arg(pc, 8, 16, QChar('0'));
}
static Object error(QString why) { return {{"ok", false}, {"error", why}}; }
static QString uuid() {
  return QUuid::createUuid().toString(QUuid::WithoutBraces);
}

struct Target {
  using Owner = QString;
  QString owner;
  bool temporary;
  QString description;
  std::optional<BreakPointCond> condition;
};
struct Run : StepControl {
  QJsonValue request;
};
class Server {
public:
  QTcpServer listener;
  QPointer<QTcpSocket> socket;
  std::function<void()> wake;
  QByteArray input;
  std::deque<Object> queue;
  OwnedTargets<Target> targets;
  std::optional<Run> run;
  QString session = uuid(), pendingReason;
  Object last;
  quint64 generation = 0, sequence = 0;
  bool orphan = false;

  void invalidate() {
    ++generation;
    ++MCPHooks::epoch;
    if (run && run->step)
      send(error("VM lifecycle changed"), run->request);
    run.reset();
    targets.clear();
    pendingReason.clear();
    last = {};
    orphan = false;
    // Refuse commands queued for the previous VM.
    while (!queue.empty()) {
      send(error("VM lifecycle changed"), queue.front().value("id"));
      queue.pop_front();
    }
  }

  void send(Object reply, QJsonValue id) {
    if (!socket)
      return;
    if (id.isDouble())
      reply["id"] = id;
    if (socket->bytesToWrite() > 2 * 1024 * 1024) {
      socket->abort();
      return;
    }
    socket->write(QJsonDocument(reply).toJson(QJsonDocument::Compact) + '\n');
  }

  void accept() {
    auto *peer = listener.nextPendingConnection();
    if (!peer)
      return;
    if (socket || orphan) {
      peer->abort();
      peer->deleteLater();
      return;
    }
    socket = peer;
    peer->setReadBufferSize(131072);
    QObject::connect(peer, &QTcpSocket::disconnected, &listener, [this, peer] {
      socket.clear();
      input.clear();
      queue.clear();
      targets.clear();
      orphan = run.has_value();
      peer->deleteLater();
      wake();
    });
    QObject::connect(peer, &QTcpSocket::readyRead, &listener, [this, peer] {
      input += peer->readAll();
      if (input.size() > 131072) {
        peer->abort();
        return;
      }
      for (int end; (end = input.indexOf('\n')) >= 0;) {
        const auto doc = QJsonDocument::fromJson(input.left(end));
        input.remove(0, end + 1);
        if (!doc.isObject() || queue.size() >= 16) {
          peer->abort();
          return;
        }
        auto q = doc.object();
        // Transitional metadata is safe here. A paused PC is sampled only
        // after returning to service() outside VMManager::Execute().
        if (q.value("cmd") == "status" && VMManager::GetState() != VMState::Paused)
          send(status(false), q.value("id"));
        else
          queue.push_back(q);
      }
      wake();
    });
  }

  // Invoked at a top-level interpreter boundary. Return normally to Qt.
  bool before(u32 pc) {
    if (!pendingReason.isEmpty())
      return true;
    if (run) {
      const bool skipTarget = run->skip && pc == run->from;
      switch (run->check(pc, Clock::now(), orphan, !queue.empty())) {
      case Boundary::Service:
        return true;
      case Boundary::Timeout:
        pendingReason = "timeout";
        return true;
      case Boundary::Disconnected:
        pendingReason = "disconnected";
        return true;
      case Boundary::StepComplete:
        pendingReason = "step_complete";
        break;
      case Boundary::Execute:
        if (skipTarget)
          return false;
        break;
      }
    } else if (!queue.empty())
      return true;
    auto it = targets.find(pc);
    if (it != targets.end() &&
        CBreakPoints::IsAddressBreakPoint(BREAKPOINT_EE, pc, nullptr)) {
      pendingReason = "ownership_collision";
      return true;
    }
    if (it != targets.end()) {
      const auto& condition = it->second.condition;
      u64 result = 1;
      std::string why;
      if (condition && !condition->debug->parseExpression(condition->expression, result, why))
        pendingReason = "condition_error";
      else if (result != 0)
        pendingReason = "owned_breakpoint";
    }
    return !pendingReason.isEmpty();
  }

  // Called on the outer CPU service boundary after the paused-state check.
  Object backtrace(DebugInterface &cpu, int limit) {
    if (limit < 1 || limit > 128)
      return error("invalid backtrace frame limit");
    auto read = [&](u32 address) -> std::optional<u32> {
      u32 word;
      if ((address & 3) || !cpu.ReadBytes(address, &word, sizeof(word)))
        return {};
      return word;
    };
    const u32 pc = cpu.getPC();
    const u32 sp = cpu.getRegister(0, 29);
    const u32 ra = cpu.getRegister(0, 31);
    auto entryAt = [&](u32 address) -> std::optional<u32> {
      const auto symbol = cpu.GetSymbolGuardian().FunctionOverlappingAddress(address);
      if (!symbol.address.valid() || (symbol.address.value & 3) ||
          address < symbol.address.value || address - symbol.address.value >= symbol.size)
        return {};
      return symbol.address.value;
    };
    const auto head = inspectBacktrace(pc, ra, limit, read, entryAt);
    if (!head)
      return error("unreadable or unaligned current PC");
    std::string disasm;
    R5900::disR5900Fasm(disasm, head->instruction, pc, true);
    const Object frame{{"pc", hex(pc)}, {"sp", hex(sp)},
                       {"entry", head->entry ? QJsonValue(hex(*head->entry)) : QJsonValue::Null},
                       {"stack_size", QJsonValue::Null}, {"disasm", QString::fromStdString(disasm)}};
    Object result{{"ok", true}, {"frames", QJsonArray{frame}}, {"frame_count", 1},
                  {"partial", true}, {"reason", limit == 1 ? "frame limit" :
                      "no verified caller unwind rule or thread stack bounds"}};
    if (head->linkHint)
      result["link_hint"] = Object{{"call_pc", hex(ra - 8)}, {"return_pc", hex(ra)}};
    return result;
  }

  Object registers() {
    Object data{{"pc", hex(r5900Debug.getPC())}};
    for (int c = 0; c < 4; ++c) {
      auto bank = legacy({{"cmd", "read_registers"}, {"category", c}})
                      .value("data")
                      .toObject();
      auto name = QString::fromUtf8(r5900Debug.getRegisterCategoryName(c));
      data[name] = bank[name];
      data["hi"] = bank["hi"];
      data["lo"] = bank["lo"];
    }
    return data;
  }
  Object legacy(const Object &q) {
    std::unordered_map<std::string, DebugServer::JsonValue> params;
    for (auto it = q.begin(); it != q.end(); ++it) {
      DebugServer::JsonValue value;
      if (it->isString()) {
        value.type = value.STRING;
        value.strVal = it->toString().toStdString();
      } else if (it->isBool()) {
        value.type = value.BOOL;
        value.boolVal = it->toBool();
      } else if (it->isDouble()) {
        value.type = value.NUMBER;
        value.numVal = it->toInteger();
      } else
        return error("invalid parameter type");
      params.emplace(it.key().toStdString(), std::move(value));
    }
    return QJsonDocument::fromJson(
               QByteArray::fromStdString(DebugServer::handleParameters(params)))
        .object();
  }

  void settle() {
    if (pendingReason.isEmpty() && run &&
        VMManager::GetState() == VMState::Paused)
      pendingReason = "external_pause";
    if (pendingReason.isEmpty())
      return;
    auto reason = std::exchange(pendingReason, QString());
    if (VMManager::GetState() == VMState::Running)
      VMManager::SetPaused(true);
    if (VMManager::GetState() != VMState::Paused) {
      invalidate();
      return;
    }
    const auto pc = r5900Debug.getPC();
    if (run && run->step && Clock::now() >= run->deadline)
      reason = "timeout";
    last = {{"sequence", QString::number(++sequence)},
            {"session", session},
            {"generation", QString::number(generation)},
            {"epoch", QString::number(MCPHooks::epoch.load())},
            {"reason", reason},
            {"pc", hex(pc)},
            {"cycles", QString::number(cpuRegs.cycle)},
            {"registers", registers()}};
    auto it = targets.find(pc);
    if (reason == "owned_breakpoint" && it != targets.end()) {
      last["owner"] = it->second.owner;
      last["cleanup"] = it->second.temporary ? "removed_owned_target" : "retained_owned_target";
      if (it->second.temporary)
        targets.erase(it);
    }
    if (run && run->step) {
      auto reply = error(reason);
      if (reason == "step_complete" && pc == run->target) {
        bool valid = false;
        auto op = r5900Debug.Read32(pc, &valid);
        if (valid)
          reply = {
              {"ok", true},
              {"old_pc", hex(run->from)},
              {"new_pc", hex(pc)},
              {"disasm", QString::fromStdString(r5900Debug.disasm(pc, true))},
              {"opcode", hex(op)}};
        else
          reply = error("unmapped stop PC");
      }
      reply["event"] = last;
      send(reply, run->request);
    }
    run.reset();
    orphan = false;
  }

  static std::optional<u32> address(const Object &q, QString field) {
    auto value = q.value(field);
    bool ok = false;
    if (value.isDouble()) {
      double n = value.toDouble();
      if (n >= 0 && n <= UINT32_MAX && n == u32(n))
        return u32(n);
      return {};
    }
    auto n = value.toString().toULongLong(&ok, 0);
    if (ok && n <= UINT32_MAX)
      return u32(n);
    return {};
  }

  Object status(bool atOuterBoundary) const {
    const auto state = VMManager::GetState();
    const char *phase = "unknown";
    switch (state) {
    case VMState::Initializing: phase = "initializing"; break;
    case VMState::Running: phase = "running"; break;
    case VMState::Paused: phase = "paused"; break;
    case VMState::Resetting: phase = "resetting"; break;
    case VMState::Stopping: phase = "stopping"; break;
    case VMState::Shutdown: phase = "shutdown"; break;
    }
    const bool paused = state == VMState::Paused;
    const bool verified = paused && atOuterBoundary;
    Object data{{"alive", state >= VMState::Running && state <= VMState::Resetting},
                {"state", phase}, {"paused", paused}, {"quiescent", verified},
                {"pc_valid", verified}, {"pc_fresh", verified},
                {"session", session}, {"generation", QString::number(generation)},
                {"epoch", QString::number(MCPHooks::epoch.load())},
                {"ownership", "exact"}, {"session_guard", true}, {"active_operation", QJsonValue::Null}};
    if (run)
      data["active_operation"] = Object{{"type", run->step ? "step" : "resume"},
                                        {"request_id", run->request}};
    if (verified) {
      data["pc"] = hex(r5900Debug.getPC());
      data["cycles"] = static_cast<qint64>(r5900Debug.getCycles());
    }
    return {{"ok", true}, {"data", data}};
  }

  std::optional<Object> command(Object q) {
    auto cmd = q.value("cmd").toString();
    auto state = VMManager::GetState();
    const bool paused = state == VMState::Paused;
    if (cmd == "status")
      return status(true);
    if (q.contains("expected_session") || q.contains("expected_generation")) {
      if (q.value("expected_session") != session ||
          q.value("expected_generation") != QString::number(generation))
        return error("selected VM session or generation changed");
    }
    if (cmd == "get_stop_event")
      return Object{{"ok", true}, {"event", last}};
    if (cmd == "pause" && !VMManager::HasValidVM())
      return error("no VM");
    if (cmd == "pause" && state == VMState::Running) {
      pendingReason = "manual_pause";
      settle();
      if (VMManager::GetState() != VMState::Paused)
        return error("pause not confirmed");
      return Object{{"ok", true}, {"pc", hex(r5900Debug.getPC())}};
    }
    if (!paused)
      return error("paused CPU boundary required");
    auto name = q.value("cpu").toString("ee");
    if (name != "ee" && name != "iop")
      return error("invalid CPU");
    auto *cpu = DebugServer::getCpu(name.toStdString());
    if (cmd == "resume" || cmd == "step" || cmd == "step_over") {
      if (name != "ee" || Cpu != &intCpu ||
          !VMManager::Internal::HasBootedELF() || cpuRegs.branch)
        return error("booted EE interpreter outside delay slot required");
      const auto pc = cpu->getPC();
      u32 target = 0;
      if (cmd != "resume") {
        bool valid = false;
        cpu->Read32(pc, &valid);
        if (!valid || (pc & 3) || pc < 4 ||
            MIPSAnalyst::GetOpcodeInfo(cpu, pc - 4).isBranch)
          return error("invalid or delay-slot instruction");
        target = stepTarget(pc, MIPSAnalyst::GetOpcodeInfo(cpu, pc),
                            cmd == "step_over");
      }
      run = Run{{cmd != "resume", true, pc, target,
                 Clock::now() + std::chrono::seconds(4)},
                q.value("id")};
      VMManager::SetPaused(false);
      if (VMManager::GetState() != VMState::Running) {
        run.reset();
        return error("resume rejected");
      }
      if (cmd == "resume")
        return Object{{"ok", true}};
      return {};
    }
    if (cmd == "get_backtrace")
      return backtrace(*cpu, q.value("max_frames").toInt(32));
    if (cmd == "snapshot") {
      Object snap{{"registers", registers()},
                  {"pc", hex(r5900Debug.getPC())},
                  {"cycles", QString::number(cpuRegs.cycle)},
                  {"session", session},
                  {"epoch", QString::number(MCPHooks::epoch.load())},
                  {"generation", QString::number(generation)}};
      auto ranges = q.value("ranges");
      QJsonArray memory;
      if (!ranges.isArray() || ranges.toArray().size() > 16)
        return error("invalid ranges");
      for (auto item : ranges.toArray()) {
        auto r = item.toObject();
        auto a = address(r, "address");
        int n = r.value("length").toInt(-1);
        if (!a || n <= 0 || n > 4096 || quint64(*a) + n > 0x02000000)
          return error("invalid EE RAM range");
        QByteArray bytes(n, '\0');
        if (!r5900Debug.ReadBytes(*a, bytes.data(), n))
          return error("unmapped capture");
        memory.append(Object{{"address", hex(*a)},
                             {"hex", QString::fromLatin1(bytes.toHex())}});
      }
      snap["memory"] = memory;
      return Object{{"ok", true}, {"data", snap}};
    }
    if (cmd == "list_breakpoints") {
      auto result = legacy(q);
      auto rows = result.value("breakpoints").toArray();
      if (name == "ee")
        for (const auto &[pc, t] : targets)
          rows.append(Object{
              {"address", hex(pc)},
              {"owner", t.owner},
              {"kind", "mcp"},
              {"description", t.description},
              {"temporary", t.temporary},
              {"enabled", true},
              {"stepping", false},
              {"has_condition", bool(t.condition)},
              {"condition", t.condition ? QString::fromStdString(
                                              t.condition->expressionString)
                                        : QString()}});
      result["breakpoints"] = rows;
      return result;
    }
    if (cmd == "clear_breakpoints") {
      if (q.value("scope") != "private")
        return error("private breakpoint scope required");
      QJsonArray removed;
      for (const auto &[pc, target] : targets)
        removed.append(Object{{"address", hex(pc)}, {"owner", target.owner}});
      targets.clear();
      return Object{{"ok", true}, {"scope", "private"}, {"removed", removed},
                    {"watchpoints_removed", 0}};
    }
    if (cmd == "set_breakpoint" || cmd == "remove_breakpoint") {
      auto a = address(q, "address");
      if (name != "ee" || !a || (*a & 3) || *a >= 0x02000000 || Cpu != &intCpu)
        return error("invalid EE interpreter target");
      if (cmd == "remove_breakpoint") {
        const auto owner = q.value("owner").toString();
        if (owner.isEmpty() || !targets.remove(*a, owner))
          return error("owner missing, stale or not held by this connection");
        return Object{{"ok", true}, {"address", hex(*a)}, {"owner", owner}};
      }
      if (CBreakPoints::IsAddressBreakPoint(BREAKPOINT_EE, *a, nullptr))
        return error("GUI breakpoint collision");
      bool valid = false;
      cpu->Read32(*a, &valid);
      if (!valid || *a < 4 ||
          MIPSAnalyst::GetOpcodeInfo(cpu, *a - 4).isBranch ||
          targets.contains(*a))
        return error("invalid, duplicate or delay-slot target");
      Target t{uuid(),
               q.value("temporary").toBool(),
               q.value("description").toString(),
               {}};
      const auto expr = q.value("condition").toString().toStdString();
      if (!expr.empty()) {
        BreakPointCond cond;
        cond.debug = cpu;
        cond.expressionString = expr;
        std::string why;
        if (!cpu->initExpression(expr.c_str(), cond.expression, why))
          return error(QString::fromStdString(why));
        t.condition = std::move(cond);
      }
      targets.emplace(*a, t);
      return Object{{"ok", true}, {"address", hex(*a)}, {"owner", t.owner}};
    }
    if (cmd == "remove_memcheck" || cmd == "set_memcheck")
      return error("private watchpoints unsupported on pinned interpreter");
    if (cmd == "pause")
      return Object{{"ok", true}, {"pc", hex(cpu->getPC())}};
    if (cmd == "read_registers" || cmd == "write_register") {
      if (q.contains("category") && (!q.value("category").isDouble() ||
          q.value("category").toDouble() != q.value("category").toInt()))
        return error("invalid register category");
      const auto cat =
          q.value("category").toInt(cmd == "read_registers" ? -1 : 0);
      if (cat < (cmd == "read_registers" ? -1 : 0) ||
          cat >= cpu->getRegisterCategoryCount())
        return error("invalid bank");
      if (cmd == "write_register") {
        auto i = q.value("index").toInt(-1);
        if (i < 0 || i >= cpu->getRegisterCount(cat))
          return error("invalid register index");
        const auto width = cat == EECAT_GPR && i == 32 ? 32 : cpu->getRegisterSize(cat);
        if (!fitsRegister(q.value("value").toString().toStdString(), width))
          return error("invalid register hex value or width");
        if (i == 0 && (cat == 0 || (name == "ee" && (cat == EECAT_VU0F || cat == EECAT_VU0I))))
          return error("constant register");
      }
    }
    if (cmd == "write_register" &&
        (!q.value("index").isDouble() || !q.value("category").isDouble() ||
         !q.value("value").isString()))
      return error("explicit register bank and index required");
    if (cmd == "read_memory" && !q.value("length").isUndefined() &&
        !q.value("length").isDouble())
      return error("invalid length");
    if (cmd == "read_memory" && (q.value("length").toInt(256) < 0 ||
                                 q.value("length").toInt(256) > 65536))
      return error("invalid length");
    if (cmd == "write_memory" || cmd == "read_memory" || cmd == "disassemble" ||
        cmd == "read_string" || cmd == "is_valid_address") {
      const auto addr = address(q, "address");
      if (!addr)
        return error("invalid address");
      q["address"] = hex(*addr); // Forward the same address validated above to the legacy parser.
      if (cmd == "read_memory" &&
          quint64(*addr) + q.value("length").toInt(256) > (quint64(1) << 32))
        return error("memory read wraps");
    }
    if (cmd == "write_memory") {
      const auto bytes = q.value("data").toString().toStdString();
      if (!hexDigits(bytes) || bytes.size() % 2 ||
          quint64(*address(q, "address")) + bytes.size() / 2 > (quint64(1) << 32))
        return error("invalid memory write payload or range");
    }
    return legacy(q);
  }
};

static std::unique_ptr<Server> server;
void start(std::function<void()> wake) {
  bool ok = false;
  auto port = qEnvironmentVariableIntValue("PCSX2_MCP_PORT", &ok);
  if (!ok || port <= 0 || port > 65535)
    return;
  server = std::make_unique<Server>();
  server->wake = std::move(wake);
  QObject::connect(&server->listener, &QTcpServer::newConnection,
                   &server->listener, [] { server->accept(); });
  if (!server->listener.listen(QHostAddress::LocalHost, port)) {
    qWarning("DebugServer bind failed");
    server.reset();
    return;
  }
  MCPHooks::boundary = [](u32 pc) { return server->before(pc); };
  MCPHooks::guestHit = [](bool watch) {
    server->pendingReason = watch ? "watchpoint" : "gui_breakpoint";
  };
  MCPHooks::invalidate = [] { server->invalidate(); };
}
void service() {
  if (!server)
    return;
  server->settle();
  while (!server->queue.empty()) {
    auto q = server->queue.front();
    server->queue.pop_front();
    auto result = server->command(q);
    if (result)
      server->send(*result, q.value("id"));
  }
}
void stop() {
  MCPHooks::guestHit = nullptr;
  MCPHooks::boundary = nullptr;
  MCPHooks::invalidate = nullptr;
  if (server && server->socket)
    server->socket->abort();
  server.reset();
}
// Exercised by test/packaged.test.mjs. This mode returns before QtHost startup.
int diagnostic(int argc, char **argv) {
  QCoreApplication app(argc, argv);
  server = std::make_unique<Server>();
  server->wake = [&app] { QTimer::singleShot(0, &app, [] { service(); }); };
  QObject::connect(&server->listener, &QTcpServer::newConnection,
                   &server->listener, [] { server->accept(); });
  if (!server->listener.listen(QHostAddress::LocalHost, 0))
    return 1;
  printf("%u\n", unsigned(server->listener.serverPort()));
  fflush(stdout);
  QTimer::singleShot(15000, &app, &QCoreApplication::quit);
  auto code = app.exec();
  stop();
  return code;
}

} // namespace MCP
