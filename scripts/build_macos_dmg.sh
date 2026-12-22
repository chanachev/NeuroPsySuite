#!/usr/bin/env bash
# Copyright 2026 Alex CHANACHEV
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="${1:-1.0.0}"
BUILD_DIR="$ROOT_DIR/build_macos"
APP_DIR="$BUILD_DIR/NeuroPsySuite.app"
DMG_STAGE="$BUILD_DIR/dmg_stage"
DMG_OUT="$ROOT_DIR/NeuroPsySuite-v${VERSION}-macOS-Universal.dmg"

rm -rf "$BUILD_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources" "$DMG_STAGE"

echo "[1/6] Integration des ressources Web dans src/embedded_ui.hpp..."
python3 - <<'PY'
from pathlib import Path

files = [
    ("web/index.html", "EMBEDDED_INDEX_HTML"),
    ("web/styles.css", "EMBEDDED_STYLES_CSS"),
    ("web/app.js", "EMBEDDED_APP_JS"),
    ("web/tests_part1.js", "EMBEDDED_TESTS_PART1_JS"),
    ("web/tests_part2.js", "EMBEDDED_TESTS_PART2_JS"),
]

lines = [
    "// Copyright 2026 Alex CHANACHEV",
    "#pragma once",
    "#include <string_view>",
    "namespace nps {",
]
for rel, name in files:
    data = Path(rel).read_bytes()
    arr = f"{name}_DATA"
    lines.append(f"static constexpr unsigned char {arr}[] = {{")
    for i in range(0, len(data), 24):
        chunk = ",".join(str(b) for b in data[i:i+24])
        lines.append(chunk + ",")
    lines.append("0")
    lines.append("};")
    lines.append(f"static const std::string_view {name}(reinterpret_cast<const char*>({arr}), {len(data)});")
lines.append("} // namespace nps")
Path("src/embedded_ui.hpp").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("src/embedded_ui.hpp genere avec succes.")
PY

echo "[2/6] Generation de l'icone macOS Retina (AppIcon.icns)..."
ICON_PNG="$BUILD_DIR/icon_1024.png"
python3 - "$ICON_PNG" <<'PY'
import sys, zlib, struct, math

W = H = 1024
buf = bytearray(W * H * 4)

def dist_seg(px, py, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    l2 = dx*dx + dy*dy
    t = max(0.0, min(1.0, ((px - x1)*dx + (py - y1)*dy) / l2)) if l2 else 0.0
    return math.hypot(px - (x1 + t*dx), py - (y1 + t*dy))

segs = [
    (210, 520, 355, 520),
    (355, 520, 440, 300),
    (440, 300, 545, 725),
    (545, 725, 645, 455),
    (645, 455, 815, 455),
]

cx = cy = 512.0
radius = 440.0
corner = 190.0
half = radius - corner

for y in range(H):
    row_off = y * W * 4
    dy_box = max(0.0, abs(y - cy) - half)
    for x in range(W):
        dx_box = max(0.0, abs(x - cx) - half)
        sd = math.hypot(dx_box, dy_box) - corner
        if sd > 1.5:
            continue
        alpha = max(0.0, min(1.0, 0.5 - sd))
        t = (x + y) / (2.0 * W)
        r = 15 + (29 - 15) * t
        g = 118 + (78 - 118) * t
        b = 110 + (216 - 110) * t

        # Subtle inner ring
        ring_d = abs(math.hypot(x - cx, y - cy) - 315.0)
        if ring_d < 14.0:
            w = max(0.0, min(1.0, (14.0 - ring_d) / 6.0)) * 0.25
            r = r * (1 - w) + 255 * w
            g = g * (1 - w) + 255 * w
            b = b * (1 - w) + 255 * w

        # Crisp white neuro-waveform
        md = min(dist_seg(x, y, *s) for s in segs)
        if md < 28.0:
            w = max(0.0, min(1.0, (28.0 - md) / 4.0))
            r = r * (1 - w) + 255 * w
            g = g * (1 - w) + 255 * w
            b = b * (1 - w) + 255 * w

        off = row_off + x * 4
        buf[off] = int(r)
        buf[off + 1] = int(g)
        buf[off + 2] = int(b)
        buf[off + 3] = int(alpha * 255)

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

raw = bytearray()
for y in range(H):
    raw.append(0)
    raw.extend(buf[y*W*4:(y+1)*W*4])

png = b"\x89PNG\r\n\x1a\n"
png += chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(bytes(raw), 6))
png += chunk(b"IEND", b"")
with open(sys.argv[1], "wb") as f:
    f.write(png)
PY

