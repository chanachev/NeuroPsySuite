// Copyright 2026 Alex CHANACHEV
#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#else
#include <cstdlib>
#include <cstring>
#include <csignal>
#endif

#include <string>
#include <vector>
#include <filesystem>
#include <thread>
#include <chrono>
#include <cstdio>

#include "normative_db.hpp"
#include "patient_store.hpp"
#include "local_agent.hpp"
#include "http_server.hpp"

namespace fs = std::filesystem;

#ifdef _WIN32

static std::string wide_to_utf8(const std::wstring& w) {
    if (w.empty()) return "";
    int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), static_cast<int>(w.size()), &s[0], n, nullptr, nullptr);
    return s;
}

static fs::path resolve_data_dir() {
    wchar_t exePath[MAX_PATH] = {0};
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    fs::path localDir = fs::path(exePath).parent_path() / L"neuropsy_data";
    std::error_code ec;
    fs::create_directories(localDir, ec);
    if (!ec) {
        fs::path probe = localDir / L".write_test";
        FILE* f = _wfopen(probe.c_str(), L"wb");
        if (f) {
            fclose(f);
            fs::remove(probe, ec);
            return localDir;
        }
    }
    wchar_t appData[MAX_PATH] = {0};
    if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, appData))) {
        fs::path fb = fs::path(appData) / L"NeuroPsySuite";
        fs::create_directories(fb, ec);
        return fb;
    }
    return fs::temp_directory_path() / L"NeuroPsySuite";
}

static std::wstring find_edge_exe() {
    const wchar_t* candidates[] = {
        L"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        L"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
    };
    for (const wchar_t* c : candidates) {
        if (GetFileAttributesW(c) != INVALID_FILE_ATTRIBUTES) return c;
    }
    return L"";
}

static int parse_headless_port() {
    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    int port = -1;
    if (argv) {
        for (int i = 1; i + 1 < argc; ++i) {
            if (std::wstring(argv[i]) == L"--headless-port") {
                port = _wtoi(argv[i + 1]);
            }
        }
        LocalFree(argv);
    }
    return port;
}

int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

    fs::path dataDir = resolve_data_dir();
    std::string patientsFile = wide_to_utf8((dataDir / L"patients.json").wstring());
    std::string normsFile = wide_to_utf8((dataDir / L"custom_norms.json").wstring());

    nps::NormativeDB db;
    db.load_overrides(normsFile);

    nps::PatientStore store(db, patientsFile);
    store.load();

    nps::LocalAgent agent;
    nps::HttpServer server(db, store, agent, normsFile);

    int headlessPort = parse_headless_port();
    int boundPort = server.start(headlessPort > 0 ? headlessPort : 0);
    if (boundPort <= 0) {
        MessageBoxW(nullptr,
                    L"Impossible de démarrer le moteur local NeuroPsySuite sur 127.0.0.1.",
                    L"NeuroPsySuite — Erreur", MB_OK | MB_ICONERROR);
        return 1;
    }

    if (headlessPort >= 0) {
        while (server.running()) {
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
        }
        return 0;
    }

    std::wstring url = L"http://127.0.0.1:" + std::to_wstring(boundPort) + L"/";
    std::wstring edge = find_edge_exe();

    if (!edge.empty()) {
        fs::path profileDir = dataDir / L"win11_app_profile";
        std::error_code ec;
        fs::create_directories(profileDir, ec);

        std::wstring cmd = L"\"" + edge + L"\" --app=" + url +
                           L" --user-data-dir=\"" + profileDir.wstring() + L"\"" +
                           L" --window-size=1480,940 --no-first-run --no-default-browser-check" +
                           L" --disable-features=msEdgeSidebarV2";

        STARTUPINFOW si{};
        si.cb = sizeof(si);
        PROCESS_INFORMATION pi{};
        std::vector<wchar_t> cmdBuf(cmd.begin(), cmd.end());
        cmdBuf.push_back(L'\0');

        if (CreateProcessW(edge.c_str(), cmdBuf.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) {
            WaitForSingleObject(pi.hProcess, INFINITE);
            CloseHandle(pi.hProcess);
            CloseHandle(pi.hThread);
            server.stop();
            return 0;
        }
    }

    ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    std::wstring msg = L"NeuroPsySuite est actif en local à l'adresse :\n" + url +
                       L"\n\nCliquez sur OK pour fermer le moteur local NeuroPsySuite lorsque vous avez terminé votre bilan.\n\nCopyright 2026 Alex CHANACHEV";
    MessageBoxW(nullptr, msg.c_str(), L"NeuroPsySuite — Moteur Local Actif", MB_OK | MB_ICONINFORMATION);
    server.stop();
    return 0;
}

#else // macOS / POSIX

#ifdef __APPLE__
namespace nps {
int run_macos_window(const std::string& url);
}
#endif

static volatile std::sig_atomic_t g_stop_signal = 0;
static void handle_stop_signal(int) { g_stop_signal = 1; }

static fs::path resolve_data_dir_posix() {
    const char* home = std::getenv("HOME");
    std::error_code ec;
    if (home && home[0] != '\0') {
#ifdef __APPLE__
        fs::path dir = fs::path(home) / "Library" / "Application Support" / "NeuroPsySuite";
#else
        fs::path dir = fs::path(home) / ".local" / "share" / "NeuroPsySuite";
#endif
        fs::create_directories(dir, ec);
        if (!ec) return dir;
    }
    fs::path fb = fs::temp_directory_path() / "NeuroPsySuite";
    fs::create_directories(fb, ec);
    return fb;
}

int main(int argc, char** argv) {
    std::signal(SIGINT, handle_stop_signal);
    std::signal(SIGTERM, handle_stop_signal);

    int headlessPort = -1;
    for (int i = 1; i + 1 < argc; ++i) {
        if (std::strcmp(argv[i], "--headless-port") == 0) {
            headlessPort = std::atoi(argv[i + 1]);
        }
    }

    fs::path dataDir = resolve_data_dir_posix();
    std::string patientsFile = (dataDir / "patients.json").string();
    std::string normsFile = (dataDir / "custom_norms.json").string();

    nps::NormativeDB db;
    db.load_overrides(normsFile);

    nps::PatientStore store(db, patientsFile);
    store.load();

    nps::LocalAgent agent;
    nps::HttpServer server(db, store, agent, normsFile);

    int boundPort = server.start(headlessPort > 0 ? headlessPort : 0);
    if (boundPort <= 0) {
        std::fprintf(stderr, "NeuroPsySuite: impossible de démarrer le serveur local sur 127.0.0.1.\n");
        return 1;
    }

    if (headlessPort >= 0) {
        while (server.running() && !g_stop_signal) {
            std::this_thread::sleep_for(std::chrono::milliseconds(150));
        }
        server.stop();
        return 0;
    }

    std::string url = "http://127.0.0.1:" + std::to_string(boundPort) + "/";
#ifdef __APPLE__
    int rc = nps::run_macos_window(url);
    server.stop();
    return rc;
#else
    std::fprintf(stdout, "NeuroPsySuite actif sur %s (Ctrl+C pour quitter)\n", url.c_str());
    while (server.running() && !g_stop_signal) {
        std::this_thread::sleep_for(std::chrono::milliseconds(200));
    }
    server.stop();
    return 0;
#endif
}

#endif
