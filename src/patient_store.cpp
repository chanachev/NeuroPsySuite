// Copyright 2026 Alex CHANACHEV
#include "patient_store.hpp"
#include <fstream>
#include <sstream>
#include <ctime>
#include <iomanip>
#include <algorithm>
#include <random>

namespace nps {

std::string PatientStore::current_timestamp() {
    std::time_t t = std::time(nullptr);
    std::tm tm_buf{};
#ifdef _WIN32
    localtime_s(&tm_buf, &t);
#else
    localtime_r(&t, &tm_buf);
#endif
    std::ostringstream oss;
    oss << std::put_time(&tm_buf, "%Y-%m-%d %H:%M");
    return oss.str();
}

static std::string make_id() {
    static std::mt19937_64 rng(static_cast<unsigned long long>(std::time(nullptr)) ^ 0x9E3779B97F4A7C15ULL);
    std::uniform_int_distribution<unsigned int> dist(100000, 999999);
    return "PAT-" + std::to_string(dist(rng));
}

Json TestRecord::to_json() const {
    Json j = Json::object();
    j["test_id"] = test_id;
    j["test_name"] = test_name;
    j["timestamp"] = timestamp;
    j["qualitative_note"] = qualitative_note;
    Json raw = Json::object();
    for (const auto& kv : raw_metrics) raw[kv.first] = kv.second;
    j["raw_metrics"] = raw;
    Json scored = Json::array();
    for (const auto& sm : scored_metrics) scored.push_back(sm.to_json());
    j["scored_metrics"] = scored;
    return j;
}

Json PatientProfile::to_json() const {
    Json j = Json::object();
    j["id"] = id;
    j["name"] = name;
    j["age"] = age;
    j["sex"] = sex;
    j["nsc"] = nsc;
    j["handedness"] = handedness;
    j["referral_reason"] = referral_reason;
    j["created_at"] = created_at;
    j["age_bracket"] = NormativeDB::bracket_label(NormativeDB::age_to_bracket_index(age));
    Json tmap = Json::object();
    for (const auto& kv : tests) tmap[kv.first] = kv.second.to_json();
    j["tests"] = tmap;
    j["completed_count"] = static_cast<int>(tests.size());
    return j;
}

PatientStore::PatientStore(const NormativeDB& db, const std::string& data_file)
    : db_(db), data_file_(data_file) {}

void PatientStore::load() {
    patients_.clear();
    std::ifstream in(data_file_);
    if (!in.is_open()) {
        seed_demo_patient_if_empty();
        return;
    }
    std::ostringstream ss;
    ss << in.rdbuf();
    Json root = Json::parse(ss.str());
    if (root.type != Json::Array) {
        seed_demo_patient_if_empty();
        return;
    }
    for (const auto& pj : root.aval) {
        PatientProfile p;
        p.id = pj.str("id", make_id());
        p.name = pj.str("name", "Patient");
        p.age = std::max(6, std::min(95, pj.integer("age", 35)));
        p.sex = pj.str("sex", "F");
        p.nsc = std::max(1, std::min(3, pj.integer("nsc", 2)));
        p.handedness = pj.str("handedness", "Droitier");
        p.referral_reason = pj.str("referral_reason", "");
        p.created_at = pj.str("created_at", current_timestamp());
        if (const Json* tm = pj.get("tests"); tm && tm->type == Json::Object) {
            for (const auto& kv : tm->oval) {
                TestRecord tr;
                tr.test_id = kv.first;
                tr.test_name = kv.second.str("test_name", kv.first);
                tr.timestamp = kv.second.str("timestamp", current_timestamp());
                tr.qualitative_note = kv.second.str("qualitative_note", "");
                if (const Json* rm = kv.second.get("raw_metrics"); rm && rm->type == Json::Object) {
                    for (const auto& mkv : rm->oval) {
                        tr.raw_metrics[mkv.first] = mkv.second.type == Json::Number ? mkv.second.nval : 0.0;
                    }
                }
                p.tests[tr.test_id] = tr;
            }
        }
        rescore_patient(p);
        patients_.push_back(p);
    }
    seed_demo_patient_if_empty();
}

void PatientStore::save() const {
    Json arr = Json::array();
    for (const auto& p : patients_) arr.push_back(p.to_json());
    std::ofstream out(data_file_);
    if (out.is_open()) out << arr.dump();
}

PatientProfile* PatientStore::find(const std::string& id) {
    for (auto& p : patients_) if (p.id == id) return &p;
    return nullptr;
}

const PatientProfile* PatientStore::find(const std::string& id) const {
    for (const auto& p : patients_) if (p.id == id) return &p;
    return nullptr;
}

PatientProfile& PatientStore::create_patient(const std::string& name, int age, const std::string& sex,
                                             int nsc, const std::string& handedness, const std::string& referral) {
    PatientProfile p;
    p.id = make_id();
    p.name = name.empty() ? "Nouveau Patient" : name;
    p.age = std::max(6, std::min(95, age));
    p.sex = sex.empty() ? "F" : sex;
    p.nsc = std::max(1, std::min(3, nsc));
    p.handedness = handedness.empty() ? "Droitier" : handedness;
    p.referral_reason = referral;
    p.created_at = current_timestamp();
    patients_.push_back(p);
    save();
    return patients_.back();
}

bool PatientStore::update_patient(const std::string& id, const std::string& name, int age, const std::string& sex,
                                  int nsc, const std::string& handedness, const std::string& referral) {
    PatientProfile* p = find(id);
    if (!p) return false;
    if (!name.empty()) p->name = name;
    p->age = std::max(6, std::min(95, age));
    if (!sex.empty()) p->sex = sex;
    p->nsc = std::max(1, std::min(3, nsc));
    if (!handedness.empty()) p->handedness = handedness;
    p->referral_reason = referral;
    rescore_patient(*p);
    save();
    return true;
}

bool PatientStore::delete_patient(const std::string& id) {
    auto it = std::remove_if(patients_.begin(), patients_.end(), [&](const PatientProfile& p) { return p.id == id; });
    if (it == patients_.end()) return false;
    patients_.erase(it, patients_.end());
    save();
    return true;
}

void PatientStore::rescore_patient(PatientProfile& p) const {
    for (auto& kv : p.tests) {
        kv.second.scored_metrics.clear();
        for (const auto& mkv : kv.second.raw_metrics) {
            kv.second.scored_metrics.push_back(db_.evaluate(mkv.first, mkv.second, p.age, p.nsc));
        }
    }
}

TestRecord PatientStore::record_test(const std::string& patient_id, const std::string& test_id,
                                     const std::string& test_name,
                                     const std::map<std::string, double>& raw_metrics,
                                     const std::string& qualitative_note) {
    TestRecord tr;
    tr.test_id = test_id;
    tr.test_name = test_name;
    tr.timestamp = current_timestamp();
    tr.qualitative_note = qualitative_note;
    tr.raw_metrics = raw_metrics;

    PatientProfile* p = find(patient_id);
    int age = p ? p->age : 35;
    int nsc = p ? p->nsc : 2;
    for (const auto& kv : raw_metrics) {
        tr.scored_metrics.push_back(db_.evaluate(kv.first, kv.second, age, nsc));
    }
    if (p) {
        p->tests[test_id] = tr;
        save();
    }
    return tr;
}

void PatientStore::seed_demo_patient_if_empty() {
    if (!patients_.empty()) return;
    PatientProfile demo;
    demo.id = "PAT-DEMO01";
    demo.name = "M. Laurent D. (Dossier Démo)";
    demo.age = 54;
    demo.sex = "M";
    demo.nsc = 3;
    demo.handedness = "Droitier";
    demo.referral_reason = "Bilan neuropsychologique : plaintes attentionnelles, fatigabilité cognitive et difficultés de récupération mnésique dans un contexte de surcharge professionnelle.";
    demo.created_at = current_timestamp();
    patients_.push_back(demo);

    record_test("PAT-DEMO01", "tomm", "TOMM", {
        {"tomm_t1", 47}, {"tomm_t2", 50}, {"tomm_retention", 49}
    }, "Effort et engagement pleinement satisfaisants tout au long de la passation.");

    record_test("PAT-DEMO01", "tap", "TAP / KiTAP", {
        {"tap_alert_tonic_rt", 295}, {"tap_alert_phasic_rt", 268},
        {"tap_gonogo_errors", 3}, {"tap_divided_omissions", 4}
    }, "Alerte phasique efficace mais ralentissement modéré en attention divisée.");

    record_test("PAT-DEMO01", "cpt3", "CPT-3", {
        {"cpt3_dprime", 2.45}, {"cpt3_omissions_pct", 3.2},
        {"cpt3_commissions_pct", 18.0}, {"cpt3_hrt_ms", 442}, {"cpt3_hrtsd_ms", 104}
    }, "Fluctuation attentionnelle en fin d'épreuve (variabilité HRT SD augmentée).");

    record_test("PAT-DEMO01", "stroop", "Test de Stroop", {
        {"stroop_denom_s", 16.0}, {"stroop_interf_s", 34.5},
        {"stroop_cost_s", 18.5}, {"stroop_errors", 2}
    }, "Sensibilité à l'interférence accrue avec deux erreurs auto-corrigées tardivement.");

    record_test("PAT-DEMO01", "tmt", "Trail Making Test", {
        {"tmt_a_s", 36.0}, {"tmt_b_s", 104.0}, {"tmt_ba_s", 68.0}, {"tmt_b_errors", 2}
    }, "Flexibilité réactive coûteuse au TMT-B (deux pertes d'alternance).");

    record_test("PAT-DEMO01", "fluences", "Fluences Verbales", {
        {"flu_phon", 14}, {"flu_sem", 25}, {"flu_persev", 2}
    }, "Dissociation phonémique < sémantique en faveur d'une gêne d'initiation stratégique.");

    record_test("PAT-DEMO01", "wcst", "Wisconsin (WCST)", {
        {"wcst_categories", 3}, {"wcst_persev_err", 16}, {"wcst_total_err", 24}, {"wcst_set_loss", 1}
    }, "Tendance persévérative lors des changements de critère.");

    record_test("PAT-DEMO01", "corsi", "Empan de Corsi", {
        {"corsi_fwd_span", 6}, {"corsi_bwd_span", 4}, {"corsi_total_score", 15}
    }, "Empan endroit préservé, empan envers légèrement fragilisé.");

    record_test("PAT-DEMO01", "cvlt", "CVLT", {
        {"cvlt_r1_r5", 49}, {"cvlt_r1", 6}, {"cvlt_r5", 12},
        {"cvlt_rlct", 9}, {"cvlt_rllt", 9}, {"cvlt_rilt", 14},
        {"cvlt_recog_hits", 16}, {"cvlt_intrusions", 2}
    }, "Profil sous-cortico-frontal typique : rappel libre abaissé, mais normalisation complète en rappel indicé (14/16) et reconnaissance (16/16).");

    record_test("PAT-DEMO01", "fcr", "Figure de Rey (FCR)", {
        {"fcr_copy_score", 34}, {"fcr_copy_time", 172}, {"fcr_recall_score", 21}
    }, "Copie de Type I (armature centrale), stratégie structurée, rappel différé satisfaisant.");

    record_test("PAT-DEMO01", "praxies", "Praxies (Mahieux/Peigneux)", {
        {"prax_ideomotor", 20}, {"prax_imitation", 9}, {"prax_construct", 10}, {"prax_total", 39}
    }, "Aucune apraxie gestuelle ni constructive objectivée.");

    record_test("PAT-DEMO01", "bdae", "BDAE", {
        {"bdae_comprehension", 20}, {"bdae_naming", 20}, {"bdae_repetition", 16},
        {"bdae_readwrite", 14}, {"bdae_severity", 5}
    }, "Langage oral et écrit parfaitement préservé (Sévérité 5/5).");

    record_test("PAT-DEMO01", "minisea", "Mini-SEA", {
        {"minisea_fauxpas", 13.5}, {"minisea_emotions", 12.5}, {"minisea_total", 26.0}
    }, "Cognition sociale et reconnaissance émotionnelle dans la norme attendue.");

    record_test("PAT-DEMO01", "wais5", "Échelle Intelligence (WAIS-5)", {
        {"wais_icv", 118}, {"wais_ivs", 112}, {"wais_irf", 109},
        {"wais_imt", 94}, {"wais_ivt", 91}, {"wais_qit", 107}
    }, "Efficience intellectuelle globale dans la norme supérieure (IAG élevé), avec décrochage relatif sur IVT et IMT (hétérogénéité inter-indices > 25 pts).");
}

} // namespace nps
