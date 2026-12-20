// Copyright 2026 Alex CHANACHEV
window.NeuroTests = window.NeuroTests || {};

// ============================================================================
// 9. Empan de Corsi (Forward & Backward visuospatial working memory)
// ============================================================================
window.NeuroTests.corsi = function(container) {
  const layout = [
    [45, 30], [220, 22], [395, 42],
    [125, 118], [305, 112], [430, 155],
    [35, 225], [195, 238], [355, 248]
  ];
  let mode = 'fwd', span = 2, subTrial = 0, failsAtSpan = 0;
  let seq = [], userSeq = [], playing = false, accepting = false;
  let fwdSpan = 0, bwdSpan = 0, fwdTotal = 0, bwdTotal = 0, timers = [];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Empan de Corsi — Mémoire de Travail Visuo-Spatiale</h2>
        <p class="page-desc">Reproduisez la séquence d'illumination des blocs en <b>Ordre Endroit</b> puis en <b>Ordre Envers</b> (2 essais par longueur, arrêt après 2 échecs au même niveau).</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <button class="btn btn-primary btn-sm" id="corsiStartFwd">Démarrer Ordre Endroit</button>
        <button class="btn btn-accent btn-sm" id="corsiStartBwd">Démarrer Ordre Envers</button>
        <span class="hud-chip" id="corsiHud">En attente</span>
        <span class="hud-chip" id="corsiSpanHud">Endroit : — · Envers : —</span>
      </div>
      <div class="test-stage">
        <div class="corsi-board" id="corsiBoard">
          ${layout.map(([x, y], i) => `<div class="corsi-block" data-idx="${i}" style="left:${x}px;top:${y}px"></div>`).join('')}
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores Empan de Corsi & Normes</div>
      <div class="grid-4">
        <div class="form-field"><label>Empan Endroit</label><input type="number" id="inCorsiFwd" value="6"></div>
        <div class="form-field"><label>Empan Envers</label><input type="number" id="inCorsiBwd" value="5"></div>
        <div class="form-field"><label>Score cumulé (essais réussis)</label><input type="number" id="inCorsiTot" value="16"></div>
        <div class="form-field"><label>Observation clinique</label><input type="text" id="corsiNote" placeholder="Stratégie visuo-spatiale..."></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="corsiSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="corsiRes"></div>
    </div>
  `;

  const blocks = [...document.querySelectorAll('.corsi-block')];
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  function playTrial() {
    clearTimers();
    accepting = false; playing = true; userSeq = [];
    seq = [];
    while (seq.length < span) {
      const r = Math.floor(Math.random() * 9);
      if (seq[seq.length - 1] !== r && !seq.includes(r)) seq.push(r);
    }
    document.getElementById('corsiHud').textContent = `${mode === 'fwd' ? 'ENDROIT' : 'ENVERS'} — Niveau ${span} (Essai ${subTrial + 1}/2) : Observez...`;
    blocks.forEach(b => b.classList.remove('lit', 'clicked'));
    seq.forEach((bIdx, step) => {
      timers.push(setTimeout(() => {
        blocks[bIdx].classList.add('lit');
        window.playTone(440 + bIdx * 35, 220);
        timers.push(setTimeout(() => blocks[bIdx].classList.remove('lit'), 560));
      }, 650 + step * 820));
    });
    timers.push(setTimeout(() => {
      playing = false; accepting = true;
      document.getElementById('corsiHud').textContent = `${mode === 'fwd' ? 'Reproduisez dans le MÊME ordre' : 'Reproduisez en ORDRE INVERSE'} (${span} blocs)`;
    }, 650 + seq.length * 820));
  }

  blocks.forEach(b => {
    b.onclick = () => {
      if (!accepting || playing) return;
      const idx = Number(b.dataset.idx);
      userSeq.push(idx);
      b.classList.add('clicked');
      window.playTone(540, 80);
      setTimeout(() => b.classList.remove('clicked'), 240);
      if (userSeq.length < seq.length) return;
      accepting = false;
      const target = mode === 'fwd' ? seq : [...seq].reverse();
      const ok = target.every((v, i) => v === userSeq[i]);
      if (ok) {
        window.playTone(840, 120);
        if (mode === 'fwd') { fwdTotal++; fwdSpan = Math.max(fwdSpan, span); }
        else { bwdTotal++; bwdSpan = Math.max(bwdSpan, span); }
      } else {
        window.playTone(210, 180, 'sawtooth');
        failsAtSpan++;
      }
      document.getElementById('corsiSpanHud').textContent = `Endroit : ${fwdSpan || '—'} · Envers : ${bwdSpan || '—'}`;
      subTrial++;
      if (failsAtSpan >= 2 || span >= 9) {
        document.getElementById('corsiHud').textContent = `Phase ${mode === 'fwd' ? 'Endroit' : 'Envers'} terminée (Empan = ${mode === 'fwd' ? fwdSpan : bwdSpan})`;
        if (fwdSpan) document.getElementById('inCorsiFwd').value = fwdSpan;
        if (bwdSpan) document.getElementById('inCorsiBwd').value = bwdSpan;
        document.getElementById('inCorsiTot').value = fwdTotal + bwdTotal;
        window.showToast('Phase Corsi terminée.');
        return;
      }
      if (subTrial >= 2) { span++; subTrial = 0; failsAtSpan = 0; }
      timers.push(setTimeout(playTrial, 850));
    };
  });

  document.getElementById('corsiStartFwd').onclick = () => { mode = 'fwd'; span = 2; subTrial = 0; failsAtSpan = 0; fwdSpan = 0; fwdTotal = 0; playTrial(); };
  document.getElementById('corsiStartBwd').onclick = () => { mode = 'bwd'; span = 2; subTrial = 0; failsAtSpan = 0; bwdSpan = 0; bwdTotal = 0; playTrial(); };
  window.registerCleanup(clearTimers);

  document.getElementById('corsiSave').onclick = async () => {
    const res = await window.submitTestResult('corsi', 'Empan de Corsi', {
      corsi_fwd_span: Number(document.getElementById('inCorsiFwd').value),
      corsi_bwd_span: Number(document.getElementById('inCorsiBwd').value),
      corsi_total_score: Number(document.getElementById('inCorsiTot').value)
    }, document.getElementById('corsiNote').value);
    window.renderScoreResultBox(document.getElementById('corsiRes'), res);
  };
};

// ============================================================================
// 10. CVLT (California Verbal Learning Test — 16 mots FR, 4 catégories)
// ============================================================================
window.NeuroTests.cvlt = function(container) {
  const listA = [
    { w: 'Abricot', cat: 'Fruits' }, { w: 'Marteau', cat: 'Outils' }, { w: 'Écharpe', cat: 'Vêtements' }, { w: 'Cannelle', cat: 'Épices' },
    { w: 'Cerise', cat: 'Fruits' }, { w: 'Tournevis', cat: 'Outils' }, { w: 'Manteau', cat: 'Vêtements' }, { w: 'Safran', cat: 'Épices' },
    { w: 'Poire', cat: 'Fruits' }, { w: 'Cisailles', cat: 'Outils' }, { w: 'Gants', cat: 'Vêtements' }, { w: 'Paprika', cat: 'Épices' },
    { w: 'Mangue', cat: 'Fruits' }, { w: 'Rabot', cat: 'Outils' }, { w: 'Chapeau', cat: 'Vêtements' }, { w: 'Muscade', cat: 'Épices' }
  ];
  const phases = [
    { id: 'r1', lbl: 'Rappel 1' }, { id: 'r2', lbl: 'Rappel 2' }, { id: 'r3', lbl: 'Rappel 3' },
    { id: 'r4', lbl: 'Rappel 4' }, { id: 'r5', lbl: 'Rappel 5' }, { id: 'rlct', lbl: 'RL Court Terme' },
    { id: 'rllt', lbl: 'RL Long Terme' }, { id: 'rilt', lbl: 'RI Long Terme' }, { id: 'recog', lbl: 'Reconnaissance' }
  ];
  const state = {};
  phases.forEach(p => state[p.id] = new Set());
  let activePhase = 'r1', intrusions = 0;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">CVLT — Apprentissage & Mémoire Épisodique Verbale</h2>
        <p class="page-desc">Liste A originale de 16 mots (4 catégories : Fruits, Outils, Vêtements, Épices). Cochez les mots rappelés par le patient à chaque essai, ou utilisez la lecture audio intégrée.</p>
      </div>
    </div>
    <div class="card">
      <div class="tabs-row" id="cvltTabs">
        ${phases.map((p, i) => `<button class="tab-btn ${i === 0 ? 'active' : ''}" data-ph="${p.id}">${p.lbl} (<span id="cnt-${p.id}">0</span>)</button>`).join('')}
      </div>
      <div class="live-hud">
        <button class="btn btn-secondary btn-sm" id="cvltSpeak">🔊 Lire la Liste A à voix haute</button>
        <button class="btn btn-danger btn-sm" id="cvltAddIntr">+ Ajouter Intrusion (<span id="cvltIntrCnt">0</span>)</button>
        <button class="btn btn-secondary btn-sm" id="cvltClearPh">Effacer cet essai</button>
      </div>
      <div class="word-grid" id="cvltGrid"></div>
    </div>
    <div class="card">
      <div class="card-title">Profil CVLT & Calcul Normatif (Encodage / Stockage / Récupération)</div>
      <div class="grid-4">
        <div class="form-field"><label>Total R1–R5 (/80)</label><input type="number" id="inCvltTot" value="55"></div>
        <div class="form-field"><label>Essai 1 (/16)</label><input type="number" id="inCvltR1" value="7"></div>
        <div class="form-field"><label>Essai 5 (/16)</label><input type="number" id="inCvltR5" value="13"></div>
        <div class="form-field"><label>RL Court Terme (/16)</label><input type="number" id="inCvltRlct" value="12"></div>
        <div class="form-field"><label>RL Long Terme (/16)</label><input type="number" id="inCvltRllt" value="12"></div>
        <div class="form-field"><label>RI Long Terme (/16)</label><input type="number" id="inCvltRilt" value="14"></div>
        <div class="form-field"><label>Reconnaissance Cibles (/16)</label><input type="number" id="inCvltRec" value="15"></div>
        <div class="form-field"><label>Intrusions totales</label><input type="number" id="inCvltIntr" value="0"></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Observation clinique (regroupement sémantique, effet primauté/récence)</label><input type="text" id="cvltNote" placeholder="Ex. Sensibilité à l'indiçage, regroupement catégoriel..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="cvltSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="cvltRes"></div>
    </div>
  `;

  function syncInputs() {
    phases.forEach(p => { document.getElementById('cnt-' + p.id).textContent = state[p.id].size; });
    const tot = state.r1.size + state.r2.size + state.r3.size + state.r4.size + state.r5.size;
    if (tot > 0) {
      document.getElementById('inCvltTot').value = tot;
      document.getElementById('inCvltR1').value = state.r1.size;
      document.getElementById('inCvltR5').value = state.r5.size;
    }
    if (state.rlct.size > 0) document.getElementById('inCvltRlct').value = state.rlct.size;
    if (state.rllt.size > 0) document.getElementById('inCvltRllt').value = state.rllt.size;
    if (state.rilt.size > 0) document.getElementById('inCvltRilt').value = state.rilt.size;
    if (state.recog.size > 0) document.getElementById('inCvltRec').value = state.recog.size;
    document.getElementById('inCvltIntr').value = intrusions;
  }

  function renderGrid() {
    const g = document.getElementById('cvltGrid');
    g.innerHTML = '';
    listA.forEach((item, idx) => {
      const b = document.createElement('button');
      b.className = 'word-pill' + (state[activePhase].has(idx) ? ' recalled' : '');
      b.innerHTML = `${item.w}<div style="font-size:10px;opacity:0.7">${item.cat}</div>`;
      b.onclick = () => {
        if (state[activePhase].has(idx)) state[activePhase].delete(idx); else state[activePhase].add(idx);
        b.classList.toggle('recalled');
        syncInputs();
      };
      g.appendChild(b);
    });
  }

  document.querySelectorAll('#cvltTabs .tab-btn').forEach(b => {
    b.onclick = () => {
      activePhase = b.dataset.ph;
      document.querySelectorAll('#cvltTabs .tab-btn').forEach(x => x.classList.toggle('active', x === b));
      renderGrid();
    };
  });
  document.getElementById('cvltSpeak').onclick = () => window.speakFr(listA.map(x => x.w).join(' ... '));
  document.getElementById('cvltAddIntr').onclick = () => { intrusions++; document.getElementById('cvltIntrCnt').textContent = intrusions; syncInputs(); };
  document.getElementById('cvltClearPh').onclick = () => { state[activePhase].clear(); renderGrid(); syncInputs(); };
  renderGrid();

  document.getElementById('cvltSave').onclick = async () => {
    const res = await window.submitTestResult('cvlt', 'CVLT', {
      cvlt_r1_r5: Number(document.getElementById('inCvltTot').value),
      cvlt_r1: Number(document.getElementById('inCvltR1').value),
      cvlt_r5: Number(document.getElementById('inCvltR5').value),
      cvlt_rlct: Number(document.getElementById('inCvltRlct').value),
      cvlt_rllt: Number(document.getElementById('inCvltRllt').value),
      cvlt_rilt: Number(document.getElementById('inCvltRilt').value),
      cvlt_recog_hits: Number(document.getElementById('inCvltRec').value),
      cvlt_intrusions: Number(document.getElementById('inCvltIntr').value)
    }, document.getElementById('cvltNote').value);
    window.renderScoreResultBox(document.getElementById('cvltRes'), res);
  };
};