ICONSET="$BUILD_DIR/AppIcon.iconset"
mkdir -p "$ICONSET"
for sz in 16 32 128 256 512; do
  sips -z "$sz" "$sz" "$ICON_PNG" --out "$ICONSET/icon_${sz}x${sz}.png" >/dev/null
  sz2=$((sz * 2))
  sips -z "$sz2" "$sz2" "$ICON_PNG" --out "$ICONSET/icon_${sz}x${sz}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP_DIR/Contents/Resources/AppIcon.icns"

echo "[3/6] Compilation Universal macOS (arm64 Apple Silicon + x86_64 Intel)..."
COMMON_CPP=(
  src/main.cpp
  src/normative_db.cpp
  src/patient_store.cpp
  src/local_agent.cpp
  src/http_server.cpp
)

compile_arch() {
  local ARCH="$1"
  local OUT_BIN="$BUILD_DIR/NeuroPsySuite_${ARCH}"
  echo "  -> Compilation architecture ${ARCH}..."
  clang++ -std=c++20 -O2 -arch "$ARCH" -mmacosx-version-min=12.0 \
    -Wall -Wextra -Wno-unused-parameter -Isrc \
    -c src/macos_window.mm -ObjC++ -fobjc-arc -o "$BUILD_DIR/macos_window_${ARCH}.o"
  clang++ -std=c++20 -O2 -arch "$ARCH" -mmacosx-version-min=12.0 \
    -Wall -Wextra -Wno-unused-parameter -Isrc \
    "${COMMON_CPP[@]}" "$BUILD_DIR/macos_window_${ARCH}.o" \
    -framework Cocoa -framework WebKit -lpthread \
    -o "$OUT_BIN"
}

compile_arch arm64
compile_arch x86_64

lipo -create "$BUILD_DIR/NeuroPsySuite_arm64" "$BUILD_DIR/NeuroPsySuite_x86_64" \
  -output "$APP_DIR/Contents/MacOS/NeuroPsySuite"
chmod +x "$APP_DIR/Contents/MacOS/NeuroPsySuite"
lipo -info "$APP_DIR/Contents/MacOS/NeuroPsySuite"

echo "[4/6] Creation Info.plist et signature ad-hoc du bundle NeuroPsySuite.app..."
cat > "$APP_DIR/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>NeuroPsySuite</string>
  <key>CFBundleDisplayName</key>
  <string>NeuroPsySuite</string>
  <key>CFBundleIdentifier</key>
  <string>com.alexchanachev.neuropsysuite</string>
  <key>CFBundleVersion</key>
  <string>${VERSION}</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>NeuroPsySuite</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSHumanReadableCopyright</key>
  <string>Copyright 2026 Alex CHANACHEV</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
EOF

codesign --force --deep --sign - "$APP_DIR"

echo "[5/6] Verification bout-en-bout du binaire macOS..."
"$APP_DIR/Contents/MacOS/NeuroPsySuite" --headless-port 18424 &
NPS_PID=$!
trap 'kill $NPS_PID 2>/dev/null || true' EXIT
sleep 1

curl -sf http://127.0.0.1:18424/api/health | grep -q '"metrics_count":64'
curl -sf http://127.0.0.1:18424/ | grep -q 'Copyright 2026 Alex CHANACHEV'
curl -sf http://127.0.0.1:18424/api/patients | grep -q 'PAT-DEMO01'
curl -sf "http://127.0.0.1:18424/api/norms?age=54&nsc=3" | grep -q 'wais_qit'
curl -sf -X POST -H "Content-Type: application/json" \
  -d '{"patient_id":"PAT-DEMO01","llm":{"enabled":false}}' \
  http://127.0.0.1:18424/api/agent/report | grep -q 'Syndrome dysexécutif'
curl -sf "http://127.0.0.1:18424/api/export/html?patient_id=PAT-DEMO01" | grep -q 'Copyright 2026 Alex CHANACHEV'
kill $NPS_PID 2>/dev/null || true
wait $NPS_PID 2>/dev/null || true
trap - EXIT
echo "Verification macOS reussie a 100% !"

echo "[6/6] Packaging de l'image disque macOS (.dmg)..."
cp -R "$APP_DIR" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"
cp "$ROOT_DIR/README.md" "$DMG_STAGE/"
cp "$ROOT_DIR/LICENSE.txt" "$DMG_STAGE/"

rm -f "$DMG_OUT"
hdiutil create -volname "NeuroPsySuite" \
  -srcfolder "$DMG_STAGE" \
  -ov -format UDZO \
  "$DMG_OUT"

ls -lh "$DMG_OUT"
echo "SUCCES ! Image macOS DMG generee : $DMG_OUT"
