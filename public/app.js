let state = null;
let saveTimer = null;
let serverOnline = true;

const LOCAL_STORAGE_KEY = 'opm_plan_backup_v1';

const THAI_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

function formatMonthTh(ym) {
  if (!ym || !ym.includes('-')) return ym || '-';
  const [y, m] = ym.split('-');
  const idx = parseInt(m, 10) - 1;
  return `${THAI_MONTHS[idx] || m} ${y}`;
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.add('hidden'), 2600);
}

function setSaveBadge(status, text) {
  const el = document.getElementById('saveStatus');
  el.className = 'save-badge ' + (status || '');
  el.textContent = text;
}

async function loadData() {
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (!res.ok) throw new Error('API unavailable');
    state = await res.json();
    serverOnline = true;
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    setSaveBadge('', 'ซิงค์ไฟล์ data/opm_data.json แล้ว');
  } catch (err) {
    serverOnline = false;
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (cached) {
      state = JSON.parse(cached);
      setSaveBadge('offline', 'โหมดออฟไลน์ (LocalStorage)');
    } else {
      setSaveBadge('offline', 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
      showToast('กรุณาเปิดผ่าน start.bat หรือ node server.js เพื่อซิงค์ไฟล์ JSON');
      return;
    }
  }
  renderAll();
}

function scheduleSave() {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  if (!serverOnline) {
    setSaveBadge('offline', 'บันทึกใน LocalStorage แล้ว (Export JSON ได้)');
    return;
  }
  setSaveBadge('saving', 'กำลังบันทึก...');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const res = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state)
      });
      if (!res.ok) throw new Error('Save failed');
      const result = await res.json();
      state.meta.lastUpdated = result.lastUpdated;
      setSaveBadge('', 'บันทึกลง data/opm_data.json แล้ว');
      document.getElementById('footerUpdated').textContent = `อัปเดตล่าสุด: ${state.meta.lastUpdated}`;
    } catch (e) {
      setSaveBadge('offline', 'บันทึกไฟล์ไม่สำเร็จ (เก็บในเบราว์เซอร์แทน)');
    }
  }, 300);
}

function getCharById(id) {
  return state.characters.find(c => c.id === id);
}

function renderAll() {
  renderInventory();
  renderOrbs();
  renderPlanner();
  renderCharacters();
  populateBannerCharSelect();
  document.getElementById('settingIncome').value = state.meta.ticketsPerHalfMonth ?? 36;
  document.getElementById('settingPity').value = state.meta.pityTickets ?? 180;
  document.getElementById('footerUpdated').textContent = `อัปเดตล่าสุด: ${state.meta.lastUpdated || '-'}`;
}

function renderInventory() {
  const inv = state.inventory;
  document.getElementById('invBlackTickets').value = inv.blackTickets;
  document.getElementById('invHeroStones').value = inv.heroRedStones;
  document.getElementById('invMonsterStones').value = inv.monsterRedStones;
  document.getElementById('invSelectorBoxes').value = inv.redStoneSelectorBoxes;

  const totalStones = inv.heroRedStones + inv.monsterRedStones + inv.redStoneSelectorBoxes;
  const maxHero = inv.heroRedStones + inv.redStoneSelectorBoxes;
  const maxMonster = inv.monsterRedStones + inv.redStoneSelectorBoxes;

  document.getElementById('stoneSummary').innerHTML = `
    <span class="pill">รวมหินแดงทั้งหมด: <b>${totalStones}</b> เม็ด</span>
    <span class="pill" style="color:#7dd3fc">ทำฮีโร่ได้สูงสุด: <b>${maxHero}</b></span>
    <span class="pill" style="color:#d8b4fe">ทำปีศาจได้สูงสุด: <b>${maxMonster}</b></span>
  `;
}

