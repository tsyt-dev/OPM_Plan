let state = null;
let defaultTemplate = null;
let saveTimer = null;
let localServerOnline = false;
let supabaseClient = null;
let currentUser = null;
let authMode = 'login'; // 'login' | 'register'

const LOCAL_STORAGE_KEY = 'opm_plan_backup_v2';
const CFG = window.OPM_CONFIG || {};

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
  toast._t = setTimeout(() => toast.classList.add('hidden'), 2800);
}

function setSaveBadge(status, text) {
  const el = document.getElementById('saveStatus');
  el.className = 'save-badge ' + (status || '');
  el.textContent = text;
}

function isCloudConfigured() {
  return Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
}

function usernameToEmail(username) {
  const domain = CFG.USERNAME_EMAIL_DOMAIN || 'opmplan.app';
  return `${username.trim().toLowerCase()}@${domain}`;
}

function emailToUsername(email) {
  if (!email) return 'User';
  return email.split('@')[0];
}

function initSupabase() {
  if (!isCloudConfigured()) return;
  supabaseClient = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
}

// Merge any newly added global characters/banners from data/opm_data.json into a user's saved plan
function mergeWithTemplate(userPlan, template) {
  if (!template) return userPlan;
  const merged = JSON.parse(JSON.stringify(userPlan));
  merged.characters = merged.characters || [];
  merged.banners = merged.banners || [];

  const existingCharIds = new Set(merged.characters.map(c => c.id));
  for (const ch of (template.characters || [])) {
    if (!existingCharIds.has(ch.id)) {
      merged.characters.push(ch);
    }
  }

  const existingBannerIds = new Set(merged.banners.map(b => b.id));
  for (const bn of (template.banners || [])) {
    if (!existingBannerIds.has(bn.id)) {
      merged.banners.push(bn);
    }
  }
  return merged;
}

function buildFreshUserPlan(template) {
  const copy = JSON.parse(JSON.stringify(template));
  copy.inventory = {
    blackTickets: 0,
    heroRedStones: 0,
    monsterRedStones: 0,
    redStoneSelectorBoxes: 0,
    orbs: []
  };
  copy.banners = (copy.banners || []).map(b => ({ ...b, decision: 'skip' }));
  return copy;
}

async function fetchTemplateData() {
  // 1) Try local server API first
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (res.ok) {
      localServerOnline = true;
      return await res.json();
    }
  } catch (_) {
    localServerOnline = false;
  }

  // 2) Fallback to static JSON (GitHub Pages)
  const res = await fetch('./data/opm_data.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('ไม่สามารถโหลด data/opm_data.json ได้');
  return await res.json();
}

