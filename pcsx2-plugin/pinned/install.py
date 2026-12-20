"""Install into a fresh detached PCSX2 v2.9.152 source tree."""
from pathlib import Path
import shutil
import subprocess
import sys

root = Path(sys.argv[1]).resolve()
here = Path(__file__).resolve().parent
pin = 'da6bae1050843d47ef1a8c00a1708f0cfb9a0ff5'
if subprocess.check_output(['git', '-C', root, 'rev-parse', 'HEAD'], text=True).strip() != pin:
    sys.exit('Expected PCSX2 '+pin)
target = root/'pcsx2-qt/MCP'
if target.exists():
    sys.exit('Expected a new integration directory')
shutil.copytree(here, target/'pinned', ignore=shutil.ignore_patterns('test*','fixtures','install.py','__pycache__'))
for file in ('DebugServer.cpp','DebugServer.h'):
    shutil.copy(here.parent/file,target/file)
shutil.copy(here/'Hooks.h',root/'pcsx2/MCPHooks.h')

def replace(file, old, new):
    p=root/file
    s=p.read_text()
    if s.count(old)!=1:
        sys.exit('Unexpected source in '+file)
    p.write_text(s.replace(old,new))

qt='pcsx2-qt/QtHost.cpp'
replace(qt,'\tCrashHandler::Install();', '\tif (argc==2 && std::string_view(argv[1])=="--mcp-diagnostic") return MCP::diagnostic(argc,argv);\n\tCrashHandler::Install();')
replace(qt,'#include <QtCore/QTimer>', '#include "MCP/pinned/Server.h"\n#include <QtCore/QTimer>')
replace(qt,'\t// Main CPU thread loop.', '\tMCP::start([this] { m_event_loop->quit(); });\n\t// Main CPU thread loop.')
replace(qt,'while (!m_shutdown_flag.load())\n\t{','while (!m_shutdown_flag.load())\n\t{\n\t\tMCP::service();')
replace(qt,'\t\t\t\tVMManager::Execute();','\t\t\t\tMCP::service();\n\t\t\t\tif (VMManager::GetState() == VMState::Running) VMManager::Execute();')
replace(qt,'\t// Teardown in reverse order.', '\tMCP::stop();\n\t// Teardown in reverse order.')
interp='pcsx2/Interpreter.cpp'
replace(interp,'#include "DebugTools/Breakpoints.h"', '#include "MCPHooks.h"\n#include "DebugTools/Breakpoints.h"')
replace(interp,'while (true)\n\t\t\t\texecI();','while (true)\n\t\t\t{\n\t\t\t\tif (MCPHooks::boundary && MCPHooks::boundary(cpuRegs.pc)) return;\n\t\t\t\texecI();\n\t\t\t}')
replace(interp,'CBreakPoints::SetBreakpointTriggered(true, BREAKPOINT_EE);','if (MCPHooks::guestHit) MCPHooks::guestHit(memcheck);\n\tCBreakPoints::SetBreakpointTriggered(true, BREAKPOINT_EE);')
vm='pcsx2/VMManager.cpp'
replace(vm,'#include "VMManager.h"', '#include "MCPHooks.h"\n#include "VMManager.h"')
# Instrument all state publications in the pinned VMManager, including startup
# and failed initialization, which bypass SetState.
vm_file = root/vm
vm_source = vm_file.read_text()
if vm_source.count('s_state.store(') != 8:
    sys.exit('Unexpected VM state publications')
vm_file.write_text(vm_source.replace('s_state.store(', 'PublishMCPState('))
declaration = 'static std::atomic<VMState> s_state{VMState::Shutdown};'
replace(vm, declaration, declaration + """
static void PublishMCPState(VMState state, std::memory_order order)
{
    s_state.store(state, order);
    ++MCPHooks::epoch;
}
""")
for sig in ['void VMManager::Shutdown(bool save_resume_state)','void VMManager::Reset()','bool VMManager::DoLoadState(const char* filename, Error* error)','void VMManager::Internal::ELFLoadingOnCPUThread(std::string elf_path)']:
    replace(vm,sig+'\n{',sig+'\n{\n\tif (MCPHooks::invalidate) MCPHooks::invalidate();')
with (root/'pcsx2-qt/CMakeLists.txt').open('a') as f:
    f.write('''
find_package(Qt6 REQUIRED COMPONENTS Network)
target_sources(pcsx2-qt PRIVATE MCP/pinned/Server.cpp)
target_include_directories(pcsx2-qt PRIVATE "${CMAKE_SOURCE_DIR}/pcsx2/DebugTools")
target_link_libraries(pcsx2-qt PRIVATE Qt6::Network)
set_target_properties(pcsx2-qt PROPERTIES OUTPUT_NAME PCSX2-MCP-Experimental)
''')
p=root/'pcsx2/CMakeLists.txt'
p.write_text(p.read_text().replace('COMMAND xcrun metal','COMMAND xcrun --sdk macosx metal'))
p=root/'pcsx2/Resources/Info.plist.in'
p.write_text(p.read_text().replace('net.pcsx2.pcsx2','local.pcsx2.mcp.experimental').replace('<string>PCSX2</string>', '<string>PCSX2-MCP-Experimental</string>'))