// ============================================================================
// 11. Figure Complexe de Rey-Osterrieth (FCR) — Dessin + Cotation 18 éléments
// ============================================================================
window.NeuroTests.fcr = function(container) {
  const elements18 = [
    "1. Croix supérieure gauche", "2. Grand rectangle central", "3. Croix de Saint-André (diagonales)",
    "4. Médiane horizontale du rectangle", "5. Médiane verticale du rectangle", "6. Petit rectangle interne gauche",
    "7. Petit trait horizontal au-dessus du petit rectangle", "8. Quatre traits parallèles (quart sup. gauche)",
    "9. Triangle rectangle supérieur droit", "10. Petite verticale dans le quart sup. droit",
    "11. Cercle avec trois points", "12. Cinq traits parallèles obliques (inf. droit)",
    "13. Grand triangle latéral droit", "14. Losange à la pointe droite", "15. Trait vertical dans le triangle droit",
    "16. Prolongement de la médiane horizontale à droite", "17. Croix inférieure sous le rectangle",
    "18. Carré inférieur gauche avec diagonale"
  ];
  const scoresCopy = Array(18).fill(2);
  let drawing = false, penColor = '#0f172a', t0 = null, timerIv = null;

  const reySvg = `
    <svg viewBox="0 0 420 260" width="100%" height="230" style="background:#fff;border:1px solid #cbd5e1;border-radius:10px">
      <g stroke="#0f172a" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <!-- Grand rectangle (2) -->
        <rect x="90" y="65" width="180" height="120"/>
        <!-- Diagonales (3) & Médianes (4,5) -->
        <line x1="90" y1="65" x2="270" y2="185"/>
        <line x1="270" y1="65" x2="90" y2="185"/>
        <line x1="90" y1="125" x2="355" y2="125"/>
        <line x1="180" y1="65" x2="180" y2="185"/>
        <!-- Croix sup gauche (1) -->
        <line x1="55" y1="40" x2="55" y2="95"/><line x1="40" y1="55" x2="70" y2="55"/><line x1="55" y1="95" x2="90" y2="95"/>
        <!-- Petit rectangle interne gauche (6,7) -->
        <rect x="90" y="95" width="38" height="60"/>
        <line x1="90" y1="95" x2="128" y2="155"/><line x1="128" y1="95" x2="90" y2="155"/>
        <line x1="98" y1="84" x2="122" y2="84"/>
        <!-- 4 traits parallèles (8) -->
        <line x1="104" y1="65" x2="104" y2="79"/><line x1="118" y1="65" x2="118" y2="79"/>
        <line x1="132" y1="65" x2="132" y2="79"/><line x1="146" y1="65" x2="146" y2="79"/>
        <!-- Triangle sup droit (9,10) -->
        <polygon points="180,65 180,25 270,65"/>
        <line x1="210" y1="65" x2="210" y2="105"/>
        <!-- Cercle avec 3 points (11) -->
        <circle cx="238" cy="92" r="14"/>
        <circle cx="233" cy="89" r="1.6" fill="#0f172a"/><circle cx="243" cy="89" r="1.6" fill="#0f172a"/><circle cx="238" cy="97" r="1.6" fill="#0f172a"/>
        <!-- 5 obliques inf droit (12) -->
        <line x1="200" y1="142" x2="214" y2="156"/><line x1="212" y1="142" x2="226" y2="156"/>
        <line x1="224" y1="142" x2="238" y2="156"/><line x1="236" y1="142" x2="250" y2="156"/>
        <line x1="248" y1="142" x2="262" y2="156"/>
        <!-- Grand triangle droit (13) + verticale (15) + losange (14) -->
        <polygon points="270,65 355,125 270,185"/>
        <line x1="305" y1="90" x2="305" y2="160"/>
        <polygon points="355,125 370,113 385,125 370,137"/>
        <!-- Croix inférieure (17) -->
        <line x1="180" y1="185" x2="180" y2="232"/><line x1="164" y1="216" x2="196" y2="216"/>
        <!-- Carré inf gauche (18) -->
        <rect x="90" y="185" width="46" height="42"/><line x1="90" y1="185" x2="136" y2="227"/>
      </g>
    </svg>`;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Figure Complexe de Rey-Osterrieth (FCR)</h2>
        <p class="page-desc">Administrez la <b>Copie</b> (avec changement de couleurs chronologique pour objectiver le Type de copie I–VII) puis masquez le modèle pour le <b>Rappel Différé</b>. Cotation structurée en 18 éléments (/36).</p>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-title">Modèle FCR (Phase Copie)
          <button class="btn btn-secondary btn-sm" id="fcrToggleModel">Masquer le modèle (Rappel)</button>
        </div>
        <div id="fcrModelWrap">${reySvg}</div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <span style="font-size:12px;font-weight:700">Couleur chronologique :</span>
          ${['#0f172a','#2563eb','#16a34a','#d97706','#dc2626'].map((c, i) => `<button class="btn btn-sm fcr-col" data-c="${c}" style="background:${c};color:#fff">${i + 1}</button>`).join('')}
          <button class="btn btn-secondary btn-sm" id="fcrClearCanvas">Effacer dessin</button>
          <span class="hud-chip" id="fcrChrono">0 s</span>
          <button class="btn btn-primary btn-sm" id="fcrChronoBtn">▶ Chrono</button>
        </div>
      </div>
      <div class="card">
        <div class="card-title">Canevas de Dessin du Patient (Souris / Stylet)</div>
        <canvas id="fcrCanvas" width="480" height="290" class="interactive-canvas" style="width:100%"></canvas>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Grille de Cotation d'Osterrieth (18 éléments : 0 / 0.5 / 1 / 2 pts) — Total Copie : <span id="fcrLiveSum" style="color:#0f766e">36.0 / 36</span></div>
      <div class="grid-3" id="fcrGrid18" style="max-height:240px;overflow-y:auto;padding-right:6px"></div>
      <div class="grid-4" style="margin-top:14px">
        <div class="form-field"><label>Score Copie (/36)</label><input type="number" step="0.5" id="inFcrCopy" value="34"></div>
        <div class="form-field"><label>Temps de Copie (s)</label><input type="number" id="inFcrTime" value="150"></div>
        <div class="form-field"><label>Rappel Différé (/36)</label><input type="number" step="0.5" id="inFcrRec" value="22"></div>
        <div class="form-field"><label>Type de Copie (Osterrieth)</label>
          <select id="fcrType">
            <option value="Type I (Armature centrale)">Type I — Construction sur armature</option>
            <option value="Type II (Détails englobés)">Type II — Détails englobés</option>
            <option value="Type III (Contour général)">Type III — Contour général</option>
            <option value="Type IV (Juxtaposition détails)">Type IV — Juxtaposition de détails</option>
            <option value="Type V (Détails sur fond confus)">Type V — Détails sur fond confus</option>
          </select>
        </div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="fcrSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="fcrRes"></div>
    </div>
  `;

  const canvas = document.getElementById('fcrCanvas');
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  let lastPt = null;
  function getPt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  }
  canvas.onpointerdown = (e) => { drawing = true; lastPt = getPt(e); canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => {
    if (!drawing) return;
    const p = getPt(e);
    ctx.strokeStyle = penColor;
    ctx.beginPath(); ctx.moveTo(lastPt.x, lastPt.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    lastPt = p;
  };
  canvas.onpointerup = () => { drawing = false; };
  document.querySelectorAll('.fcr-col').forEach(b => b.onclick = () => { penColor = b.dataset.c; });
  document.getElementById('fcrClearCanvas').onclick = () => ctx.clearRect(0, 0, canvas.width, canvas.height);

  let hidden = false;
  document.getElementById('fcrToggleModel').onclick = (e) => {
    hidden = !hidden;
    document.getElementById('fcrModelWrap').style.visibility = hidden ? 'hidden' : 'visible';
    e.target.textContent = hidden ? 'Afficher le modèle (Copie)' : 'Masquer le modèle (Rappel)';
  };

  document.getElementById('fcrChronoBtn').onclick = (e) => {
    if (timerIv) {
      clearInterval(timerIv); timerIv = null;
      const s = Math.round((performance.now() - t0) / 1000);
      document.getElementById('inFcrTime').value = s;
      e.target.textContent = '▶ Chrono';
    } else {
      t0 = performance.now();
      e.target.textContent = '⏹ Stop';
      timerIv = setInterval(() => {
        document.getElementById('fcrChrono').textContent = Math.round((performance.now() - t0) / 1000) + ' s';
      }, 500);
    }
  };
  window.registerCleanup(() => { if (timerIv) clearInterval(timerIv); });

  const grid18 = document.getElementById('fcrGrid18');
  elements18.forEach((lbl, idx) => {
    const div = document.createElement('div');
    div.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border:1px solid #e2e8f0;border-radius:6px;font-size:12px;background:#f8fafc';
    div.innerHTML = `<span>${lbl}</span><select data-el="${idx}" style="padding:2px 4px;font-size:12px"><option value="2" selected>2</option><option value="1">1</option><option value="0.5">0.5</option><option value="0">0</option></select>`;
    div.querySelector('select').onchange = (e) => {
      scoresCopy[idx] = Number(e.target.value);
      const sum = scoresCopy.reduce((a, b) => a + b, 0);
      document.getElementById('fcrLiveSum').textContent = sum.toFixed(1) + ' / 36';
      document.getElementById('inFcrCopy').value = sum.toFixed(1);
    };
    grid18.appendChild(div);
  });

  document.getElementById('fcrSave').onclick = async () => {
    const res = await window.submitTestResult('fcr', 'Figure de Rey (FCR)', {
      fcr_copy_score: Number(document.getElementById('inFcrCopy').value),
      fcr_copy_time: Number(document.getElementById('inFcrTime').value),
      fcr_recall_score: Number(document.getElementById('inFcrRec').value)
    }, document.getElementById('fcrType').value);
    window.renderScoreResultBox(document.getElementById('fcrRes'), res);
  };
};

// ============================================================================
// 12. Batteries d'évaluation des Praxies (Mahieux / Peigneux)
// ============================================================================
window.NeuroTests.praxies = function(container) {
  const sections = [
    { key: 'sym', title: 'Gestes symboliques / intransitifs (/10)', items: ['Faire le salut militaire', 'Dire au revoir de la main', 'Faire signe de se taire (chut)', 'Faire signe de venir', 'Faire signe "Stop"'] },
    { key: 'mim', title: 'Mimes d\'utilisation d\'objets (/10)', items: ['Se brosser les dents', 'Planter un clou avec un marteau', 'Couper une feuille aux ciseaux', 'Ouvrir une serrure avec une clé', 'Boire dans un verre'] },
    { key: 'imi', title: 'Imitation de gestes sans signification (/10)', items: ['Anneau pouce-index main dominante', 'Dos de la main sous le menton', 'Papillon bimanuel (pouces croisés)', 'Index sur l\'oreille opposée', 'Poing fermé contre paume ouverte'] },
    { key: 'con', title: 'Praxies constructives & bucco-faciales (/10)', items: ['Dessin d\'un cube en perspective', 'Dessin d\'une marguerite / horloge', 'Gonfler les joues', 'Siffler / souffler une bougie', 'Claquer la langue'] }
  ];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Batterie d'Évaluation des Praxies (Mahieux & Peigneux)</h2>
        <p class="page-desc">Évaluation structurée des praxies idéomotrices (symboliques et mimes d'objets), de l'imitation de gestes abstraits, ainsi que des praxies constructives et bucco-faciales. Cotation : <b>2 = Réussi</b>, <b>1 = Ébauche / Corps-objet / Auto-corrigé</b>, <b>0 = Échec</b>.</p>
      </div>
    </div>
    <div class="grid-2" id="praxSections"></div>
    <div class="card">
      <div class="card-title">Scores Praxies & Analyse Normative</div>
      <div class="grid-4">
        <div class="form-field"><label>Idéomotrices (/20)</label><input type="number" id="inPraxIdm" value="20" readonly></div>
        <div class="form-field"><label>Imitation abstraite (/10)</label><input type="number" id="inPraxImi" value="10" readonly></div>
        <div class="form-field"><label>Constructives/BF (/10)</label><input type="number" id="inPraxCon" value="10" readonly></div>
        <div class="form-field"><label>Score Global (/40)</label><input type="number" id="inPraxTot" value="40" readonly></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Analyse qualitative des erreurs (corps comme objet, parapraxie spatiale, persévération)</label><input type="text" id="praxNote" placeholder="Ex. Quelques utilisations du corps comme objet corrigées sur consigne..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="praxSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="praxRes"></div>
    </div>
  `;

  const secWrap = document.getElementById('praxSections');
  const vals = { sym: [2,2,2,2,2], mim: [2,2,2,2,2], imi: [2,2,2,2,2], con: [2,2,2,2,2] };

  function recalc() {
    const idm = vals.sym.reduce((a,b)=>a+b,0) + vals.mim.reduce((a,b)=>a+b,0);
    const imi = vals.imi.reduce((a,b)=>a+b,0);
    const con = vals.con.reduce((a,b)=>a+b,0);
    document.getElementById('inPraxIdm').value = idm;
    document.getElementById('inPraxImi').value = imi;
    document.getElementById('inPraxCon').value = con;
    document.getElementById('inPraxTot').value = idm + imi + con;
  }

  sections.forEach(sec => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<div class="card-title">${sec.title}</div>` + sec.items.map((it, idx) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid #f1f5f9">
        <span>${idx + 1}. ${it}</span>
        <select class="prax-sel" data-k="${sec.key}" data-i="${idx}" style="padding:4px 8px">
          <option value="2" selected>2 — Normal</option>
          <option value="1">1 — Ébauche / BPO</option>
          <option value="0">0 — Échec</option>
        </select>
      </div>`).join('');
    secWrap.appendChild(card);
  });
  secWrap.querySelectorAll('.prax-sel').forEach(s => {
    s.onchange = () => { vals[s.dataset.k][Number(s.dataset.i)] = Number(s.value); recalc(); };
  });

  document.getElementById('praxSave').onclick = async () => {
    const res = await window.submitTestResult('praxies', 'Praxies (Mahieux/Peigneux)', {
      prax_ideomotor: Number(document.getElementById('inPraxIdm').value),
      prax_imitation: Number(document.getElementById('inPraxImi').value),
      prax_construct: Number(document.getElementById('inPraxCon').value),
      prax_total: Number(document.getElementById('inPraxTot').value)
    }, document.getElementById('praxNote').value);
    window.renderScoreResultBox(document.getElementById('praxRes'), res);
  };
};

