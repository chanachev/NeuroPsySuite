// Copyright 2026 Alex CHANACHEV
window.NeuroTests = window.NeuroTests || {};

// Shared audio beep helper (millisecond Web Audio API)
window.playTone = function(freq = 660, durationMs = 120, type = 'sine', vol = 0.18) {
  try {
    window._audioCtx = window._audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = window._audioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = vol;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch (e) {}
};

window.speakFr = function(text) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'fr-FR';
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch (e) {}
};

// Cleanup registry when switching views
window._activeCleanup = null;
window.registerCleanup = function(fn) {
  if (typeof window._activeCleanup === 'function') {
    try { window._activeCleanup(); } catch (e) {}
  }
  window._activeCleanup = fn;
};

// Standard normal inverse approximation for CPT-3 d'
function normInv(p) {
  p = Math.max(0.005, Math.min(0.995, p));
  const a1 = -39.6968302866538, a2 = 220.946098424521, a3 = -275.928510446969;
  const a4 = 138.357751867269, a5 = -30.6647980661472, a6 = 2.50662827745924;
  const b1 = -54.4760987982241, b2 = 161.585836858041, b3 = -155.698979859887;
  const b4 = 66.8013118877197, b5 = -13.2806815528857;
  const c1 = -0.00778489400243029, c2 = -0.322396458041136, c3 = -2.40075827716184;
  const c4 = -2.54973253934373, c5 = 4.37466414146497, c6 = 2.93816398269878;
  const d1 = 0.00778469570904146, d2 = 0.32246712907004, d3 = 2.445134137143;
  const d4 = 3.75440866190742;
  const plow = 0.02425, phigh = 1 - plow;
  let q, r;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
           ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }
  if (p <= phigh) {
    q = p - 0.5; r = q * q;
    return (((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q /
           (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
          ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ============================================================================
// 1. TAP / KiTAP (Alerte tonique/phasique, Go/No-Go, Attention divisée)
// ============================================================================
window.NeuroTests.tap = function(container, patient) {
  const isChild = (patient && patient.age < 16);
  const modeTitle = isChild ? "KiTAP — Batterie Attentionnelle Enfant" : "TAP — Test d'Évaluation de l'Attention";
  const st = {
    tonicRts: [], phasicRts: [], gonogoErr: 0, divOmiss: 0,
    phase: 'idle', timer: null, stimTime: 0, awaiting: false, trial: 0, maxTrials: 12,
    isGo: true, divTarget: false, divPrevTone: 0, divGrid: []
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">${modeTitle}</h2>
        <p class="page-desc">Évaluation chronométrique de l'alerte (tonique et phasique), de l'inhibition motrice (Go/No-Go) et de l'attention divisée visuo-auditive. Utilisez la barre <b>ESPACE</b> ou le bouton de réponse.</p>
      </div>
      <span class="pill sev-normal">Mode auto : ${isChild ? 'KiTAP (<16 ans)' : 'TAP Adulte'}</span>
    </div>

    <div class="card">
      <div class="tabs-row">
        <button class="tab-btn active" id="tapTab1">1. Alerte Tonique</button>
        <button class="tab-btn" id="tapTab2">2. Alerte Phasique (son)</button>
        <button class="tab-btn" id="tapTab3">3. Go / No-Go</button>
        <button class="tab-btn" id="tapTab4">4. Attention Divisée</button>
      </div>
      <div class="live-hud">
        <span class="hud-chip" id="tapHudPhase">Prêt — sélectionnez un sous-test</span>
        <span class="hud-chip" id="tapHudTrial">Essai : 0</span>
        <span class="hud-chip" id="tapHudLast">Dernier TR : —</span>
      </div>
      <div class="test-stage" id="tapStage">
        <div class="stimulus-box" id="tapStim" style="font-size:64px;color:#0f172a">•</div>
        <p id="tapInstr" style="margin:14px 0;color:#475569;text-align:center;max-width:560px">
          <b>Alerte Tonique :</b> Appuyez sur <b>ESPACE</b> (ou le bouton ci-dessous) dès que la croix <b>✖</b> apparaît.
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary btn-lg" id="tapStartBtn">Démarrer le sous-test</button>
          <button class="btn btn-accent btn-lg" id="tapRespBtn" disabled>RÉPONDRE (Espace)</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Scores recueillis & Validation Normative</div>
      <div class="grid-4">
        <div class="form-field"><label>Alerte tonique TR médian (ms)</label><input type="number" id="inTapTonic" value="260"></div>
        <div class="form-field"><label>Alerte phasique TR médian (ms)</label><input type="number" id="inTapPhasic" value="240"></div>
        <div class="form-field"><label>Go/No-Go Erreurs totales</label><input type="number" id="inTapGng" value="0"></div>
        <div class="form-field"><label>Attention divisée Omissions</label><input type="number" id="inTapDiv" value="0"></div>
      </div>
      <div class="form-field" style="margin-top:12px">
        <label>Observation clinique qualitative</label>
        <input type="text" id="tapNote" placeholder="Ex. Bonne mobilisation sur signal avertisseur, ralentissement en double tâche...">
      </div>
      <div style="margin-top:14px;display:flex;gap:10px;align-items:center">
        <button class="btn btn-primary" id="tapSaveBtn">Calculer les percentiles & Enregistrer (C++)</button>
      </div>
      <div id="tapResultBox"></div>
    </div>
  `;

  let currentSub = 1;
  const instrs = {
    1: "<b>Alerte Tonique :</b> Appuyez sur <b>ESPACE</b> dès que le stimulus <b>✖</b> (ou " + (isChild ? "👻" : "✖") + ") apparaît. 12 essais.",
    2: "<b>Alerte Phasique :</b> Un <b>bip sonore avertisseur</b> précède la croix. Appuyez sur <b>ESPACE</b> dès l'apparition visuelle. 12 essais.",
    3: "<b>Go / No-Go :</b> Appuyez sur <b>ESPACE</b> UNIQUEMENT pour <b>✖</b> (Go). N'appuyez PAS pour <b>✚</b> (No-Go). 16 essais.",
    4: "<b>Attention Divisée :</b> Appuyez sur <b>ESPACE</b> dès que 4 croix forment un <b>CARRÉ</b> dans la grille OU lorsque <b>2 bips identiques</b> se suivent. 16 essais."
  };

  function setSub(n) {
    stopTap();
    currentSub = n;
    for (let i = 1; i <= 4; i++) document.getElementById('tapTab' + i).classList.toggle('active', i === n);
    document.getElementById('tapInstr').innerHTML = instrs[n];
    document.getElementById('tapStim').innerHTML = '•';
    document.getElementById('tapHudPhase').textContent = 'Prêt (Sous-test ' + n + ')';
  }
  for (let i = 1; i <= 4; i++) document.getElementById('tapTab' + i).onclick = () => setSub(i);

  function stopTap() {
    if (st.timer) clearTimeout(st.timer);
    st.phase = 'idle';
    st.awaiting = false;
    document.getElementById('tapRespBtn').disabled = true;
    document.getElementById('tapStartBtn').disabled = false;
  }

  function renderDivGrid(hasSquare) {
    const cells = Array(16).fill('');
    if (hasSquare) {
      const r = Math.floor(Math.random() * 3), c = Math.floor(Math.random() * 3);
      cells[r * 4 + c] = '✖'; cells[r * 4 + c + 1] = '✖';
      cells[(r + 1) * 4 + c] = '✖'; cells[(r + 1) * 4 + c + 1] = '✖';
    } else {
      const pos = [0, 3, 5, 10, 12, 15];
      for (let i = 0; i < 4; i++) cells[pos[Math.floor(Math.random() * pos.length)]] = '✖';
    }
    return `<div style="display:grid;grid-template-columns:repeat(4,28px);gap:4px;font-size:20px;line-height:28px;text-align:center">${cells.map(x => `<div style="border:1px solid #cbd5e1;height:28px">${x}</div>`).join('')}</div>`;
  }

  function nextTrial() {
    if (st.phase === 'idle') return;
    if (st.trial >= st.maxTrials) {
      stopTap();
      if (currentSub === 1 && st.tonicRts.length) document.getElementById('inTapTonic').value = Math.round(median(st.tonicRts));
      if (currentSub === 2 && st.phasicRts.length) document.getElementById('inTapPhasic').value = Math.round(median(st.phasicRts));
      if (currentSub === 3) document.getElementById('inTapGng').value = st.gonogoErr;
      if (currentSub === 4) document.getElementById('inTapDiv').value = st.divOmiss;
      document.getElementById('tapStim').innerHTML = '✓';
      document.getElementById('tapHudPhase').textContent = 'Sous-test terminé !';
      window.showToast('Sous-test TAP/KiTAP terminé et reporté.');
      return;
    }
    st.trial++;
    document.getElementById('tapHudTrial').textContent = `Essai : ${st.trial} / ${st.maxTrials}`;
    const stimEl = document.getElementById('tapStim');

    if (currentSub === 1 || currentSub === 2) {
      stimEl.innerHTML = '•';
      st.awaiting = false;
      const delay = 1100 + Math.random() * 1400;
      if (currentSub === 2) {
        st.timer = setTimeout(() => {
          window.playTone(880, 110);
          st.timer = setTimeout(() => {
            stimEl.innerHTML = isChild ? '👻' : '✖';
            st.stimTime = performance.now();
            st.awaiting = true;
          }, 450 + Math.random() * 350);
        }, delay);
      } else {
        st.timer = setTimeout(() => {
          stimEl.innerHTML = isChild ? '👻' : '✖';
          st.stimTime = performance.now();
          st.awaiting = true;
        }, delay);
      }
    } else if (currentSub === 3) {
      stimEl.innerHTML = '•';
      st.awaiting = false;
      st.timer = setTimeout(() => {
        st.isGo = Math.random() < 0.6;
        stimEl.innerHTML = st.isGo ? '<span style="color:#0f766e">✖</span>' : '<span style="color:#dc2626">✚</span>';
        st.stimTime = performance.now();
        st.awaiting = true;
        st.timer = setTimeout(() => {
          if (st.awaiting && st.isGo) st.gonogoErr++;
          st.awaiting = false;
          nextTrial();
        }, 1250);
      }, 650);
    } else if (currentSub === 4) {
      const hasSq = Math.random() < 0.25;
      const tone = Math.random() < 0.5 ? 520 : 780;
      const sameTone = (tone === st.divPrevTone);
      st.divPrevTone = tone;
      st.divTarget = hasSq || sameTone;
      window.playTone(tone, 140);
      stimEl.innerHTML = renderDivGrid(hasSq);
      st.stimTime = performance.now();
      st.awaiting = true;
      st.timer = setTimeout(() => {
        if (st.awaiting && st.divTarget) st.divOmiss++;
        st.awaiting = false;
        nextTrial();
      }, 1750);
    }
  }

  function handleResp() {
    if (st.phase === 'idle') return;
    if (!st.awaiting) return;
    const rt = Math.round(performance.now() - st.stimTime);
    document.getElementById('tapHudLast').textContent = `Dernier TR : ${rt} ms`;
    st.awaiting = false;
    if (st.timer) clearTimeout(st.timer);
    if (currentSub === 1) { st.tonicRts.push(rt); nextTrial(); }
    else if (currentSub === 2) { st.phasicRts.push(rt); nextTrial(); }
    else if (currentSub === 3) {
      if (!st.isGo) { st.gonogoErr++; window.playTone(220, 140, 'sawtooth'); }
      nextTrial();
    } else if (currentSub === 4) {
      if (!st.divTarget) { st.divOmiss++; window.playTone(220, 140, 'sawtooth'); }
      nextTrial();
    }
  }

  document.getElementById('tapStartBtn').onclick = () => {
    st.phase = 'running'; st.trial = 0; st.divPrevTone = 0;
    if (currentSub === 1) { st.tonicRts = []; st.maxTrials = 12; }
    if (currentSub === 2) { st.phasicRts = []; st.maxTrials = 12; }
    if (currentSub === 3) { st.gonogoErr = 0; st.maxTrials = 16; }
    if (currentSub === 4) { st.divOmiss = 0; st.maxTrials = 16; }
    document.getElementById('tapStartBtn').disabled = true;
    document.getElementById('tapRespBtn').disabled = false;
    document.getElementById('tapHudPhase').textContent = 'En cours...';
    nextTrial();
  };
  document.getElementById('tapRespBtn').onclick = handleResp;
  const keyHandler = (e) => { if (e.code === 'Space' && st.phase === 'running') { e.preventDefault(); handleResp(); } };
  window.addEventListener('keydown', keyHandler);
  window.registerCleanup(() => { stopTap(); window.removeEventListener('keydown', keyHandler); });

  document.getElementById('tapSaveBtn').onclick = async () => {
    const metrics = {
      tap_alert_tonic_rt: Number(document.getElementById('inTapTonic').value),
      tap_alert_phasic_rt: Number(document.getElementById('inTapPhasic').value),
      tap_gonogo_errors: Number(document.getElementById('inTapGng').value),
      tap_divided_omissions: Number(document.getElementById('inTapDiv').value)
    };
    const res = await window.submitTestResult('tap', isChild ? 'KiTAP' : 'TAP / KiTAP', metrics, document.getElementById('tapNote').value);
    window.renderScoreResultBox(document.getElementById('tapResultBox'), res);
  };
};

// ============================================================================
// 2. CPT-3 (Continuous Performance Test — Détectabilité d', Omissions, Commissions)
// ============================================================================
window.NeuroTests.cpt3 = function(container) {
  let running = false, timer = null, trial = 0, maxTrials = 45;
  let stimTime = 0, awaiting = false, currentLetter = '', responded = false;
  let targets = 0, nonTargets = 0, hits = 0, commissions = 0, rts = [];
  const letters = 'ABCDEFGHJKLMNPQRSTUVWYZ';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">CPT-3 — Continuous Performance Test</h2>
        <p class="page-desc">Évaluation de l'attention soutenue, de la vigilance et de l'impulsivité. Appuyez sur <b>ESPACE</b> pour <b>TOUTES les lettres SAUF "X"</b> (ISI variable 1s / 2s / 3s).</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <span class="hud-chip">Mode : <select id="cptLen" style="padding:2px 6px"><option value="45">Clinique rapide (45 essais ~1.5 min)</option><option value="90">Standard (90 essais ~3 min)</option></select></span>
        <span class="hud-chip" id="cptHudTrial">Essai : 0</span>
        <span class="hud-chip" id="cptHudRt">HRT moyen : —</span>
      </div>
      <div class="test-stage">
        <div class="stimulus-box" id="cptStim" style="font-size:84px;color:#0f172a">—</div>
        <div style="margin-top:18px;display:flex;gap:12px">
          <button class="btn btn-primary btn-lg" id="cptStart">Démarrer CPT-3</button>
          <button class="btn btn-accent btn-lg" id="cptResp" disabled>APPUI (Espace — sauf X)</button>
          <button class="btn btn-secondary" id="cptStop" disabled>Arrêter</button>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Indices CPT-3 & Enregistrement Normatif</div>
      <div class="grid-3">
        <div class="form-field"><label>Détectabilité (d')</label><input type="number" step="0.01" id="inCptD" value="3.10"></div>
        <div class="form-field"><label>Omissions (%)</label><input type="number" step="0.1" id="inCptOm" value="1.5"></div>
        <div class="form-field"><label>Commissions (%)</label><input type="number" step="0.1" id="inCptCom" value="12.0"></div>
        <div class="form-field"><label>HRT moyen (ms)</label><input type="number" id="inCptHrt" value="390"></div>
        <div class="form-field"><label>HRT SD Variabilité (ms)</label><input type="number" id="inCptSd" value="75"></div>
        <div class="form-field"><label>Observation clinique</label><input type="text" id="cptNote" placeholder="Vigilance, impulsivité, fatigabilité..."></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="cptSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="cptRes"></div>
    </div>
  `;

  function finish() {
    running = false;
    if (timer) clearTimeout(timer);
    document.getElementById('cptStart').disabled = false;
    document.getElementById('cptResp').disabled = true;
    document.getElementById('cptStop').disabled = true;
    document.getElementById('cptStim').textContent = '✓';
    const omPct = targets > 0 ? ((targets - hits) / targets) * 100 : 0;
    const comPct = nonTargets > 0 ? (commissions / nonTargets) * 100 : 0;
    const hitRate = targets > 0 ? hits / targets : 0.99;
    const faRate = nonTargets > 0 ? commissions / nonTargets : 0.01;
    const dprime = Math.max(0.1, Math.min(4.8, normInv(hitRate) - normInv(faRate)));
    const meanRt = rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : 390;
    const sdRt = rts.length > 1 ? Math.sqrt(rts.reduce((a, b) => a + (b - meanRt) ** 2, 0) / rts.length) : 70;
    document.getElementById('inCptD').value = dprime.toFixed(2);
    document.getElementById('inCptOm').value = omPct.toFixed(1);
    document.getElementById('inCptCom').value = comPct.toFixed(1);
    document.getElementById('inCptHrt').value = Math.round(meanRt);
    document.getElementById('inCptSd').value = Math.round(sdRt);
    window.showToast('CPT-3 terminé : d\'=' + dprime.toFixed(2) + ', HRT=' + Math.round(meanRt) + ' ms');
  }

  function step() {
    if (!running) return;
    if (trial >= maxTrials) { finish(); return; }
    trial++;
    document.getElementById('cptHudTrial').textContent = `Essai : ${trial} / ${maxTrials}`;
    const isX = Math.random() < 0.22;
    currentLetter = isX ? 'X' : letters[Math.floor(Math.random() * letters.length)];
    if (isX) nonTargets++; else targets++;
    responded = false; awaiting = true; stimTime = performance.now();
    const stim = document.getElementById('cptStim');
    stim.textContent = currentLetter;
    stim.style.color = '#0f172a';
    const isi = [1000, 1600, 2400][Math.floor(Math.random() * 3)];
    setTimeout(() => { if (running) stim.textContent = ''; }, 280);
    timer = setTimeout(() => { awaiting = false; step(); }, isi);
  }

  function respond() {
    if (!running || !awaiting || responded) return;
    responded = true;
    const rt = Math.round(performance.now() - stimTime);
    if (currentLetter === 'X') {
      commissions++;
      window.playTone(210, 120, 'sawtooth');
    } else {
      hits++; rts.push(rt);
      const avg = Math.round(rts.reduce((a, b) => a + b, 0) / rts.length);
      document.getElementById('cptHudRt').textContent = `HRT moyen : ${avg} ms`;
    }
  }

  document.getElementById('cptStart').onclick = () => {
    maxTrials = Number(document.getElementById('cptLen').value);
    trial = 0; targets = 0; nonTargets = 0; hits = 0; commissions = 0; rts = [];
    running = true;
    document.getElementById('cptStart').disabled = true;
    document.getElementById('cptResp').disabled = false;
    document.getElementById('cptStop').disabled = false;
    step();
  };
  document.getElementById('cptResp').onclick = respond;
  document.getElementById('cptStop').onclick = finish;
  const kh = (e) => { if (e.code === 'Space' && running) { e.preventDefault(); respond(); } };
  window.addEventListener('keydown', kh);
  window.registerCleanup(() => { running = false; if (timer) clearTimeout(timer); window.removeEventListener('keydown', kh); });

  document.getElementById('cptSave').onclick = async () => {
    const res = await window.submitTestResult('cpt3', 'CPT-3', {
      cpt3_dprime: Number(document.getElementById('inCptD').value),
      cpt3_omissions_pct: Number(document.getElementById('inCptOm').value),
      cpt3_commissions_pct: Number(document.getElementById('inCptCom').value),
      cpt3_hrt_ms: Number(document.getElementById('inCptHrt').value),
      cpt3_hrtsd_ms: Number(document.getElementById('inCptSd').value)
    }, document.getElementById('cptNote').value);
    window.renderScoreResultBox(document.getElementById('cptRes'), res);
  };
};

// ============================================================================
// 3. d2-R (Test d'attention sélective & concentrée par barrage)
// ============================================================================
window.NeuroTests.d2r = function(container) {
  let active = false, rowIdx = 0, totalRows = 6, secLeft = 20, iv = null;
  let rowsData = [];
  let totals = { bzo: 0, targetsHit: 0, omissions: 0, confusions: 0 };

  function genRow(len = 24) {
    const arr = [];
    for (let i = 0; i < len; i++) {
      const isD = Math.random() < 0.62;
      const isTarget = isD && Math.random() < 0.45;
      let top = 0, bot = 0;
      if (isTarget) {
        const pick = Math.floor(Math.random() * 3);
        if (pick === 0) { top = 2; bot = 0; } else if (pick === 1) { top = 0; bot = 2; } else { top = 1; bot = 1; }
      } else {
        do { top = Math.floor(Math.random() * 3); bot = Math.floor(Math.random() * 3); }
        while ((top + bot === 0) || (isD && top + bot === 2));
      }
      arr.push({ ch: isD ? 'd' : 'p', top, bot, target: isD && (top + bot === 2), marked: false });
    }
    return arr;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">d2-R — Attention Sélective et Concentrée (Barrage)</h2>
        <p class="page-desc">Cliquez sur tous les <b>« d » portant exactement 2 traits</b> (2 en haut, 2 en bas, ou 1+1). Ignorez les « p » et les « d » avec 1, 3 ou 4 traits. <b>20 secondes par ligne</b>.</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <span class="hud-chip" id="d2RowHud">Ligne : 0 / 6</span>
        <span class="hud-chip" id="d2TimerHud">Chrono : 20 s</span>
        <button class="btn btn-primary btn-sm" id="d2StartBtn">Démarrer le barrage (6 lignes × 20s)</button>
        <button class="btn btn-secondary btn-sm" id="d2NextBtn" disabled>Ligne suivante →</button>
      </div>
      <div id="d2Board" class="d2-row" style="min-height:110px;align-items:center">
        <span style="color:#64748b">Cliquez sur « Démarrer le barrage » pour afficher la première ligne.</span>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores d2-R (extrapolés à la grille standard) & Normes</div>
      <div class="grid-4">
        <div class="form-field"><label>CCT (Concentration)</label><input type="number" id="inD2Cct" value="165"></div>
        <div class="form-field"><label>BZO (Objets traités)</label><input type="number" id="inD2Bzo" value="180"></div>
        <div class="form-field"><label>E% (Taux d'erreurs %)</label><input type="number" step="0.1" id="inD2Err" value="5.5"></div>
        <div class="form-field"><label>Note qualitative</label><input type="text" id="d2Note" placeholder="Style rapide/précis..."></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="d2Save">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="d2Res"></div>
    </div>
  `;

  function scoreCurrentRow() {
    const row = rowsData[rowIdx];
    if (!row) return;
    let lastMarked = -1;
    row.forEach((c, idx) => { if (c.marked) lastMarked = idx; });
    if (lastMarked < 0) return;
    for (let i = 0; i <= lastMarked; i++) {
      const c = row[i];
      if (c.target) {
        totals.bzo++;
        if (c.marked) totals.targetsHit++; else totals.omissions++;
      } else if (c.marked) {
        totals.confusions++;
      }
    }
  }

  function renderRow() {
    const row = rowsData[rowIdx];
    const board = document.getElementById('d2Board');
    board.innerHTML = '';
    row.forEach((cell, idx) => {
      const el = document.createElement('div');
      el.className = 'd2-cell' + (cell.marked ? ' marked' : '');
      el.innerHTML = `<div class="d2-dashes">${'|'.repeat(cell.top)}</div><div class="d2-letter">${cell.ch}</div><div class="d2-dashes">${'|'.repeat(cell.bot)}</div>`;
      el.onclick = () => {
        if (!active) return;
        cell.marked = !cell.marked;
        el.classList.toggle('marked', cell.marked);
      };
      board.appendChild(el);
    });
    document.getElementById('d2RowHud').textContent = `Ligne : ${rowIdx + 1} / ${totalRows}`;
  }

  function advanceRow() {
    scoreCurrentRow();
    rowIdx++;
    if (rowIdx >= totalRows) {
      active = false; clearInterval(iv);
      document.getElementById('d2NextBtn').disabled = true;
      document.getElementById('d2StartBtn').disabled = false;
      const scale = 14 / totalRows; // scale 6 rows to standard 14-row d2-R norm
      const bzo = Math.round(totals.bzo * scale);
      const cct = Math.max(0, Math.round((totals.targetsHit - totals.confusions) * scale));
      const errPct = totals.bzo > 0 ? ((totals.omissions + totals.confusions) / totals.bzo) * 100 : 0;
      document.getElementById('inD2Bzo').value = bzo;
      document.getElementById('inD2Cct').value = cct;
      document.getElementById('inD2Err').value = errPct.toFixed(1);
      document.getElementById('d2Board').innerHTML = `<div style="padding:16px;font-weight:700;color:#15803d">Barrage terminé ! CCT=${cct}, BZO=${bzo}, E%=${errPct.toFixed(1)}%</div>`;
      window.showToast('d2-R terminé et calculé.');
      return;
    }
    secLeft = 20;
    window.playTone(720, 120);
    renderRow();
  }

  document.getElementById('d2StartBtn').onclick = () => {
    rowsData = Array.from({ length: totalRows }, () => genRow(26));
    totals = { bzo: 0, targetsHit: 0, omissions: 0, confusions: 0 };
    rowIdx = 0; secLeft = 20; active = true;
    document.getElementById('d2StartBtn').disabled = true;
    document.getElementById('d2NextBtn').disabled = false;
    renderRow();
    if (iv) clearInterval(iv);
    iv = setInterval(() => {
      secLeft--;
      document.getElementById('d2TimerHud').textContent = `Chrono : ${secLeft} s`;
      if (secLeft <= 0) advanceRow();
    }, 1000);
  };
  document.getElementById('d2NextBtn').onclick = advanceRow;
  window.registerCleanup(() => { if (iv) clearInterval(iv); });

  document.getElementById('d2Save').onclick = async () => {
    const res = await window.submitTestResult('d2r', 'd2-R', {
      d2r_cct: Number(document.getElementById('inD2Cct').value),
      d2r_bzo: Number(document.getElementById('inD2Bzo').value),
      d2r_err_pct: Number(document.getElementById('inD2Err').value)
    }, document.getElementById('d2Note').value);
    window.renderScoreResultBox(document.getElementById('d2Res'), res);
  };
};

// ============================================================================
// 4. PASAT (Paced Auditory Serial Addition Test)
// ============================================================================
window.NeuroTests.pasat = function(container) {
  let running = false, iv = null, idx = 0, digits = [], expected = null, answered = false;
  let correct = 0, prevCorrect = false, dyads = 0;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">PASAT — Paced Auditory Serial Addition Test</h2>
        <p class="page-desc">Additionnez chaque nouveau chiffre entendu au <b>chiffre immédiatement précédent</b> (et non au total cumulé). Exemple : « 3 » puis « 5 » → répondre <b>8</b> ; puis « 2 » → répondre <b>7</b> (5+2).</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <span class="hud-chip">Cadence : <select id="pasatRate"><option value="3000">3.0 s (Standard)</option><option value="2000">2.0 s (Rapide)</option></select></span>
        <span class="hud-chip">Items : <select id="pasatLen"><option value="21">20 additions (Rapide)</option><option value="31">30 additions</option><option value="61">60 additions (Complet)</option></select></span>
        <span class="hud-chip"><label style="cursor:pointer"><input type="checkbox" id="pasatVisual" checked> Afficher aussi le chiffre</label></span>
        <span class="hud-chip" id="pasatHud">Progression : 0</span>
      </div>
      <div class="test-stage">
        <div class="stimulus-box" id="pasatStim" style="font-size:80px">—</div>
        <div style="margin:16px 0;display:grid;grid-template-columns:repeat(6,54px);gap:8px" id="pasatPad">
          ${Array.from({ length: 17 }, (_, i) => i + 2).map(n => `<button class="btn btn-secondary pasat-key" data-val="${n}" style="justify-content:center;font-size:16px;padding:10px 0">${n}</button>`).join('')}
        </div>
        <div style="display:flex;gap:10px">
          <button class="btn btn-primary btn-lg" id="pasatStart">Démarrer PASAT (Voix FR)</button>
          <button class="btn btn-secondary" id="pasatStop" disabled>Arrêter</button>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores PASAT & Enregistrement Normatif</div>
      <div class="grid-3">
        <div class="form-field"><label>Réponses correctes (%)</label><input type="number" step="0.1" id="inPasatPct" value="76"></div>
        <div class="form-field"><label>Indice de dyades (%)</label><input type="number" step="0.1" id="inPasatDyad" value="65"></div>
        <div class="form-field"><label>Observation clinique</label><input type="text" id="pasatNote" placeholder="Stratégie de chunking, fatigue..."></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="pasatSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="pasatRes"></div>
    </div>
  `;

  function stopPasat() {
    running = false; if (iv) clearInterval(iv);
    document.getElementById('pasatStart').disabled = false;
    document.getElementById('pasatStop').disabled = true;
    const totalAdds = Math.max(1, digits.length - 1);
    const pct = (correct / totalAdds) * 100;
    const dyadPct = totalAdds > 1 ? (dyads / (totalAdds - 1)) * 100 : 0;
    if (idx > 1) {
      document.getElementById('inPasatPct').value = pct.toFixed(1);
      document.getElementById('inPasatDyad').value = dyadPct.toFixed(1);
      document.getElementById('pasatStim').textContent = '✓';
      window.showToast(`PASAT terminé : ${pct.toFixed(1)}% correct, dyades ${dyadPct.toFixed(1)}%`);
    }
  }

  function tick() {
    if (!running) return;
    if (idx >= digits.length) { stopPasat(); return; }
    if (idx >= 2 && !answered) prevCorrect = false;
    const d = digits[idx];
    expected = idx >= 1 ? digits[idx - 1] + d : null;
    answered = false;
    document.getElementById('pasatHud').textContent = `Item ${idx} / ${digits.length - 1} · Corrects : ${correct}`;
    document.getElementById('pasatStim').textContent = document.getElementById('pasatVisual').checked ? d : '🔊';
    window.speakFr(d);
    idx++;
  }

  function submitAns(val) {
    if (!running || expected === null || answered) return;
    answered = true;
    if (val === expected) {
      correct++;
      if (prevCorrect) dyads++;
      prevCorrect = true;
      window.playTone(840, 70);
    } else {
      prevCorrect = false;
      window.playTone(230, 100, 'sawtooth');
    }
  }

  document.querySelectorAll('.pasat-key').forEach(b => {
    b.onclick = () => submitAns(Number(b.dataset.val));
  });

  document.getElementById('pasatStart').onclick = () => {
    const len = Number(document.getElementById('pasatLen').value);
    const rate = Number(document.getElementById('pasatRate').value);
    digits = Array.from({ length: len }, () => 1 + Math.floor(Math.random() * 9));
    idx = 0; expected = null; correct = 0; dyads = 0; prevCorrect = false; running = true;
    document.getElementById('pasatStart').disabled = true;
    document.getElementById('pasatStop').disabled = false;
    tick();
    iv = setInterval(tick, rate);
  };
  document.getElementById('pasatStop').onclick = stopPasat;
  window.registerCleanup(() => { running = false; if (iv) clearInterval(iv); });

  document.getElementById('pasatSave').onclick = async () => {
    const res = await window.submitTestResult('pasat', 'PASAT', {
      pasat_correct_pct: Number(document.getElementById('inPasatPct').value),
      pasat_dyads: Number(document.getElementById('inPasatDyad').value)
    }, document.getElementById('pasatNote').value);
    window.renderScoreResultBox(document.getElementById('pasatRes'), res);
  };
};

// ============================================================================
// 5. Test de Stroop (Victoria — Dénomination, Lecture, Interférence)
// ============================================================================
window.NeuroTests.stroop = function(container) {
  const colors = [
    { id: 'R', name: 'ROUGE', hex: '#dc2626' },
    { id: 'V', name: 'VERT', hex: '#16a34a' },
    { id: 'B', name: 'BLEU', hex: '#2563eb' },
    { id: 'J', name: 'JAUNE', hex: '#d97706' }
  ];
  const neutralWords = ['MAIS', 'POUR', 'DONC', 'QUAND'];
  let phase = 1, active = false, items = [], pos = 0, t0 = 0, errors = 0;
  let phaseTimes = { 1: 0, 2: 0, 3: 0 }, interfErr = 0;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Test de Stroop — Inhibition Cognitive</h2>
        <p class="page-desc">3 planches chronométrées de 24 items : <b>1. Dénomination</b> (pastilles), <b>2. Mots neutres</b>, <b>3. Interférence</b> (nommer la couleur de l'ENCRE, ignorer le mot écrit). Touches <b>R / V / B / J</b> ou clic.</p>
      </div>
    </div>
    <div class="card">
      <div class="tabs-row">
        <button class="tab-btn active" id="stTab1">Planche 1 : Dénomination (24)</button>
        <button class="tab-btn" id="stTab2">Planche 2 : Mots neutres (24)</button>
        <button class="tab-btn" id="stTab3">Planche 3 : Interférence (24)</button>
      </div>
      <div class="live-hud">
        <span class="hud-chip" id="stHudPos">Item : 0 / 24</span>
        <span class="hud-chip" id="stHudErr">Erreurs : 0</span>
        <span class="hud-chip" id="stHudTime">Temps : 0.0 s</span>
      </div>
      <div class="test-stage">
        <div class="stimulus-box" id="stStim" style="width:340px;font-size:52px">PRÊT</div>
        <div style="display:flex;gap:12px;margin-top:20px;flex-wrap:wrap;justify-content:center">
          ${colors.map(c => `<button class="btn btn-lg st-color-btn" data-cid="${c.id}" style="background:${c.hex};color:#fff;min-width:115px;justify-content:center">${c.name} (${c.id})</button>`).join('')}
        </div>
        <div style="margin-top:16px">
          <button class="btn btn-primary" id="stStart">Démarrer cette planche</button>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores Stroop & Calcul Normatif</div>
      <div class="grid-4">
        <div class="form-field"><label>Dénomination (s)</label><input type="number" step="0.1" id="inStDen" value="14.0"></div>
        <div class="form-field"><label>Interférence (s)</label><input type="number" step="0.1" id="inStInt" value="25.0"></div>
        <div class="form-field"><label>Coût I − D (s)</label><input type="number" step="0.1" id="inStCost" value="11.0"></div>
        <div class="form-field"><label>Erreurs (Interférence)</label><input type="number" id="inStErr" value="0"></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Note clinique</label><input type="text" id="stNote" placeholder="Auto-corrections, impulsivité..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="stSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="stRes"></div>
    </div>
  `;

  function selectPhase(p) {
    phase = p; active = false;
    for (let i = 1; i <= 3; i++) document.getElementById('stTab' + i).classList.toggle('active', i === p);
    document.getElementById('stStim').innerHTML = 'PRÊT';
    document.getElementById('stStim').style.color = '#0f172a';
  }
  for (let i = 1; i <= 3; i++) document.getElementById('stTab' + i).onclick = () => selectPhase(i);

  function showItem() {
    const it = items[pos];
    const box = document.getElementById('stStim');
    if (phase === 1) {
      box.innerHTML = `<div style="width:76px;height:76px;border-radius:50%;background:${it.ink.hex}"></div>`;
    } else {
      box.innerHTML = it.text;
      box.style.color = it.ink.hex;
    }
    document.getElementById('stHudPos').textContent = `Item : ${pos + 1} / ${items.length}`;
  }

  function answer(cid) {
    if (!active) return;
    if (cid !== items[pos].ink.id) {
      errors++;
      document.getElementById('stHudErr').textContent = `Erreurs : ${errors}`;
      window.playTone(220, 100, 'sawtooth');
    }
    pos++;
    if (pos >= items.length) {
      active = false;
      const elapsed = (performance.now() - t0) / 1000;
      phaseTimes[phase] = elapsed;
      document.getElementById('stHudTime').textContent = `Temps : ${elapsed.toFixed(1)} s`;
      document.getElementById('stStim').innerHTML = '✓';
      document.getElementById('stStim').style.color = '#15803d';
      if (phase === 1) document.getElementById('inStDen').value = elapsed.toFixed(1);
      if (phase === 3) {
        interfErr = errors;
        document.getElementById('inStInt').value = elapsed.toFixed(1);
        document.getElementById('inStErr').value = interfErr;
      }
      const d = Number(document.getElementById('inStDen').value);
      const itv = Number(document.getElementById('inStInt').value);
      document.getElementById('inStCost').value = Math.max(0, itv - d).toFixed(1);
      window.showToast(`Planche ${phase} terminée en ${elapsed.toFixed(1)} s (${errors} err)`);
      return;
    }
    showItem();
  }

  document.getElementById('stStart').onclick = () => {
    items = [];
    for (let i = 0; i < 24; i++) {
      const ink = colors[Math.floor(Math.random() * 4)];
      let text = '';
      if (phase === 2) text = neutralWords[Math.floor(Math.random() * 4)];
      if (phase === 3) {
        const others = colors.filter(c => c.id !== ink.id);
        text = others[Math.floor(Math.random() * others.length)].name;
      }
      items.push({ ink, text });
    }
    pos = 0; errors = 0; active = true; t0 = performance.now();
    document.getElementById('stHudErr').textContent = 'Erreurs : 0';
    showItem();
  };

  document.querySelectorAll('.st-color-btn').forEach(b => b.onclick = () => answer(b.dataset.cid));
  const kh = (e) => {
    if (!active) return;
    const k = e.key.toUpperCase();
    if (['R', 'V', 'B', 'J'].includes(k)) answer(k);
  };
  window.addEventListener('keydown', kh);
  window.registerCleanup(() => window.removeEventListener('keydown', kh));

  document.getElementById('stSave').onclick = async () => {
    const res = await window.submitTestResult('stroop', 'Test de Stroop', {
      stroop_denom_s: Number(document.getElementById('inStDen').value),
      stroop_interf_s: Number(document.getElementById('inStInt').value),
      stroop_cost_s: Number(document.getElementById('inStCost').value),
      stroop_errors: Number(document.getElementById('inStErr').value)
    }, document.getElementById('stNote').value);
    window.renderScoreResultBox(document.getElementById('stRes'), res);
  };
};

// ============================================================================
// 6. Trail Making Test (TMT-A & TMT-B sur Canevas Interactif)
// ============================================================================
window.NeuroTests.tmt = function(container) {
  let mode = 'A', active = false, nodes = [], nextIdx = 0, t0 = 0, errors = 0, iv = null;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Trail Making Test (TMT-A & TMT-B)</h2>
        <p class="page-desc"><b>TMT-A :</b> reliez les cercles dans l'ordre croissant 1 → 25. <b>TMT-B :</b> alternez chiffres et lettres 1 → A → 2 → B → ... → 13 le plus rapidement possible.</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <button class="btn btn-primary btn-sm" id="tmtStartA">Lancer TMT-A (1→25)</button>
        <button class="btn btn-accent btn-sm" id="tmtStartB">Lancer TMT-B (1→A→2→B...)</button>
        <span class="hud-chip" id="tmtHudNext">Cible : —</span>
        <span class="hud-chip" id="tmtHudTime">Temps : 0.0 s</span>
        <span class="hud-chip" id="tmtHudErr">Erreurs : 0</span>
      </div>
      <div style="display:flex;justify-content:center">
        <canvas id="tmtCanvas" width="760" height="460" class="interactive-canvas"></canvas>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores TMT & Calcul Normatif</div>
      <div class="grid-4">
        <div class="form-field"><label>TMT-A Temps (s)</label><input type="number" step="0.1" id="inTmtA" value="29.0"></div>
        <div class="form-field"><label>TMT-B Temps (s)</label><input type="number" step="0.1" id="inTmtB" value="65.0"></div>
        <div class="form-field"><label>Coût B − A (s)</label><input type="number" step="0.1" id="inTmtBA" value="36.0"></div>
        <div class="form-field"><label>Erreurs TMT-B</label><input type="number" id="inTmtErr" value="0"></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Observation clinique</label><input type="text" id="tmtNote" placeholder="Pertes de règle d'alternance, balayage visuel..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="tmtSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="tmtRes"></div>
    </div>
  `;

  const canvas = document.getElementById('tmtCanvas');
  const ctx = canvas.getContext('2d');

  function genNodes(labels) {
    const pts = [];
    for (const lbl of labels) {
      let x = 0, y = 0, tries = 0;
      do {
        x = 46 + Math.random() * (canvas.width - 92);
        y = 46 + Math.random() * (canvas.height - 92);
        tries++;
      } while (tries < 200 && pts.some(p => Math.hypot(p.x - x, p.y - y) < 62));
      pts.push({ x, y, lbl, flash: 0 });
    }
    return pts;
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Lines between completed nodes
    if (nextIdx > 1) {
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(nodes[0].x, nodes[0].y);
      for (let i = 1; i < nextIdx; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
      ctx.stroke();
    }
    nodes.forEach((n, idx) => {
      const done = idx < nextIdx;
      ctx.beginPath();
      ctx.arc(n.x, n.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = n.flash > Date.now() ? '#fecaca' : (done ? '#0f766e' : '#ffffff');
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = n.flash > Date.now() ? '#dc2626' : (done ? '#0f766e' : '#1e293b');
      ctx.stroke();
      ctx.fillStyle = done ? '#ffffff' : '#0f172a';
      ctx.font = 'bold 16px Segoe UI';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.lbl, n.x, n.y);
    });
  }

  function start(m) {
    mode = m;
    const labels = m === 'A'
      ? Array.from({ length: 25 }, (_, i) => String(i + 1))
      : ['1','A','2','B','3','C','4','D','5','E','6','F','7','G','8','H','9','I','10','J','11','K','12','L','13'];
    nodes = genNodes(labels);
    nextIdx = 0; errors = 0; active = true; t0 = performance.now();
    document.getElementById('tmtHudErr').textContent = 'Erreurs : 0';
    document.getElementById('tmtHudNext').textContent = `Cible : ${nodes[0].lbl}`;
    if (iv) clearInterval(iv);
    iv = setInterval(() => {
      if (active) document.getElementById('tmtHudTime').textContent = `Temps : ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    }, 100);
    draw();
  }

  canvas.onclick = (e) => {
    if (!active) return;
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * (canvas.width / r.width);
    const y = (e.clientY - r.top) * (canvas.height / r.height);
    const hitIdx = nodes.findIndex(n => Math.hypot(n.x - x, n.y - y) <= 25);
    if (hitIdx < 0) return;
    if (hitIdx === nextIdx) {
      nextIdx++;
      window.playTone(720, 45);
      if (nextIdx >= nodes.length) {
        active = false; clearInterval(iv);
        const sec = (performance.now() - t0) / 1000;
        if (mode === 'A') document.getElementById('inTmtA').value = sec.toFixed(1);
        else {
          document.getElementById('inTmtB').value = sec.toFixed(1);
          document.getElementById('inTmtErr').value = errors;
        }
        const a = Number(document.getElementById('inTmtA').value);
        const b = Number(document.getElementById('inTmtB').value);
        document.getElementById('inTmtBA').value = Math.max(0, b - a).toFixed(1);
        document.getElementById('tmtHudNext').textContent = `TMT-${mode} terminé !`;
        window.showToast(`TMT-${mode} terminé en ${sec.toFixed(1)} s (${errors} err)`);
      } else {
        document.getElementById('tmtHudNext').textContent = `Cible : ${nodes[nextIdx].lbl}`;
      }
    } else if (hitIdx > nextIdx) {
      errors++;
      nodes[hitIdx].flash = Date.now() + 450;
      document.getElementById('tmtHudErr').textContent = `Erreurs : ${errors}`;
      window.playTone(210, 120, 'sawtooth');
      setTimeout(draw, 480);
    }
    draw();
  };

  document.getElementById('tmtStartA').onclick = () => start('A');
  document.getElementById('tmtStartB').onclick = () => start('B');
  window.registerCleanup(() => { if (iv) clearInterval(iv); });

  document.getElementById('tmtSave').onclick = async () => {
    const res = await window.submitTestResult('tmt', 'Trail Making Test', {
      tmt_a_s: Number(document.getElementById('inTmtA').value),
      tmt_b_s: Number(document.getElementById('inTmtB').value),
      tmt_ba_s: Number(document.getElementById('inTmtBA').value),
      tmt_b_errors: Number(document.getElementById('inTmtErr').value)
    }, document.getElementById('tmtNote').value);
    window.renderScoreResultBox(document.getElementById('tmtRes'), res);
  };
};

// ============================================================================
// 7. Fluences Verbales (Phonémique & Catégorielle — 60 secondes)
// ============================================================================
window.NeuroTests.fluences = function(container) {
  let active = false, sec = 60, iv = null, mode = 'phon';
  let words = [], persev = 0, intrusions = 0;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Fluences Verbales (Phonémique & Sémantique)</h2>
        <p class="page-desc">Chronomètre 60 secondes. Saisissez les mots énoncés par le patient (touche <b>Entrée</b>) : les doublons (persévérations) sont détectés automatiquement.</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <span class="hud-chip">Épreuve :
          <select id="fluMode">
            <option value="phon">Phonémique — Lettre P (60s)</option>
            <option value="phonR">Phonémique — Lettre R (60s)</option>
            <option value="sem">Catégorielle — Animaux (60s)</option>
            <option value="semF">Catégorielle — Fruits (60s)</option>
          </select>
        </span>
        <span class="hud-chip" id="fluTimer" style="font-size:16px;color:#0f766e">60 s</span>
        <span class="hud-chip" id="fluCount">Valides : 0 · Persév : 0 · Intrus : 0</span>
        <button class="btn btn-primary btn-sm" id="fluStart">Démarrer 60s</button>
        <button class="btn btn-secondary btn-sm" id="fluStop">Arrêter</button>
      </div>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <input type="text" id="fluInput" placeholder="Tapez un mot et appuyez sur Entrée..." style="flex:1" disabled>
        <button class="btn btn-danger btn-sm" id="fluIntrBtn" disabled>+ Intrusion / Hors règle</button>
      </div>
      <div id="fluList" style="display:flex;flex-wrap:wrap;gap:6px;min-height:70px;padding:10px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0"></div>
    </div>
    <div class="card">
      <div class="card-title">Scores Fluences Verbales & Normes</div>
      <div class="grid-3">
        <div class="form-field"><label>Fluence Phonémique (60s)</label><input type="number" id="inFluP" value="16"></div>
        <div class="form-field"><label>Fluence Catégorielle (60s)</label><input type="number" id="inFluS" value="23"></div>
        <div class="form-field"><label>Persévérations + Intrusions</label><input type="number" id="inFluErr" value="0"></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Note clinique (clustering / switching)</label><input type="text" id="fluNote" placeholder="Stratégie d'évocation, sous-catégories..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="fluSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="fluRes"></div>
    </div>
  `;

  function updateHud() {
    document.getElementById('fluCount').textContent = `Valides : ${words.length} · Persév : ${persev} · Intrus : ${intrusions}`;
  }

  function stopFlu() {
    active = false; if (iv) clearInterval(iv);
    document.getElementById('fluInput').disabled = true;
    document.getElementById('fluIntrBtn').disabled = true;
    if (mode.startsWith('phon')) document.getElementById('inFluP').value = words.length;
    else document.getElementById('inFluS').value = words.length;
    document.getElementById('inFluErr').value = persev + intrusions;
    window.playTone(580, 220);
    window.showToast(`Fluence terminée : ${words.length} mots valides.`);
  }

  document.getElementById('fluStart').onclick = () => {
    mode = document.getElementById('fluMode').value;
    words = []; persev = 0; intrusions = 0; sec = 60; active = true;
    document.getElementById('fluList').innerHTML = '';
    document.getElementById('fluInput').disabled = false;
    document.getElementById('fluIntrBtn').disabled = false;
    document.getElementById('fluInput').focus();
    updateHud();
    if (iv) clearInterval(iv);
    iv = setInterval(() => {
      sec--;
      document.getElementById('fluTimer').textContent = `${sec} s`;
      if (sec <= 0) stopFlu();
    }, 1000);
  };
  document.getElementById('fluStop').onclick = stopFlu;

  document.getElementById('fluInput').onkeydown = (e) => {
    if (e.key !== 'Enter' || !active) return;
    const raw = e.target.value.trim();
    e.target.value = '';
    if (!raw) return;
    const norm = raw.toLowerCase();
    const chip = document.createElement('span');
    if (words.includes(norm)) {
      persev++;
      chip.className = 'pill sev-borderline';
      chip.textContent = raw + ' (persév.)';
    } else {
      words.push(norm);
      chip.className = 'pill sev-normal';
      chip.textContent = raw;
    }
    document.getElementById('fluList').appendChild(chip);
    updateHud();
  };

  document.getElementById('fluIntrBtn').onclick = () => {
    if (!active) return;
    intrusions++;
    const chip = document.createElement('span');
    chip.className = 'pill sev-impaired';
    chip.textContent = 'Intrusion';
    document.getElementById('fluList').appendChild(chip);
    updateHud();
  };

  window.registerCleanup(() => { if (iv) clearInterval(iv); });

  document.getElementById('fluSave').onclick = async () => {
    const res = await window.submitTestResult('fluences', 'Fluences Verbales', {
      flu_phon: Number(document.getElementById('inFluP').value),
      flu_sem: Number(document.getElementById('inFluS').value),
      flu_persev: Number(document.getElementById('inFluErr').value)
    }, document.getElementById('fluNote').value);
    window.renderScoreResultBox(document.getElementById('fluRes'), res);
  };
};

// ============================================================================
// 8. Wisconsin Card Sorting Test (WCST-64 complet interactif)
// ============================================================================
window.NeuroTests.wcst = function(container) {
  const refCards = [
    { color: '#dc2626', cname: 'red', shape: 'triangle', count: 1 },
    { color: '#16a34a', cname: 'green', shape: 'star', count: 2 },
    { color: '#d97706', cname: 'yellow', shape: 'cross', count: 3 },
    { color: '#2563eb', cname: 'blue', shape: 'circle', count: 4 }
  ];
  const rules = ['cname', 'shape', 'count', 'cname', 'shape', 'count'];
  let deck = [], idx = 0, ruleIdx = 0, streak = 0, categories = 0;
  let totalErr = 0, persevErr = 0, setLoss = 0, prevRule = null, active = false;

  function drawCardSvg(card) {
    const coords = {
      1: [[50, 50]],
      2: [[32, 32], [68, 68]],
      3: [[50, 24], [28, 72], [72, 72]],
      4: [[30, 30], [70, 30], [30, 70], [70, 70]]
    }[card.count];
    const shapes = coords.map(([x, y]) => {
      if (card.shape === 'circle') return `<circle cx="${x}" cy="${y}" r="14" fill="${card.color}"/>`;
      if (card.shape === 'triangle') return `<polygon points="${x},${y - 15} ${x - 15},${y + 13} ${x + 15},${y + 13}" fill="${card.color}"/>`;
      if (card.shape === 'cross') return `<path d="M${x - 5},${y - 15}h10v10h10v10h-10v10h-10v-10h-10v-10h10z" fill="${card.color}"/>`;
      return `<polygon points="${x},${y - 16} ${x + 5},${y - 5} ${x + 16},${y - 5} ${x + 7},${y + 3} ${x + 10},${y + 15} ${x},${y + 8} ${x - 10},${y + 15} ${x - 7},${y + 3} ${x - 16},${y - 5} ${x - 5},${y - 5}" fill="${card.color}"/>`;
    }).join('');
    return `<svg viewBox="0 0 100 100" width="96" height="96">${shapes}</svg>`;
  }

  function makeDeck() {
    const colors = [
      { color: '#dc2626', cname: 'red' }, { color: '#16a34a', cname: 'green' },
      { color: '#d97706', cname: 'yellow' }, { color: '#2563eb', cname: 'blue' }
    ];
    const shapes = ['triangle', 'star', 'cross', 'circle'];
    const all = [];
    for (const c of colors) for (const s of shapes) for (let n = 1; n <= 4; n++) all.push({ ...c, shape: s, count: n });
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    return all;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Wisconsin Card Sorting Test (WCST-64)</h2>
        <p class="page-desc">Classez chaque carte réponse sous l'une des 4 cartes clés selon une règle implicite (Couleur, Forme ou Nombre) qui change automatiquement après <b>10 réussites consécutives</b>.</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <span class="hud-chip" id="wcstHudCard">Carte : 0 / 64</span>
        <span class="hud-chip" id="wcstHudCat">Catégories : 0 / 6</span>
        <span class="hud-chip" id="wcstHudErr">Erreurs : 0 (Persév. : 0)</span>
        <button class="btn btn-primary btn-sm" id="wcstStart">Démarrer WCST-64</button>
      </div>
      <div class="test-stage">
        <div class="wcst-ref-row" id="wcstRefs">
          ${refCards.map((c, i) => `<div class="wcst-card" data-ref="${i}">${drawCardSvg(c)}</div>`).join('')}
        </div>
        <div id="wcstFeedback" style="height:28px;font-weight:800;font-size:16px;margin-bottom:10px">Cliquez sur « Démarrer WCST-64 »</div>
        <div class="wcst-card target" id="wcstCurrent"><span style="color:#94a3b8">Carte</span></div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores WCST & Enregistrement Normatif</div>
      <div class="grid-4">
        <div class="form-field"><label>Catégories (/6)</label><input type="number" id="inWcstCat" value="5"></div>
        <div class="form-field"><label>Erreurs persévératives</label><input type="number" id="inWcstPers" value="7"></div>
        <div class="form-field"><label>Erreurs totales</label><input type="number" id="inWcstTot" value="13"></div>
        <div class="form-field"><label>Échecs maintien set</label><input type="number" id="inWcstLoss" value="0"></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Note clinique</label><input type="text" id="wcstNote" placeholder="Flexibilité conceptuelle, réaction aux feedbacks..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="wcstSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="wcstRes"></div>
    </div>
  `;

  function showCurrent() {
    if (idx >= deck.length || categories >= 6) {
      active = false;
      document.getElementById('inWcstCat').value = categories;
      document.getElementById('inWcstPers').value = persevErr;
      document.getElementById('inWcstTot').value = totalErr;
      document.getElementById('inWcstLoss').value = setLoss;
      document.getElementById('wcstFeedback').innerHTML = `<span style="color:#15803d">WCST terminé ! ${categories}/6 catégories · ${persevErr} erreurs persévératives</span>`;
      window.showToast('WCST-64 terminé et reporté.');
      return;
    }
    document.getElementById('wcstCurrent').innerHTML = drawCardSvg(deck[idx]);
    document.getElementById('wcstHudCard').textContent = `Carte : ${idx + 1} / 64`;
    document.getElementById('wcstHudCat').textContent = `Catégories : ${categories} / 6`;
    document.getElementById('wcstHudErr').textContent = `Erreurs : ${totalErr} (Persév. : ${persevErr})`;
  }

  document.querySelectorAll('#wcstRefs .wcst-card').forEach(el => {
    el.onclick = () => {
      if (!active) return;
      const ref = refCards[Number(el.dataset.ref)];
      const cur = deck[idx];
      const activeRule = rules[ruleIdx];
      const ok = ref[activeRule] === cur[activeRule];
      const fb = document.getElementById('wcstFeedback');
      if (ok) {
        streak++;
        fb.innerHTML = '<span style="color:#16a34a">✓ CORRECT</span>';
        window.playTone(760, 60);
        if (streak >= 10) {
          categories++;
          prevRule = activeRule;
          ruleIdx++;
          streak = 0;
        }
      } else {
        totalErr++;
        if (streak >= 5) setLoss++;
        if (prevRule && ref[prevRule] === cur[prevRule]) persevErr++;
        else if (!prevRule && totalErr > 1) {
          // Perseveration to an incorrect dimension
          const otherRules = ['cname', 'shape', 'count'].filter(r => r !== activeRule);
          if (otherRules.some(r => ref[r] === cur[r])) persevErr++;
        }
        streak = 0;
        fb.innerHTML = '<span style="color:#dc2626">✕ INCORRECT</span>';
        window.playTone(230, 95, 'sawtooth');
      }
      idx++;
      showCurrent();
    };
  });

  document.getElementById('wcstStart').onclick = () => {
    deck = makeDeck();
    idx = 0; ruleIdx = 0; streak = 0; categories = 0; totalErr = 0; persevErr = 0; setLoss = 0; prevRule = null; active = true;
    document.getElementById('wcstFeedback').textContent = 'Choisissez une des 4 cartes clés ci-dessus';
    showCurrent();
  };

  document.getElementById('wcstSave').onclick = async () => {
    const res = await window.submitTestResult('wcst', 'Wisconsin (WCST)', {
      wcst_categories: Number(document.getElementById('inWcstCat').value),
      wcst_persev_err: Number(document.getElementById('inWcstPers').value),
      wcst_total_err: Number(document.getElementById('inWcstTot').value),
      wcst_set_loss: Number(document.getElementById('inWcstLoss').value)
    }, document.getElementById('wcstNote').value);
    window.renderScoreResultBox(document.getElementById('wcstRes'), res);
  };
};