async function loadCloudPlan(user) {
  const { data, error } = await supabaseClient
    .from('user_plans')
    .select('plan_data, updated_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) throw error;

  if (data && data.plan_data) {
    state = mergeWithTemplate(data.plan_data, defaultTemplate);
  } else {
    // First-time cloud user: save current state (or fresh template)
    state = state || buildFreshUserPlan(defaultTemplate);
    await saveToCloudNow();
  }
  setSaveBadge('', '☁️ ซิงค์คลาวด์แล้ว');
  document.getElementById('storageHint').innerHTML =
    `บัญชี <b>${escapeHtml(getDisplayUsername(user))}</b> • แก้ไขแล้วซิงค์ขึ้นคลาวด์ส่วนตัวอัตโนมัติ (เปิดได้จากทุกเครื่อง)`;
  renderAll();
}

async function saveToCloudNow() {
  if (!supabaseClient || !currentUser) return;
  state.meta = state.meta || {};
  state.meta.lastUpdated = new Date().toISOString().slice(0, 10);

  const { error } = await supabaseClient
    .from('user_plans')
    .upsert({
      user_id: currentUser.id,
      username: getDisplayUsername(currentUser),
      plan_data: state
    }, { onConflict: 'user_id' });

  if (error) throw error;
}

function getDisplayUsername(user) {
  if (!user) return '';
  return (user.user_metadata && user.user_metadata.username) || emailToUsername(user.email);
}

function renderAuthArea() {
  const area = document.getElementById('authArea');
  if (currentUser) {
    const uname = escapeHtml(getDisplayUsername(currentUser));
    area.innerHTML = `
      <span class="user-pill">👤 ${uname}</span>
      <button id="btnLogout" class="btn btn-ghost btn-sm">ออกจากระบบ</button>
    `;
    document.getElementById('btnLogout').addEventListener('click', handleLogout);
  } else {
    area.innerHTML = `<button id="btnOpenAuth" class="btn btn-primary">🔐 เข้าสู่ระบบ / สมัคร</button>`;
    document.getElementById('btnOpenAuth').addEventListener('click', openAuthModal);
  }
}

async function loadInitialData() {
  initSupabase();

  try {
    defaultTemplate = await fetchTemplateData();
  } catch (err) {
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (cached) {
      defaultTemplate = JSON.parse(cached);
    } else {
      setSaveBadge('offline', 'โหลดข้อมูลไม่สำเร็จ');
      return;
    }
  }

  // Check active Supabase session first
  if (supabaseClient) {
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      if (session && session.user) {
        currentUser = session.user;
        renderAuthArea();
        await loadCloudPlan(currentUser);
        return;
      }
    } catch (err) {
      console.error('Supabase session error:', err);
    }
  }

  // Guest / Local mode
  renderAuthArea();
  if (localServerOnline) {
    state = JSON.parse(JSON.stringify(defaultTemplate));
    setSaveBadge('', '💾 ซิงค์ไฟล์ data/opm_data.json');
    document.getElementById('storageHint').innerHTML =
      `โหมด Local Server • บันทึกลง <code>data/opm_data.json</code> อัตโนมัติ (AI อ่านได้ทันที)`;
  } else {
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    state = cached ? mergeWithTemplate(JSON.parse(cached), defaultTemplate) : JSON.parse(JSON.stringify(defaultTemplate));
    setSaveBadge('offline', 'โหมด Guest (บันทึกในเครื่องนี้)');
    document.getElementById('storageHint').innerHTML =
      `โหมด Guest • ข้อมูลเก็บไว้ในเบราว์เซอร์เครื่องนี้ (กด <b>เข้าสู่ระบบ / สมัคร</b> เพื่อซิงค์ข้ามอุปกรณ์)`;
  }

  renderAll();
}

function scheduleSave() {
  if (!state) return;
  state.meta = state.meta || {};
  state.meta.lastUpdated = new Date().toISOString().slice(0, 10);
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));

  // Mode 1: Logged in to Supabase Cloud
  if (supabaseClient && currentUser) {
    setSaveBadge('saving', '☁️ กำลังซิงค์คลาวด์...');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await saveToCloudNow();
        setSaveBadge('', '☁️ ซิงค์คลาวด์แล้ว');
        document.getElementById('footerUpdated').textContent = `อัปเดตล่าสุด: ${state.meta.lastUpdated}`;
      } catch (e) {
        console.error(e);
        setSaveBadge('offline', '⚠️ ซิงค์คลาวด์ไม่สำเร็จ (เก็บในเครื่องแล้ว)');
      }
    }, 450);
    return;
  }

  // Mode 2: Local Node server
  if (localServerOnline) {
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
        setSaveBadge('', '💾 บันทึกลง data/opm_data.json แล้ว');
        document.getElementById('footerUpdated').textContent = `อัปเดตล่าสุด: ${state.meta.lastUpdated}`;
      } catch (e) {
        setSaveBadge('offline', 'บันทึกในเบราว์เซอร์แล้ว');
      }
    }, 300);
    return;
  }

  // Mode 3: Guest LocalStorage
  setSaveBadge('offline', 'บันทึกในเครื่องนี้แล้ว (Guest)');
}

// =========================================================
// Auth Modal Logic (Username + Password min 6 chars)
// =========================================================
function openAuthModal() {
  const modal = document.getElementById('authModal');
  const notice = document.getElementById('authCloudNotice');
  const errBox = document.getElementById('authError');
  errBox.classList.add('hidden');
  notice.classList.toggle('hidden', isCloudConfigured());
  modal.classList.remove('hidden');
  document.getElementById('authUsername').focus();
}

function closeAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
  document.getElementById('authForm').reset();
  document.getElementById('authError').classList.add('hidden');
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll('.auth-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.authMode === mode);
  });
  const isReg = mode === 'register';
  document.getElementById('authConfirmWrap').classList.toggle('hidden', !isReg);
  document.getElementById('authConfirm').required = isReg;
  document.getElementById('btnAuthSubmit').textContent = isReg ? 'สมัครสมาชิกและเข้าสู่ระบบ' : 'เข้าสู่ระบบ';
  document.getElementById('authError').classList.add('hidden');
}

