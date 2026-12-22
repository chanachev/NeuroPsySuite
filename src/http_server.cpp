// Copyright 2026 Alex CHANACHEV
#include "http_server.hpp"
#include "embedded_ui.hpp"
#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
using nps_sock_t = SOCKET;
using nps_socklen_t = int;
static constexpr nps_sock_t NPS_INVALID_SOCK = INVALID_SOCKET;
static inline void nps_close_sock(nps_sock_t s) { closesocket(s); }
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <signal.h>
using nps_sock_t = int;
using nps_socklen_t = socklen_t;
static constexpr nps_sock_t NPS_INVALID_SOCK = -1;
static inline void nps_close_sock(nps_sock_t s) { ::close(s); }
#endif
#include <sstream>
#include <iomanip>
#include <algorithm>
#include <cctype>

namespace nps {

static std::string url_decode(const std::string& s) {
    std::string out;
    out.reserve(s.size());
    for (size_t i = 0; i < s.size(); ++i) {
        if (s[i] == '%' && i + 2 < s.size()) {
            auto hex = [](char c) -> int {
                if (c >= '0' && c <= '9') return c - '0';
                if (c >= 'a' && c <= 'f') return c - 'a' + 10;
                if (c >= 'A' && c <= 'F') return c - 'A' + 10;
                return -1;
            };
            int h1 = hex(s[i + 1]), h2 = hex(s[i + 2]);
            if (h1 >= 0 && h2 >= 0) {
                out.push_back(static_cast<char>((h1 << 4) | h2));
                i += 2;
                continue;
            }
        } else if (s[i] == '+') {
            out.push_back(' ');
            continue;
        }
        out.push_back(s[i]);
    }
    return out;
}

static std::map<std::string, std::string> parse_query(const std::string& q) {
    std::map<std::string, std::string> m;
    size_t pos = 0;
    while (pos < q.size()) {
        size_t amp = q.find('&', pos);
        if (amp == std::string::npos) amp = q.size();
        std::string pair = q.substr(pos, amp - pos);
        size_t eq = pair.find('=');
        if (eq != std::string::npos) {
            m[url_decode(pair.substr(0, eq))] = url_decode(pair.substr(eq + 1));
        }
        pos = amp + 1;
    }
    return m;
}

static std::string html_escape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 16);
    for (char c : s) {
        switch (c) {
            case '&': out += "&amp;"; break;
            case '<': out += "&lt;"; break;
            case '>': out += "&gt;"; break;
            case '\"': out += "&quot;"; break;
            default: out.push_back(c); break;
        }
    }
    return out;
}

HttpServer::HttpServer(NormativeDB& db, PatientStore& store, LocalAgent& agent, const std::string& norms_override_path)
    : db_(db), store_(store), agent_(agent), norms_override_path_(norms_override_path) {}

HttpServer::~HttpServer() {
    stop();
}

int HttpServer::start(int requested_port) {
#ifdef _WIN32
    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return 0;
#else
    signal(SIGPIPE, SIG_IGN);
#endif

    nps_sock_t s = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == NPS_INVALID_SOCK) return 0;

    int opt = 1;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&opt), sizeof(opt));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK); // Strictly 127.0.0.1
    addr.sin_port = htons(static_cast<uint16_t>(requested_port));

    if (::bind(s, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0) {
        nps_close_sock(s);
        return 0;
    }
    if (::listen(s, 32) != 0) {
        nps_close_sock(s);
        return 0;
    }

    nps_socklen_t len = sizeof(addr);
    if (::getsockname(s, reinterpret_cast<sockaddr*>(&addr), &len) != 0) {
        nps_close_sock(s);
        return 0;
    }
    bound_port_ = ntohs(addr.sin_port);
    listen_sock_ = static_cast<uintptr_t>(s);
    running_.store(true);
    accept_thread_ = std::thread(&HttpServer::accept_loop, this);
    return bound_port_;
}

