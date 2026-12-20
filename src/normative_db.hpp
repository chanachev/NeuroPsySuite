// Copyright 2026 Alex CHANACHEV
#pragma once
#include <string>
#include <vector>
#include <map>
#include "json_mini.hpp"

namespace nps {

struct NormMetricSpec {
    std::string id;
    std::string test_id;
    std::string test_name;
    std::string domain;
    std::string label;
    std::string unit;
    bool higher_is_better = true;
    bool is_validity = false;
    double validity_cutoff = 0.0;
    // Base norms for Adult 30-44 NSC 2
    double base_mean = 0.0;
    double base_sd = 1.0;
    // Age multipliers/offsets across 7 brackets:
    // 0: 6-11, 1: 12-17, 2: 18-29, 3: 30-44, 4: 45-59, 5: 60-74, 6: 75-90
    double age_mean_delta[7] = {0, 0, 0, 0, 0, 0, 0};
    double age_sd_mult[7] = {1.25, 1.1, 0.95, 1.0, 1.05, 1.2, 1.35};
    // Education (NSC 1, 2, 3) mean adjustment relative to NSC 2
    double nsc_delta[3] = {0, 0, 0};
    double min_valid = -1e9;
    double max_valid = 1e9;
};

struct NormLookup {
    double mean = 0.0;
    double sd = 1.0;
    std::string age_bracket;
    int nsc = 2;
    bool overridden = false;
};

struct ScoredMetric {
    std::string metric_id;
    std::string test_id;
    std::string test_name;
    std::string domain;
    std::string label;
    std::string unit;
    double raw_value = 0.0;
    double norm_mean = 0.0;
    double norm_sd = 1.0;
    std::string age_bracket;
    int nsc = 2;
    double z_score = 0.0;
    double t_score = 50.0;
    int scaled_score = 10;
    int iq_score = 100;
    double percentile = 50.0;
    std::string classification;
    std::string severity; // "superior", "normal", "low_avg", "borderline", "impaired", "severe", "validity_ok", "validity_alert"
    bool higher_is_better = true;
    bool is_validity = false;

    Json to_json() const;
};

class NormativeDB {
public:
    NormativeDB();

    static int age_to_bracket_index(int age);
    static std::string bracket_label(int idx);
    static double z_to_percentile(double z);

    const std::vector<NormMetricSpec>& specs() const { return specs_; }
    const NormMetricSpec* find_spec(const std::string& metric_id) const;

    NormLookup lookup(const std::string& metric_id, int age, int nsc) const;
    ScoredMetric evaluate(const std::string& metric_id, double raw_value, int age, int nsc) const;

    bool set_override(const std::string& metric_id, int age_bracket_idx, int nsc, double mean, double sd);
    void clear_override(const std::string& metric_id, int age_bracket_idx, int nsc);
    void load_overrides(const std::string& path);
    void save_overrides(const std::string& path) const;

    Json export_catalog_json(int age, int nsc) const;
    std::string export_csv(int age, int nsc) const;

private:
    std::vector<NormMetricSpec> specs_;
    std::map<std::string, size_t> index_;
    // key: metric_id + "|" + bracket_idx + "|" + nsc -> {mean, sd}
    std::map<std::string, std::pair<double, double>> overrides_;

    void add(const NormMetricSpec& s);
    void init_norms();
};

} // namespace nps
