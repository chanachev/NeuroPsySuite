// Copyright 2026 Alex CHANACHEV
#include "normative_db.hpp"
#include <cmath>
#include <algorithm>
#include <fstream>
#include <sstream>
#include <iomanip>

namespace nps {

static double clamp_d(double v, double lo, double hi) {
    return std::max(lo, std::min(hi, v));
}

static double round1(double v) {
    return std::round(v * 10.0) / 10.0;
}

static double round2(double v) {
    return std::round(v * 100.0) / 100.0;
}

Json ScoredMetric::to_json() const {
    Json j = Json::object();
    j["metric_id"] = metric_id;
    j["test_id"] = test_id;
    j["test_name"] = test_name;
    j["domain"] = domain;
    j["label"] = label;
    j["unit"] = unit;
    j["raw_value"] = round2(raw_value);
    j["norm_mean"] = round2(norm_mean);
    j["norm_sd"] = round2(norm_sd);
    j["age_bracket"] = age_bracket;
    j["nsc"] = nsc;
    j["z_score"] = round2(z_score);
    j["t_score"] = round1(t_score);
    j["scaled_score"] = scaled_score;
    j["iq_score"] = iq_score;
    j["percentile"] = round1(percentile);
    j["classification"] = classification;
    j["severity"] = severity;
    j["higher_is_better"] = higher_is_better;
    j["is_validity"] = is_validity;
    return j;
}

NormativeDB::NormativeDB() {
    init_norms();
}

int NormativeDB::age_to_bracket_index(int age) {
    if (age <= 11) return 0;
    if (age <= 17) return 1;
    if (age <= 29) return 2;
    if (age <= 44) return 3;
    if (age <= 59) return 4;
    if (age <= 74) return 5;
    return 6;
}

std::string NormativeDB::bracket_label(int idx) {
    static const char* labels[7] = {
        "6-11 ans", "12-17 ans", "18-29 ans", "30-44 ans",
        "45-59 ans", "60-74 ans", "75-90 ans"
    };
    idx = std::max(0, std::min(6, idx));
    return labels[idx];
}

double NormativeDB::z_to_percentile(double z) {
    // Standard normal CDF via complementary error function
    double p = 0.5 * std::erfc(-z / std::sqrt(2.0)) * 100.0;
    return clamp_d(p, 0.1, 99.9);
}

void NormativeDB::add(const NormMetricSpec& s) {
    index_[s.id] = specs_.size();
    specs_.push_back(s);
}

const NormMetricSpec* NormativeDB::find_spec(const std::string& metric_id) const {
    auto it = index_.find(metric_id);
    if (it == index_.end()) return nullptr;
    return &specs_[it->second];
}

static std::string ov_key(const std::string& id, int b, int nsc) {
    return id + "|" + std::to_string(b) + "|" + std::to_string(nsc);
}

NormLookup NormativeDB::lookup(const std::string& metric_id, int age, int nsc) const {
    NormLookup out;
    int b = age_to_bracket_index(age);
    int n = std::max(1, std::min(3, nsc));
    out.age_bracket = bracket_label(b);
    out.nsc = n;

    const NormMetricSpec* spec = find_spec(metric_id);
    if (!spec) {
        out.mean = 0.0;
        out.sd = 1.0;
        return out;
    }

    auto oit = overrides_.find(ov_key(metric_id, b, n));
    if (oit != overrides_.end()) {
        out.mean = oit->second.first;
        out.sd = std::max(0.01, oit->second.second);
        out.overridden = true;
        return out;
    }

    double m = spec->base_mean + spec->age_mean_delta[b] + spec->nsc_delta[n - 1];
    m = clamp_d(m, spec->min_valid, spec->max_valid);
    double s = std::max(0.05, spec->base_sd * spec->age_sd_mult[b]);
    out.mean = m;
    out.sd = s;
    return out;
}

ScoredMetric NormativeDB::evaluate(const std::string& metric_id, double raw_value, int age, int nsc) const {
    ScoredMetric r;
    r.metric_id = metric_id;
    r.raw_value = raw_value;

    const NormMetricSpec* spec = find_spec(metric_id);
    if (!spec) {
        r.label = metric_id;
        r.classification = "Métrique inconnue";
        r.severity = "normal";
        return r;
    }

    NormLookup nl = lookup(metric_id, age, nsc);
    r.test_id = spec->test_id;
    r.test_name = spec->test_name;
    r.domain = spec->domain;
    r.label = spec->label;
    r.unit = spec->unit;
    r.norm_mean = nl.mean;
    r.norm_sd = nl.sd;
    r.age_bracket = nl.age_bracket;
    r.nsc = nl.nsc;
    r.higher_is_better = spec->higher_is_better;
    r.is_validity = spec->is_validity;

    double z = (raw_value - nl.mean) / std::max(0.01, nl.sd);
    if (!spec->higher_is_better) z = -z;
    z = clamp_d(z, -4.0, 4.0);

    r.z_score = z;
    r.t_score = clamp_d(50.0 + 10.0 * z, 10.0, 90.0);
    r.scaled_score = static_cast<int>(std::llround(clamp_d(10.0 + 3.0 * z, 1.0, 19.0)));
    r.iq_score = static_cast<int>(std::llround(clamp_d(100.0 + 15.0 * z, 40.0, 160.0)));
    r.percentile = z_to_percentile(z);

    if (spec->is_validity) {
        if (raw_value >= spec->validity_cutoff) {
            r.classification = "Validité préservée (≥ seuil)";
            r.severity = "validity_ok";
        } else if (raw_value < 18.0) {
            r.classification = "Alerte majeure (< hasard)";
            r.severity = "validity_alert";
        } else {
            r.classification = "Alerte de validité (< seuil)";
            r.severity = "validity_alert";
        }
        return r;
    }

    if (r.percentile >= 98.0) {
        r.classification = "Très supérieur (≥ P98)";
        r.severity = "superior";
    } else if (r.percentile >= 91.0) {
        r.classification = "Supérieur (P91–P97)";
        r.severity = "superior";
    } else if (r.percentile >= 75.0) {
        r.classification = "Moyen fort (P75–P90)";
        r.severity = "normal";
    } else if (r.percentile >= 25.0) {
        r.classification = "Dans la norme (P25–P74)";
        r.severity = "normal";
    } else if (r.percentile >= 10.0) {
        r.classification = "Moyen faible (P10–P24)";
        r.severity = "low_avg";
    } else if (r.percentile >= 5.0) {
        r.classification = "Limite / Zone grise (P5–P9)";
        r.severity = "borderline";
    } else if (r.percentile >= 1.0) {
        r.classification = "Déficitaire (< P5)";
        r.severity = "impaired";
    } else {
        r.classification = "Sévèrement déficitaire (< P1)";
        r.severity = "severe";
    }

    return r;
}

bool NormativeDB::set_override(const std::string& metric_id, int age_bracket_idx, int nsc, double mean, double sd) {
    if (!find_spec(metric_id) || sd <= 0.001) return false;
    int b = std::max(0, std::min(6, age_bracket_idx));
    int n = std::max(1, std::min(3, nsc));
    overrides_[ov_key(metric_id, b, n)] = {mean, sd};
    return true;
}

void NormativeDB::clear_override(const std::string& metric_id, int age_bracket_idx, int nsc) {
    int b = std::max(0, std::min(6, age_bracket_idx));
    int n = std::max(1, std::min(3, nsc));
    overrides_.erase(ov_key(metric_id, b, n));
}

void NormativeDB::load_overrides(const std::string& path) {
    std::ifstream in(path);
    if (!in.is_open()) return;
    std::ostringstream ss;
    ss << in.rdbuf();
    Json root = Json::parse(ss.str());
    if (root.type != Json::Array) return;
    for (const auto& item : root.aval) {
        std::string mid = item.str("metric_id");
        int b = item.integer("bracket", 3);
        int n = item.integer("nsc", 2);
        double m = item.num("mean", 0.0);
        double s = item.num("sd", 1.0);
        set_override(mid, b, n, m, s);
    }
}

void NormativeDB::save_overrides(const std::string& path) const {
    Json arr = Json::array();
    for (const auto& kv : overrides_) {
        size_t p1 = kv.first.find('|');
        size_t p2 = kv.first.find('|', p1 + 1);
        if (p1 == std::string::npos || p2 == std::string::npos) continue;
        Json o = Json::object();
        o["metric_id"] = kv.first.substr(0, p1);
        o["bracket"] = std::stoi(kv.first.substr(p1 + 1, p2 - p1 - 1));
        o["nsc"] = std::stoi(kv.first.substr(p2 + 1));
        o["mean"] = kv.second.first;
        o["sd"] = kv.second.second;
        arr.push_back(o);
    }
    std::ofstream out(path);
    if (out.is_open()) out << arr.dump();
}

Json NormativeDB::export_catalog_json(int age, int nsc) const {
    Json arr = Json::array();
    int b = age_to_bracket_index(age);
    for (const auto& sp : specs_) {
        NormLookup nl = lookup(sp.id, age, nsc);
        Json j = Json::object();
        j["metric_id"] = sp.id;
        j["test_id"] = sp.test_id;
        j["test_name"] = sp.test_name;
        j["domain"] = sp.domain;
        j["label"] = sp.label;
        j["unit"] = sp.unit;
        j["higher_is_better"] = sp.higher_is_better;
        j["is_validity"] = sp.is_validity;
        j["validity_cutoff"] = sp.validity_cutoff;
        j["mean"] = round2(nl.mean);
        j["sd"] = round2(nl.sd);
        j["age_bracket"] = nl.age_bracket;
        j["bracket_idx"] = b;
        j["nsc"] = nl.nsc;
        j["overridden"] = nl.overridden;
        arr.push_back(j);
    }
    return arr;
}

std::string NormativeDB::export_csv(int age, int nsc) const {
    std::ostringstream oss;
    oss << "\xEF\xBB\xBF"; // UTF-8 BOM for Excel Windows
    oss << "MetricID;Test;Domaine;Libelle;Unite;TrancheAge;NSC;Moyenne;EcartType;Sens\n";
    for (const auto& sp : specs_) {
        NormLookup nl = lookup(sp.id, age, nsc);
        oss << sp.id << ";" << sp.test_name << ";" << sp.domain << ";" << sp.label << ";"
            << sp.unit << ";" << nl.age_bracket << ";" << nl.nsc << ";"
            << std::fixed << std::setprecision(2) << nl.mean << ";" << nl.sd << ";"
            << (sp.higher_is_better ? "Plus eleve = meilleur" : "Plus bas = meilleur") << "\n";
    }
    return oss.str();
}

void NormativeDB::init_norms() {
    auto mk = [](const char* id, const char* tid, const char* tname, const char* dom,
                 const char* lbl, const char* unit, bool hib,
                 double mean, double sd,
                 std::initializer_list<double> age_d,
                 std::initializer_list<double> nsc_d,
                 double mn = -1e9, double mx = 1e9,
                 bool val = false, double cut = 0.0) {
        NormMetricSpec s;
        s.id = id; s.test_id = tid; s.test_name = tname; s.domain = dom;
        s.label = lbl; s.unit = unit; s.higher_is_better = hib;
        s.base_mean = mean; s.base_sd = sd;
        s.min_valid = mn; s.max_valid = mx;
        s.is_validity = val; s.validity_cutoff = cut;
        int i = 0;
        for (double v : age_d) if (i < 7) s.age_mean_delta[i++] = v;
        i = 0;
        for (double v : nsc_d) if (i < 3) s.nsc_delta[i++] = v;
        return s;
    };

    // 1. TAP / KiTAP (Attention)
    add(mk("tap_alert_tonic_rt", "tap", "TAP / KiTAP", "Attention & Vitesse",
           "Alerte tonique (TR médian)", "ms", false, 248.0, 32.0,
           {120, 40, -12, 0, 15, 38, 72}, {12, 0, -8}, 140, 900));
    add(mk("tap_alert_phasic_rt", "tap", "TAP / KiTAP", "Attention & Vitesse",
           "Alerte phasique (TR médian)", "ms", false, 232.0, 30.0,
           {110, 35, -12, 0, 14, 34, 65}, {10, 0, -7}, 130, 850));
    add(mk("tap_gonogo_errors", "tap", "TAP / KiTAP", "Attention & Vitesse",
           "Go/No-Go (Erreurs totales)", "err", false, 1.2, 1.3,
           {3.0, 1.2, -0.3, 0, 0.3, 0.8, 1.6}, {0.4, 0, -0.3}, 0, 30));
    add(mk("tap_divided_omissions", "tap", "TAP / KiTAP", "Attention & Vitesse",
           "Attention divisée (Omissions)", "omiss", false, 1.5, 1.4,
           {3.5, 1.5, -0.3, 0, 0.5, 1.2, 2.4}, {0.5, 0, -0.4}, 0, 30));

    // 2. CPT-3 (Attention soutenue & vigilance)
    add(mk("cpt3_dprime", "cpt3", "CPT-3", "Attention & Vitesse",
           "Détectabilité (d')", "d'", true, 3.25, 0.65,
           {-0.95, -0.35, 0.15, 0, -0.15, -0.38, -0.68}, {-0.20, 0, 0.18}, 0.1, 5.0));
    add(mk("cpt3_omissions_pct", "cpt3", "CPT-3", "Attention & Vitesse",
           "Taux d'omissions", "%", false, 1.4, 1.5,
           {4.2, 1.6, -0.3, 0, 0.4, 1.1, 2.3}, {0.4, 0, -0.3}, 0, 100));
    add(mk("cpt3_commissions_pct", "cpt3", "CPT-3", "Attention & Vitesse",
           "Taux de commissions (impulsivité)", "%", false, 14.0, 7.5,
           {16.0, 7.0, 1.5, 0, -1.5, -1.0, 2.5}, {2.0, 0, -1.5}, 0, 100));
    add(mk("cpt3_hrt_ms", "cpt3", "CPT-3", "Attention & Vitesse",
           "Temps de réaction moyen (HRT)", "ms", false, 385.0, 48.0,
           {115, 35, -15, 0, 20, 48, 82}, {12, 0, -10}, 180, 1000));
    add(mk("cpt3_hrtsd_ms", "cpt3", "CPT-3", "Attention & Vitesse",
           "Variabilité intra-individuelle (HRT SD)", "ms", false, 72.0, 20.0,
           {55, 20, -6, 0, 8, 22, 42}, {6, 0, -5}, 15, 350));

    // 3. d2-R (Attention sélective par barrage)
    add(mk("d2r_cct", "d2r", "d2-R", "Attention & Vitesse",
           "Capacité de Concentration (CCT)", "pts", true, 165.0, 32.0,
           {-72, -22, 12, 0, -14, -36, -62}, {-14, 0, 12}, 20, 300));
    add(mk("d2r_bzo", "d2r", "d2-R", "Attention & Vitesse",
           "Objets traités (BZO)", "items", true, 180.0, 34.0,
           {-70, -20, 14, 0, -15, -38, -64}, {-12, 0, 10}, 25, 320));
    add(mk("d2r_err_pct", "d2r", "d2-R", "Attention & Vitesse",
           "Pourcentage d'erreurs (E%)", "%", false, 6.2, 3.8,
           {6.5, 2.2, -0.6, 0, 0.7, 1.8, 3.4}, {1.2, 0, -0.9}, 0, 80));

    // 4. PASAT (Vitesse de traitement & Mémoire de travail auditive)
    add(mk("pasat_correct_pct", "pasat", "PASAT", "Mémoire de Travail",
           "Réponses correctes (cadence 3s)", "%", true, 78.0, 13.0,
           {-24, -8, 4, 0, -4, -11, -20}, {-8, 0, 7}, 5, 100));
    add(mk("pasat_dyads", "pasat", "PASAT", "Mémoire de Travail",
           "Indice de dyades consécutives", "%", true, 66.0, 16.0,
           {-26, -10, 5, 0, -5, -13, -22}, {-9, 0, 8}, 0, 100));

    // 5. Test de Stroop (Inhibition)
    add(mk("stroop_denom_s", "stroop", "Test de Stroop", "Fonctions Exécutives",
           "Dénomination couleurs (24 items)", "s", false, 13.5, 2.6,
           {7.5, 2.2, -1.0, 0, 1.2, 2.8, 5.2}, {1.2, 0, -0.9}, 6, 80));
    add(mk("stroop_interf_s", "stroop", "Test de Stroop", "Fonctions Exécutives",
           "Interférence couleur-mot (24 items)", "s", false, 23.8, 5.2,
           {15.0, 4.5, -2.0, 0, 2.8, 6.8, 12.5}, {2.8, 0, -2.0}, 10, 120));
    add(mk("stroop_cost_s", "stroop", "Test de Stroop", "Fonctions Exécutives",
           "Coût d'interférence (I − D)", "s", false, 10.3, 4.0,
           {8.0, 2.5, -1.0, 0, 1.8, 4.2, 7.8}, {1.8, 0, -1.3}, 0, 80));
    add(mk("stroop_errors", "stroop", "Test de Stroop", "Fonctions Exécutives",
           "Erreurs non corrigées (Interférence)", "err", false, 0.7, 1.0,
           {2.2, 0.8, -0.2, 0, 0.3, 0.7, 1.3}, {0.4, 0, -0.3}, 0, 24));

    // 6. Trail Making Test (TMT-A & TMT-B)
    add(mk("tmt_a_s", "tmt", "Trail Making Test", "Attention & Vitesse",
           "TMT-A (Temps total)", "s", false, 28.5, 8.2,
           {24.0, 6.0, -3.5, 0, 5.5, 13.5, 26.0}, {4.5, 0, -3.0}, 10, 180));
    add(mk("tmt_b_s", "tmt", "Trail Making Test", "Fonctions Exécutives",
           "TMT-B (Temps total)", "s", false, 64.0, 18.5,
           {58.0, 14.0, -8.0, 0, 12.0, 32.0, 64.0}, {14.0, 0, -9.0}, 20, 360));
    add(mk("tmt_ba_s", "tmt", "Trail Making Test", "Fonctions Exécutives",
           "TMT B − A (Coût de flexibilité)", "s", false, 35.5, 14.5,
           {35.0, 9.0, -4.5, 0, 7.0, 19.0, 38.0}, {10.0, 0, -6.5}, 5, 260));
    add(mk("tmt_b_errors", "tmt", "Trail Making Test", "Fonctions Exécutives",
           "TMT-B Erreurs de séquençage", "err", false, 0.6, 0.9,
           {2.2, 0.8, -0.2, 0, 0.3, 0.7, 1.4}, {0.4, 0, -0.3}, 0, 20));

    // 7. Fluences Verbales (60s)
    add(mk("flu_phon", "fluences", "Fluences Verbales", "Fonctions Exécutives",
           "Fluence Phonémique (60s)", "mots", true, 16.5, 4.2,
           {-7.5, -2.5, 0.8, 0, -0.5, -1.8, -3.5}, {-3.2, 0, 2.8}, 2, 40));
    add(mk("flu_sem", "fluences", "Fluences Verbales", "Langage",
           "Fluence Catégorielle / Sémantique (60s)", "mots", true, 23.0, 5.0,
           {-8.5, -2.5, 1.2, 0, -1.0, -3.2, -5.8}, {-3.0, 0, 2.5}, 3, 50));
    add(mk("flu_persev", "fluences", "Fluences Verbales", "Fonctions Exécutives",
           "Persévérations & Intrusions", "err", false, 0.8, 1.0,
           {1.5, 0.5, -0.2, 0, 0.2, 0.5, 1.0}, {0.3, 0, -0.2}, 0, 20));

    // 8. Wisconsin Card Sorting Test (WCST-64)
    add(mk("wcst_categories", "wcst", "Wisconsin (WCST)", "Fonctions Exécutives",
           "Catégories complétées (/6)", "cat", true, 4.4, 1.2,
           {-1.4, -0.4, 0.3, 0, -0.3, -0.8, -1.5}, {-0.6, 0, 0.5}, 0, 6));
    add(mk("wcst_persev_err", "wcst", "Wisconsin (WCST)", "Fonctions Exécutives",
           "Erreurs persévératives", "err", false, 8.2, 4.5,
           {7.5, 2.5, -1.2, 0, 1.5, 3.8, 7.2}, {2.5, 0, -1.8}, 0, 55));
    add(mk("wcst_total_err", "wcst", "Wisconsin (WCST)", "Fonctions Exécutives",
           "Erreurs totales (/64)", "err", false, 15.0, 7.2,
           {12.0, 4.0, -2.0, 0, 2.5, 6.2, 11.5}, {4.0, 0, -3.0}, 0, 64));
    add(mk("wcst_set_loss", "wcst", "Wisconsin (WCST)", "Fonctions Exécutives",
           "Échecs de maintien du set", "err", false, 0.6, 0.8,
           {1.2, 0.4, -0.1, 0, 0.2, 0.5, 0.9}, {0.2, 0, -0.2}, 0, 12));

    // 9. Empan de Corsi (Mémoire de travail visuo-spatiale)
    add(mk("corsi_fwd_span", "corsi", "Empan de Corsi", "Mémoire de Travail",
           "Empan visuo-spatial Endroit", "blocs", true, 5.8, 1.0,
           {-1.3, -0.3, 0.3, 0, -0.3, -0.7, -1.2}, {-0.4, 0, 0.3}, 2, 9));
    add(mk("corsi_bwd_span", "corsi", "Empan de Corsi", "Mémoire de Travail",
           "Empan visuo-spatial Envers", "blocs", true, 5.2, 1.05,
           {-1.5, -0.4, 0.3, 0, -0.35, -0.85, -1.4}, {-0.45, 0, 0.35}, 2, 9));
    add(mk("corsi_total_score", "corsi", "Empan de Corsi", "Mémoire de Travail",
           "Score cumulé (Endroit + Envers)", "pts", true, 16.5, 3.2,
           {-4.5, -1.2, 1.0, 0, -1.0, -2.5, -4.2}, {-1.2, 0, 1.0}, 2, 32));

    // 10. CVLT (Mémoire épisodique verbale)
    add(mk("cvlt_r1_r5", "cvlt", "CVLT", "Mémoire Épisodique",
           "Total Apprentissage R1–R5 (/80)", "mots", true, 56.0, 8.8,
           {-16.0, -4.0, 3.5, 0, -3.5, -9.0, -15.5}, {-4.5, 0, 4.0}, 10, 80));
    add(mk("cvlt_r1", "cvlt", "CVLT", "Mémoire Épisodique",
           "Rappel Immédiat Essai 1 (/16)", "mots", true, 7.6, 1.9,
           {-2.2, -0.6, 0.5, 0, -0.5, -1.2, -2.1}, {-0.7, 0, 0.6}, 1, 16));
    add(mk("cvlt_r5", "cvlt", "CVLT", "Mémoire Épisodique",
           "Rappel Essai 5 (/16)", "mots", true, 13.4, 2.0,
           {-3.2, -0.8, 0.6, 0, -0.7, -1.9, -3.4}, {-0.9, 0, 0.7}, 2, 16));
    add(mk("cvlt_rlct", "cvlt", "CVLT", "Mémoire Épisodique",
           "Rappel Libre Court Terme (/16)", "mots", true, 11.8, 2.5,
           {-3.2, -0.8, 0.7, 0, -0.8, -2.2, -3.8}, {-1.0, 0, 0.8}, 1, 16));
    add(mk("cvlt_rllt", "cvlt", "CVLT", "Mémoire Épisodique",
           "Rappel Libre Long Terme (/16)", "mots", true, 12.2, 2.5,
           {-3.4, -0.9, 0.7, 0, -0.9, -2.4, -4.1}, {-1.1, 0, 0.9}, 1, 16));
    add(mk("cvlt_rilt", "cvlt", "CVLT", "Mémoire Épisodique",
           "Rappel Indicé Long Terme (/16)", "mots", true, 13.2, 2.1,
           {-2.8, -0.7, 0.5, 0, -0.7, -1.9, -3.4}, {-0.8, 0, 0.7}, 2, 16));
    add(mk("cvlt_recog_hits", "cvlt", "CVLT", "Mémoire Épisodique",
           "Reconnaissance — Cibles (/16)", "mots", true, 15.1, 1.1,
           {-1.4, -0.3, 0.2, 0, -0.3, -0.8, -1.6}, {-0.3, 0, 0.2}, 4, 16));
    add(mk("cvlt_intrusions", "cvlt", "CVLT", "Mémoire Épisodique",
           "Intrusions totales", "err", false, 1.8, 2.0,
           {2.5, 0.8, -0.3, 0, 0.4, 1.1, 2.2}, {0.5, 0, -0.4}, 0, 30));

    // 11. Figure Complexe de Rey-Osterrieth (FCR)
    add(mk("fcr_copy_score", "fcr", "Figure de Rey (FCR)", "Visuo-Spatial & Praxies",
           "Score de Copie (/36)", "pts", true, 33.8, 2.2,
           {-7.5, -1.5, 0.6, 0, -0.5, -1.6, -3.2}, {-1.2, 0, 0.8}, 8, 36));
    add(mk("fcr_copy_time", "fcr", "Figure de Rey (FCR)", "Visuo-Spatial & Praxies",
           "Temps de Copie", "s", false, 155.0, 42.0,
           {90, 25, -15, 0, 15, 38, 68}, {20, 0, -14}, 40, 600));
    add(mk("fcr_recall_score", "fcr", "Figure de Rey (FCR)", "Mémoire Épisodique",
           "Rappel Différé (/36)", "pts", true, 22.8, 5.4,
           {-7.0, -1.5, 1.8, 0, -2.0, -5.2, -8.5}, {-2.2, 0, 2.0}, 2, 36));

    // 12. Batteries d'évaluation des Praxies (Mahieux / Peigneux)
    add(mk("prax_ideomotor", "praxies", "Praxies (Mahieux/Peigneux)", "Visuo-Spatial & Praxies",
           "Praxies Idéomotrices (Symboliques & Mimes /20)", "pts", true, 19.2, 1.0,
           {-2.0, -0.4, 0.2, 0, -0.1, -0.5, -1.1}, {-0.3, 0, 0.2}, 6, 20));
    add(mk("prax_imitation", "praxies", "Praxies (Mahieux/Peigneux)", "Visuo-Spatial & Praxies",
           "Imitation gestes sans signification (/10)", "pts", true, 9.2, 0.9,
           {-1.6, -0.3, 0.2, 0, -0.2, -0.6, -1.2}, {-0.3, 0, 0.2}, 2, 10));
    add(mk("prax_construct", "praxies", "Praxies (Mahieux/Peigneux)", "Visuo-Spatial & Praxies",
           "Praxies Constructives & Bucco-faciales (/10)", "pts", true, 9.4, 0.85,
           {-1.8, -0.3, 0.2, 0, -0.1, -0.5, -1.1}, {-0.3, 0, 0.2}, 2, 10));
    add(mk("prax_total", "praxies", "Praxies (Mahieux/Peigneux)", "Visuo-Spatial & Praxies",
           "Score Global Praxies (/40)", "pts", true, 37.8, 2.1,
           {-5.2, -1.0, 0.5, 0, -0.4, -1.5, -3.2}, {-0.8, 0, 0.5}, 10, 40));

    // 13. BDAE (Langage & Aphasie)
    add(mk("bdae_comprehension", "bdae", "BDAE", "Langage",
           "Compréhension orale (/20)", "pts", true, 19.3, 0.9,
           {-1.8, -0.4, 0.2, 0, -0.1, -0.4, -0.9}, {-0.4, 0, 0.3}, 4, 20));
    add(mk("bdae_naming", "bdae", "BDAE", "Langage",
           "Dénomination (/20)", "pts", true, 19.1, 1.1,
           {-2.4, -0.5, 0.2, 0, -0.1, -0.6, -1.3}, {-0.6, 0, 0.4}, 4, 20));
    add(mk("bdae_repetition", "bdae", "BDAE", "Langage",
           "Répétition mots & phrases (/16)", "pts", true, 15.4, 0.8,
           {-1.5, -0.3, 0.1, 0, -0.1, -0.3, -0.8}, {-0.3, 0, 0.2}, 2, 16));
    add(mk("bdae_readwrite", "bdae", "BDAE", "Langage",
           "Lecture & Écriture (/14)", "pts", true, 13.4, 0.9,
           {-2.5, -0.5, 0.2, 0, -0.1, -0.4, -0.9}, {-0.7, 0, 0.3}, 2, 14));
    add(mk("bdae_severity", "bdae", "BDAE", "Langage",
           "Échelle de Sévérité BDAE (0–5)", "niv", true, 4.9, 0.3,
           {-0.2, 0, 0, 0, 0, -0.1, -0.2}, {0, 0, 0}, 0, 5));

    // 14. Mini-SEA (Cognition Sociale)
    add(mk("minisea_fauxpas", "minisea", "Mini-SEA", "Cognition Sociale",
           "Test des Faux-Pas (/15)", "pts", true, 13.1, 1.5,
           {-2.8, -0.8, 0.3, 0, -0.2, -0.7, -1.3}, {-0.6, 0, 0.5}, 2, 15));
    add(mk("minisea_emotions", "minisea", "Mini-SEA", "Cognition Sociale",
           "Reconnaissance Émotions Faciales (/15)", "pts", true, 12.4, 1.4,
           {-2.2, -0.6, 0.4, 0, -0.3, -0.9, -1.6}, {-0.4, 0, 0.3}, 2, 15));
    add(mk("minisea_total", "minisea", "Mini-SEA", "Cognition Sociale",
           "Score Composite Mini-SEA (/30)", "pts", true, 25.5, 2.3,
           {-4.8, -1.4, 0.6, 0, -0.5, -1.5, -2.8}, {-1.0, 0, 0.8}, 4, 30));

    // 15. TOMM (Validité de la performance)
    add(mk("tomm_t1", "tomm", "TOMM", "Validité de Performance",
           "TOMM Essai 1 (/50)", "pts", true, 46.8, 3.0,
           {-2.5, -0.5, 0.5, 0, -0.2, -0.8, -1.8}, {-0.5, 0, 0.3}, 10, 50, true, 40.0));
    add(mk("tomm_t2", "tomm", "TOMM", "Validité de Performance",
           "TOMM Essai 2 (/50)", "pts", true, 49.4, 1.2,
           {-0.8, -0.2, 0.1, 0, -0.1, -0.3, -0.6}, {-0.2, 0, 0.1}, 10, 50, true, 45.0));
    add(mk("tomm_retention", "tomm", "TOMM", "Validité de Performance",
           "TOMM Rétention (/50)", "pts", true, 49.3, 1.3,
           {-0.8, -0.2, 0.1, 0, -0.1, -0.3, -0.7}, {-0.2, 0, 0.1}, 10, 50, true, 45.0));

    // 16. Intelligence type WAIS-5 (Indices normalisés M=100, SD=15)
    add(mk("wais_icv", "wais5", "Échelle Intelligence (WAIS-5)", "Efficience Intellectuelle",
           "ICV — Compréhension Verbale", "QI", true, 100.0, 15.0,
           {0, 0, 0, 0, 0, 0, 0}, {-5, 0, 5}, 45, 155));
    add(mk("wais_ivs", "wais5", "Échelle Intelligence (WAIS-5)", "Efficience Intellectuelle",
           "IVS — Indice Visuo-Spatial", "QI", true, 100.0, 15.0,
           {0, 0, 0, 0, 0, 0, 0}, {-3, 0, 3}, 45, 155));
    add(mk("wais_irf", "wais5", "Échelle Intelligence (WAIS-5)", "Efficience Intellectuelle",
           "IRF — Raisonnement Fluide", "QI", true, 100.0, 15.0,
           {0, 0, 0, 0, 0, 0, 0}, {-4, 0, 4}, 45, 155));
    add(mk("wais_imt", "wais5", "Échelle Intelligence (WAIS-5)", "Efficience Intellectuelle",
           "IMT — Mémoire de Travail", "QI", true, 100.0, 15.0,
           {0, 0, 0, 0, 0, 0, 0}, {-3, 0, 3}, 45, 155));
    add(mk("wais_ivt", "wais5", "Échelle Intelligence (WAIS-5)", "Efficience Intellectuelle",
           "IVT — Vitesse de Traitement", "QI", true, 100.0, 15.0,
           {0, 0, 0, 0, 0, 0, 0}, {-2, 0, 2}, 45, 155));
    add(mk("wais_qit", "wais5", "Échelle Intelligence (WAIS-5)", "Efficience Intellectuelle",
           "QIT — Quotient Intellectuel Total estimé", "QI", true, 100.0, 15.0,
           {0, 0, 0, 0, 0, 0, 0}, {-4, 0, 4}, 45, 155));
}

} // namespace nps