function renderOrbs() {
  const list = document.getElementById('orbsList');
  const orbs = state.inventory.orbs || [];
  if (orbs.length === 0) {
    list.innerHTML = `<span class="muted">ยังไม่มีลูกแก้วตัวละครในรายการ</span>`;
    return;
  }
  list.innerHTML = orbs.map((orb, idx) => `
    <div class="orb-chip">
      <span class="badge ${orb.faction === 'Hero' ? 'badge-hero' : 'badge-monster'}">${orb.faction === 'Hero' ? 'ฮีโร่' : 'ปีศาจ'}</span>
      <strong>${escapeHtml(orb.characterNameTh || orb.characterName)}</strong>
      <span class="badge badge-new">${escapeHtml(orb.rarity || 'UR+')}</span>
      <span class="orb-count">x${orb.count}</span>
      ${orb.note ? `<span class="muted" style="font-size:0.78rem">(${escapeHtml(orb.note)})</span>` : ''}
      <button class="btn-danger-icon" onclick="removeOrb(${idx})" title="ลบลูกแก้ว">✕</button>
    </div>
  `).join('');
}

function renderPlanner() {
  const inv = state.inventory;
  const defaultIncome = Number(state.meta.ticketsPerHalfMonth ?? 36);
  const defaultPity = Number(state.meta.pityTickets ?? 180);

  // Sort banners chronologically (month asc, early before mid)
  state.banners.sort((a, b) => {
    if (a.month !== b.month) return a.month.localeCompare(b.month);
    return a.half === 'early' ? -1 : 1;
  });

  let runningTickets = Number(inv.blackTickets || 0);
  let totalPulls = 0;
  let totalSpent = 0;
  let needHeroStones = 0;
  let needMonsterStones = 0;
  let hasDeficit = false;

  const rowsHtml = state.banners.map((b, idx) => {
    const ch = getCharById(b.characterId) || {
      name: b.characterId,
      nameTh: b.characterId,
      faction: 'Monster',
      tier: '-',
      role: '-',
      isCore: false
    };

    const income = Number(b.ticketIncome ?? defaultIncome);
    const beforePull = runningTickets + income;
    const spend = b.decision === 'pull' ? Number(b.plannedTickets ?? defaultPity) : 0;
    const afterPull = beforePull - spend;
    const isDeficit = afterPull < 0;

    if (b.decision === 'pull') {
      totalPulls++;
      totalSpent += spend;
      if (ch.faction === 'Hero') needHeroStones++;
      else needMonsterStones++;
    }
    if (isDeficit) hasDeficit = true;

    runningTickets = afterPull;

    const rowClass = isDeficit ? 'row-deficit' : (b.decision === 'pull' ? 'row-pull' : (b.decision === 'maybe' ? 'row-maybe' : ''));

    return `
      <tr class="${rowClass}">
        <td>
          <strong>${escapeHtml(b.monthLabel || formatMonthTh(b.month))}</strong><br/>
          <span class="muted">${b.half === 'early' ? 'ต้นเดือน' : 'กลางเดือน'}</span>
          <div class="proj-sub">+${income} ตั๋ว</div>
        </td>
        <td>
          <div>
            <strong>${escapeHtml(ch.nameTh)}</strong> <span class="muted">(${escapeHtml(ch.name)})</span>
          </div>
          <div style="margin-top:4px">
            <span class="badge ${b.bannerType === 'new' ? 'badge-new' : 'badge-rerun'}">${b.bannerType === 'new' ? 'ตัวใหม่' : 'รีรัน'}</span>
            <span class="badge ${b.confidence === 'confirmed' ? 'badge-confirmed' : 'badge-predicted'}">${b.confidence === 'confirmed' ? 'ตารางจริง' : 'คาดเดา'}</span>
            ${ch.isCore ? `<span class="badge badge-core">CORE</span>` : ''}
            ${ch.tier ? `<span class="badge badge-tier">${escapeHtml(ch.tier)}</span>` : ''}
          </div>
          <input class="note-input" type="text" value="${escapeAttr(b.notes || '')}" placeholder="เพิ่มหมายเหตุ..." onchange="updateBannerNote(${idx}, this.value)" />
        </td>
        <td>
          <span class="badge ${ch.faction === 'Hero' ? 'badge-hero' : 'badge-monster'}">${ch.faction === 'Hero' ? 'หินแดงฮีโร่' : 'หินแดงปีศาจ'}</span>
          <div class="proj-sub" style="margin-top:4px; max-width:250px;">${escapeHtml(ch.role || '')}</div>
        </td>
        <td>
          <div class="decision-group">
            <button class="dec-btn ${b.decision === 'skip' ? 'active-skip' : ''}" onclick="setDecision(${idx}, 'skip')">ข้าม</button>
            <button class="dec-btn ${b.decision === 'maybe' ? 'active-maybe' : ''}" onclick="setDecision(${idx}, 'maybe')">เล็งไว้</button>
            <button class="dec-btn ${b.decision === 'pull' ? 'active-pull' : ''}" onclick="setDecision(${idx}, 'pull')">กดสุ่ม</button>
          </div>
        </td>
        <td>
          <input type="number" class="ticket-input" min="0" value="${b.plannedTickets ?? defaultPity}" ${b.decision !== 'pull' ? 'disabled' : ''} onchange="updatePlannedTickets(${idx}, this.value)" title="ปรับจำนวนตั๋วที่ใช้จริง (เช่น ได้ก่อนการันตี)" />
        </td>
        <td>
          <div class="proj-flow" style="color:${isDeficit ? '#fca5a5' : (b.decision === 'pull' ? '#facc15' : '#86efac')}">
            ${beforePull} → ${afterPull} ใบ
          </div>
          ${isDeficit ? `<div class="deficit-tag">⚠️ ขาด ${Math.abs(afterPull)} ใบ!</div>` : (b.decision === 'pull' ? `<div class="proj-sub">ใช้ ${spend} ใบ</div>` : `<div class="proj-sub">สะสมต่อ</div>`)}
        </td>
        <td>
          <button class="btn-danger-icon" onclick="removeBanner(${idx})" title="ลบตู้นี้ออกจากตาราง">🗑️</button>
        </td>
      </tr>
    `;
  }).join('');

  document.getElementById('bannerTableBody').innerHTML = rowsHtml;

  // Stone sufficiency calculation (using selector boxes to cover shortfalls)
  const heroShortfall = Math.max(0, needHeroStones - inv.heroRedStones);
  const monsterShortfall = Math.max(0, needMonsterStones - inv.monsterRedStones);
  const boxesNeeded = heroShortfall + monsterShortfall;
  const stonesOk = boxesNeeded <= inv.redStoneSelectorBoxes;

  document.getElementById('planSummaryStrip').innerHTML = `
    <div class="sum-box">
      <div class="sum-title">เป้าหมายที่เลือก "กดสุ่ม"</div>
      <div class="sum-val gold">${totalPulls} ตัว (ใช้ ${totalSpent} ตั๋ว)</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">ตั๋วดำคงเหลือสิ้นสุดแผน</div>
      <div class="sum-val ${hasDeficit ? 'warn' : 'ok'}">${runningTickets} ใบ ${hasDeficit ? '(มีรอบตั๋วไม่พอ!)' : '(แผนผ่านฉลุย)'}</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">หินแดงฮีโร่ที่ต้องใช้ / มี</div>
      <div class="sum-val ${heroShortfall > 0 ? 'gold' : 'ok'}">${needHeroStones} / ${inv.heroRedStones} เม็ด</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">หินแดงปีศาจที่ต้องใช้ / มี</div>
      <div class="sum-val ${monsterShortfall > 0 ? 'gold' : 'ok'}">${needMonsterStones} / ${inv.monsterRedStones} เม็ด</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">กล่องเลือกหินแดงที่ต้องแกะ / มี</div>
      <div class="sum-val ${stonesOk ? 'ok' : 'warn'}">${boxesNeeded} / ${inv.redStoneSelectorBoxes} กล่อง ${stonesOk ? '✓ พอ' : '⚠️ ไม่พอ'}</div>
    </div>
  `;
}