void HttpServer::stop() {
    if (!running_.exchange(false)) return;
    nps_sock_t s = static_cast<nps_sock_t>(listen_sock_);
    if (s != NPS_INVALID_SOCK) {
#ifndef _WIN32
        ::shutdown(s, SHUT_RDWR);
#endif
        nps_close_sock(s);
        listen_sock_ = static_cast<uintptr_t>(NPS_INVALID_SOCK);
    }
    if (accept_thread_.joinable()) accept_thread_.join();
#ifdef _WIN32
    WSACleanup();
#endif
}

void HttpServer::accept_loop() {
    while (running_.load()) {
        nps_sock_t ls = static_cast<nps_sock_t>(listen_sock_);
        if (ls == NPS_INVALID_SOCK) break;
        sockaddr_in cli{};
        nps_socklen_t clilen = sizeof(cli);
        nps_sock_t cs = ::accept(ls, reinterpret_cast<sockaddr*>(&cli), &clilen);
        if (cs == NPS_INVALID_SOCK) {
            if (!running_.load()) break;
            continue;
        }
        std::thread(&HttpServer::handle_client, this, static_cast<uintptr_t>(cs)).detach();
    }
}

static bool send_all(nps_sock_t s, const std::string& data) {
    size_t sent = 0;
    while (sent < data.size()) {
        auto n = ::send(s, data.data() + sent, static_cast<int>(std::min<size_t>(65536, data.size() - sent)), 0);
        if (n <= 0) return false;
        sent += static_cast<size_t>(n);
    }
    return true;
}

void HttpServer::handle_client(uintptr_t client_sock) {
    nps_sock_t s = static_cast<nps_sock_t>(client_sock);
#ifdef _WIN32
    DWORD timeout_ms = 8000;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&timeout_ms), sizeof(timeout_ms));
#else
    struct timeval tv{};
    tv.tv_sec = 8;
    tv.tv_usec = 0;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
#endif

    std::string req;
    req.reserve(4096);
    char buf[4096];
    size_t header_end = std::string::npos;
    size_t content_length = 0;

    while (true) {
        auto n = ::recv(s, buf, sizeof(buf), 0);
        if (n <= 0) break;
        req.append(buf, static_cast<size_t>(n));
        if (header_end == std::string::npos) {
            header_end = req.find("\r\n\r\n");
            if (header_end != std::string::npos) {
                std::string hdrs = req.substr(0, header_end);
                std::string low = hdrs;
                for (char& c : low) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
                size_t clp = low.find("content-length:");
                if (clp != std::string::npos) {
                    size_t eol = low.find("\r\n", clp);
                    std::string val = low.substr(clp + 15, eol == std::string::npos ? std::string::npos : eol - (clp + 15));
                    try { content_length = static_cast<size_t>(std::stoul(val)); } catch (...) { content_length = 0; }
                }
            }
        }
        if (header_end != std::string::npos && req.size() >= header_end + 4 + content_length) break;
        if (req.size() > 4 * 1024 * 1024) break; // 4 MB safety cap
    }

    if (header_end == std::string::npos) {
        nps_close_sock(s);
        return;
    }

    size_t line_end = req.find("\r\n");
    std::string req_line = req.substr(0, line_end);
    std::istringstream iss(req_line);
    std::string method, target;
    iss >> method >> target;
    std::string body = req.substr(header_end + 4, content_length);

    std::string content_type = "application/json; charset=utf-8";
    std::string extra_headers;
    int status_code = 200;
    std::string payload = route_request(method, target, body, content_type, extra_headers, status_code);

    const char* reason = (status_code == 200) ? "OK" : (status_code == 404 ? "Not Found" : "Bad Request");
    std::ostringstream resp;
    resp << "HTTP/1.1 " << status_code << " " << reason << "\r\n"
         << "Content-Type: " << content_type << "\r\n"
         << "Content-Length: " << payload.size() << "\r\n"
         << "Cache-Control: no-store\r\n"
         << "Connection: close\r\n"
         << extra_headers
         << "\r\n";

    std::string head = resp.str();
    send_all(s, head);
    send_all(s, payload);
    nps_close_sock(s);
}

static LocalLlmConfig parse_llm_cfg(const Json* lj) {
    LocalLlmConfig cfg;
    if (!lj || lj->type != Json::Object) return cfg;
    cfg.enabled = lj->boolean("enabled", false);
    cfg.port = lj->integer("port", 11434);
    cfg.model = lj->str("model", "llama3.1");
    cfg.mode = lj->str("mode", "ollama");
    return cfg;
}