// ============================================================================
// 13. BDAE (Boston Diagnostic Aphasia Examination — Batterie Langage)
// ============================================================================
window.NeuroTests.bdae = function(container) {
  const namingItems = [
    { name: 'Clé', svg: '<circle cx="28" cy="35" r="11" stroke="#0f172a" stroke-width="3" fill="none"/><line x1="39" y1="35" x2="72" y2="35" stroke="#0f172a" stroke-width="3"/><line x1="58" y1="35" x2="58" y2="45" stroke="#0f172a" stroke-width="3"/><line x1="68" y1="35" x2="68" y2="45" stroke="#0f172a" stroke-width="3"/>' },
    { name: 'Horloge', svg: '<circle cx="45" cy="35" r="22" stroke="#0f172a" stroke-width="3" fill="none"/><line x1="45" y1="35" x2="45" y2="20" stroke="#0f172a" stroke-width="3"/><line x1="45" y1="35" x2="57" y2="38" stroke="#0f172a" stroke-width="3"/>' },
    { name: 'Maison', svg: '<polygon points="45,10 18,32 72,32" stroke="#0f172a" stroke-width="3" fill="none"/><rect x="24" y="32" width="42" height="28" stroke="#0f172a" stroke-width="3" fill="none"/><rect x="39" y="43" width="12" height="17" stroke="#0f172a" stroke-width="2" fill="none"/>' },
    { name: 'Parapluie', svg: '<path d="M18 34 C18 14 72 14 72 34 Z" stroke="#0f172a" stroke-width="3" fill="none"/><path d="M45 34 L45 56 C45 62 37 62 37 56" stroke="#0f172a" stroke-width="3" fill="none"/>' },
    { name: 'Ciseaux', svg: '<circle cx="26" cy="48" r="8" stroke="#0f172a" stroke-width="3" fill="none"/><circle cx="26" cy="24" r="8" stroke="#0f172a" stroke-width="3" fill="none"/><line x1="33" y1="44" x2="72" y2="22" stroke="#0f172a" stroke-width="3"/><line x1="33" y1="28" x2="72" y2="50" stroke="#0f172a" stroke-width="3"/>' }
  ];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">BDAE — Évaluation du Langage et de l'Aphasie</h2>
        <p class="page-desc">Évaluation multimodale inspirée du Boston Diagnostic Aphasia Examination : Compréhension orale, Dénomination sur planches vectorielles, Répétition, Lecture/Écriture et Échelle de Sévérité (0–5).</p>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-title">Planches de Dénomination Visuelle (Stimuli originaux)</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          ${namingItems.map((it, i) => `
            <div style="border:1px solid #cbd5e1;border-radius:10px;padding:8px;text-align:center;width:110px;background:#fff">
              <svg viewBox="0 0 90 70" width="84" height="62">${it.svg}</svg>
              <div style="font-size:11px;color:#64748b">${it.name}</div>
              <label style="font-size:11.5px;cursor:pointer"><input type="checkbox" class="bdae-nam-chk" checked> Réussi</label>
            </div>`).join('')}
        </div>
        <div class="card-title" style="margin-top:12px">Phrases de Répétition (Haute & Basse probabilité)</div>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#334155">
          <li>« Le soleil brille dans le ciel bleu. »</li>
          <li>« Ils ont entendu parler de lui à la radio. »</li>
          <li>« Le chapeau de paille flotte près du pont. »</li>
          <li>« Constitutionnellement, la bibliothèque est fermée. »</li>
        </ul>
      </div>
      <div class="card">
        <div class="card-title">Cotation des Sous-Échelles BDAE</div>
        <div class="form-grid">
          <div class="form-field"><label>Compréhension orale (/20)</label><input type="number" min="0" max="20" id="inBdaeComp" value="20"></div>
          <div class="form-field"><label>Dénomination (/20)</label><input type="number" min="0" max="20" id="inBdaeNam" value="20"></div>
          <div class="form-field"><label>Répétition (/16)</label><input type="number" min="0" max="16" id="inBdaeRep" value="16"></div>
          <div class="form-field"><label>Lecture & Écriture (/14)</label><input type="number" min="0" max="14" id="inBdaeRw" value="14"></div>
          <div class="form-field full"><label>Échelle de Sévérité BDAE (0 = aucune communication, 5 = langage normal)</label>
            <select id="inBdaeSev">
              <option value="5" selected>5 — Handicap minime ou absent</option>
              <option value="4">4 — Perte de fluence ou facilité d'expression mineure</option>
              <option value="3">3 — Discussion possible avec aide</option>
              <option value="2">2 — Conversation possible sur sujets familiers</option>
              <option value="1">1 — Communication fragmentaire</option>
              <option value="0">0 — Absence d'expression utilisable</option>
            </select>
          </div>
          <div class="form-field full"><label>Profil sémiologique (fluence, paraphasies, agrammatisme)</label>
            <input type="text" id="bdaeNote" placeholder="Ex. Discours fluent sans paraphasie ni manque du mot...">
          </div>
        </div>
        <div style="margin-top:14px"><button class="btn btn-primary" id="bdaeSave">Calculer les percentiles & Enregistrer (C++)</button></div>
        <div id="bdaeRes"></div>
      </div>
    </div>
  `;

  document.querySelectorAll('.bdae-nam-chk').forEach(chk => {
    chk.onchange = () => {
      const ok = [...document.querySelectorAll('.bdae-nam-chk')].filter(x => x.checked).length;
      document.getElementById('inBdaeNam').value = ok * 4;
    };
  });

  document.getElementById('bdaeSave').onclick = async () => {
    const res = await window.submitTestResult('bdae', 'BDAE', {
      bdae_comprehension: Number(document.getElementById('inBdaeComp').value),
      bdae_naming: Number(document.getElementById('inBdaeNam').value),
      bdae_repetition: Number(document.getElementById('inBdaeRep').value),
      bdae_readwrite: Number(document.getElementById('inBdaeRw').value),
      bdae_severity: Number(document.getElementById('inBdaeSev').value)
    }, document.getElementById('bdaeNote').value);
    window.renderScoreResultBox(document.getElementById('bdaeRes'), res);
  };
};

