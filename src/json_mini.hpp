// Copyright 2026 Alex CHANACHEV
#pragma once
#include <string>
#include <vector>
#include <map>
#include <cmath>
#include <sstream>
#include <iomanip>
#include <cctype>
#include <stdexcept>

namespace nps {

struct Json {
    enum Type { Null, Bool, Number, String, Array, Object };
    Type type = Null;
    bool bval = false;
    double nval = 0.0;
    std::string sval;
    std::vector<Json> aval;
    std::map<std::string, Json> oval;

    Json() : type(Null) {}
    Json(std::nullptr_t) : type(Null) {}
    Json(bool b) : type(Bool), bval(b) {}
    Json(int n) : type(Number), nval(static_cast<double>(n)) {}
    Json(double n) : type(Number), nval(std::isfinite(n) ? n : 0.0) {}
    Json(const char* s) : type(String), sval(s ? s : "") {}
    Json(const std::string& s) : type(String), sval(s) {}

    static Json array() { Json j; j.type = Array; return j; }
    static Json object() { Json j; j.type = Object; return j; }

    void push_back(const Json& v) {
        if (type != Array) type = Array;
        aval.push_back(v);
    }

    Json& operator[](const std::string& k) {
        if (type != Object) type = Object;
        return oval[k];
    }

    const Json* get(const std::string& k) const {
        if (type != Object) return nullptr;
        auto it = oval.find(k);
        return it == oval.end() ? nullptr : &it->second;
    }

    std::string str(const std::string& k, const std::string& def = "") const {
        auto* v = get(k);
        if (!v) return def;
        if (v->type == String) return v->sval;
        if (v->type == Number) {
            std::ostringstream oss;
            oss << v->nval;
            return oss.str();
        }
        return def;
    }

    double num(const std::string& k, double def = 0.0) const {
        auto* v = get(k);
        if (!v) return def;
        if (v->type == Number) return v->nval;
        if (v->type == String) {
            try { return std::stod(v->sval); } catch (...) { return def; }
        }
        return def;
    }

    int integer(const std::string& k, int def = 0) const {
        return static_cast<int>(std::llround(num(k, static_cast<double>(def))));
    }

    bool boolean(const std::string& k, bool def = false) const {
        auto* v = get(k);
        if (!v) return def;
        if (v->type == Bool) return v->bval;
        return def;
    }

    static std::string escape(const std::string& s) {
        std::string out;
        out.reserve(s.size() + 8);
        for (unsigned char c : s) {
            switch (c) {
                case '\"': out += "\\\""; break;
                case '\\': out += "\\\\"; break;
                case '\b': out += "\\b"; break;
                case '\f': out += "\\f"; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                default:
                    if (c < 0x20) {
                        char buf[8];
                        snprintf(buf, sizeof(buf), "\\u%04x", c);
                        out += buf;
                    } else {
                        out.push_back(static_cast<char>(c));
                    }
            }
        }
        return out;
    }

    std::string dump() const {
        std::ostringstream oss;
        dump_to(oss);
        return oss.str();
    }

    void dump_to(std::ostringstream& oss) const {
        switch (type) {
            case Null: oss << "null"; break;
            case Bool: oss << (bval ? "true" : "false"); break;
            case Number: {
                if (!std::isfinite(nval)) { oss << "0"; break; }
                if (std::fabs(nval - std::round(nval)) < 1e-9 && std::fabs(nval) < 1e12) {
                    oss << static_cast<long long>(std::llround(nval));
                } else {
                    oss << std::setprecision(6) << nval;
                }
                break;
            }
            case String: oss << '\"' << escape(sval) << '\"'; break;
            case Array: {
                oss << '[';
                for (size_t i = 0; i < aval.size(); ++i) {
                    if (i > 0) oss << ',';
                    aval[i].dump_to(oss);
                }
                oss << ']';
                break;
            }
            case Object: {
                oss << '{';
                bool first = true;
                for (const auto& kv : oval) {
                    if (!first) oss << ',';
                    first = false;
                    oss << '\"' << escape(kv.first) << "\":";
                    kv.second.dump_to(oss);
                }
                oss << '}';
                break;
            }
        }
    }