std::string HttpServer::route_request(const std::string& method, const std::string& target,
                                      const std::string& body, std::string& content_type,
                                      std::string& extra_headers, int& status_code) {
    std::string path = target;
    std::string qs;
    size_t qpos = target.find('?');
    if (qpos != std::string::npos) {
        path = target.substr(0, qpos);
        qs = target.substr(qpos + 1);
    }
    auto query = parse_query(qs);

    // Embedded static frontend files
    if (method == "GET" && (path == "/" || path == "/index.html")) {
        content_type = "text/html; charset=utf-8";
        return std::string(EMBEDDED_INDEX_HTML);
    }
    if (method == "GET" && path == "/styles.css") {
        content_type = "text/css; charset=utf-8";
        return std::string(EMBEDDED_STYLES_CSS);
    }
    if (method == "GET" && path == "/app.js") {
        content_type = "application/javascript; charset=utf-8";
        return std::string(EMBEDDED_APP_JS);
    }
    if (method == "GET" && path == "/tests_part1.js") {
        content_type = "application/javascript; charset=utf-8";
        return std::string(EMBEDDED_TESTS_PART1_JS);
    }
    if (method == "GET" && path == "/tests_part2.js") {
        content_type = "application/javascript; charset=utf-8";
        return std::string(EMBEDDED_TESTS_PART2_JS);
    }

    // Health check
    if (method == "GET" && path == "/api/health") {
        Json j = Json::object();
        j["status"] = "ok";
        j["app"] = "NeuroPsySuite";
        j["version"] = "1.0.0";
        j["metrics_count"] = static_cast<int>(db_.specs().size());
        return j.dump();
    }

    // Patients CRUD
    if (method == "GET" && path == "/api/patients") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        Json arr = Json::array();
        for (const auto& p : store_.patients()) arr.push_back(p.to_json());
        return arr.dump();
    }
    if (method == "POST" && path == "/api/patients") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        Json j = Json::parse(body);
        auto& p = store_.create_patient(j.str("name", "Nouveau Patient"), j.integer("age", 35),
                                        j.str("sex", "F"), j.integer("nsc", 2),
                                        j.str("handedness", "Droitier"), j.str("referral_reason", ""));
        return p.to_json().dump();
    }
    if (method == "POST" && path == "/api/patients/update") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        Json j = Json::parse(body);
        std::string id = j.str("id");
        bool ok = store_.update_patient(id, j.str("name"), j.integer("age", 35), j.str("sex", "F"),
                                        j.integer("nsc", 2), j.str("handedness", "Droitier"), j.str("referral_reason", ""));
        Json r = Json::object();
        r["ok"] = ok;
        r["id"] = id;
        return r.dump();
    }
    if (method == "POST" && path == "/api/patients/delete") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        Json j = Json::parse(body);
        bool ok = store_.delete_patient(j.str("id"));
        Json r = Json::object();
        r["ok"] = ok;
        return r.dump();
    }

    // Score & record a neuropsychological test
    if (method == "POST" && path == "/api/score") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        Json j = Json::parse(body);
        std::map<std::string, double> raw;
        if (const Json* rm = j.get("raw_metrics"); rm && rm->type == Json::Object) {
            for (const auto& kv : rm->oval) {
                raw[kv.first] = kv.second.type == Json::Number ? kv.second.nval : 0.0;
            }
        }
        TestRecord tr = store_.record_test(j.str("patient_id"), j.str("test_id"), j.str("test_name"), raw, j.str("qualitative_note"));
        return tr.to_json().dump();
    }

    // Normative database exploration & calibration
    if (method == "GET" && path == "/api/norms") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        int age = query.count("age") ? std::atoi(query["age"].c_str()) : 35;
        int nsc = query.count("nsc") ? std::atoi(query["nsc"].c_str()) : 2;
        return db_.export_catalog_json(age, nsc).dump();
    }
    if (method == "GET" && path == "/api/norms/csv") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        int age = query.count("age") ? std::atoi(query["age"].c_str()) : 35;
        int nsc = query.count("nsc") ? std::atoi(query["nsc"].c_str()) : 2;
        content_type = "text/csv; charset=utf-8";
        extra_headers = "Content-Disposition: attachment; filename=\"NeuroPsySuite_Normes.csv\"\r\n";
        return db_.export_csv(age, nsc);
    }
    if (method == "POST" && path == "/api/norms/override") {
        std::lock_guard<std::mutex> lk(data_mtx_);
        Json j = Json::parse(body);
        std::string mid = j.str("metric_id");
        int b = j.integer("bracket", 3);
        int nsc = j.integer("nsc", 2);
        bool ok = true;
        if (j.boolean("reset", false)) {
            db_.clear_override(mid, b, nsc);
        } else {
            ok = db_.set_override(mid, b, nsc, j.num("mean", 0.0), j.num("sd", 1.0));
        }
        db_.save_overrides(norms_override_path_);
        // Re-score all patients with updated norms
        for (const auto& p : store_.patients()) {
            if (auto* mut = store_.find(p.id)) store_.rescore_patient(*mut);
        }
        store_.save();
        Json r = Json::object();
        r["ok"] = ok;
        return r.dump();
    }

    // Local Neuropsychological Interpretation Agent
    if (method == "POST" && path == "/api/agent/detect-llm") {
        Json j = Json::parse(body);
        return agent_.detect_local_llm(parse_llm_cfg(&j)).dump();
    }
    if (method == "POST" && path == "/api/agent/report") {
        PatientProfile copy;
        LocalLlmConfig llm;
        {
            std::lock_guard<std::mutex> lk(data_mtx_);
            Json j = Json::parse(body);
            llm = parse_llm_cfg(j.get("llm"));
            const PatientProfile* p = store_.find(j.str("patient_id"));
            if (!p) {
                status_code = 404;
                return "{\"error\":\"Patient introuvable\"}";
            }
            copy = *p;
        }
        return agent_.generate_report(copy, llm).dump();
    }
    if (method == "POST" && path == "/api/agent/chat") {
        PatientProfile copy;
        std::string question;
        LocalLlmConfig llm;
        {
            std::lock_guard<std::mutex> lk(data_mtx_);
            Json j = Json::parse(body);
            question = j.str("question");
            llm = parse_llm_cfg(j.get("llm"));
            const PatientProfile* p = store_.find(j.str("patient_id"));
            if (!p) {
                status_code = 404;
                return "{\"error\":\"Patient introuvable\"}";
            }
            copy = *p;
        }
        return agent_.answer_question(copy, question, llm).dump();
    }

    // Printable HTML Clinical Report Export
    if (method == "GET" && path == "/api/export/html") {
        PatientProfile copy;
        {
            std::lock_guard<std::mutex> lk(data_mtx_);
            const PatientProfile* p = store_.find(query["patient_id"]);
            if (!p && !store_.patients().empty()) p = &store_.patients().front();
            if (!p) {
                status_code = 404;
                return "Patient introuvable";
            }
            copy = *p;
        }
        content_type = "text/html; charset=utf-8";
        return build_printable_html(copy);
    }

    status_code = 404;
    return "{\"error\":\"Route introuvable\"}";
}