function showAuthError(msg) {
  const box = document.getElementById('authError');
  box.textContent = msg;
  box.classList.remove('hidden');
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  if (!isCloudConfigured()) {
    return showAuthError('ยังไม่ได้ตั้งค่า Supabase ในไฟล์ config.js (ดูวิธีตั้งค่าใน docs/DEPLOY_GUIDE.md)');
  }

  const username = document.getElementById('authUsername').value.trim();
  const password = document.getElementById('authPassword').value;
  const confirmPw = document.getElementById('authConfirm').value;

  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    return showAuthError('Username ต้องเป็นภาษาอังกฤษ ตัวเลข _ หรือ - ความยาว 3–24 ตัวอักษร');
  }
  if (password.length < 6) {
    return showAuthError('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
  }
  if (authMode === 'register' && password !== confirmPw) {
    return showAuthError('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน');
  }

  const submitBtn = document.getElementById('btnAuthSubmit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'กำลังดำเนินการ...';

  const email = usernameToEmail(username);

  try {
    if (authMode === 'register') {
      const { data, error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: { data: { username } }
      });
      if (error) {
        if (error.message.toLowerCase().includes('already registered')) {
          throw new Error('Username นี้ถูกใช้งานแล้ว กรุณาใช้ชื่ออื่นหรือเข้าสู่ระบบ');
        }
        throw error;
      }
      if (!data.session) {
        throw new Error('กรุณาปิด "Confirm email" ใน Supabase → Authentication → Providers → Email เพื่อให้สมัครแล้วเข้าใช้งานได้ทันที');
      }
      currentUser = data.user;
      // New user starts with clean 0 inventory unless they want to edit after login
      state = buildFreshUserPlan(defaultTemplate);
      await saveToCloudNow();
      renderAuthArea();
      renderAll();
      closeAuthModal();
      setSaveBadge('', '☁️ ซิงค์คลาวด์แล้ว');
      document.getElementById('storageHint').innerHTML =
        `บัญชี <b>${escapeHtml(username)}</b> • แก้ไขแล้วซิงค์ขึ้นคลาวด์ส่วนตัวอัตโนมัติ (เปิดได้จากทุกเครื่อง)`;
      showToast(`สมัครสมาชิกสำเร็จ! ยินดีต้อนรับ ${username}`);
    } else {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) {
        throw new Error('Username หรือรหัสผ่านไม่ถูกต้อง');
      }
      currentUser = data.user;
      renderAuthArea();
      await loadCloudPlan(currentUser);
      closeAuthModal();
      showToast(`เข้าสู่ระบบสำเร็จ (${getDisplayUsername(currentUser)})`);
    }
  } catch (err) {
    showAuthError(err.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = authMode === 'register' ? 'สมัครสมาชิกและเข้าสู่ระบบ' : 'เข้าสู่ระบบ';
  }
}

async function handleLogout() {
  if (supabaseClient) {
    await supabaseClient.auth.signOut();
  }
  currentUser = null;
  renderAuthArea();
  showToast('ออกจากระบบแล้ว');
  await loadInitialData();
}

// =========================================================
// UI Rendering
// =========================================================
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

// Inline handlers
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
  // Auth Modal events
  document.getElementById('btnCloseAuth').addEventListener('click', closeAuthModal);
  document.getElementById('authModal').addEventListener('click', (e) => {
    if (e.target.id === 'authModal') closeAuthModal();
  });
  document.querySelectorAll('.auth-tab').forEach(btn => {
    btn.addEventListener('click', () => setAuthMode(btn.dataset.authMode));
  });
  document.getElementById('authForm').addEventListener('submit', handleAuthSubmit);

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
    const userLabel = currentUser ? ` (บัญชี: ${getDisplayUsername(currentUser)})` : '';

    const text = [
      `=== สรุปข้อมูล OPM_Plan${userLabel} ===`,
      `ตั๋วดำ: ${inv.blackTickets} ใบ (รายได้ +${state.meta.ticketsPerHalfMonth}/ครึ่งเดือน, การันตี ${state.meta.pityTickets})`,
      `หินแดงฮีโร่: ${inv.heroRedStones} | หินแดงปีศาจ: ${inv.monsterRedStones} | กล่องเลือกหินแดง: ${inv.redStoneSelectorBoxes}`,
      `ลูกแก้วที่มี: ${orbs}`,
      `\nแผนการกดตัวละคร:`,
      pulls || '- ยังไม่ได้เลือกตัวละคร'
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('คัดลอกสรุปแผนให้ AI เรียบร้อย!');
    } catch {
      showToast('คัดลอกไม่สำเร็จ กรุณาลองใหม่');
    }
  });

  loadInitialData();
});