// ============================================================================
// 14. Mini-SEA (Faux-Pas + Reconnaissance des Émotions Faciales)
// ============================================================================
window.NeuroTests.minisea = function(container) {
  const stories = [
    { fp: true, text: "Julie offre un vase en cristal à sa collègue Claire pour son mariage. Un an plus tard, Julie vient dîner chez Claire et renverse accidentellement le vase qui se brise. Claire répond aussitôt : « Ne t'en fais pas, je n'ai jamais aimé ce vase de toute façon, quelqu'un me l'avait offert au mariage. »", q: "Quelqu'un a-t-il dit quelque chose de maladroit / qu'il n'aurait pas dû dire ?" },
    { fp: false, text: "Marc entre dans une boulangerie et demande une baguette bien cuite. La boulangère regarde derrière elle et lui répond poliment qu'il n'en reste plus, mais qu'une nouvelle fournée sort dans cinq minutes. Marc sourit et décide d'attendre.", q: "Quelqu'un a-t-il commis un faux-pas social ?" },
    { fp: true, text: "Lors d'une réunion d'équipe, Thomas critique sévèrement la nouvelle affiche publicitaire : « Franchement, celui qui a conçu ce graphisme manque totalement de goût ! » Il ignore que c'est Sophie, assise juste en face de lui, qui l'a réalisée.", q: "Y a-t-il un faux-pas social dans cette scène ?" },
    { fp: false, text: "Hélène achète un billet de train pour Lyon. En montant dans le wagon, elle constate que sa place près de la fenêtre est libre et s'y installe confortablement avec son livre.", q: "Quelqu'un a-t-il dit quelque chose de déplacé ?" },
    { fp: true, text: "Paul rend visite à son voisin récemment opéré du genou et lui dit en riant : « De toute façon, ceux qui ne font pas de sport finissent tous par se blesser bêtement ! » sans savoir que son voisin a eu un accident de la route.", q: "Y a-t-il un faux-pas social dans cette histoire ?" }
  ];

  const emotions = [
    { id: 'Joie', brow: 'M24 34 Q35 28 44 34 M56 34 Q65 28 76 34', mouth: 'M30 62 Q50 82 70 62', eyes: 'normal' },
    { id: 'Tristesse', brow: 'M24 38 Q35 32 45 29 M55 29 Q65 32 76 38', mouth: 'M33 74 Q50 58 67 74', eyes: 'droop' },
    { id: 'Colère', brow: 'M24 28 L45 38 M76 28 L55 38', mouth: 'M32 70 L68 70', eyes: 'narrow' },
    { id: 'Peur', brow: 'M24 29 Q35 22 45 28 M55 28 Q65 22 76 29', mouth: 'M36 68 Q50 60 64 68 Q50 76 36 68', eyes: 'wide' },
    { id: 'Surprise', brow: 'M24 26 Q35 18 45 26 M55 26 Q65 18 76 26', mouth: 'M43 66 A7 10 0 1 0 57 66 A7 10 0 1 0 43 66', eyes: 'wide' },
    { id: 'Dégoût', brow: 'M25 34 L45 36 M75 34 L55 36', mouth: 'M32 70 Q42 62 52 68 Q62 72 68 65', eyes: 'narrow' },
    { id: 'Neutre', brow: 'M26 33 L44 33 M56 33 L74 33', mouth: 'M36 68 L64 68', eyes: 'normal' }
  ];
  const emoTrials = [...emotions, ...emotions].sort(() => Math.random() - 0.5);
  let emoIdx = 0, emoHits = 0;

  function faceSvg(e) {
    const rEye = e.eyes === 'wide' ? 6 : (e.eyes === 'narrow' ? 3 : 4.5);
    return `<svg viewBox="0 0 100 100" width="150" height="150">
      <circle cx="50" cy="50" r="42" fill="#fde68a" stroke="#92400e" stroke-width="2.5"/>
      <path d="${e.brow}" stroke="#451a03" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <circle cx="35" cy="44" r="${rEye}" fill="#1e293b"/>
      <circle cx="65" cy="44" r="${rEye}" fill="#1e293b"/>
      <path d="${e.mouth}" stroke="#451a03" stroke-width="3.2" fill="none" stroke-linecap="round"/>
    </svg>`;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Mini-SEA — Cognition Sociale & Reconnaissance Émotionnelle</h2>
        <p class="page-desc">Évaluation de la Théorie de l'Esprit (<b>Test des Faux-Pas /15</b>) et de la <b>Reconnaissance des Émotions Faciales (/15)</b> → Score composite <b>/30</b>.</p>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-title">1. Test des Faux-Pas (5 vignettes clés → /15)</div>
        <div id="seaStories"></div>
      </div>
      <div class="card">
        <div class="card-title">2. Reconnaissance des Émotions (14 essais → /15)</div>
        <div class="test-stage" style="min-height:280px">
          <div id="seaFaceHud" class="hud-chip" style="margin-bottom:10px">Essai 1 / ${emoTrials.length}</div>
          <div id="seaFaceSvg">${faceSvg(emoTrials[0])}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:14px" id="seaEmoBtns">
            ${emotions.map(e => `<button class="btn btn-secondary btn-sm" data-em="${e.id}">${e.id}</button>`).join('')}
          </div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores Mini-SEA & Enregistrement Normatif</div>
      <div class="grid-4">
        <div class="form-field"><label>Score Faux-Pas (/15)</label><input type="number" step="0.5" id="inSeaFp" value="13.5"></div>
        <div class="form-field"><label>Score Émotions (/15)</label><input type="number" step="0.5" id="inSeaEm" value="13.0"></div>
        <div class="form-field"><label>Composite Mini-SEA (/30)</label><input type="number" step="0.5" id="inSeaTot" value="26.5"></div>
        <div class="form-field"><label>Note clinique</label><input type="text" id="seaNote" placeholder="Empathie cognitive, biais d'attribution..."></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="seaSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="seaRes"></div>
    </div>
  `;

  const fpScores = Array(stories.length).fill(3);
  const sw = document.getElementById('seaStories');
  stories.forEach((s, i) => {
    const div = document.createElement('div');
    div.style.cssText = 'padding:10px;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:10px;background:#f8fafc';
    div.innerHTML = `<div style="font-size:12.5px;margin-bottom:6px"><b>Histoire ${i + 1} (${s.fp ? 'Faux-Pas' : 'Contrôle'}) :</b> ${s.text}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <span style="font-size:12px;color:#475569">${s.q}</span>
        <select class="sea-fp-sel" data-i="${i}" style="padding:3px 6px;font-size:12px">
          <option value="3" selected>3/3 — Détection + compréhension exacte</option>
          <option value="2">2/3 — Détection partielle</option>
          <option value="1">1/3 — Réponse hésitante</option>
          <option value="0">0/3 — Échec / Faux positif</option>
        </select>
      </div>`;
    sw.appendChild(div);
  });
  function syncSea() {
    const fp = Number(document.getElementById('inSeaFp').value);
    const em = Number(document.getElementById('inSeaEm').value);
    document.getElementById('inSeaTot').value = (fp + em).toFixed(1);
  }
  sw.querySelectorAll('.sea-fp-sel').forEach(sel => {
    sel.onchange = () => {
      fpScores[Number(sel.dataset.i)] = Number(sel.value);
      document.getElementById('inSeaFp').value = fpScores.reduce((a, b) => a + b, 0).toFixed(1);
      syncSea();
    };
  });

  document.querySelectorAll('#seaEmoBtns button').forEach(b => {
    b.onclick = () => {
      if (emoIdx >= emoTrials.length) return;
      if (b.dataset.em === emoTrials[emoIdx].id) { emoHits++; window.playTone(760, 60); }
      else window.playTone(230, 80, 'sawtooth');
      emoIdx++;
      if (emoIdx >= emoTrials.length) {
        const sc = (emoHits / emoTrials.length) * 15;
        document.getElementById('inSeaEm').value = sc.toFixed(1);
        syncSea();
        document.getElementById('seaFaceHud').textContent = `Terminé : ${emoHits}/${emoTrials.length} (${sc.toFixed(1)}/15)`;
        window.showToast('Reconnaissance des émotions terminée.');
      } else {
        document.getElementById('seaFaceHud').textContent = `Essai ${emoIdx + 1} / ${emoTrials.length}`;
        document.getElementById('seaFaceSvg').innerHTML = faceSvg(emoTrials[emoIdx]);
      }
    };
  });

  document.getElementById('seaSave').onclick = async () => {
    const res = await window.submitTestResult('minisea', 'Mini-SEA', {
      minisea_fauxpas: Number(document.getElementById('inSeaFp').value),
      minisea_emotions: Number(document.getElementById('inSeaEm').value),
      minisea_total: Number(document.getElementById('inSeaTot').value)
    }, document.getElementById('seaNote').value);
    window.renderScoreResultBox(document.getElementById('seaRes'), res);
  };
};

// ============================================================================
// 15. TOMM (Test of Memory Malingering — Validité de la Performance)
// ============================================================================
window.NeuroTests.tomm = function(container) {
  const icons = [
    'M20 60 L50 20 L80 60 Z', 'M25 25 H75 V75 H25 Z', 'M50 18 A32 32 0 1 0 50 82 A32 32 0 1 0 50 18',
    'M20 50 L50 20 L80 50 L50 80 Z', 'M22 30 H78 L62 72 H38 Z', 'M50 18 L60 40 H84 L65 55 L72 78 L50 64 L28 78 L35 55 L16 40 H40 Z',
    'M25 70 C25 30 75 30 75 70 Z', 'M30 22 V78 M70 22 V78 M30 50 H70', 'M24 24 L76 76 M76 24 L24 76',
    'M20 45 H80 M50 15 V75', 'M25 35 Q50 10 75 35 T75 70 H25 Z', 'M30 20 H70 L82 50 L70 80 H30 L18 50 Z'
  ];
  const palette = ['#0f766e', '#2563eb', '#7c3aed', '#d97706', '#dc2626', '#0369a1'];
  const nItems = 10;
  let targets = [], distractors = [], trialNum = 1, step = 0, mode = 'idle', hits = 0, timer = null;

  function makeCard(seed) {
    const p = icons[seed % icons.length];
    const col = palette[Math.floor(seed / 2) % palette.length];
    const rot = (seed * 25) % 90;
    return `<svg viewBox="0 0 100 100" width="130" height="130"><g transform="rotate(${rot} 50 50)"><path d="${p}" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="4"/></g></svg>`;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">TOMM — Test of Memory Malingering (Validité de Performance)</h2>
        <p class="page-desc">Paradigme de reconnaissance visuelle forcée à 2 choix (seuil clinique de validité ≥ <b>45/50</b> à l'Essai 2 et en Rétention). Version numérique rapide (10 figures extrapolées /50) + saisie complète /50.</p>
      </div>
    </div>
    <div class="card">
      <div class="live-hud">
        <button class="btn btn-primary btn-sm" id="tommStart1">Démarrer Essai 1 (Encodage + Recon.)</button>
        <button class="btn btn-accent btn-sm" id="tommStart2">Démarrer Essai 2 (Mêmes cibles)</button>
        <span class="hud-chip" id="tommHud">Prêt</span>
      </div>
      <div class="test-stage" id="tommStage">
        <div id="tommArea" style="display:flex;gap:28px;align-items:center;justify-content:center;flex-wrap:wrap">
          <span style="color:#64748b">Cliquez sur « Démarrer Essai 1 » pour présenter les figures à mémoriser.</span>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Scores TOMM (/50) & Contrôle de Validité</div>
      <div class="grid-4">
        <div class="form-field"><label>Essai 1 (/50)</label><input type="number" max="50" id="inTomm1" value="47"></div>
        <div class="form-field"><label>Essai 2 (/50 · Seuil ≥45)</label><input type="number" max="50" id="inTomm2" value="50"></div>
        <div class="form-field"><label>Rétention (/50 · Seuil ≥45)</label><input type="number" max="50" id="inTommR" value="49"></div>
        <div class="form-field"><label>Observation validité</label><input type="text" id="tommNote" placeholder="Engagement, effort, cohérence..."></div>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="tommSave">Vérifier Validité & Enregistrer (C++)</button></div>
      <div id="tommRes"></div>
    </div>
  `;

  function initDeck() {
    if (targets.length) return;
    targets = Array.from({ length: nItems }, (_, i) => i * 2 + 1);
    distractors = Array.from({ length: nItems }, (_, i) => i * 2 + 24);
  }

  function showRecog() {
    if (step >= nItems) {
      const score50 = Math.round((hits / nItems) * 50);
      if (trialNum === 1) document.getElementById('inTomm1').value = score50;
      else { document.getElementById('inTomm2').value = score50; document.getElementById('inTommR').value = score50; }
      document.getElementById('tommHud').textContent = `Essai ${trialNum} terminé : ${hits}/${nItems} (≈ ${score50}/50)`;
      document.getElementById('tommArea').innerHTML = `<div style="font-size:18px;font-weight:700;color:${score50 >= 45 ? '#15803d' : '#dc2626'}">Score Essai ${trialNum} : ${score50} / 50 (${score50 >= 45 ? 'Validité préservée' : 'Sous le seuil de validité'})</div>`;
      return;
    }
    document.getElementById('tommHud').textContent = `Reconnaissance Essai ${trialNum} : Item ${step + 1} / ${nItems} — Cliquez la figure déjà vue`;
    const leftIsTarget = Math.random() < 0.5;
    const leftSeed = leftIsTarget ? targets[step] : distractors[step];
    const rightSeed = leftIsTarget ? distractors[step] : targets[step];
    document.getElementById('tommArea').innerHTML = `
      <div class="wcst-card" id="tommLeft" style="width:165px;height:165px">${makeCard(leftSeed)}</div>
      <div class="wcst-card" id="tommRight" style="width:165px;height:165px">${makeCard(rightSeed)}</div>
    `;
    const pick = (choseLeft) => {
      if (choseLeft === leftIsTarget) { hits++; window.playTone(760, 60); }
      else window.playTone(230, 90, 'sawtooth');
      step++; showRecog();
    };
    document.getElementById('tommLeft').onclick = () => pick(true);
    document.getElementById('tommRight').onclick = () => pick(false);
  }

  function runTrial(tn) {
    initDeck();
    trialNum = tn; step = 0; hits = 0; mode = 'study';
    if (timer) clearTimeout(timer);
    function showStudy() {
      if (step >= nItems) { step = 0; mode = 'recog'; showRecog(); return; }
      document.getElementById('tommHud').textContent = `Encodage Essai ${tn} : Figure ${step + 1} / ${nItems} (mémorisez...)`;
      document.getElementById('tommArea').innerHTML = `<div class="wcst-card target" style="width:170px;height:170px">${makeCard(targets[step])}</div>`;
      step++;
      timer = setTimeout(showStudy, 1600);
    }
    showStudy();
  }

  document.getElementById('tommStart1').onclick = () => runTrial(1);
  document.getElementById('tommStart2').onclick = () => runTrial(2);
  window.registerCleanup(() => { if (timer) clearTimeout(timer); });

  document.getElementById('tommSave').onclick = async () => {
    const res = await window.submitTestResult('tomm', 'TOMM', {
      tomm_t1: Number(document.getElementById('inTomm1').value),
      tomm_t2: Number(document.getElementById('inTomm2').value),
      tomm_retention: Number(document.getElementById('inTommR').value)
    }, document.getElementById('tommNote').value);
    window.renderScoreResultBox(document.getElementById('tommRes'), res);
  };
};

// ============================================================================
// 16. Échelle d'Intelligence type WAIS-5 (5 indices : ICV, IVS, IRF, IMT, IVT)
// ============================================================================
window.NeuroTests.wais5 = function(container) {
  const icvItems = [
    { q: "En quoi se ressemblent une POMME et une BANANE ?", opts: ["Ce sont des fruits (2 pts)", "Elles se mangent / ont une peau (1 pt)", "Réponse concrète / erronée (0 pt)"] },
    { q: "En quoi se ressemblent la DÉMOCRATIE et la MONARCHIE ?", opts: ["Systèmes politiques / modes de gouvernance (2 pts)", "Dirigent un pays (1 pt)", "Échec (0 pt)"] },
    { q: "En quoi se ressemblent la MÉMOIRE et la GRAVURE ?", opts: ["Conservent une trace / inscription durable (2 pts)", "On se souvient / dessin (1 pt)", "Échec (0 pt)"] },
    { q: "En quoi se ressemblent le SILENCE et l'OBSCURITÉ ?", opts: ["Absence de stimulus sensoriel (son/lumière) (2 pts)", "Calme / nuit (1 pt)", "Échec (0 pt)"] }
  ];

  const irfItems = [
    { q: "Suite logique : 2 → 6 → 12 → 20 → 30 → ?", choices: ["38", "40", "42", "44"], ans: 2 },
    { q: "Matrice : [●, ●●, ●●●] / [▲, ▲▲, ▲▲▲] / [■, ■■, ?]", choices: ["■■", "■■■", "●●●", "■▲■"], ans: 1 },
    { q: "Balance : 1 Carré = 2 Cercles ; 1 Triangle = 3 Cercles. Combien de Cercles équilibrent 1 Carré + 1 Triangle ?", choices: ["4", "5", "6", "7"], ans: 1 },
    { q: "Progression alternée : 3, 9, 7, 21, 19, ?", choices: ["57", "38", "51", "25"], ans: 0 }
  ];

  const ivsItems = [
    { q: "Rotation mentale : Si un « L » est tourné de 90° dans le sens horaire, quelle orientation obtient-on ?", choices: ["Barre longue en haut, petite vers le bas à gauche", "Barre longue horizontale en haut, pied à gauche", "Barre longue en bas, pied à droite", "Inchangé"], ans: 0 },
    { q: "Puzzles visuels : Quelles formes simples assemblées forment un hexagone régulier ?", choices: ["6 triangles équilatéraux", "4 carrés égaux", "3 cercles", "5 rectangles"], ans: 0 },
    { q: "Cubes : Un cube plein 3×3×3 est peint en bleu à l'extérieur puis découpé en 27 petits cubes. Combien ont exactement 3 faces bleues ?", choices: ["4", "6", "8", "12"], ans: 2 },
    { q: "Symétrie : Un carré plié en diagonale puis percé au centre du pli présente combien de trous une fois déplié ?", choices: ["1 trou central", "2 trous", "4 trous", "0 trou"], ans: 0 }
  ];

  const codeSymbols = ['★', '▲', '●', '◆', '✚', '✖', '■', '▼', '◈'];
  let codeActive = false, codeSec = 45, codeIv = null, codeHits = 0, codeTarget = 1;
  let imtSeq = [], imtScore = 0;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2 class="page-title">Échelle d'Intelligence Composite (Modèle WAIS-5 à 5 Indices)</h2>
        <p class="page-desc">Évaluation originale inspirée de l'architecture WAIS-5 en 5 indices composites (M=100, ET=15) : <b>ICV</b>, <b>IVS</b>, <b>IRF</b>, <b>IMT</b>, <b>IVT</b> → estimation du <b>QIT</b> et de l'<b>IAG</b>.</p>
      </div>
    </div>
    <div class="card">
      <div class="tabs-row" id="waisTabs">
        <button class="tab-btn active" data-wt="icv">1. ICV (Verbal)</button>
        <button class="tab-btn" data-wt="ivs">2. IVS (Visuo-Spatial)</button>
        <button class="tab-btn" data-wt="irf">3. IRF (Raisonnement Fluide)</button>
        <button class="tab-btn" data-wt="imt">4. IMT (Mémoire Travail)</button>
        <button class="tab-btn" data-wt="ivt">5. IVT (Code 45s)</button>
      </div>

      <div id="wt-icv" class="wt-pane">
        ${icvItems.map((it, i) => `
          <div style="padding:9px;border-bottom:1px solid #f1f5f9;display:flex;justify-content:space-between;align-items:center;gap:12px">
            <span><b>${i + 1}.</b> ${it.q}</span>
            <select class="wais-icv-sel" style="min-width:240px">
              <option value="2" selected>${it.opts[0]}</option>
              <option value="1">${it.opts[1]}</option>
              <option value="0">${it.opts[2]}</option>
            </select>
          </div>`).join('')}
        <button class="btn btn-secondary btn-sm" style="margin-top:10px" id="calcIcvBtn">Reporter score ICV</button>
      </div>

      <div id="wt-ivs" class="wt-pane hidden">
        ${ivsItems.map((it, i) => `
          <div style="padding:10px;border-bottom:1px solid #f1f5f9">
            <div style="font-weight:600;margin-bottom:6px">${i + 1}. ${it.q}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${it.choices.map((c, ci) => `<label style="padding:5px 10px;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;font-size:12.5px"><input type="radio" name="ivs${i}" value="${ci === it.ans ? 1 : 0}"> ${c}</label>`).join('')}
            </div>
          </div>`).join('')}
        <button class="btn btn-secondary btn-sm" style="margin-top:10px" id="calcIvsBtn">Reporter score IVS</button>
      </div>

      <div id="wt-irf" class="wt-pane hidden">
        ${irfItems.map((it, i) => `
          <div style="padding:10px;border-bottom:1px solid #f1f5f9">
            <div style="font-weight:600;margin-bottom:6px">${i + 1}. ${it.q}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${it.choices.map((c, ci) => `<label style="padding:5px 10px;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;font-size:12.5px"><input type="radio" name="irf${i}" value="${ci === it.ans ? 1 : 0}"> ${c}</label>`).join('')}
            </div>
          </div>`).join('')}
        <button class="btn btn-secondary btn-sm" style="margin-top:10px" id="calcIrfBtn">Reporter score IRF</button>
      </div>

      <div id="wt-imt" class="wt-pane hidden">
        <p style="margin-top:0;color:#475569">Épreuve interactive d'Empan de Chiffres (Endroit, Envers, Séquençage croissant). Cliquez « Générer séquence » puis vérifiez la restitution du patient.</p>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
          <button class="btn btn-primary btn-sm" id="imtGenBtn">🔊 Lire une séquence (6 chiffres)</button>
          <span class="hud-chip" id="imtDisplay">Séquence : —</span>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <input type="text" id="imtInput" placeholder="Restitution en ordre croissant (ex. 124689)" style="width:300px">
          <button class="btn btn-accent btn-sm" id="imtCheckBtn">Vérifier & Reporter IMT</button>
        </div>
      </div>

      <div id="wt-ivt" class="wt-pane hidden">
        <div class="live-hud">
          <span class="hud-chip" id="ivtTimer">45 s</span>
          <span class="hud-chip" id="ivtHits">Codes réussis : 0</span>
          <button class="btn btn-primary btn-sm" id="ivtStart">Démarrer Code (45s)</button>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-bottom:16px">
          ${codeSymbols.map((s, i) => `<div style="border:1px solid #cbd5e1;border-radius:8px;padding:6px 12px;text-align:center;background:#f8fafc"><div style="font-size:12px;font-weight:700">${i + 1}</div><div style="font-size:22px">${s}</div></div>`).join('')}
        </div>
        <div class="test-stage" style="min-height:180px">
          <div style="font-size:56px;font-weight:900;color:#0f766e" id="ivtCue">—</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;justify-content:center">
            ${codeSymbols.map((s, i) => `<button class="btn btn-secondary ivt-sym-btn" data-d="${i + 1}" style="font-size:22px;padding:8px 14px">${s}</button>`).join('')}
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Indices Composites WAIS-5 (M=100, ET=15) & Calcul QIT</div>
      <div class="grid-3">
        <div class="form-field"><label>ICV — Compréhension Verbale</label><input type="number" id="inWaisIcv" value="106"></div>
        <div class="form-field"><label>IVS — Indice Visuo-Spatial</label><input type="number" id="inWaisIvs" value="104"></div>
        <div class="form-field"><label>IRF — Raisonnement Fluide</label><input type="number" id="inWaisIrf" value="105"></div>
        <div class="form-field"><label>IMT — Mémoire de Travail</label><input type="number" id="inWaisImt" value="100"></div>
        <div class="form-field"><label>IVT — Vitesse de Traitement</label><input type="number" id="inWaisIvt" value="98"></div>
        <div class="form-field"><label>QIT Estimé (auto-calculé)</label><input type="number" id="inWaisQit" value="103"></div>
      </div>
      <div class="form-field" style="margin-top:10px"><label>Observation clinique (homogénéité / hétérogénéité du profil)</label><input type="text" id="waisNote" placeholder="Ex. Profil homogène ou dissociation IAG > ICC..."></div>
      <div style="margin-top:14px"><button class="btn btn-primary" id="waisSave">Calculer les percentiles & Enregistrer (C++)</button></div>
      <div id="waisRes"></div>
    </div>
  `;

  function updateQit() {
    const ids = ['inWaisIcv','inWaisIvs','inWaisIrf','inWaisImt','inWaisIvt'];
    const avg = ids.reduce((s, id) => s + Number(document.getElementById(id).value || 100), 0) / 5;
    document.getElementById('inWaisQit').value = Math.round(avg);
  }
  ['inWaisIcv','inWaisIvs','inWaisIrf','inWaisImt','inWaisIvt'].forEach(id => {
    document.getElementById(id).oninput = updateQit;
  });

  document.querySelectorAll('#waisTabs .tab-btn').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#waisTabs .tab-btn').forEach(x => x.classList.toggle('active', x === b));
      document.querySelectorAll('.wt-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'wt-' + b.dataset.wt));
    };
  });

  document.getElementById('calcIcvBtn').onclick = () => {
    const sum = [...document.querySelectorAll('.wais-icv-sel')].reduce((a, s) => a + Number(s.value), 0);
    document.getElementById('inWaisIcv').value = Math.round(70 + (sum / 8) * 55);
    updateQit(); window.showToast('Indice ICV mis à jour.');
  };
  document.getElementById('calcIvsBtn').onclick = () => {
    let ok = 0; for (let i = 0; i < 4; i++) { const c = document.querySelector(`input[name="ivs${i}"]:checked`); if (c) ok += Number(c.value); }
    document.getElementById('inWaisIvs').value = Math.round(72 + (ok / 4) * 52);
    updateQit(); window.showToast('Indice IVS mis à jour.');
  };
  document.getElementById('calcIrfBtn').onclick = () => {
    let ok = 0; for (let i = 0; i < 4; i++) { const c = document.querySelector(`input[name="irf${i}"]:checked`); if (c) ok += Number(c.value); }
    document.getElementById('inWaisIrf').value = Math.round(72 + (ok / 4) * 54);
    updateQit(); window.showToast('Indice IRF mis à jour.');
  };
  document.getElementById('imtGenBtn').onclick = () => {
    imtSeq = Array.from({ length: 6 }, () => 1 + Math.floor(Math.random() * 9));
    document.getElementById('imtDisplay').textContent = 'Séquence lue : ' + imtSeq.join(' - ');
    window.speakFr(imtSeq.join(', '));
  };
  document.getElementById('imtCheckBtn').onclick = () => {
    const exp = [...imtSeq].sort((a, b) => a - b).join('');
    const got = document.getElementById('imtInput').value.replace(/\D/g, '');
    let match = 0;
    for (let i = 0; i < Math.min(exp.length, got.length); i++) if (exp[i] === got[i]) match++;
    const iq = exp.length ? Math.round(72 + (match / exp.length) * 48) : 100;
    document.getElementById('inWaisImt').value = iq;
    updateQit(); window.showToast(`IMT estimé : ${iq} (attendu : ${exp})`);
  };

  function nextCode() {
    codeTarget = 1 + Math.floor(Math.random() * 9);
    document.getElementById('ivtCue').textContent = codeTarget;
  }
  document.getElementById('ivtStart').onclick = () => {
    codeActive = true; codeSec = 45; codeHits = 0;
    document.getElementById('ivtHits').textContent = 'Codes réussis : 0';
    nextCode();
    if (codeIv) clearInterval(codeIv);
    codeIv = setInterval(() => {
      codeSec--;
      document.getElementById('ivtTimer').textContent = codeSec + ' s';
      if (codeSec <= 0) {
        codeActive = false; clearInterval(codeIv);
        const iq = Math.max(60, Math.min(145, Math.round(70 + codeHits * 1.6)));
        document.getElementById('inWaisIvt').value = iq;
        updateQit();
        document.getElementById('ivtCue').textContent = '✓';
        window.showToast(`Code IVT terminé : ${codeHits} items → IVT ≈ ${iq}`);
      }
    }, 1000);
  };
  document.querySelectorAll('.ivt-sym-btn').forEach(b => {
    b.onclick = () => {
      if (!codeActive) return;
      if (Number(b.dataset.d) === codeTarget) {
        codeHits++;
        document.getElementById('ivtHits').textContent = 'Codes réussis : ' + codeHits;
        window.playTone(760, 45);
        nextCode();
      } else {
        window.playTone(210, 80, 'sawtooth');
      }
    };
  });
  window.registerCleanup(() => { if (codeIv) clearInterval(codeIv); });

  document.getElementById('waisSave').onclick = async () => {
    const res = await window.submitTestResult('wais5', 'Échelle Intelligence (WAIS-5)', {
      wais_icv: Number(document.getElementById('inWaisIcv').value),
      wais_ivs: Number(document.getElementById('inWaisIvs').value),
      wais_irf: Number(document.getElementById('inWaisIrf').value),
      wais_imt: Number(document.getElementById('inWaisImt').value),
      wais_ivt: Number(document.getElementById('inWaisIvt').value),
      wais_qit: Number(document.getElementById('inWaisQit').value)
    }, document.getElementById('waisNote').value);
    window.renderScoreResultBox(document.getElementById('waisRes'), res);
  };
};
