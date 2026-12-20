// Copyright 2026 Alex CHANACHEV
#pragma once
#include <string>
#include <vector>
#include <map>
#include "json_mini.hpp"
#include "normative_db.hpp"

namespace nps {

struct TestRecord {
    std::string test_id;
    std::string test_name;
    std::string timestamp;
    std::string qualitative_note;
    std::map<std::string, double> raw_metrics;
    std::vector<ScoredMetric> scored_metrics;

    Json to_json() const;
};

struct PatientProfile {
    std::string id;
    std::string name;
    int age = 35;
    std::string sex = "F";
    int nsc = 2; // 1 = <Bac, 2 = Bac/CFC, 3 = Supérieur
    std::string handedness = "Droitier";
    std::string referral_reason;
    std::string created_at;
    std::map<std::string, TestRecord> tests; // keyed by test_id (latest run per test)

    Json to_json() const;
};

class PatientStore {
public:
    PatientStore(const NormativeDB& db, const std::string& data_file);

    void load();
    void save() const;

    const std::vector<PatientProfile>& patients() const { return patients_; }
    PatientProfile* find(const std::string& id);
    const PatientProfile* find(const std::string& id) const;

    PatientProfile& create_patient(const std::string& name, int age, const std::string& sex,
                                   int nsc, const std::string& handedness, const std::string& referral);
    bool update_patient(const std::string& id, const std::string& name, int age, const std::string& sex,
                        int nsc, const std::string& handedness, const std::string& referral);
    bool delete_patient(const std::string& id);

    TestRecord record_test(const std::string& patient_id, const std::string& test_id,
                           const std::string& test_name,
                           const std::map<std::string, double>& raw_metrics,
                           const std::string& qualitative_note);
    void rescore_patient(PatientProfile& p) const;
    void seed_demo_patient_if_empty();

    static std::string current_timestamp();

private:
    const NormativeDB& db_;
    std::string data_file_;
    std::vector<PatientProfile> patients_;
};

} // namespace nps