    static Json parse(const std::string& input) {
        size_t pos = 0;
        return parse_value(input, pos);
    }

private:
    static void skip_ws(const std::string& s, size_t& pos) {
        while (pos < s.size() && (s[pos] == ' ' || s[pos] == '\t' || s[pos] == '\n' || s[pos] == '\r')) ++pos;
    }

    static std::string parse_string(const std::string& s, size_t& pos) {
        if (pos >= s.size() || s[pos] != '\"') return "";
        ++pos;
        std::string out;
        while (pos < s.size()) {
            char c = s[pos++];
            if (c == '\"') return out;
            if (c == '\\' && pos < s.size()) {
                char e = s[pos++];
                switch (e) {
                    case '\"': out.push_back('\"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        if (pos + 4 <= s.size()) {
                            unsigned int cp = 0;
                            for (int i = 0; i < 4; ++i) {
                                char h = s[pos + i];
                                cp <<= 4;
                                if (h >= '0' && h <= '9') cp |= (h - '0');
                                else if (h >= 'a' && h <= 'f') cp |= (h - 'a' + 10);
                                else if (h >= 'A' && h <= 'F') cp |= (h - 'A' + 10);
                            }
                            pos += 4;
                            if (cp < 0x80) out.push_back(static_cast<char>(cp));
                            else if (cp < 0x800) {
                                out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
                                out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
                            } else {
                                out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
                                out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
                                out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
                            }
                        }
                        break;
                    }
                    default: out.push_back(e); break;
                }
            } else {
                out.push_back(c);
            }
        }
        return out;
    }

    static Json parse_value(const std::string& s, size_t& pos) {
        skip_ws(s, pos);
        if (pos >= s.size()) return Json();
        char c = s[pos];
        if (c == '\"') return Json(parse_string(s, pos));
        if (c == '{') {
            ++pos;
            Json obj = Json::object();
            skip_ws(s, pos);
            if (pos < s.size() && s[pos] == '}') { ++pos; return obj; }
            while (pos < s.size()) {
                skip_ws(s, pos);
                std::string k = parse_string(s, pos);
                skip_ws(s, pos);
                if (pos < s.size() && s[pos] == ':') ++pos;
                obj[k] = parse_value(s, pos);
                skip_ws(s, pos);
                if (pos < s.size() && s[pos] == ',') { ++pos; continue; }
                if (pos < s.size() && s[pos] == '}') { ++pos; break; }
                break;
            }
            return obj;
        }
        if (c == '[') {
            ++pos;
            Json arr = Json::array();
            skip_ws(s, pos);
            if (pos < s.size() && s[pos] == ']') { ++pos; return arr; }
            while (pos < s.size()) {
                arr.push_back(parse_value(s, pos));
                skip_ws(s, pos);
                if (pos < s.size() && s[pos] == ',') { ++pos; continue; }
                if (pos < s.size() && s[pos] == ']') { ++pos; break; }
                break;
            }
            return arr;
        }
        if (s.compare(pos, 4, "true") == 0) { pos += 4; return Json(true); }
        if (s.compare(pos, 5, "false") == 0) { pos += 5; return Json(false); }
        if (s.compare(pos, 4, "null") == 0) { pos += 4; return Json(nullptr); }
        size_t start = pos;
        if (s[pos] == '-') ++pos;
        while (pos < s.size() && (std::isdigit(static_cast<unsigned char>(s[pos])) || s[pos] == '.' || s[pos] == 'e' || s[pos] == 'E' || s[pos] == '+' || s[pos] == '-')) {
            if ((s[pos] == '+' || s[pos] == '-') && pos > start && s[pos - 1] != 'e' && s[pos - 1] != 'E') break;
            ++pos;
        }
        try {
            return Json(std::stod(s.substr(start, pos - start)));
        } catch (...) {
            return Json(0.0);
        }
    }
};

} // namespace nps
