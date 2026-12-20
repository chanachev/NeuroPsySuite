// Copyright 2026 Alex CHANACHEV
const App = {
  patients: [],
  activePatientId: null,
  activeView: 'dashboard',
  activeTestId: null,
  selectedMetricId: null,
  llmConfig: { enabled: false, port: 11434, model: 'llama3.1', mode: 'ollama' },
  chatHistory: []
};

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return await r.json();
}

window.showToast = function(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
};

function getActivePatient() {
  return App.patients.find(p => p.id === App.activePatientId) || App.patients[0] || null;
}

function pctColor(p, sev) {
  if (sev === 'validity_alert' || sev === 'impaired' || sev === 'severe') return '#dc2626';
  if (sev === 'borderline') return '#d97706';
  if (sev === 'superior') return '#2563eb';
  return '#16a34a';
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

window.submitTestResult = async function(testId, testName, rawMetrics, note) {
  const pat = getActivePatient();
  if (!pat) { window.showToast('Veuillez créer un dossier patient.'); return null; }
  const res = await api('/api/score', 'POST', {
    patient_id: pat.id,
    test_id: testId,
    test_name: testName,
    raw_metrics: rawMetrics,
    qualitative_note: note || ''
  });
  await refreshPatients(pat.id);
  window.showToast(`${testName} enregistré et normé en C++ !`);
  return res;
};

window.renderScoreResultBox = function(el, rec) {
  if (!rec || !rec.scored_metrics) return;
  el.innerHTML = `
    <div class="result-summary-box">
      <div style="font-weight:700;margin-bottom:8px;color:#14532d">Résultats normatifs calculés (Population ${esc(rec.scored_metrics[0]?.age_bracket || '')}, NSC ${rec.scored_metrics[0]?.nsc || 2})</div>
      <table class="data-table">
        <thead><tr><th>Métrique</th><th>Score brut</th><th>Norme (M ± ET)</th><th>Score Z</th><th>Note T</th><th>Percentile</th><th>Classification</th></tr></thead>
        <tbody>
          ${rec.scored_metrics.map(m => `
            <tr>
              <td><b>${esc(m.label)}</b></td>
              <td>${m.raw_value} ${esc(m.unit)}</td>
              <td>${m.norm_mean} ± ${m.norm_sd}</td>
              <td><b>${m.z_score >= 0 ? '+' : ''}${m.z_score}</b></td>
              <td>${m.t_score}</td>
              <td>
                <span class="pct-bar-wrap"><span class="pct-bar-fill" style="width:${Math.min(100, m.percentile)}%;background:${pctColor(m.percentile, m.severity)}"></span></span>
                <b>P${m.percentile}</b>
              </td>
              <td><span class="pill sev-${m.severity}">${esc(m.classification)}</span></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
};

async function refreshPatients(selectId = null) {
  App.patients = await api('/api/patients');
  if (selectId && App.patients.some(p => p.id === selectId)) App.activePatientId = selectId;
  else if (!App.patients.some(p => p.id === App.activePatientId)) App.activePatientId = App.patients[0]?.id || null;
  renderTopbar();
  updateSidebarBadges();
}

function renderTopbar() {
  const sel = document.getElementById('patientSelect');
  sel.innerHTML = App.patients.map(p => `<option value="${esc(p.id)}" ${p.id === App.activePatientId ? 'selected' : ''}>${esc(p.name)} (${p.age} ans)</option>`).join('');
  const pat = getActivePatient();
  const meta = document.getElementById('patientMetaBadge');
  if (pat) {
    meta.textContent = `${pat.age} ans (${pat.age_bracket}) · ${pat.sex} · NSC ${pat.nsc} · ${pat.handedness} · ${pat.completed_count}/16 tests`;
  } else {
    meta.textContent = 'Aucun patient';
  }
}

function updateSidebarBadges() {
  const pat = getActivePatient();
  document.querySelectorAll('.badge-done').forEach(b => { b.className = 'badge-done'; b.textContent = ''; });
  if (!pat || !pat.tests) return;
  for (const [tid, rec] of Object.entries(pat.tests)) {
    const b = document.getElementById('badge-' + tid);
    if (!b) continue;
    const worst = (rec.scored_metrics || []).reduce((acc, m) => Math.min(acc, m.percentile), 100);
    const hasAlert = (rec.scored_metrics || []).some(m => m.severity === 'validity_alert' || m.severity === 'impaired' || m.severity === 'severe');
    const hasWarn = (rec.scored_metrics || []).some(m => m.severity === 'borderline');
    b.textContent = 'P' + Math.round(worst);
    b.className = 'badge-done ' + (hasAlert ? 'err' : (hasWarn ? 'warn' : 'ok'));
  }
}

// ============================================================================
// SVG Charts: Radar + Bell Curve
// ============================================================================
function buildRadarSvg(domainStats) {
  if (!domainStats.length) return '<div style="padding:30px;text-align:center;color:#64748b">Administrez des épreuves pour afficher le radar cognitif.</div>';
  const cx = 190, cy = 165, R = 115, n = domainStats.length;
  const rings = [25, 50, 75, 100];
  let svg = `<svg viewBox="0 0 380 330" width="100%" height="310">`;
  rings.forEach(pct => {
    const r = (pct / 100) * R;
    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${pct === 50 ? '#94a3b8' : '#e2e8f0'}" stroke-dasharray="${pct === 50 ? '4 3' : ''}"/>`;
  });
  // P5 threshold circle
  svg += `<circle cx="${cx}" cy="${cy}" r="${(5 / 100) * R + 6}" fill="rgba(220,38,38,0.08)" stroke="#fca5a5" stroke-dasharray="2 2"/>`;

  const pts = [];
  domainStats.forEach((d, i) => {
    const ang = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const xEnd = cx + R * Math.cos(ang), yEnd = cy + R * Math.sin(ang);
    svg += `<line x1="${cx}" y1="${cy}" x2="${xEnd}" y2="${yEnd}" stroke="#e2e8f0"/>`;
    const rVal = (Math.max(4, Math.min(99, d.meanPct)) / 100) * R;
    const px = cx + rVal * Math.cos(ang), py = cy + rVal * Math.sin(ang);
    pts.push([px, py, d]);
    const lx = cx + (R + 24) * Math.cos(ang), ly = cy + (R + 18) * Math.sin(ang);
    const shortName = d.domain.replace(' & Vitesse', '').replace(' & Praxies', '').replace(' de Performance', '').replace('Épisodique', 'Épisod.');
    svg += `<text x="${lx}" y="${ly}" font-size="10.5" font-weight="700" fill="#334155" text-anchor="middle" dominant-baseline="middle">${esc(shortName)}</text>`;
  });

  svg += `<polygon points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="rgba(15,118,110,0.22)" stroke="#0f766e" stroke-width="2.5"/>`;
  pts.forEach(([px, py, d]) => {
    const col = d.meanPct < 5 ? '#dc2626' : (d.meanPct < 15 ? '#d97706' : '#0f766e');
    svg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="${col}" stroke="#fff" stroke-width="1.5"><title>${esc(d.domain)} : P${d.meanPct.toFixed(1)}</title></circle>`;
  });
  svg += `</svg>`;
  return svg;
}

function buildBellCurveSvg(metric) {
  const z = metric ? Math.max(-3.5, Math.min(3.5, metric.z_score)) : 0;
  const W = 420, H = 210, padL = 30, padR = 30, baseY = 170, amp = 128;
  const xOf = zv => padL + ((zv + 3.5) / 7) * (W - padL - padR);
  const yOf = zv => baseY - amp * Math.exp(-0.5 * zv * zv);

  let curvePts = [];
  let fillPts = [`${xOf(-3.5).toFixed(1)},${baseY}`];
  for (let zv = -3.5; zv <= 3.51; zv += 0.1) {
    const x = xOf(zv).toFixed(1), y = yOf(zv).toFixed(1);
    curvePts.push(`${x},${y}`);
    if (zv <= z) fillPts.push(`${x},${y}`);
  }
  fillPts.push(`${xOf(z).toFixed(1)},${yOf(z).toFixed(1)}`);
  fillPts.push(`${xOf(z).toFixed(1)},${baseY}`);

  const col = metric ? pctColor(metric.percentile, metric.severity) : '#0f766e';
  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="205">
      <rect x="${xOf(-3.5)}" y="24" width="${xOf(-1.645) - xOf(-3.5)}" height="${baseY - 24}" fill="rgba(220,38,38,0.08)"/>
      <polygon points="${fillPts.join(' ')}" fill="${col}" fill-opacity="0.22"/>
      <polyline points="${curvePts.join(' ')}" fill="none" stroke="#1e293b" stroke-width="2.2"/>
      <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="#64748b"/>
      <line x1="${xOf(-1.645)}" y1="30" x2="${xOf(-1.645)}" y2="${baseY}" stroke="#dc2626" stroke-dasharray="3 3"/>
      <text x="${xOf(-1.645)}" y="22" font-size="10" fill="#dc2626" text-anchor="middle">P5 (Z=-1.65)</text>
      ${[-3,-2,-1,0,1,2,3].map(zv => `<text x="${xOf(zv)}" y="${baseY + 16}" font-size="10.5" fill="#475569" text-anchor="middle">${zv >= 0 ? '+' : ''}${zv}σ</text>`).join('')}
      ${metric ? `
        <line x1="${xOf(z)}" y1="32" x2="${xOf(z)}" y2="${baseY}" stroke="${col}" stroke-width="2.5"/>
        <circle cx="${xOf(z)}" cy="${yOf(z)}" r="5.5" fill="${col}" stroke="#fff" stroke-width="1.5"/>
        <text x="${Math.min(W - 75, Math.max(75, xOf(z)))}" y="${Math.max(46, yOf(z) - 12)}" font-size="11.5" font-weight="800" fill="${col}" text-anchor="middle">P${metric.percentile} (Z=${metric.z_score >= 0 ? '+' : ''}${metric.z_score})</text>
      ` : ''}
    </svg>`;
}

// ============================================================================
// Dashboard View
// ============================================================================
function renderDashboard(ws) {
  const pat = getActivePatient();
  if (!pat) {
    ws.innerHTML = `<div class="card"><h3>Aucun patient</h3><p>Créez un dossier patient via « + Nouveau patient ».</p></div>`;
    return;
  }

  const allMetrics = [];
  for (const rec of Object.values(pat.tests || {})) {
    for (const m of (rec.scored_metrics || [])) allMetrics.push({ ...m, timestamp: rec.timestamp });
  }
  const nonVal = allMetrics.filter(m => !m.is_validity);
  const impairedCnt = nonVal.filter(m => m.severity === 'impaired' || m.severity === 'severe').length;
  const borderCnt = nonVal.filter(m => m.severity === 'borderline').length;
  const meanPct = nonVal.length ? (nonVal.reduce((s, m) => s + m.percentile, 0) / nonVal.length) : 0;
  const tommAlerts = allMetrics.filter(m => m.is_validity && m.severity === 'validity_alert').length;
  const tommTested = allMetrics.some(m => m.is_validity);

  // Domain stats
  const domMap = {};
  for (const m of nonVal) {
    if (!domMap[m.domain]) domMap[m.domain] = { domain: m.domain, sumZ: 0, sumP: 0, n: 0 };
    domMap[m.domain].sumZ += m.z_score;
    domMap[m.domain].sumP += m.percentile;
    domMap[m.domain].n++;
  }
  const domStats = Object.values(domMap).map(d => ({ domain: d.domain, meanPct: d.sumP / d.n, meanZ: d.sumZ / d.n }));

  if (!App.selectedMetricId && allMetrics.length) App.selectedMetricId = allMetrics[0].metric_id;
  const selM = allMetrics.find(m => m.metric_id === App.selectedMetricId) || allMetrics[0] || null;

  ws.innerHTML = `
    <div class="disclaimer-banner">
      <b>Information clinique & normative :</b> Les 16 épreuves numériques et la base normative stratifiée par âge/NSC de NeuroPsySuite utilisent des paradigmes originaux et des distributions statistiques de référence issues de la littérature scientifique. Outil d'aide à l'évaluation et à la synthèse locale ne remplaçant pas les matériels éditeurs officiels ni le diagnostic du neuropsychologue clinicien.
    </div>

    <div class="page-header">
      <div>
        <h2 class="page-title">Tableau de Bord Neuropsychologique — ${esc(pat.name)}</h2>
        <p class="page-desc">${esc(pat.referral_reason || 'Aucun motif renseigné.')}</p>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-purple" id="dashGoAgent">Lancer l'Agent Local d'Interprétation →</button>
      </div>
    </div>

    <div class="grid-4" style="margin-bottom:18px">
      <div class="kpi-card">
        <div class="kpi-label">Épreuves administrées</div>
        <div class="kpi-val">${pat.completed_count} <span style="font-size:15px;color:#64748b">/ 16</span></div>
        <div class="kpi-sub">${allMetrics.length} indices normés enregistrés</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Percentile Moyen Global</div>
        <div class="kpi-val">${nonVal.length ? 'P' + meanPct.toFixed(0) : '—'}</div>
        <div class="kpi-sub">Référence : ${esc(pat.age_bracket)} · NSC ${pat.nsc}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Indices sensibles</div>
        <div class="kpi-val" style="color:${impairedCnt ? '#dc2626' : '#15803d'}">${impairedCnt} <span style="font-size:14px;color:#b45309">(+${borderCnt} lim.)</span></div>
        <div class="kpi-sub">Déficitaires (&lt;P5) et Limites (P5–P9)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Validité (TOMM)</div>
        <div class="kpi-val" style="font-size:19px;color:${tommAlerts ? '#dc2626' : (tommTested ? '#15803d' : '#64748b')}">
          ${tommAlerts ? 'Alerte Validité' : (tommTested ? 'Confirmée (≥45)' : 'Non testée')}
        </div>
        <div class="kpi-sub">${tommTested ? 'Contrôle TOMM enregistré' : 'Recommandé avant interprétation'}</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-title">Profil Cognitif par Domaine (Percentiles)</div>
        ${buildRadarSvg(domStats)}
      </div>
      <div class="card">
        <div class="card-title">Positionnement sur la Courbe de Gauss (Population)
          <select id="bellMetricSel" style="max-width:240px;font-size:12px;padding:4px 8px">
            ${allMetrics.map(m => `<option value="${esc(m.metric_id)}" ${selM && m.metric_id === selM.metric_id ? 'selected' : ''}>${esc(m.test_name)} — ${esc(m.label)}</option>`).join('')}
          </select>
        </div>
        <div id="bellWrap">${buildBellCurveSvg(selM)}</div>
        ${selM ? `<div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center;font-size:12.5px;margin-top:6px;color:#334155">
          <span>Brut : <b>${selM.raw_value} ${esc(selM.unit)}</b></span>
          <span>Norme : <b>${selM.norm_mean} ± ${selM.norm_sd}</b></span>
          <span>Note T : <b>${selM.t_score}</b></span>
          <span>Standard : <b>${selM.scaled_score}/19</b></span>
          <span>Éq. QI : <b>${selM.iq_score}</b></span>
        </div>` : ''}
      </div>
    </div>

    <div class="card">
      <div class="card-title">Tableau Complet des Scores Normés (Cliquez une ligne pour la voir sur la courbe de Gauss)</div>
      ${allMetrics.length ? `
        <table class="data-table">
          <thead><tr><th>Épreuve</th><th>Domaine</th><th>Métrique</th><th>Brut</th><th>Norme (M±ET)</th><th>Score Z</th><th>Percentile</th><th>Interprétation</th></tr></thead>
          <tbody>
            ${allMetrics.map(m => `
              <tr class="metric-row" data-mid="${esc(m.metric_id)}" style="cursor:pointer">
                <td><b>${esc(m.test_name)}</b></td>
                <td>${esc(m.domain)}</td>
                <td>${esc(m.label)}</td>
                <td><b>${m.raw_value}</b> ${esc(m.unit)}</td>
                <td style="color:#64748b">${m.norm_mean} ± ${m.norm_sd}</td>
                <td><b>${m.z_score >= 0 ? '+' : ''}${m.z_score}</b></td>
                <td>
                  <span class="pct-bar-wrap"><span class="pct-bar-fill" style="width:${Math.min(100, m.percentile)}%;background:${pctColor(m.percentile, m.severity)}"></span></span>
                  <b>P${m.percentile}</b>
                </td>
                <td><span class="pill sev-${m.severity}">${esc(m.classification)}</span></td>
              </tr>`).join('')}
          </tbody>
        </table>` : '<p style="color:#64748b">Aucun résultat enregistré pour ce patient. Choisissez une épreuve dans le menu à gauche.</p>'}
    </div>
  `;

  document.getElementById('dashGoAgent').onclick = () => switchView('agent');
  const bSel = document.getElementById('bellMetricSel');
  if (bSel) bSel.onchange = () => { App.selectedMetricId = bSel.value; renderDashboard(ws); appendScreenCopyright(ws); };
  ws.querySelectorAll('.metric-row').forEach(tr => {
    tr.onclick = () => { App.selectedMetricId = tr.dataset.mid; renderDashboard(ws); appendScreenCopyright(ws); };
  });
}

// ============================================================================
// Local Clinical Interpretation Agent View
// ============================================================================
async function renderAgentView(ws) {
  const pat = getActivePatient();
  if (!pat) return;

  ws.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Agent Local d'Interprétation Neuropsychologique</h2>
        <p class="page-desc">Moteur d'inférence clinique 100% local intégré en C++ (analyse multi-domaines, détection de dissociations sémiologiques, contrôle de validité TOMM) avec passerelle optionnelle vers un LLM local (Ollama / llama.cpp sur 127.0.0.1).</p>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-purple" id="agRunBtn">↻ Régénérer la synthèse</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Configuration du Moteur Local (Confidentialité 100% Hors-Ligne)</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <label style="display:flex;align-items:center;gap:6px;font-weight:600;cursor:pointer">
          <input type="checkbox" id="llmEnable" ${App.llmConfig.enabled ? 'checked' : ''}> Activer l'enrichissement LLM local (Ollama / llama.cpp)
        </label>
        <select id="llmMode" style="padding:5px 8px">
          <option value="ollama" ${App.llmConfig.mode === 'ollama' ? 'selected' : ''}>Ollama (localhost:11434)</option>
          <option value="openai_compat" ${App.llmConfig.mode === 'openai_compat' ? 'selected' : ''}>llama.cpp server (localhost:8080)</option>
        </select>
        <input type="number" id="llmPort" value="${App.llmConfig.port}" style="width:95px" title="Port local">
        <input type="text" id="llmModel" value="${esc(App.llmConfig.model)}" style="width:165px" placeholder="Nom du modèle">
        <button class="btn btn-secondary btn-sm" id="llmDetectBtn">Détecter serveur local</button>
        <span id="llmStatusTxt" style="font-size:12px;color:#475569">Moteur Expert C++ prêt (aucun envoi cloud)</span>
      </div>
    </div>

    <div id="agentReportContainer"><div class="card">Génération de l'analyse locale en cours...</div></div>

    <div class="card">
      <div class="card-title">Dialogue Clinique Interactif avec l'Agent Local</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
        ${[
          "Synthèse des fonctions exécutives",
          "Analyse du profil mnésique CVLT",
          "Y a-t-il un doute sur la validité (TOMM) ?",
          "Analyse de l'hétérogénéité WAIS-5",
          "Quels sont les points forts et fragilités ?",
          "Quelles recommandations proposer ?"
        ].map(q => `<button class="btn btn-secondary btn-sm ag-quick-q">${q}</button>`).join('')}
      </div>
      <div class="chat-box" id="agChatBox"></div>
      <div class="chat-input-row">
        <input type="text" id="agChatInput" placeholder="Posez une question clinique sur le profil de ${esc(pat.name)}...">
        <button class="btn btn-purple" id="agChatSend">Interroger l'agent</button>
      </div>
    </div>
  `;

  function readLlmCfg() {
    App.llmConfig = {
      enabled: document.getElementById('llmEnable').checked,
      mode: document.getElementById('llmMode').value,
      port: Number(document.getElementById('llmPort').value) || 11434,
      model: document.getElementById('llmModel').value.trim() || 'llama3.1'
    };
    return App.llmConfig;
  }

  document.getElementById('llmMode').onchange = (e) => {
    document.getElementById('llmPort').value = e.target.value === 'openai_compat' ? 8080 : 11434;
    readLlmCfg();
  };

  document.getElementById('llmDetectBtn').onclick = async () => {
    const cfg = readLlmCfg();
    const st = await api('/api/agent/detect-llm', 'POST', cfg);
    const el = document.getElementById('llmStatusTxt');
    el.textContent = st.message + (st.models && st.models.length ? ' · Modèles : ' + st.models.join(', ') : '');
    if (st.available && st.models && st.models.length) {
      document.getElementById('llmModel').value = st.models[0];
      readLlmCfg();
    }
  };

  async function runReport() {
    const box = document.getElementById('agentReportContainer');
    box.innerHTML = '<div class="card">Analyse neuropsychologique locale en cours...</div>';
    const rep = await api('/api/agent/report', 'POST', { patient_id: pat.id, llm: readLlmCfg() });
    box.innerHTML = `
      <div class="card">
        <div class="card-title">Conclusion Clinique Synthétique
          <span class="pill ${rep.validity_status === 'Alerte de validité' ? 'sev-impaired' : 'sev-normal'}">${esc(rep.validity_status)}</span>
        </div>
        <p style="font-size:14.5px;margin-top:0">${esc(rep.executive_summary)}</p>
        ${rep.llm_error ? `<div class="disclaimer-banner">Note LLM local : ${esc(rep.llm_error)} — Analyse réalisée par le moteur expert C++.</div>` : ''}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title">Schémas Sémiologiques & Dissociations Détectées</div>
          ${(rep.clinical_patterns || []).length ? rep.clinical_patterns.map(p => `
            <div class="pattern-card ${esc(p.level)}">
              <div style="font-weight:700;margin-bottom:3px">${esc(p.title)}</div>
              <div style="font-size:13px">${esc(p.detail)}</div>
            </div>`).join('') : '<p style="color:#64748b">Aucune dissociation particulière détectée.</p>'}
        </div>
        <div class="card">
          <div class="card-title">Recommandations & Pistes de Prise en Charge</div>
          <ul style="padding-left:18px;margin-top:0">
            ${(rep.recommendations || []).map(r => `<li style="margin-bottom:8px">${esc(r)}</li>`).join('')}
          </ul>
          <div class="card-title" style="margin-top:16px">Synthèse par Domaine</div>
          <table class="data-table">
            <thead><tr><th>Domaine</th><th>Statut</th><th>Moyenne</th></tr></thead>
            <tbody>
              ${(rep.domains || []).map(d => `
                <tr><td><b>${esc(d.domain)}</b></td><td>${esc(d.status)}</td><td><b>P${d.mean_percentile}</b> (Z=${d.mean_z})</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Rapport Rédigé Complet (Copiable / Exportable)
          <button class="btn btn-secondary btn-sm" id="copyMdBtn">Copier le texte</button>
        </div>
        <pre style="white-space:pre-wrap;font-family:inherit;background:#f8fafc;padding:14px;border-radius:8px;border:1px solid #e2e8f0;margin:0;font-size:13px">${esc(rep.narrative_markdown)}</pre>
      </div>
    `;
    document.getElementById('copyMdBtn').onclick = () => {
      navigator.clipboard.writeText(rep.narrative_markdown);
      window.showToast('Rapport copié dans le presse-papiers.');
    };
  }

  function renderChat() {
    const box = document.getElementById('agChatBox');
    if (!App.chatHistory.length) {
      box.innerHTML = `<div class="chat-msg chat-agent">Bonjour. Je suis l'agent neuropsychologique local de NeuroPsySuite. Posez-moi une question sur les résultats normatifs, les dissociations cognitives ou la validité du bilan de <b>${esc(pat.name)}</b>.</div>`;
      return;
    }
    box.innerHTML = App.chatHistory.map(m => `<div class="chat-msg ${m.role === 'user' ? 'chat-user' : 'chat-agent'}">${esc(m.text)}${m.source ? `<div style="font-size:10.5px;opacity:0.65;margin-top:4px">${esc(m.source)}</div>` : ''}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  async function askAgent(q) {
    if (!q.trim()) return;
    App.chatHistory.push({ role: 'user', text: q });
    renderChat();
    const res = await api('/api/agent/chat', 'POST', { patient_id: pat.id, question: q, llm: readLlmCfg() });
    App.chatHistory.push({ role: 'agent', text: res.answer, source: res.source });
    renderChat();
  }

  document.getElementById('agRunBtn').onclick = runReport;
  document.getElementById('agChatSend').onclick = () => {
    const inp = document.getElementById('agChatInput');
    const q = inp.value; inp.value = ''; askAgent(q);
  };
  document.getElementById('agChatInput').onkeydown = (e) => {
    if (e.key === 'Enter') { const q = e.target.value; e.target.value = ''; askAgent(q); }
  };
  ws.querySelectorAll('.ag-quick-q').forEach(b => b.onclick = () => askAgent(b.textContent));

  renderChat();
  await runReport();
}

// ============================================================================
// Normative Database Explorer & Calibrator View
// ============================================================================
async function renderNormsView(ws) {
  const pat = getActivePatient();
  let age = pat ? pat.age : 35;
  let nsc = pat ? pat.nsc : 2;
  let filterTest = 'all';

  ws.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Base de Données Normative Stratifiée (64 Métriques · 16 Épreuves)</h2>
        <p class="page-desc">Explorez les moyennes (M) et écarts-types (ET) de référence par tranche d'âge (6–90 ans) et niveau socio-culturel (NSC 1–3). Vous pouvez calibrer localement toute norme ou exporter la base en CSV.</p>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-primary" id="normExportCsv">Exporter CSV (Excel)</button>
      </div>
    </div>
    <div class="card">
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
        <label class="muted-label">Âge :</label>
        <select id="normAgeSel">
          <option value="9">6-11 ans (Enfant / KiTAP)</option>
          <option value="15">12-17 ans (Adolescent)</option>
          <option value="24">18-29 ans (Jeune adulte)</option>
          <option value="36">30-44 ans (Adulte)</option>
          <option value="52">45-59 ans (Adulte mûr)</option>
          <option value="67">60-74 ans (Senior)</option>
          <option value="80">75-90 ans (Âgé)</option>
        </select>
        <label class="muted-label">NSC :</label>
        <select id="normNscSel">
          <option value="1">NSC 1 (&lt; Bac)</option>
          <option value="2">NSC 2 (Bac / CFC)</option>
          <option value="3">NSC 3 (Supérieur)</option>
        </select>
        <label class="muted-label">Épreuve :</label>
        <select id="normTestSel"><option value="all">Toutes les 16 épreuves</option></select>
      </div>
      <div id="normTableWrap"></div>
    </div>
  `;

  // Pick closest bracket option for patient age
  const bracketAges = [9, 15, 24, 36, 52, 67, 80];
  const bIdx = age <= 11 ? 0 : age <= 17 ? 1 : age <= 29 ? 2 : age <= 44 ? 3 : age <= 59 ? 4 : age <= 74 ? 5 : 6;
  document.getElementById('normAgeSel').value = String(bracketAges[bIdx]);
  document.getElementById('normNscSel').value = String(nsc);

  async function loadTable() {
    age = Number(document.getElementById('normAgeSel').value);
    nsc = Number(document.getElementById('normNscSel').value);
    const list = await api(`/api/norms?age=${age}&nsc=${nsc}`);
    const tsel = document.getElementById('normTestSel');
    if (tsel.options.length <= 1) {
      const seen = new Map();
      list.forEach(x => seen.set(x.test_id, x.test_name));
      for (const [k, v] of seen.entries()) {
        const opt = document.createElement('option');
        opt.value = k; opt.textContent = v; tsel.appendChild(opt);
      }
    }
    const filtered = filterTest === 'all' ? list : list.filter(x => x.test_id === filterTest);
    document.getElementById('normTableWrap').innerHTML = `
      <table class="data-table">
        <thead><tr><th>Épreuve</th><th>Domaine</th><th>Métrique</th><th>Unité</th><th>Sens</th><th>Moyenne (M)</th><th>Écart-Type (ET)</th><th>Action</th></tr></thead>
        <tbody>
          ${filtered.map(n => `
            <tr>
              <td><b>${esc(n.test_name)}</b></td>
              <td>${esc(n.domain)}</td>
              <td>${esc(n.label)} ${n.overridden ? '<span class="pill sev-borderline">Personnalisée</span>' : ''}</td>
              <td>${esc(n.unit)}</td>
              <td style="font-size:11.5px;color:#64748b">${n.higher_is_better ? '↑ Plus élevé = meilleur' : '↓ Plus bas = meilleur'}</td>
              <td><input type="number" step="0.1" value="${n.mean}" id="nm-${n.metric_id}" style="width:82px;padding:4px 6px"></td>
              <td><input type="number" step="0.1" value="${n.sd}" id="ns-${n.metric_id}" style="width:74px;padding:4px 6px"></td>
              <td>
                <button class="btn btn-secondary btn-sm norm-save-btn" data-mid="${n.metric_id}" data-b="${n.bracket_idx}">Sauver</button>
                ${n.overridden ? `<button class="btn btn-secondary btn-sm norm-rst-btn" data-mid="${n.metric_id}" data-b="${n.bracket_idx}">Reset</button>` : ''}
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;

    document.querySelectorAll('.norm-save-btn').forEach(btn => {
      btn.onclick = async () => {
        const mid = btn.dataset.mid, b = Number(btn.dataset.b);
        await api('/api/norms/override', 'POST', {
          metric_id: mid, bracket: b, nsc,
          mean: Number(document.getElementById('nm-' + mid).value),
          sd: Number(document.getElementById('ns-' + mid).value)
        });
        await refreshPatients(App.activePatientId);
        window.showToast('Norme calibrée et dossiers recalculés.');
        loadTable();
      };
    });
    document.querySelectorAll('.norm-rst-btn').forEach(btn => {
      btn.onclick = async () => {
        await api('/api/norms/override', 'POST', {
          metric_id: btn.dataset.mid, bracket: Number(btn.dataset.b), nsc, reset: true
        });
        await refreshPatients(App.activePatientId);
        window.showToast('Norme réinitialisée.');
        loadTable();
      };
    });
  }

  document.getElementById('normAgeSel').onchange = loadTable;
  document.getElementById('normNscSel').onchange = loadTable;
  document.getElementById('normTestSel').onchange = (e) => { filterTest = e.target.value; loadTable(); };
  document.getElementById('normExportCsv').onclick = () => {
    window.open(`/api/norms/csv?age=${age}&nsc=${nsc}`, '_blank');
  };
  await loadTable();
}

// ============================================================================
// Navigation & Patient Modal
// ============================================================================
function setNavActive(selector) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  const target = document.querySelector(selector);
  if (target) target.classList.add('active');
}

function appendScreenCopyright(ws) {
  if (!ws || ws.querySelector('.screen-copyright')) return;
  const f = document.createElement('div');
  f.className = 'screen-copyright';
  f.textContent = 'NeuroPsySuite — Copyright 2026 Alex CHANACHEV';
  ws.appendChild(f);
}

async function switchView(view) {
  window.registerCleanup(null);
  App.activeView = view;
  App.activeTestId = null;
  setNavActive(`.nav-item[data-view="${view}"]`);
  const ws = document.getElementById('workspace');
  if (view === 'dashboard') renderDashboard(ws);
  else if (view === 'agent') await renderAgentView(ws);
  else if (view === 'norms') await renderNormsView(ws);
  appendScreenCopyright(ws);
}

function switchTest(testId) {
  window.registerCleanup(null);
  App.activeView = 'test';
  App.activeTestId = testId;
  setNavActive(`.nav-item[data-test="${testId}"]`);
  const ws = document.getElementById('workspace');
  const fn = window.NeuroTests && window.NeuroTests[testId];
  if (fn) fn(ws, getActivePatient());
  else ws.innerHTML = `<div class="card">Module ${esc(testId)} introuvable.</div>`;
  appendScreenCopyright(ws);
}

function openPatientModal(editMode = false) {
  const modal = document.getElementById('patientModal');
  const pat = editMode ? getActivePatient() : null;
  modal.dataset.editId = pat ? pat.id : '';
  document.getElementById('patientModalTitle').textContent = pat ? 'Modifier Dossier Patient' : 'Nouveau Dossier Patient';
  document.getElementById('pmName').value = pat ? pat.name : '';
  document.getElementById('pmAge').value = pat ? pat.age : 35;
  document.getElementById('pmSex').value = pat ? pat.sex : 'F';
  document.getElementById('pmNsc').value = pat ? String(pat.nsc) : '2';
  document.getElementById('pmHand').value = pat ? pat.handedness : 'Droitier';
  document.getElementById('pmReferral').value = pat ? (pat.referral_reason || '') : '';
  document.getElementById('pmDeleteBtn').classList.toggle('hidden', !pat || App.patients.length <= 1);
  modal.classList.remove('hidden');
}

async function init() {
  document.querySelectorAll('.nav-item[data-view]').forEach(b => b.onclick = () => switchView(b.dataset.view));
  document.querySelectorAll('.nav-item[data-test]').forEach(b => b.onclick = () => switchTest(b.dataset.test));

  document.getElementById('patientSelect').onchange = (e) => {
    App.activePatientId = e.target.value;
    App.selectedMetricId = null;
    App.chatHistory = [];
    renderTopbar();
    updateSidebarBadges();
    if (App.activeView === 'test') switchTest(App.activeTestId);
    else switchView(App.activeView);
  };

  document.getElementById('btnNewPatient').onclick = () => openPatientModal(false);
  document.getElementById('btnEditPatient').onclick = () => openPatientModal(true);
  document.getElementById('closePatientModal').onclick = () => document.getElementById('patientModal').classList.add('hidden');
  document.getElementById('pmCancelBtn').onclick = () => document.getElementById('patientModal').classList.add('hidden');

  document.getElementById('pmSaveBtn').onclick = async () => {
    const editId = document.getElementById('patientModal').dataset.editId;
    const payload = {
      id: editId,
      name: document.getElementById('pmName').value.trim() || 'Patient',
      age: Number(document.getElementById('pmAge').value) || 35,
      sex: document.getElementById('pmSex').value,
      nsc: Number(document.getElementById('pmNsc').value) || 2,
      handedness: document.getElementById('pmHand').value,
      referral_reason: document.getElementById('pmReferral').value.trim()
    };
    const saved = await api(editId ? '/api/patients/update' : '/api/patients', 'POST', payload);
    document.getElementById('patientModal').classList.add('hidden');
    await refreshPatients(saved.id || editId);
    switchView('dashboard');
    window.showToast(editId ? 'Dossier patient mis à jour.' : 'Nouveau dossier créé.');
  };

  document.getElementById('pmDeleteBtn').onclick = async () => {
    const editId = document.getElementById('patientModal').dataset.editId;
    if (!editId) return;
    await api('/api/patients/delete', 'POST', { id: editId });
    document.getElementById('patientModal').classList.add('hidden');
    await refreshPatients();
    switchView('dashboard');
    window.showToast('Dossier supprimé.');
  };

  document.getElementById('btnExportReport').onclick = () => {
    const pat = getActivePatient();
    if (pat) window.open(`/api/export/html?patient_id=${encodeURIComponent(pat.id)}`, '_blank');
  };

  await refreshPatients();
  switchView('dashboard');
}

window.addEventListener('DOMContentLoaded', init);