std::string HttpServer::build_printable_html(const PatientProfile& p) {
    Json rep = agent_.generate_report(p, LocalLlmConfig{});
    std::ostringstream h;
    h << "<!DOCTYPE html><html lang='fr'><head><meta charset='UTF-8'>"
      << "<title>Compte-Rendu Neuropsychologique — " << html_escape(p.name) << "</title>"
      << "<style>"
      << "body{font-family:'Segoe UI',sans-serif;max-width:920px;margin:24px auto;color:#0f172a;line-height:1.5;padding:0 20px}"
      << "h1{color:#0f766e;margin-bottom:4px}h2{color:#1e293b;border-bottom:2px solid #e2e8f0;padding-bottom:4px;margin-top:22px}"
      << ".meta{background:#f8fafc;border:1px solid #cbd5e1;padding:12px 16px;border-radius:8px;margin:12px 0}"
      << "table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:10px}"
      << "th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}"
      << ".alert{background:#fee2e2;color:#991b1b;padding:2px 6px;border-radius:4px;font-weight:700}"
      << ".warn{background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:4px;font-weight:700}"
      << ".ok{background:#dcfce7;color:#166534;padding:2px 6px;border-radius:4px;font-weight:700}"
      << ".noprint{margin-bottom:16px}@media print{.noprint{display:none}}"
      << "</style></head><body>"
      << "<div class='noprint'><button onclick='window.print()' style='padding:8px 16px;background:#0f766e;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700'>Imprimer / Enregistrer en PDF</button></div>"
      << "<h1>Compte-Rendu de Bilan Neuropsychologique</h1>"
      << "<div style='color:#64748b;font-size:12.5px'>Généré localement par NeuroPsySuite C++20 — Copyright 2026 Alex CHANACHEV</div>"
      << "<div class='meta'><b>Patient :</b> " << html_escape(p.name)
      << " &nbsp;|&nbsp; <b>Âge :</b> " << p.age << " ans (" << NormativeDB::bracket_label(NormativeDB::age_to_bracket_index(p.age)) << ")"
      << " &nbsp;|&nbsp; <b>Sexe :</b> " << html_escape(p.sex)
      << " &nbsp;|&nbsp; <b>NSC :</b> " << p.nsc
      << " &nbsp;|&nbsp; <b>Latéralité :</b> " << html_escape(p.handedness) << "<br>"
      << "<b>Motif :</b> " << html_escape(p.referral_reason) << "</div>"
      << "<h2>1. Synthèse de l'Agent Clinique Local</h2>"
      << "<p>" << html_escape(rep.str("executive_summary")) << "</p>"
      << "<p><b>Validité de la performance :</b> " << html_escape(rep.str("validity_text")) << "</p>";

    if (const Json* pats = rep.get("clinical_patterns"); pats && pats->type == Json::Array && !pats->aval.empty()) {
        h << "<h2>2. Analyse Sémiologique & Dissociations</h2><ul>";
        for (const auto& it : pats->aval) {
            h << "<li><b>" << html_escape(it.str("title")) << " :</b> " << html_escape(it.str("detail")) << "</li>";
        }
        h << "</ul>";
    }

    h << "<h2>3. Tableau Normatif Détaillé (Percentiles & Scores Z)</h2>"
      << "<table><thead><tr><th>Épreuve</th><th>Métrique</th><th>Score Brut</th><th>Norme (M±ET)</th><th>Score Z</th><th>Percentile</th><th>Classification</th></tr></thead><tbody>";
    for (const auto& kv : p.tests) {
        for (const auto& m : kv.second.scored_metrics) {
            const char* cls = (m.severity == "impaired" || m.severity == "severe" || m.severity == "validity_alert") ? "alert"
                              : (m.severity == "borderline" ? "warn" : "ok");
            h << "<tr><td><b>" << html_escape(m.test_name) << "</b></td><td>" << html_escape(m.label) << "</td>"
              << "<td>" << std::fixed << std::setprecision(1) << m.raw_value << " " << html_escape(m.unit) << "</td>"
              << "<td>" << m.norm_mean << " ± " << m.norm_sd << "</td>"
              << "<td>" << std::setprecision(2) << m.z_score << "</td>"
              << "<td><b>P" << std::setprecision(1) << m.percentile << "</b></td>"
              << "<td><span class='" << cls << "'>" << html_escape(m.classification) << "</span></td></tr>";
        }
    }
    h << "</tbody></table>";

    if (const Json* recs = rep.get("recommendations"); recs && recs->type == Json::Array && !recs->aval.empty()) {
        h << "<h2>4. Recommandations Cliniques</h2><ul>";
        for (const auto& r : recs->aval) h << "<li>" << html_escape(r.sval) << "</li>";
        h << "</ul>";
    }

    h << "<p style='margin-top:26px;font-size:11.5px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:10px'>"
      << "Avertissement : Document généré localement à l'aide de normes statistiques de référence. L'interprétation diagnostique définitive relève exclusivement d'un neuropsychologue clinicien qualifié.<br><strong>Copyright 2026 Alex CHANACHEV</strong>"
      << "</p></body></html>";
    return h.str();
}

} // namespace nps
