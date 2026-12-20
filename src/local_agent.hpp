// Copyright 2026 Alex CHANACHEV
#pragma once
#include <string>
#include <vector>
#include "json_mini.hpp"
#include "patient_store.hpp"

namespace nps {

struct LocalLlmConfig {
    bool enabled = false;
    std::string host = "127.0.0.1";
    int port = 11434; // Ollama default
    std::string model = "llama3.1";
    std::string mode = "ollama"; // "ollama" or "openai_compat" (llama.cpp server)
};

class LocalAgent {
public:
    LocalAgent() = default;

    Json generate_report(const PatientProfile& patient, const LocalLlmConfig& llm_cfg) const;
    Json answer_question(const PatientProfile& patient, const std::string& question, const LocalLlmConfig& llm_cfg) const;
    Json detect_local_llm(const LocalLlmConfig& cfg) const;

private:
    std::string build_structured_context(const PatientProfile& patient) const;
    std::string call_local_llm(const std::string& prompt, const LocalLlmConfig& cfg, std::string& err_out) const;
};

} // namespace nps
