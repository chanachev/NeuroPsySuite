// Copyright 2026 Alex CHANACHEV
#include "local_agent.hpp"
#ifdef _WIN32
#include <windows.h>
#include <winhttp.h>
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#endif
#include <sstream>
#include <iomanip>
#include <algorithm>
#include <cmath>
#include <cctype>

namespace nps {

static std::string to_lower_ascii(const std::string& s) {
    std::string out = s;
    for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return out;
}

static std::string fmt1(double v) {
    std::ostringstream oss;
    oss << std::fixed << std::setprecision(1) << v;
    return oss.str();
}

static std::string fmt2(double v) {
    std::ostringstream oss;
    oss << std::fixed << std::setprecision(2) << v;
    return oss.str();
}

struct DomainSummary {
    std::string domain;
    double mean_z = 0.0;
    double mean_pct = 50.0;
    int count = 0;
    int impaired = 0;
    int borderline = 0;
    std::string worst_label;
    double worst_z = 99.0;
    double worst_pct = 99.9;
    std::string status;
    std::vector<const ScoredMetric*> metrics;
};

static std::map<std::string, const ScoredMetric*> collect_metric_map(const PatientProfile& p) {
    std::map<std::string, const ScoredMetric*> m;
    for (const auto& kv : p.tests) {
        for (const auto& sm : kv.second.scored_metrics) {
            m[sm.metric_id] = &sm;
        }
    }
    return m;
}

static std::vector<DomainSummary> summarize_domains(const PatientProfile& p) {
    static const std::vector<std::string> order = {
        "Validité de Performance",
        "Efficience Intellectuelle",
        "Attention & Vitesse",
        "Fonctions Exécutives",
        "Mémoire de Travail",
        "Mémoire Épisodique",
        "Visuo-Spatial & Praxies",
        "Langage",
        "Cognition Sociale"
    };

    std::map<std::string, DomainSummary> dmap;
    for (const auto& kv : p.tests) {
        for (const auto& sm : kv.second.scored_metrics) {
            auto& ds = dmap[sm.domain];
            ds.domain = sm.domain;
            ds.metrics.push_back(&sm);
            ds.mean_z += sm.z_score;
            ds.mean_pct += sm.percentile;
            ds.count++;
            if (sm.severity == "impaired" || sm.severity == "severe" || sm.severity == "validity_alert") ds.impaired++;
            else if (sm.severity == "borderline") ds.borderline++;
            if (sm.z_score < ds.worst_z) {
                ds.worst_z = sm.z_score;
                ds.worst_pct = sm.percentile;
                ds.worst_label = sm.label;
            }
        }
    }

    std::vector<DomainSummary> result;
    for (const auto& dname : order) {
        auto it = dmap.find(dname);
        if (it == dmap.end() || it->second.count == 0) continue;
        DomainSummary ds = it->second;
        ds.mean_z /= ds.count;
        ds.mean_pct = NormativeDB::z_to_percentile(ds.mean_z);
        if (ds.domain == "Validité de Performance") {
            ds.status = ds.impaired > 0 ? "Alerte de validité" : "Validité préservée";
        } else if (ds.impaired >= 2 || ds.mean_z < -1.65) {
            ds.status = "Déficitaire";
        } else if (ds.impaired == 1 || ds.borderline >= 2 || ds.mean_z < -1.0) {
            ds.status = "Fragilité / Zone limite";
        } else if (ds.mean_z >= 0.8) {
            ds.status = "Point fort / Supérieur";
        } else {
            ds.status = "Dans la norme";
        }
        result.push_back(ds);
    }
    return result;
}

#ifdef _WIN32
static std::wstring ascii_to_wide(const std::string& s) {
    return std::wstring(s.begin(), s.end());
}

static std::string local_http_request(int port, const std::string& method,
                                      const std::string& path, const std::string& body,
                                      std::string& err_out) {
    HINTERNET hSession = WinHttpOpen(L"NeuroPsySuite-LocalAgent/1.0",
                                     WINHTTP_ACCESS_TYPE_NO_PROXY,
                                     WINHTTP_NO_PROXY_NAME,
                                     WINHTTP_NO_PROXY_BYPASS, 0);
    if (!hSession) { err_out = "Impossible d'initialiser WinHTTP."; return ""; }
    WinHttpSetTimeouts(hSession, 2000, 3000, 15000, 45000);

    HINTERNET hConnect = WinHttpConnect(hSession, L"127.0.0.1", static_cast<INTERNET_PORT>(port), 0);
    if (!hConnect) {
        WinHttpCloseHandle(hSession);
        err_out = "Serveur LLM local injoignable sur localhost.";
        return "";
    }

    std::wstring wmethod = ascii_to_wide(method);
    std::wstring wpath = ascii_to_wide(path);
    HINTERNET hRequest = WinHttpOpenRequest(hConnect, wmethod.c_str(), wpath.c_str(),
                                            nullptr, WINHTTP_NO_REFERER,
                                            WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
    if (!hRequest) {
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        err_out = "Échec d'ouverture de la requête locale.";
        return "";
    }

    const wchar_t* headers = L"Content-Type: application/json\r\n";
    BOOL sent = WinHttpSendRequest(hRequest,
                                   body.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : headers,
                                   body.empty() ? 0 : static_cast<DWORD>(-1L),
                                   body.empty() ? WINHTTP_NO_REQUEST_DATA : const_cast<char*>(body.data()),
                                   static_cast<DWORD>(body.size()),
                                   static_cast<DWORD>(body.size()), 0);
    if (!sent || !WinHttpReceiveResponse(hRequest, nullptr)) {
        WinHttpCloseHandle(hRequest);
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        err_out = "Aucune réponse du serveur LLM local (vérifiez qu'Ollama ou llama-server est lancé).";
        return "";
    }

    std::string response;
    DWORD avail = 0;
    do {
        avail = 0;
        if (!WinHttpQueryDataAvailable(hRequest, &avail) || avail == 0) break;
        std::string chunk(avail, '\0');
        DWORD read = 0;
        if (WinHttpReadData(hRequest, &chunk[0], avail, &read) && read > 0) {
            response.append(chunk.data(), read);
        }
    } while (avail > 0);

    WinHttpCloseHandle(hRequest);
    WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);
    return response;
}
#else
static std::string decode_chunked(const std::string& raw) {
    std::string out;
    size_t pos = 0;
    while (pos < raw.size()) {
        size_t eol = raw.find("\r\n", pos);
        if (eol == std::string::npos) break;
        size_t len = 0;
        try { len = std::stoul(raw.substr(pos, eol - pos), nullptr, 16); } catch (...) { break; }
        pos = eol + 2;
        if (len == 0) break;
        if (pos + len > raw.size()) { out.append(raw.substr(pos)); break; }
        out.append(raw, pos, len);
        pos += len + 2;
    }
    return out;
}

static std::string local_http_request(int port, const std::string& method,
                                      const std::string& path, const std::string& body,
                                      std::string& err_out) {
    int fd = ::socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) { err_out = "Impossible d'ouvrir une socket locale."; return ""; }