function renderCharacters() {
  const q = (document.getElementById('charSearch').value || '').toLowerCase().trim();
  const filter = document.getElementById('charFilterFaction').value;

  const filtered = state.characters.filter(c => {
    if (filter === 'Hero' && c.faction !== 'Hero') return false;
    if (filter === 'Monster' && c.faction !== 'Monster') return false;
    if (filter === 'CORE' && !c.isCore) return false;
    if (q) {
      const hay = `${c.name} ${c.nameTh} ${c.role} ${c.skillsSummary} ${c.metaNotes} ${c.classType}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const grid = document.getElementById('charGrid');
  if (filtered.length === 0) {
    grid.innerHTML = `<p class="muted">ไม่พบตัวละครที่ตรงกับเงื่อนไข</p>`;
    return;
  }

  grid.innerHTML = filtered.map(c => `
    <article class="char-card">
      <div class="char-top">
        <div>
          <div class="char-name">${escapeHtml(c.nameTh)} <span class="muted" style="font-size:0.85rem">(${escapeHtml(c.name)})</span></div>
          <div class="char-sub">${escapeHtml(c.role || '')}</div>
        </div>
        <div>
          <span class="badge badge-tier">${escapeHtml(c.tier || '-')}</span>
          ${c.isCore ? `<span class="badge badge-core">CORE</span>` : ''}
        </div>
      </div>
      <div class="char-meta-row">
        <span class="badge ${c.faction === 'Hero' ? 'badge-hero' : 'badge-monster'}">${c.faction === 'Hero' ? 'ฮีโร่ (หินแดงฮีโร่)' : 'ปีศาจ (หินแดงปีศาจ)'}</span>
        <span class="badge badge-new">${escapeHtml(c.rarity || 'UR+')}</span>
        <span class="badge badge-rerun">${escapeHtml(c.classType || '-')}</span>
      </div>
      <div class="char-meta-row">
        <span>🇨🇳 CN: <b>${escapeHtml(c.cnRelease || '-')}</b></span>
        <span>•</span>
        <span>🌐 Global: <b>${escapeHtml(c.globalRelease || '-')}</b></span>
      </div>
      <div class="char-skills">${escapeHtml(c.skillsSummary || '')}</div>
      <div class="char-notes">💡 ${escapeHtml(c.metaNotes || '')}</div>
      ${c.priority ? `<div class="proj-sub">ความน่ากด: <b>${escapeHtml(c.priority)}</b></div>` : ''}
    </article>
  `).join('');
}

function populateBannerCharSelect() {
  const sel = document.getElementById('banCharId');
  sel.innerHTML = state.characters.map(c =>
    `<option value="${escapeAttr(c.id)}">${escapeHtml(c.nameTh)} (${escapeHtml(c.name)} ${escapeHtml(c.rarity || 'UR+')})</option>`
  ).join('');
}

// Actions exposed to inline handlers
window.setDecision = (idx, decision) => {
  state.banners[idx].decision = decision;
  renderPlanner();
  scheduleSave();
};

window.updatePlannedTickets = (idx, val) => {
  state.banners[idx].plannedTickets = Math.max(0, parseInt(val, 10) || 0);
  renderPlanner();
  scheduleSave();
};

window.updateBannerNote = (idx, val) => {
  state.banners[idx].notes = val;
  scheduleSave();
};

window.removeBanner = (idx) => {
  if (!confirm('ต้องการลบตู้นี้ออกจากตารางใช่ไหม?')) return;
  state.banners.splice(idx, 1);
  renderPlanner();
  scheduleSave();
};

window.removeOrb = (idx) => {
  state.inventory.orbs.splice(idx, 1);
  renderOrbs();
  scheduleSave();
};

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, s => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[s]));
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
  // Inventory step buttons
  document.querySelectorAll('.btn-step').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!state) return;
      const field = btn.dataset.field;
      const delta = parseInt(btn.dataset.delta, 10);
      state.inventory[field] = Math.max(0, Number(state.inventory[field] || 0) + delta);
      renderInventory();
      renderPlanner();
      scheduleSave();
    });
  });

  // Inventory direct inputs
  const invMap = [
    ['invBlackTickets', 'blackTickets'],
    ['invHeroStones', 'heroRedStones'],
    ['invMonsterStones', 'monsterRedStones'],
    ['invSelectorBoxes', 'redStoneSelectorBoxes']
  ];
  invMap.forEach(([elId, field]) => {
    document.getElementById(elId).addEventListener('input', (e) => {
      if (!state) return;
      state.inventory[field] = Math.max(0, parseInt(e.target.value, 10) || 0);
      renderInventory();
      renderPlanner();
      scheduleSave();
    });
  });

  // Convert selector box buttons
  document.getElementById('btnConvertHero').addEventListener('click', () => {
    if (!state || state.inventory.redStoneSelectorBoxes <= 0) {
      return showToast('ไม่มีกล่องเลือกหินแดงให้แปลงแล้ว');
    }
    state.inventory.redStoneSelectorBoxes--;
    state.inventory.heroRedStones++;
    renderInventory();
    renderPlanner();
    scheduleSave();
    showToast('แปลงกล่องเลือกหินแดง → หินแดงฮีโร่ +1');
  });

  document.getElementById('btnConvertMonster').addEventListener('click', () => {
    if (!state || state.inventory.redStoneSelectorBoxes <= 0) {
      return showToast('ไม่มีกล่องเลือกหินแดงให้แปลงแล้ว');
    }
    state.inventory.redStoneSelectorBoxes--;
    state.inventory.monsterRedStones++;
    renderInventory();
    renderPlanner();
    scheduleSave();
    showToast('แปลงกล่องเลือกหินแดง → หินแดงปีศาจ +1');
  });

  // Orbs form
  const orbForm = document.getElementById('orbForm');
  document.getElementById('btnAddOrbToggle').addEventListener('click', () => orbForm.classList.toggle('hidden'));
  document.getElementById('btnCancelOrb').addEventListener('click', () => orbForm.classList.add('hidden'));
  orbForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameTh = document.getElementById('orbNameTh').value.trim();
    const nameEn = document.getElementById('orbNameEn').value.trim() || nameTh;
    state.inventory.orbs.push({
      id: 'orb-' + Date.now(),
      characterName: nameEn,
      characterNameTh: nameTh,
      faction: document.getElementById('orbFaction').value,
      rarity: document.getElementById('orbRarity').value,
      count: Math.max(1, parseInt(document.getElementById('orbCount').value, 10) || 1),
      note: document.getElementById('orbNote').value.trim()
    });
    orbForm.reset();
    orbForm.classList.add('hidden');
    renderOrbs();
    scheduleSave();
    showToast('เพิ่มลูกแก้วเรียบร้อยแล้ว');
  });

  // Tabs
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
    });
  });

  // Global planner settings
  document.getElementById('settingIncome').addEventListener('change', (e) => {
    const val = Math.max(0, parseInt(e.target.value, 10) || 0);
    state.meta.ticketsPerHalfMonth = val;
    state.banners.forEach(b => { b.ticketIncome = val; });
    renderPlanner();
    scheduleSave();
  });

  document.getElementById('settingPity').addEventListener('change', (e) => {
    const val = Math.max(1, parseInt(e.target.value, 10) || 180);
    state.meta.pityTickets = val;
    renderPlanner();
    scheduleSave();
  });

  // Add Banner form
  const bannerForm = document.getElementById('bannerForm');
  document.getElementById('btnAddBannerToggle').addEventListener('click', () => bannerForm.classList.toggle('hidden'));
  document.getElementById('btnCancelBanner').addEventListener('click', () => bannerForm.classList.add('hidden'));
  bannerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const month = document.getElementById('banMonth').value;
    const half = document.getElementById('banHalf').value;
    state.banners.push({
      id: `${month}-${half}-${Date.now()}`,
      month,
      monthLabel: formatMonthTh(month),
      half,
      halfLabel: half === 'early' ? 'ต้นเดือน' : 'กลางเดือน',
      characterId: document.getElementById('banCharId').value,
      bannerType: document.getElementById('banType').value,
      confidence: document.getElementById('banConfidence').value,
      ticketIncome: Math.max(0, parseInt(document.getElementById('banIncome').value, 10) || 36),
      decision: 'skip',
      plannedTickets: state.meta.pityTickets || 180,
      notes: document.getElementById('banNotes').value.trim()
    });
    bannerForm.reset();
    bannerForm.classList.add('hidden');
    renderPlanner();
    scheduleSave();
    showToast('เพิ่มรอบตู้ใหม่แล้ว');
  });

  // Character search & filter
  document.getElementById('charSearch').addEventListener('input', renderCharacters);
  document.getElementById('charFilterFaction').addEventListener('change', renderCharacters);

  // Add Character form
  const charForm = document.getElementById('charForm');
  document.getElementById('btnAddCharToggle').addEventListener('click', () => charForm.classList.toggle('hidden'));
  document.getElementById('btnCancelChar').addEventListener('click', () => charForm.classList.add('hidden'));
  charForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('chName').value.trim();
    const nameTh = document.getElementById('chNameTh').value.trim();
    const faction = document.getElementById('chFaction').value;
    state.characters.unshift({
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-ur-plus-' + Date.now(),
      name,
      nameTh,
      rarity: 'UR+',
      faction,
      classType: document.getElementById('chClass').value.trim() || 'Unknown',
      role: document.getElementById('chRole').value.trim() || '-',
      isCore: document.getElementById('chIsCore').checked,
      tier: document.getElementById('chTier').value,
      cnRelease: document.getElementById('chCnRelease').value.trim() || '-',
      globalRelease: document.getElementById('chGlobalRelease').value.trim() || '-',
      stoneType: faction,
      skillsSummary: document.getElementById('chSkills').value.trim() || '-',
      metaNotes: document.getElementById('chMeta').value.trim() || '-',
      priority: document.getElementById('chPriority').value.trim() || '-'
    });
    charForm.reset();
    charForm.classList.add('hidden');
    renderCharacters();
    populateBannerCharSelect();
    scheduleSave();
    showToast('เพิ่มข้อมูลตัวละครใหม่แล้ว');
  });

  // Export JSON
  document.getElementById('btnExportJson').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `opm_data_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('ดาวน์โหลดไฟล์ JSON แล้ว');
  });

  // Import JSON
  document.getElementById('inputImportJson').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed.inventory || !Array.isArray(parsed.banners)) throw new Error('Invalid format');
        state = parsed;
        renderAll();
        scheduleSave();
        showToast('นำเข้าข้อมูล JSON สำเร็จ');
      } catch (err) {
        showToast('ไฟล์ JSON รูปแบบไม่ถูกต้อง');
      }
    };
    reader.readAsText(file);
  });

  // Copy AI Summary
  document.getElementById('btnCopyAi').addEventListener('click', async () => {
    const inv = state.inventory;
    const pulls = state.banners.filter(b => b.decision === 'pull' || b.decision === 'maybe').map(b => {
      const ch = getCharById(b.characterId);
      const tag = b.decision === 'pull' ? '[กดสุ่ม]' : '[เล็งไว้]';
      return `- ${b.monthLabel} (${b.halfLabel}) ${tag} ${ch ? ch.nameTh + ' (' + ch.name + ')' : b.characterId} | ฝั่ง: ${ch?.faction || '-'} | ตั๋วที่วางไว้: ${b.plannedTickets}`;
    }).join('\n');

    const orbs = (inv.orbs || []).map(o => `${o.characterNameTh} x${o.count}`).join(', ') || 'ไม่มี';

    const text = [
      `=== สรุปข้อมูล OPM_Plan (Global UR+) ===`,
      `ตั๋วดำ: ${inv.blackTickets} ใบ (รายได้ +${state.meta.ticketsPerHalfMonth}/ครึ่งเดือน, การันตี ${state.meta.pityTickets})`,
      `หินแดงฮีโร่: ${inv.heroRedStones} | หินแดงปีศาจ: ${inv.monsterRedStones} | กล่องเลือกหินแดง: ${inv.redStoneSelectorBoxes}`,
      `ลูกแก้วที่มี: ${orbs}`,
      `\nแผนการกดตัวละคร:`,
      pulls || '- ยังไม่ได้เลือกตัวละคร',
      `\n(ไฟล์ข้อมูลเต็มอยู่ที่ data/opm_data.json)`
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('คัดลอกสรุปแผนให้ AI เรียบร้อย!');
    } catch {
      showToast('คัดลอกไม่สำเร็จ กรุณาลองใหม่');
    }
  });

  loadData();
});
