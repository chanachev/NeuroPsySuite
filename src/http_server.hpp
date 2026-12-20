// Copyright 2026 Alex CHANACHEV
#pragma once
#include <string>
#include <atomic>
#include <thread>
#include <mutex>
#include "normative_db.hpp"
#include "patient_store.hpp"
#include "local_agent.hpp"

namespace nps {

class HttpServer {
public:
    HttpServer(NormativeDB& db, PatientStore& store, LocalAgent& agent, const std::string& norms_override_path);
    ~HttpServer();

    // Starts on 127.0.0.1:requested_port (0 = ephemeral free port). Returns bound port or 0 on error.
    int start(int requested_port = 0);
    void stop();
    int port() const { return bound_port_; }
    bool running() const { return running_.load(); }

private:
    NormativeDB& db_;
    PatientStore& store_;
    LocalAgent& agent_;
    std::string norms_override_path_;

    std::atomic<bool> running_{false};
    int bound_port_ = 0;
    uintptr_t listen_sock_ = ~static_cast<uintptr_t>(0);
    std::thread accept_thread_;
    std::mutex data_mtx_;

    void accept_loop();
    void handle_client(uintptr_t client_sock);
    std::string route_request(const std::string& method, const std::string& target,
                              const std::string& body, std::string& content_type,
                              std::string& extra_headers, int& status_code);
    std::string build_printable_html(const PatientProfile& p);
};

} // namespace nps