    struct timeval tv{};
    tv.tv_sec = 45;
    tv.tv_usec = 0;
    ::setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    tv.tv_sec = 5;
    ::setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(static_cast<uint16_t>(port));
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

    if (::connect(fd, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0) {
        ::close(fd);
        err_out = "Aucune réponse du serveur LLM local (vérifiez qu'Ollama ou llama-server est lancé).";
        return "";
    }

    std::ostringstream req;
    req << method << " " << path << " HTTP/1.1\r\n"
        << "Host: 127.0.0.1:" << port << "\r\n"
        << "User-Agent: NeuroPsySuite-LocalAgent/1.0\r\n"
        << "Connection: close\r\n";
    if (!body.empty()) {
        req << "Content-Type: application/json\r\n"
            << "Content-Length: " << body.size() << "\r\n";
    }
    req << "\r\n" << body;

    std::string raw_req = req.str();
    size_t sent = 0;
    while (sent < raw_req.size()) {
        ssize_t n = ::send(fd, raw_req.data() + sent, raw_req.size() - sent, 0);
        if (n <= 0) { ::close(fd); err_out = "Erreur d'envoi vers le serveur LLM local."; return ""; }
        sent += static_cast<size_t>(n);
    }

    std::string raw_resp;
    char buf[4096];
    while (true) {
        ssize_t n = ::recv(fd, buf, sizeof(buf), 0);
        if (n <= 0) break;
        raw_resp.append(buf, static_cast<size_t>(n));
    }
    ::close(fd);

    size_t hdr_end = raw_resp.find("\r\n\r\n");
    if (hdr_end == std::string::npos) {
        err_out = "Réponse HTTP locale invalide.";
        return "";
    }
    std::string hdrs = to_lower_ascii(raw_resp.substr(0, hdr_end));
    std::string payload = raw_resp.substr(hdr_end + 4);
    if (hdrs.find("transfer-encoding: chunked") != std::string::npos) {
        return decode_chunked(payload);
    }
    return payload;
}
#endif

Json LocalAgent::detect_local_llm(const LocalLlmConfig& cfg) const {
    Json res = Json::object();
    res["available"] = false;
    res["host"] = "127.0.0.1";
    res["port"] = cfg.port;
    res["models"] = Json::array();

    std::string err;
    std::string raw = local_http_request(cfg.port, "GET",
                                         cfg.mode == "openai_compat" ? "/v1/models" : "/api/tags",
                                         "", err);
    if (raw.empty()) {
        res["message"] = "Aucun serveur LLM local détecté sur 127.0.0.1:" + std::to_string(cfg.port) +
                         " — le moteur expert neuropsychologique C++ intégré fonctionne 100% hors-ligne.";
        return res;
    }

    Json parsed = Json::parse(raw);
    Json models = Json::array();
    if (const Json* ml = parsed.get("models"); ml && ml->type == Json::Array) {
        for (const auto& m : ml->aval) {
            std::string name = m.str("name");
            if (!name.empty()) models.push_back(name);
        }
    } else if (const Json* dl = parsed.get("data"); dl && dl->type == Json::Array) {
        for (const auto& m : dl->aval) {
            std::string id = m.str("id");
            if (!id.empty()) models.push_back(id);
        }
    }
    res["available"] = true;
    res["models"] = models;
    res["message"] = "Serveur LLM local connecté sur 127.0.0.1:" + std::to_string(cfg.port);
    return res;
}

std::string LocalAgent::call_local_llm(const std::string& prompt, const LocalLlmConfig& cfg, std::string& err_out) const {
    // Strictly enforce loopback only for privacy & local execution
    if (cfg.mode == "openai_compat") {
        Json req = Json::object();
        req["model"] = cfg.model;
        req["temperature"] = 0.25;
        Json msgs = Json::array();
        Json sys = Json::object();
        sys["role"] = "system";
        sys["content"] = "Tu es un neuropsychologue clinicien francophone expérimenté. Tu rédiges des synthèses rigoureuses, nuancées et bienveillantes à partir des scores normatifs fournis, sans jamais inventer de chiffre absent des données.";
        Json usr = Json::object();
        usr["role"] = "user";
        usr["content"] = prompt;
        msgs.push_back(sys);
        msgs.push_back(usr);
        req["messages"] = msgs;
        std::string raw = local_http_request(cfg.port, "POST", "/v1/chat/completions", req.dump(), err_out);
        if (raw.empty()) return "";
        Json j = Json::parse(raw);
        if (const Json* ch = j.get("choices"); ch && ch->type == Json::Array && !ch->aval.empty()) {
            if (const Json* msg = ch->aval[0].get("message")) return msg->str("content");
        }
        err_out = "Format de réponse LLM local inattendu.";
        return "";
    } else {
        Json req = Json::object();
        req["model"] = cfg.model;
        req["prompt"] = prompt;
        req["stream"] = false;
        std::string raw = local_http_request(cfg.port, "POST", "/api/generate", req.dump(), err_out);
        if (raw.empty()) return "";
        Json j = Json::parse(raw);
        std::string out = j.str("response");
        if (out.empty()) err_out = j.str("error", "Réponse vide du modèle Ollama local.");
        return out;
    }
}

std::string LocalAgent::build_structured_context(const PatientProfile& p) const {
    std::ostringstream oss;
    oss << "Patient: " << p.name << " | Âge: " << p.age << " ans | Sexe: " << p.sex
        << " | NSC: " << p.nsc << " | Latéralité: " << p.handedness << "\n";
    if (!p.referral_reason.empty()) oss << "Motif: " << p.referral_reason << "\n";
    oss << "Résultats normatifs:\n";
    for (const auto& kv : p.tests) {
        oss << "- " << kv.second.test_name << ": ";
        bool first = true;
        for (const auto& sm : kv.second.scored_metrics) {
            if (!first) oss << "; ";
            first = false;
            oss << sm.label << "=" << fmt1(sm.raw_value) << sm.unit
                << " (Z=" << fmt2(sm.z_score) << ", P" << fmt1(sm.percentile) << ", " << sm.classification << ")";
        }
        if (!kv.second.qualitative_note.empty()) oss << " [Note: " << kv.second.qualitative_note << "]";
        oss << "\n";
    }
    return oss.str();
}

Json LocalAgent::generate_report(const PatientProfile& patient, const LocalLlmConfig& llm_cfg) const {
    Json report = Json::object();
    report["engine"] = "Agent Neuropsychologique Local C++ (v1.0)";
    report["patient_id"] = patient.id;
    report["patient_name"] = patient.name;
    report["tests_completed"] = static_cast<int>(patient.tests.size());

    if (patient.tests.empty()) {
        report["validity_status"] = "Non évaluée";
        report["executive_summary"] = "Aucun test n'a encore été enregistré pour ce patient. Administrez au moins une épreuve dans le menu de gauche pour générer une analyse normative et sémiologique locale.";
        report["domains"] = Json::array();
        report["clinical_patterns"] = Json::array();
        report["strengths"] = Json::array();
        report["weaknesses"] = Json::array();
        report["recommendations"] = Json::array();
        report["narrative_markdown"] = "### En attente de données\nVeuillez administrer une ou plusieurs épreuves neuropsychologiques pour lancer l'interprétation locale.";
        return report;
    }

    auto mmap = collect_metric_map(patient);
    auto domains = summarize_domains(patient);

    // 1. Validity analysis (TOMM + embedded checks)
    bool validity_alert = false;
    bool validity_tested = false;
    std::string validity_text = "Aucun test spécifique de validité de la performance (TOMM) n'a encore été administré. Il est recommandé d'intégrer le TOMM pour sécuriser l'interprétation clinique.";

    auto find_m = [&](const std::string& id) -> const ScoredMetric* {
        auto it = mmap.find(id);
        return it == mmap.end() ? nullptr : it->second;
    };

    const ScoredMetric* tomm1 = find_m("tomm_t1");
    const ScoredMetric* tomm2 = find_m("tomm_t2");
    const ScoredMetric* tommr = find_m("tomm_retention");
    if (tomm1 || tomm2 || tommr) {
        validity_tested = true;
        if ((tomm2 && tomm2->raw_value < 45.0) || (tommr && tommr->raw_value < 45.0) || (tomm1 && tomm1->raw_value < 38.0)) {
            validity_alert = true;
            validity_text = "ALERTE DE VALIDITÉ (TOMM sous le seuil clinique de 45/50) : la validité de la performance apparaît fragilisée. Les scores abaissés aux autres épreuves cognitives doivent être interprétés avec une prudence extrême (recherche de fatigabilité sévère, facteurs psychogènes, incompréhension des consignes ou engagement sous-optimal).";
        } else {
            validity_text = "Validité de la performance pleinement confirmée au TOMM (scores au-dessus des seuils de validité ≥ 45/50), garantissant la fiabilité interprétative du profil cognitif recueilli.";
        }
    }

    // 2. Domain JSON + Strengths & Weaknesses
    Json dom_arr = Json::array();
    Json strengths = Json::array();
    Json weaknesses = Json::array();
    int total_impaired = 0;
    int total_borderline = 0;

    for (const auto& ds : domains) {
        Json dj = Json::object();
        dj["domain"] = ds.domain;
        dj["mean_z"] = std::round(ds.mean_z * 100.0) / 100.0;
        dj["mean_percentile"] = std::round(ds.mean_pct * 10.0) / 10.0;
        dj["count"] = ds.count;
        dj["impaired"] = ds.impaired;
        dj["borderline"] = ds.borderline;
        dj["status"] = ds.status;
        dj["worst_label"] = ds.worst_label;
        dj["worst_percentile"] = std::round(ds.worst_pct * 10.0) / 10.0;
        dom_arr.push_back(dj);

        if (ds.domain != "Validité de Performance") {
            total_impaired += ds.impaired;
            total_borderline += ds.borderline;
            if (ds.mean_z >= 0.45 && ds.impaired == 0) {
                strengths.push_back(ds.domain + " (moyenne P" + fmt1(ds.mean_pct) + ", Z=" + fmt2(ds.mean_z) + ")");
            }
            if (ds.impaired > 0 || ds.mean_z < -1.0) {
                weaknesses.push_back(ds.domain + " : " + ds.status + " — point le plus sensible : " + ds.worst_label + " (P" + fmt1(ds.worst_pct) + ", Z=" + fmt2(ds.worst_z) + ")");
            }
        }
    }

    // 3. Semiological & Dissociation Detectors
    Json patterns = Json::array();
    Json recs = Json::array();

    auto add_pattern = [&](const std::string& title, const std::string& level, const std::string& detail) {
        Json p = Json::object();
        p["title"] = title;
        p["level"] = level; // "alert", "warning", "info", "positive"
        p["detail"] = detail;
        patterns.push_back(p);
    };

    if (validity_alert) {
        add_pattern("Validité de performance compromise (TOMM)", "alert", validity_text);
        recs.push_back("Explorer en entretien clinique les facteurs ayant pu perturber l'engagement (anxiété de performance, douleur, troubles du sommeil, bénéfice secondaire ou incompréhension des consignes) avant toute conclusion diagnostique.");
    } else if (validity_tested) {
        add_pattern("Contrôle de validité satisfaisant (TOMM)", "positive", validity_text);
    }

    // Detector A: CVLT Hippocampal vs Subcortico-Frontal
    const ScoredMetric* cvlt_r15 = find_m("cvlt_r1_r5");
    const ScoredMetric* cvlt_rllt = find_m("cvlt_rllt");
    const ScoredMetric* cvlt_rilt = find_m("cvlt_rilt");
    const ScoredMetric* cvlt_recog = find_m("cvlt_recog_hits");
    const ScoredMetric* cvlt_intr = find_m("cvlt_intrusions");
    if (cvlt_rllt && cvlt_rilt) {
        double gain = cvlt_rilt->raw_value - cvlt_rllt->raw_value;
        if (cvlt_rllt->z_score <= -1.25 && (cvlt_rilt->z_score >= -0.8 || gain >= 3.0) && (!cvlt_recog || cvlt_recog->z_score >= -0.9)) {
            add_pattern("Dissociation mnésique de type sous-cortico-frontal (CVLT)", "warning",
                        "Le rappel libre différé est abaissé (" + fmt1(cvlt_rllt->raw_value) + "/16, P" + fmt1(cvlt_rllt->percentile) +
                        "), mais l'indiçage sémantique normalise nettement la performance (" + fmt1(cvlt_rilt->raw_value) + "/16, P" + fmt1(cvlt_rilt->percentile) +
                        (cvlt_recog ? ", reconnaissance " + fmt1(cvlt_recog->raw_value) + "/16" : "") +
                        "). Ce profil signe une préservation du stockage hippocampique avec fragilité des stratégies exécutives de récupération.");
            recs.push_back("Privilégier des stratégies externes de récupération en mémoire (indices catégoriels, agenda structuré, encodage organisé) plutôt qu'une répétition mécanique.");
        } else if (cvlt_rllt->z_score <= -1.5 && cvlt_rilt->z_score <= -1.35) {
            std::string intr_txt = (cvlt_intr && cvlt_intr->z_score <= -1.2) ? " associé à une élévation des intrusions" : "";
            add_pattern("Profil amnésique de type hippocampique (CVLT)", "alert",
                        "Altération conjointe du rappel libre différé (P" + fmt1(cvlt_rllt->percentile) + ") et du rappel indicé (P" + fmt1(cvlt_rilt->percentile) + ")" + intr_txt +
                        ", peu sensible à l'indiçage sémantique. Ce pattern évoque une fragilité de la consolidation / stockage mnésique épisodique.");
            recs.push_back("Discuter un avis neurologique / consultation mémoire spécialisée avec imagerie cérébrale si le tableau est progressif et retentit sur l'autonomie quotidienne.");
        } else if (cvlt_r15 && cvlt_r15->z_score >= -0.7 && cvlt_rllt->z_score >= -0.7) {
            add_pattern("Mémoire épisodique verbale efficiente (CVLT)", "positive",
                        "Courbe d'apprentissage (R1–R5 = " + fmt1(cvlt_r15->raw_value) + "/80, P" + fmt1(cvlt_r15->percentile) + ") et consolidation à long terme préservées.");
        }
    }

    // Detector B: Executive Dysfunction Convergence
    const ScoredMetric* str_cost = find_m("stroop_cost_s");
    const ScoredMetric* tmt_ba = find_m("tmt_ba_s");
    const ScoredMetric* wcst_pe = find_m("wcst_persev_err");
    const ScoredMetric* flu_p = find_m("flu_phon");
    const ScoredMetric* flu_s = find_m("flu_sem");
    int exec_hits = 0;
    std::vector<std::string> exec_details;
    if (str_cost && str_cost->z_score <= -1.25) { exec_hits++; exec_details.push_back("inhibition (Stroop I−D, P" + fmt1(str_cost->percentile) + ")"); }
    if (tmt_ba && tmt_ba->z_score <= -1.25) { exec_hits++; exec_details.push_back("flexibilité mentale (TMT B−A, P" + fmt1(tmt_ba->percentile) + ")"); }
    if (wcst_pe && wcst_pe->z_score <= -1.25) { exec_hits++; exec_details.push_back("persévérations conceptuelles (WCST, P" + fmt1(wcst_pe->percentile) + ")"); }
    if (flu_p && flu_p->z_score <= -1.25) { exec_hits++; exec_details.push_back("initiation verbale (Fluence phonémique, P" + fmt1(flu_p->percentile) + ")"); }
    if (exec_hits >= 2) {
        std::string joined;
        for (size_t i = 0; i < exec_details.size(); ++i) { if (i) joined += ", "; joined += exec_details[i]; }
        add_pattern("Syndrome dysexécutif cognitif convergent", "warning",
                    "Convergence d'indices exécutifs abaissés touchant : " + joined +
                    ". Ce tableau témoigne d'un coût accru du contrôle inhibiteur, de la flexibilité cognitive et/ou de la planification stratégique.");
        recs.push_back("Mettre en place une remédiation cognitive ciblée sur les fonctions exécutives (séquençage des tâches, gestion des distracteurs, méthodes de résolution de problèmes type GMT).");
    } else if (exec_hits == 1) {
        add_pattern("Fragilité exécutive focale", "info",
                    "Une sensibilité isolée est observée sur : " + exec_details[0] + ", tandis que les autres composantes exécutives demeurent globalement préservées.");
    }

    // Detector C: Verbal Fluency Phonemic vs Semantic Dissociation
    if (flu_p && flu_s) {
        double diff_z = flu_s->z_score - flu_p->z_score;
        if (diff_z >= 1.1 && flu_p->z_score < -0.8) {
            add_pattern("Dissociation Fluence Phonémique < Sémantique", "info",
                        "La fluence phonémique (P" + fmt1(flu_p->percentile) + ") est nettement en retrait par rapport à la fluence catégorielle (P" + fmt1(flu_s->percentile) +
                        "), orientant vers une composante frontale/exécutive d'initiation plutôt qu'une dégradation du stock lexico-sémantique.");
        } else if (diff_z <= -1.1 && flu_s->z_score < -0.8) {
            add_pattern("Dissociation Fluence Sémantique < Phonémique", "warning",
                        "La fluence catégorielle (P" + fmt1(flu_s->percentile) + ") est significativement inférieure à la fluence phonémique (P" + fmt1(flu_p->percentile) +
                        "), invitant à surveiller l'intégrité des réseaux temporo-sémantiques.");
        }
    }

    // Detector D: Attention, Vigilance & Speed (CPT-3 / TAP / d2-R)
    const ScoredMetric* cpt_d = find_m("cpt3_dprime");
    const ScoredMetric* cpt_sd = find_m("cpt3_hrtsd_ms");
    const ScoredMetric* cpt_com = find_m("cpt3_commissions_pct");
    const ScoredMetric* tap_div = find_m("tap_divided_omissions");
    const ScoredMetric* d2_cct = find_m("d2r_cct");
    int att_flags = 0;
    std::vector<std::string> att_notes;
    if (cpt_sd && cpt_sd->z_score <= -1.2) { att_flags++; att_notes.push_back("variabilité attentionnelle intra-individuelle élevée au CPT-3 (HRT SD P" + fmt1(cpt_sd->percentile) + ")"); }
    if (cpt_d && cpt_d->z_score <= -1.2) { att_flags++; att_notes.push_back("détectabilité soutenue abaissée (d' P" + fmt1(cpt_d->percentile) + ")"); }
    if (cpt_com && cpt_com->z_score <= -1.2) { att_flags++; att_notes.push_back("tendance impulsive aux commissions (P" + fmt1(cpt_com->percentile) + ")"); }
    if (tap_div && tap_div->z_score <= -1.2) { att_flags++; att_notes.push_back("fragilité en attention divisée TAP/KiTAP (P" + fmt1(tap_div->percentile) + ")"); }
    if (d2_cct && d2_cct->z_score <= -1.2) { att_flags++; att_notes.push_back("concentration sélective abaissée au d2-R (CCT P" + fmt1(d2_cct->percentile) + ")"); }
    if (att_flags >= 1) {
        std::string j;
        for (size_t i = 0; i < att_notes.size(); ++i) { if (i) j += " ; "; j += att_notes[i]; }
        add_pattern("Fragilité des processus attentionnels et de vigilance", att_flags >= 2 ? "warning" : "info",
                    "Éléments attentionnels objectivés : " + j + ". À corréler avec la fatigabilité, la qualité du sommeil, la charge anxio-dépressive ou un profil attentionnel développemental (TDAH).");
        recs.push_back("Fractionner les tâches cognitivement exigeantes (sessions de 25–30 min), réduire le multitâche (attention divisée) et évaluer la qualité du sommeil / charge émotionnelle.");
    }

    // Detector E: Working Memory (Corsi / PASAT / WAIS IMT)
    const ScoredMetric* c_fwd = find_m("corsi_fwd_span");
    const ScoredMetric* c_bwd = find_m("corsi_bwd_span");
    const ScoredMetric* pasat_c = find_m("pasat_correct_pct");
    if (c_fwd && c_bwd && (c_fwd->raw_value - c_bwd->raw_value >= 2.0) && c_bwd->z_score <= -1.0) {
        add_pattern("Dissociation Empan Endroit / Envers (Corsi)", "info",
                    "Le stockage passif visuo-spatial (empan endroit " + fmt1(c_fwd->raw_value) + ", P" + fmt1(c_fwd->percentile) +
                    ") est supérieur à la manipulation mentale active (empan envers " + fmt1(c_bwd->raw_value) + ", P" + fmt1(c_bwd->percentile) +
                    "), soulignant le coût de l'administrateur central en mémoire de travail.");
    }
    if (pasat_c && pasat_c->z_score <= -1.3) {
        add_pattern("Surcharge en mémoire de travail sous contrainte temporelle (PASAT)", "warning",
                    "Performance abaissée au PASAT (" + fmt1(pasat_c->raw_value) + "%, P" + fmt1(pasat_c->percentile) +
                    "), reflétant une sensibilité à la double contrainte vitesse de traitement + mise à jour continue.");
    }

    // Detector F: WAIS-5 Profile & Inter-Index Heterogeneity
    const ScoredMetric* icv = find_m("wais_icv");
    const ScoredMetric* ivs = find_m("wais_ivs");
    const ScoredMetric* irf = find_m("wais_irf");
    const ScoredMetric* imt = find_m("wais_imt");
    const ScoredMetric* ivt = find_m("wais_ivt");
    const ScoredMetric* qit = find_m("wais_qit");
    if (icv && ivs && irf && imt && ivt) {
        double vals[5] = {icv->raw_value, ivs->raw_value, irf->raw_value, imt->raw_value, ivt->raw_value};
        double mn = *std::min_element(vals, vals + 5);
        double mx = *std::max_element(vals, vals + 5);
        double iag = (icv->raw_value + ivs->raw_value + irf->raw_value) / 3.0;
        double icc = (imt->raw_value + ivt->raw_value) / 2.0;
        double scatter = mx - mn;
        if (scatter >= 22.0 || (iag - icc) >= 14.0) {
            add_pattern("Hétérogénéité inter-indices significative (WAIS-5)", "warning",
                        "Écart de " + fmt1(scatter) + " points entre l'indice le plus élevé (" + fmt1(mx) + ") et le plus bas (" + fmt1(mn) +
                        "). L'Indice d'Aptitude Générale estimé (IAG ≈ " + fmt1(iag) + ") dépasse nettement l'Indice de Compétence Cognitive (ICC ≈ " + fmt1(icc) +
                        "). Le QIT seul (" + (qit ? fmt1(qit->raw_value) : "N/A") + ") ne suffit pas à résumer le potentiel intellectuel ; l'efficience de raisonnement/verbale est préservée mais freinée par la vitesse/mémoire de travail.");
        } else {
            add_pattern("Profil d'efficience intellectuelle homogène (WAIS-5)", "positive",
                        "Les 5 indices (ICV " + fmt1(icv->raw_value) + ", IVS " + fmt1(ivs->raw_value) + ", IRF " + fmt1(irf->raw_value) +
                        ", IMT " + fmt1(imt->raw_value) + ", IVT " + fmt1(ivt->raw_value) + ") forment un profil cohérent autour d'un QIT estimé de " +
                        (qit ? fmt1(qit->raw_value) : fmt1((iag * 3 + icc * 2) / 5.0)) + ".");
        }
    }

    // Detector G: Visuo-spatial & Praxies (FCR + Mahieux/Peigneux)
    const ScoredMetric* fcr_c = find_m("fcr_copy_score");
    const ScoredMetric* fcr_r = find_m("fcr_recall_score");
    const ScoredMetric* prax_t = find_m("prax_total");
    if (fcr_c && fcr_c->z_score <= -1.4) {
        add_pattern("Fragilité visuo-constructive (Figure de Rey)", "warning",
                    "Copie de la FCR abaissée (" + fmt1(fcr_c->raw_value) + "/36, P" + fmt1(fcr_c->percentile) +
                    "), pouvant refléter un trouble visuo-spatial ou un défaut d'organisation/planification graphique.");
    } else if (fcr_c && fcr_r && fcr_c->z_score >= -0.7 && fcr_r->z_score <= -1.4) {
        add_pattern("Dissociation Copie / Rappel à la Figure de Rey", "info",
                    "Copie satisfaisante (P" + fmt1(fcr_c->percentile) + ") contrastant avec un rappel différé abaissé (P" + fmt1(fcr_r->percentile) +
                    "), en faveur d'une fragilité de la mémoire épisodique visuelle ou d'un encodage fragmentaire.");
    }
    if (prax_t && prax_t->z_score <= -1.5) {
        add_pattern("Signes d'apraxie gestuelle / constructive (Mahieux/Peigneux)", "alert",
                    "Score global praxique inférieur aux normes (" + fmt1(prax_t->raw_value) + "/40, P" + fmt1(prax_t->percentile) +
                    "), justifiant une analyse fine des types d'erreurs (spatiales, corps-objet, persévératives) et une corrélation pariétale/fronto-pariétale.");
    }

    // Detector H: Language (BDAE)
    const ScoredMetric* bdae_comp = find_m("bdae_comprehension");
    const ScoredMetric* bdae_nam = find_m("bdae_naming");
    const ScoredMetric* bdae_rep = find_m("bdae_repetition");
    const ScoredMetric* bdae_sev = find_m("bdae_severity");
    if (bdae_sev && bdae_sev->raw_value < 4.5) {
        std::string sub = "Troubles langagiers objectivés au BDAE (Sévérité " + fmt1(bdae_sev->raw_value) + "/5).";
        if (bdae_comp && bdae_comp->z_score < -1.5) sub += " Compréhension orale altérée (orientation postérieure / Wernicke).";
        else if (bdae_rep && bdae_rep->z_score < -1.5) sub += " Répétition déficitaire (évoquant une composante de conduction ou péri-sylvienne).";
        else if (bdae_nam && bdae_nam->z_score < -1.5) sub += " Manque du mot / anomie prédominante.";
        add_pattern("Atteinte linguistique / aphasique (BDAE)", "alert", sub);
        recs.push_back("Orienter vers un bilan orthophonique approfondi pour caractérisation fine et rééducation du langage.");
    }

    // Detector I: Social Cognition (Mini-SEA)
    const ScoredMetric* sea_tot = find_m("minisea_total");
    const ScoredMetric* sea_fp = find_m("minisea_fauxpas");
    const ScoredMetric* sea_em = find_m("minisea_emotions");
    if (sea_tot && sea_tot->z_score <= -1.4) {
        std::string det = "Score composite Mini-SEA abaissé (" + fmt1(sea_tot->raw_value) + "/30, P" + fmt1(sea_tot->percentile) + "). ";
        if (sea_fp && sea_fp->z_score <= -1.4) det += "Fragilité de la Théorie de l'Esprit / détection des faux-pas sociaux. ";
        if (sea_em && sea_em->z_score <= -1.4) det += "Difficultés de reconnaissance des émotions faciales.";
        add_pattern("Fragilité de la cognition sociale (Mini-SEA)", "warning", det);
        recs.push_back("Explorer le retentissement relationnel et comportemental avec l'entourage (échelle comportementale frontale si pertinent).");
    }

    // Cognitive reserve nuance
    if (patient.nsc == 3 && total_borderline >= 2 && total_impaired == 0) {
        add_pattern("Effet de réserve cognitive (NSC 3)", "info",
                    "Compte tenu d'un niveau socio-culturel élevé (NSC 3), des scores situés en zone moyen faible ou limite (P5–P16) peuvent traduire un fléchissement relatif par rapport au niveau antérieur attendu.");
    }

    if (recs.aval.empty()) {
        recs.push_back("Profil globalement préservé : rassurer le patient, maintenir une hygiène cognitive/sommeil favorable et proposer un suivi ponctuel uniquement en cas d'évolution des plaintes.");
    } else {
        recs.push_back("Proposer une réévaluation neuropsychologique comparative à 6–12 mois pour objectiver l'évolution longitudinale sous prise en charge.");
    }

    // 4. Executive Summary & Full Markdown Narrative
    std::ostringstream exec;
    exec << "Bilan de " << patient.name << " (" << patient.age << " ans, NSC " << patient.nsc << ") portant sur "
         << patient.tests.size() << " épreuve(s) administrée(s). ";
    if (validity_alert) {
        exec << "Une alerte de validité de la performance (TOMM) impose la plus grande prudence dans l'interprétation. ";
    } else if (total_impaired == 0 && total_borderline == 0) {
        exec << "L'ensemble des domaines cognitifs évalués se situe dans la norme attendue pour l'âge et le niveau socio-culturel, sans déficit neuropsychologique caractérisé.";
    } else {
        exec << "L'analyse normative identifie " << total_impaired << " indice(s) en zone déficitaire (< P5) et "
             << total_borderline << " indice(s) en zone limite (P5–P9), avec " << patterns.aval.size()
             << " schéma(s) sémiologique(s) marquant(s) détaillé(s) ci-dessous.";
    }

    std::ostringstream md;
    md << "## Synthèse Neuropsychologique Locale — " << patient.name << "\n\n";
    md << "**Démographie :** " << patient.age << " ans (" << NormativeDB::bracket_label(NormativeDB::age_to_bracket_index(patient.age))
       << ") · Sexe : " << patient.sex << " · NSC : " << patient.nsc << " · Latéralité : " << patient.handedness << "\n";
    if (!patient.referral_reason.empty()) md << "**Motif :** " << patient.referral_reason << "\n\n";
    md << "### 1. Conclusion synthétique\n" << exec.str() << "\n\n";
    md << "### 2. Contrôle de validité\n" << validity_text << "\n\n";
    md << "### 3. Synthèse par domaine cognitif\n";
    for (const auto& ds : domains) {
        md << "- **" << ds.domain << "** : *" << ds.status << "* (moyenne P" << fmt1(ds.mean_pct)
           << ", Z = " << fmt2(ds.mean_z) << " ; point le plus sensible : " << ds.worst_label << " à P" << fmt1(ds.worst_pct) << ")\n";
    }
    md << "\n### 4. Analyse sémiologique & dissociations détectées\n";
    for (const auto& pat : patterns.aval) {
        md << "- **" << pat.str("title") << "** : " << pat.str("detail") << "\n";
    }
    md << "\n### 5. Pistes cliniques & recommandations\n";
    for (const auto& r : recs.aval) {
        md << "- " << r.sval << "\n";
    }
    md << "\n> *Avertissement clinique : Cette analyse est générée localement par un moteur d'aide à l'interprétation sur base normative statistique de référence. Elle ne se substitue pas au jugement diagnostique d'un neuropsychologue clinicien ni à des étalonnages éditeurs officiels.*\n\n---\n*NeuroPsySuite — Copyright 2026 Alex CHANACHEV*\n";

    // Optional local LLM enrichment (Ollama / llama.cpp localhost)
    std::string llm_enrichment;
    std::string llm_error;
    if (llm_cfg.enabled) {
        std::string prompt =
            "Voici les données normatives complètes d'un bilan neuropsychologique et une pré-analyse experte :\n\n" +
            build_structured_context(patient) + "\nPré-analyse structurée :\n" + md.str() +
            "\nRédige en français un complément d'interprétation clinique fluide (3 paragraphes : synthèse intégrative, hypothèses différentielles nuancées, conseils concrets pour le patient), strictement fidèle aux chiffres ci-dessus.";
        llm_enrichment = call_local_llm(prompt, llm_cfg, llm_error);
        if (!llm_enrichment.empty()) {
            md << "\n### 6. Enrichissement par LLM Local (" << llm_cfg.model << ")\n" << llm_enrichment << "\n";
        }
    }

    report["validity_status"] = validity_alert ? "Alerte de validité" : (validity_tested ? "Validité confirmée" : "Non testée");
    report["validity_text"] = validity_text;
    report["executive_summary"] = exec.str();
    report["domains"] = dom_arr;
    report["clinical_patterns"] = patterns;
    report["strengths"] = strengths;
    report["weaknesses"] = weaknesses;
    report["recommendations"] = recs;
    report["narrative_markdown"] = md.str();
    report["llm_used"] = !llm_enrichment.empty();
    report["llm_error"] = llm_error;
    return report;
}

Json LocalAgent::answer_question(const PatientProfile& patient, const std::string& question, const LocalLlmConfig& llm_cfg) const {
    Json out = Json::object();
    out["question"] = question;

    if (llm_cfg.enabled) {
        std::string err;
        std::string prompt =
            "Contexte neuropsychologique du patient :\n" + build_structured_context(patient) +
            "\nQuestion du clinicien : " + question +
            "\nRéponds en français de façon précise, structurée et rigoureuse en citant les percentiles et scores Z pertinents.";
        std::string llm_ans = call_local_llm(prompt, llm_cfg, err);
        if (!llm_ans.empty()) {
            out["answer"] = llm_ans;
            out["source"] = "LLM Local (" + llm_cfg.model + ")";
            return out;
        }
        out["llm_fallback_note"] = err;
    }

    // Built-in local C++ clinical Q&A engine
    std::string q = to_lower_ascii(question);
    Json rep = generate_report(patient, LocalLlmConfig{});
    auto domains = summarize_domains(patient);
    std::ostringstream ans;

    auto answer_domain = [&](const std::string& target_dom) {
        for (const auto& ds : domains) {
            if (ds.domain == target_dom) {
                ans << "**" << ds.domain << "** — Statut : *" << ds.status << "* (moyenne P" << fmt1(ds.mean_pct)
                    << ", Z = " << fmt2(ds.mean_z) << ").\n";
                for (const auto* sm : ds.metrics) {
                    ans << "• " << sm->test_name << " — " << sm->label << " : **" << fmt1(sm->raw_value) << " " << sm->unit
                        << "** (P" << fmt1(sm->percentile) << ", Z=" << fmt2(sm->z_score) << ", " << sm->classification << ")\n";
                }
                return true;
            }
        }
        return false;
    };

    if (q.find("validit") != std::string::npos || q.find("tomm") != std::string::npos || q.find("simul") != std::string::npos) {
        ans << rep.str("validity_text") << "\n\n";
        answer_domain("Validité de Performance");
    } else if (q.find("wais") != std::string::npos || q.find("qi") != std::string::npos || q.find("intellig") != std::string::npos) {
        if (!answer_domain("Efficience Intellectuelle")) ans << "Aucune épreuve de l'échelle d'intelligence (type WAIS-5) n'a encore été enregistrée.";
    } else if (q.find("execut") != std::string::npos || q.find("stroop") != std::string::npos || q.find("tmt") != std::string::npos || q.find("wcst") != std::string::npos || q.find("wisconsin") != std::string::npos) {
        if (!answer_domain("Fonctions Exécutives")) ans << "Aucune épreuve exécutive n'a encore été administrée.";
    } else if (q.find("attent") != std::string::npos || q.find("cpt") != std::string::npos || q.find("tap") != std::string::npos || q.find("d2") != std::string::npos || q.find("tdah") != std::string::npos) {
        if (!answer_domain("Attention & Vitesse")) ans << "Aucune épreuve attentionnelle n'a encore été administrée.";
    } else if (q.find("cvlt") != std::string::npos || q.find("episod") != std::string::npos || q.find("hippocamp") != std::string::npos || (q.find("memoir") != std::string::npos && q.find("travail") == std::string::npos)) {
        if (!answer_domain("Mémoire Épisodique")) ans << "Aucune épreuve de mémoire épisodique (CVLT ou rappel FCR) n'a encore été enregistrée.";
    } else if (q.find("travail") != std::string::npos || q.find("corsi") != std::string::npos || q.find("pasat") != std::string::npos) {
        if (!answer_domain("Mémoire de Travail")) ans << "Aucune épreuve de mémoire de travail (Corsi, PASAT) n'a encore été enregistrée.";
    } else if (q.find("prax") != std::string::npos || q.find("rey") != std::string::npos || q.find("fcr") != std::string::npos || q.find("visuo") != std::string::npos) {
        if (!answer_domain("Visuo-Spatial & Praxies")) ans << "Aucune épreuve visuo-spatiale ou praxique n'a encore été enregistrée.";
    } else if (q.find("langag") != std::string::npos || q.find("bdae") != std::string::npos || q.find("aphas") != std::string::npos || q.find("fluenc") != std::string::npos) {
        bool ok1 = answer_domain("Langage");
        if (q.find("fluenc") != std::string::npos) answer_domain("Fonctions Exécutives");
        if (!ok1) ans << "Aucune épreuve langagière (BDAE / Fluence sémantique) n'a encore été administrée.";
    } else if (q.find("social") != std::string::npos || q.find("sea") != std::string::npos || q.find("emoti") != std::string::npos || q.find("faux") != std::string::npos) {
        if (!answer_domain("Cognition Sociale")) ans << "Le Mini-SEA n'a pas encore été administré.";
    } else if (q.find("recom") != std::string::npos || q.find("prise en charge") != std::string::npos || q.find("remedi") != std::string::npos) {
        ans << "**Recommandations cliniques personnalisées :**\n";
        if (const Json* recs = rep.get("recommendations"); recs && recs->type == Json::Array) {
            for (const auto& r : recs->aval) ans << "• " << r.sval << "\n";
        }
    } else if (q.find("force") != std::string::npos || q.find("faibles") != std::string::npos || q.find("fragil") != std::string::npos) {
        ans << "**Points forts :**\n";
        if (const Json* st = rep.get("strengths"); st && st->type == Json::Array && !st->aval.empty()) {
            for (const auto& s : st->aval) ans << "• " << s.sval << "\n";
        } else ans << "• Aucun domaine nettement supérieur à la moyenne pour l'instant.\n";
        ans << "\n**Points de fragilité :**\n";
        if (const Json* wk = rep.get("weaknesses"); wk && wk->type == Json::Array && !wk->aval.empty()) {
            for (const auto& w : wk->aval) ans << "• " << w.sval << "\n";
        } else ans << "• Aucun déficit caractérisé identifié sur les épreuves passées.\n";
    } else {
        ans << rep.str("narrative_markdown");
    }

    out["answer"] = ans.str();
    out["source"] = "Moteur Expert Neuropsychologique Local (C++)";
    return out;
}

} // namespace nps
