let state = null;
let defaultTemplate = null;
let saveTimer = null;
let localServerOnline = false;
let supabaseClient = null;
let currentUser = null;
let authMode = 'login'; // 'login' | 'register'

const LOCAL_STORAGE_KEY = 'opm_plan_backup_v3';
const WEAPON_PITY = 70;
const TIER_KEYS = ['SSS', 'S', 'A', 'B', 'C', 'D', 'F'];
const CFG = window.OPM_CONFIG || {};
let selectedTierCharId = null;
let draggedTierCharId = null;
let showHiddenBanners = false;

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

function isBannerArrived(banner, now = new Date()) {
  if (!banner || !banner.month || !banner.month.includes('-')) return false;
  const [yStr, mStr] = banner.month.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (!year || !month) return false;

  // ต้นเดือนเริ่มวันที่ 1 เวลา 00:00:00, กลางเดือนเริ่มวันที่ 16 เวลา 00:00:00
  const startDate = banner.half === 'early'
    ? new Date(year, month - 1, 1, 0, 0, 0, 0)
    : new Date(year, month - 1, 16, 0, 0, 0, 0);

  return now >= startDate;
}

function isBannerExpired(banner, now = new Date()) {
  if (!banner || !banner.month || !banner.month.includes('-')) return false;
  const [yStr, mStr] = banner.month.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (!year || !month) return false;

  // ต้นเดือนหมดวันที่ 15 เวลา 23:59:59, กลางเดือนหมดวันสุดท้ายของเดือน เวลา 23:59:59
  const endDate = banner.half === 'early'
    ? new Date(year, month - 1, 15, 23, 59, 59, 999)
    : new Date(year, month, 0, 23, 59, 59, 999);

  return now > endDate;
}

function pruneExpiredBanners(plan) {
  if (!plan || !Array.isArray(plan.banners)) return false;
  const before = plan.banners.length;
  plan.banners = plan.banners.filter(b => !isBannerExpired(b));
  return plan.banners.length !== before;
}

const TOTAL_AWAKEN = {
  0: { stones: 0, orbs: 0 },
  1: { stones: 4, orbs: 1 },
  2: { stones: 7, orbs: 3 },
  3: { stones: 9, orbs: 5 }
};

function normalizeDecision(dec) {
  if (dec === 'pull') return 'pass1';
  if (dec === 'pass1' || dec === 'pass2' || dec === 'pass3') return dec;
  return 'skip';
}

function decisionToLevel(dec) {
  const d = normalizeDecision(dec);
  if (d === 'pass3') return 3;
  if (d === 'pass2') return 2;
  if (d === 'pass1') return 1;
  return 0;
}

function isPullDecision(dec) {
  return decisionToLevel(dec) > 0;
}

function getDecisionLabel(dec) {
  const labels = {
    pass1: 'พาส 1',
    pass2: 'พาส 2',
    pass3: 'พาส 3'
  };
  return labels[normalizeDecision(dec)] || '';
}

function getIncrementalAwakenCost(baseLevel, targetDecision) {
  const target = decisionToLevel(targetDecision);
  const base = Math.max(0, Math.min(3, Number(baseLevel) || 0));
  if (target <= base) return { stones: 0, orbs: 0 };
  return {
    stones: TOTAL_AWAKEN[target].stones - TOTAL_AWAKEN[base].stones,
    orbs: TOTAL_AWAKEN[target].orbs - TOTAL_AWAKEN[base].orbs
  };
}

function getDefaultTicketsForUpgrade(baseLevel, targetDecision, pity) {
  const target = decisionToLevel(targetDecision);
  const base = Math.max(0, Math.min(3, Number(baseLevel) || 0));
  if (target <= base) return 0;
  if (base === 0 && target === 1) return Number(pity) || 180;
  if (base === 1 && target === 2) return Number(pity) || 180;
  if (base === 1 && target === 3) return 600;
  return 300;
}

function getAllowedDecisionsForBanner(banner, baseLevel) {
  if (banner.bannerType === 'rerun') {
    if (baseLevel >= 2) return ['skip', 'pass3'];
    if (baseLevel >= 1) return ['skip', 'pass2', 'pass3'];
  }
  return ['skip', 'pass1', 'pass2'];
}

function getBaseLevelBeforeIndex(idx) {
  if (!state || !state.banners || !state.banners[idx]) return 0;
  const charId = state.banners[idx].characterId;
  let level = 0;

  // 1) มีลูกแก้วตัวละครนี้อยู่แล้ว -> นับเริ่มต้นที่ พาส 1
  const ownedOrb = (state.inventory.orbs || []).find(o => o.characterId === charId && (o.count || 0) > 0);
  if (ownedOrb) level = Math.max(level, 1);

  // 2) เช็กตู้ก่อนหน้าของตัวละครเดียวกันที่วางแผนกดไว้
  for (let i = 0; i < idx; i++) {
    const prev = state.banners[i];
    if (prev.characterId !== charId) continue;
    const prevLv = decisionToLevel(prev.decision);
    if (prevLv > level) level = prevLv;
  }
  return level;
}

// การันตีต่อรอบ 300 ครั้ง: หินปลุกตื่น +1 ที่ 50, 120, 180 และ 240 | ลูกแก้วปลุกตื่น +1 ที่ 180 และ 300
function getBannerMilestoneRewards(ticketsSpent) {
  const spent = Math.max(0, Number(ticketsSpent) || 0);
  const fullCycles = Math.floor(spent / 300);
  const rem = spent % 300;
  const bonusStones = fullCycles * 4 + (rem >= 50 ? 1 : 0) + (rem >= 120 ? 1 : 0) + (rem >= 180 ? 1 : 0) + (rem >= 240 ? 1 : 0);
  const bonusOrbs = fullCycles * 2 + (rem >= 180 ? 1 : 0);
  return { bonusStones, bonusOrbs };
}

function createEmptyTierList() {
  const tiers = {};
  TIER_KEYS.forEach(k => { tiers[k] = []; });
  return {
    isPublic: false,
    title: 'Tier List ของฉัน',
    tiers
  };
}

function ensureTierListState(plan) {
  if (!plan) return;
  if (!plan.tierList || typeof plan.tierList !== 'object') {
    plan.tierList = createEmptyTierList();
  }
  if (typeof plan.tierList.isPublic !== 'boolean') plan.tierList.isPublic = false;
  if (typeof plan.tierList.title !== 'string') plan.tierList.title = 'Tier List ของฉัน';
  if (!plan.tierList.tiers || typeof plan.tierList.tiers !== 'object') {
    plan.tierList.tiers = {};
  }
  TIER_KEYS.forEach(k => {
    if (!Array.isArray(plan.tierList.tiers[k])) plan.tierList.tiers[k] = [];
  });
}

// Keep characters synced with template, merge new banners, and auto-remove expired banners
function mergeWithTemplate(userPlan, template) {
  if (!template) return userPlan;
  const merged = JSON.parse(JSON.stringify(userPlan));
  merged.inventory = merged.inventory || {};
  if (typeof merged.inventory.weaponTickets !== 'number') {
    merged.inventory.weaponTickets = 0;
  }
  ensureTierListState(merged);
  merged.characters = JSON.parse(JSON.stringify(template.characters || []));
  merged.banners = (merged.banners || []).filter(b => !isBannerExpired(b));

  const existingBannerIds = new Set(merged.banners.map(b => b.id));
  for (const bn of (template.banners || [])) {
    if (!isBannerExpired(bn) && !existingBannerIds.has(bn.id)) {
      merged.banners.push(bn);
    }
  }
  return merged;
}

function buildFreshUserPlan(template) {
  const copy = JSON.parse(JSON.stringify(template));
  copy.inventory = {
    blackTickets: 0,
    weaponTickets: 0,
    heroRedStones: 0,
    monsterRedStones: 0,
    redStoneSelectorBoxes: 0,
    orbs: []
  };
  copy.tierList = createEmptyTierList();
  copy.banners = (copy.banners || [])
    .filter(b => !isBannerExpired(b))
    .map(b => ({ ...b, decision: 'skip', pullWeapon: false }));
  return copy;
}

async function fetchTemplateData() {
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (res.ok) {
      localServerOnline = true;
      return await res.json();
    }
  } catch (_) {
    localServerOnline = false;
  }

  const res = await fetch('./data/opm_data.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('ไม่สามารถโหลดข้อมูลเริ่มต้นได้');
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
    const hadExpired = (data.plan_data.banners || []).some(b => isBannerExpired(b));
    state = mergeWithTemplate(data.plan_data, defaultTemplate);
    if (hadExpired) {
      await saveToCloudNow();
    }
  } else {
    state = buildFreshUserPlan(defaultTemplate);
    await saveToCloudNow();
  }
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

  // ซิงค์ Tier List ไปยังตาราง public_tier_lists ด้วย (ถ้าสร้างตารางแล้ว)
  await syncPublicTierListNow(true);
}

async function syncPublicTierListNow(silent = false) {
  if (!supabaseClient || !currentUser || !state) return;
  ensureTierListState(state);
  const { error } = await supabaseClient
    .from('public_tier_lists')
    .upsert({
      user_id: currentUser.id,
      username: getDisplayUsername(currentUser),
      title: (state.tierList.title || 'Tier List ของฉัน').trim() || 'Tier List ของฉัน',
      tiers: state.tierList.tiers,
      is_public: Boolean(state.tierList.isPublic)
    }, { onConflict: 'user_id' });

  if (error) {
    if (!silent) {
      throw error;
    }
    console.warn('Public tier list sync skipped:', error.message);
  }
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
      showToast('โหลดข้อมูลไม่สำเร็จ');
      return;
    }
  }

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

  renderAuthArea();
  if (localServerOnline) {
    state = JSON.parse(JSON.stringify(defaultTemplate));
    if (pruneExpiredBanners(state)) {
      scheduleSave();
    }
    document.getElementById('storageHint').innerHTML =
      `โหมด Local • แก้ไขจำนวนได้ทันที ระบบจะบันทึกอัตโนมัติ`;
  } else {
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    state = cached ? mergeWithTemplate(JSON.parse(cached), defaultTemplate) : buildFreshUserPlan(defaultTemplate);
    if (pruneExpiredBanners(state)) {
      scheduleSave();
    }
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

  if (supabaseClient && currentUser) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await saveToCloudNow();
      } catch (e) {
        console.error(e);
      }
    }, 450);
    return;
  }

  if (localServerOnline) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await fetch('/api/data', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state)
        });
      } catch (e) {
        console.error(e);
      }
    }, 300);
  }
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
      state = buildFreshUserPlan(defaultTemplate);
      await saveToCloudNow();
      renderAuthArea();
      renderAll();
      closeAuthModal();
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
  // ล้างข้อมูลแคชในเครื่องเมื่อออกจากระบบ ป้องกันผู้อื่นมาเปิดดูต่อบนเครื่องเดียวกัน
  localStorage.removeItem(LOCAL_STORAGE_KEY);
  renderAuthArea();
  showToast('ออกจากระบบและล้างข้อมูลแคชแล้ว');
  await loadInitialData();
}

// =========================================================
// UI Rendering
// =========================================================
function getCharById(id) {
  return state.characters.find(c => c.id === id);
}

function renderAll() {
  ensureTierListState(state);
  renderInventory();
  renderOrbs();
  populateOrbCharSelect();
  renderPlanner();
  renderCharacters();
  renderTierList();
  populateBannerCharSelect();
  document.getElementById('settingIncome').value = state.meta.ticketsPerHalfMonth ?? 36;
  document.getElementById('settingWeaponIncome').value = state.meta.weaponTicketsPerMonth ?? 16;
  document.getElementById('settingPity').value = state.meta.pityTickets ?? 180;
}

function renderInventory() {
  const inv = state.inventory;
  document.getElementById('invBlackTickets').value = inv.blackTickets ?? 0;
  document.getElementById('invWeaponTickets').value = inv.weaponTickets ?? 0;
  document.getElementById('invHeroStones').value = inv.heroRedStones ?? 0;
  document.getElementById('invMonsterStones').value = inv.monsterRedStones ?? 0;
  document.getElementById('invSelectorBoxes').value = inv.redStoneSelectorBoxes ?? 0;
}

function populateOrbCharSelect() {
  const sel = document.getElementById('orbCharSelect');
  const released = (state.characters || []).filter(c => c.releasedOnGlobal === true);
  const urPlus = released.filter(c => c.rarity === 'UR+');
  const ur = released.filter(c => c.rarity === 'UR');

  const toOptions = (arr) => arr.map(c =>
    `<option value="${escapeAttr(c.id)}">${escapeHtml(c.nameTh)} (${escapeHtml(c.name)} ${escapeHtml(c.rarity || 'UR+')}) — ${c.faction === 'Hero' ? 'ฮีโร่' : 'ปีศาจ'}</option>`
  ).join('');

  sel.innerHTML = `
    <optgroup label="ระดับ UR+ (เข้า Global แล้ว)">${toOptions(urPlus)}</optgroup>
    <optgroup label="ระดับ UR (ทั้งหมด)">${toOptions(ur)}</optgroup>
  `;
}

function renderOrbs() {
  const list = document.getElementById('orbsList');
  const orbs = state.inventory.orbs || [];
  if (orbs.length === 0) {
    list.innerHTML = `<span class="muted">ยังไม่มีลูกแก้วตัวละครในรายการ</span>`;
    return;
  }
  list.innerHTML = orbs.map((orb, idx) => {
    const ch = orb.characterId ? getCharById(orb.characterId) : null;
    const avatarUrl = orb.avatar || (ch && ch.avatar) || '';
    const avatarHtml = avatarUrl
      ? `<img class="orb-avatar" src="${escapeAttr(avatarUrl)}" alt="${escapeAttr(orb.characterNameTh || orb.characterName)}" loading="lazy" onerror="this.style.display='none'" />`
      : '';
    return `
      <div class="orb-chip">
        ${avatarHtml}
        <span class="badge ${orb.faction === 'Hero' ? 'badge-hero' : 'badge-monster'}">${orb.faction === 'Hero' ? 'ฮีโร่' : 'ปีศาจ'}</span>
        <strong>${escapeHtml(orb.characterNameTh || orb.characterName)}</strong>
        <span class="badge badge-new">${escapeHtml(orb.rarity || 'UR+')}</span>
        <span class="orb-count">x${orb.count}</span>
        <button class="btn-danger-icon" onclick="removeOrb(${idx})" title="ลบลูกแก้ว">✕</button>
      </div>
    `;
  }).join('');
}

function renderPlanner() {
  const inv = state.inventory;
  const defaultIncome = Number(state.meta.ticketsPerHalfMonth ?? 36);
  const weaponPerMonth = Number(state.meta.weaponTicketsPerMonth ?? 16);
  const defaultPity = Number(state.meta.pityTickets ?? 180);

  pruneExpiredBanners(state);

  state.banners.sort((a, b) => {
    if (a.month !== b.month) return a.month.localeCompare(b.month);
    return a.half === 'early' ? -1 : 1;
  });

  let runningTickets = Number(inv.blackTickets || 0);
  let runningWeaponTickets = Number(inv.weaponTickets || 0);
  let totalPulls = 0;
  let totalSpent = 0;
  let totalWeaponPulls = 0;
  let totalWeaponSpent = 0;
  let needHeroStones = 0;
  let needMonsterStones = 0;
  let bonusHeroStones = 0;
  let bonusMonsterStones = 0;
  let totalOrbsNeeded = 0;
  let totalBonusOrbs = 0;
  let hasDeficit = false;
  let hasWeaponDeficit = false;

  let hiddenCount = 0;
  const charProgress = {};
  (state.inventory.orbs || []).forEach(o => {
    if (o.characterId && (o.count || 0) > 0) {
      charProgress[o.characterId] = Math.max(charProgress[o.characterId] || 0, 1);
    }
  });

  const rowsHtml = state.banners.map((b, idx) => {
    const ch = getCharById(b.characterId) || {
      name: b.characterId,
      nameTh: b.characterId,
      faction: 'Monster',
      tier: '-',
      role: '-',
      isCore: false
    };

    const isCollapsed = Boolean(b.collapsed || b.hidden);

    const baseLevel = b.bannerType === 'rerun' ? (charProgress[b.characterId] || 0) : 0;
    const allowedDecisions = getAllowedDecisionsForBanner(b, baseLevel);
    let decision = normalizeDecision(b.decision);
    if (!allowedDecisions.includes(decision)) {
      decision = 'skip';
      b.decision = 'skip';
      b.plannedTickets = 0;
    }

    const activePull = isPullDecision(decision);
    const pullWeapon = Boolean(b.pullWeapon);
    const arrived = isBannerArrived(b);
    const income = arrived ? 0 : Number(b.ticketIncome ?? defaultIncome);
    const weaponIncome = (!arrived && b.half === 'early') ? weaponPerMonth : 0;
    const startTickets = runningTickets;
    const beforePull = startTickets + income;
    const defaultUpgradeTickets = getDefaultTicketsForUpgrade(baseLevel, decision, defaultPity);
    const expectedTickets = activePull
      ? Number(b.plannedTickets > 0 ? b.plannedTickets : defaultUpgradeTickets)
      : 0;
    const spend = activePull ? expectedTickets : 0;
    const rawAfter = beforePull - spend;
    const deficitAmount = rawAfter < 0 ? Math.abs(rawAfter) : 0;
    const afterPull = Math.max(0, rawAfter);
    const isDeficit = rawAfter < 0;

    const awakenCost = getIncrementalAwakenCost(baseLevel, decision);
    const milestones = activePull ? getBannerMilestoneRewards(spend) : { bonusStones: 0, bonusOrbs: 0 };

    const weaponStart = runningWeaponTickets;
    const weaponBefore = weaponStart + weaponIncome;
    const canShowWeaponBtn = weaponBefore >= WEAPON_PITY;
    const canSpendWeapon = pullWeapon && activePull && canShowWeaponBtn;
    const weaponSpend = canSpendWeapon ? WEAPON_PITY : 0;
    const rawWeaponAfter = weaponBefore - weaponSpend;
    const weaponDeficitAmount = rawWeaponAfter < 0 ? Math.abs(rawWeaponAfter) : 0;
    const weaponAfter = Math.max(0, rawWeaponAfter);
    const isWeaponDeficit = rawWeaponAfter < 0;
    if (canSpendWeapon) {
      totalWeaponPulls++;
      totalWeaponSpent += WEAPON_PITY;
      if (isWeaponDeficit) hasWeaponDeficit = true;
    }
    runningWeaponTickets = weaponAfter;

    if (activePull) {
      totalPulls++;
      totalSpent += spend;
      totalOrbsNeeded += awakenCost.orbs;
      totalBonusOrbs += milestones.bonusOrbs;
      const reachedLv = decisionToLevel(decision);
      if (reachedLv > (charProgress[b.characterId] || 0)) {
        charProgress[b.characterId] = reachedLv;
      }
      if (ch.faction === 'Hero') {
        needHeroStones += awakenCost.stones;
        bonusHeroStones += milestones.bonusStones;
      } else {
        needMonsterStones += awakenCost.stones;
        bonusMonsterStones += milestones.bonusStones;
      }
    }
    if (isDeficit) hasDeficit = true;

    runningTickets = afterPull;

    if (isCollapsed) {
      return `
        <tr class="row-collapsed" onclick="toggleCollapseBanner(${idx})" title="คลิกเพื่อกางตู้นี้">
          <td colspan="5">
            <div class="collapsed-bar">
              <span class="acc-toggle-btn">▸</span>
              <strong>${escapeHtml(ch.nameTh)}</strong> <span class="muted">(${escapeHtml(ch.name)})</span>
            </div>
          </td>
        </tr>
      `;
    }

    const rowClass = (isDeficit || isWeaponDeficit) ? 'row-deficit' : ((activePull || canSpendWeapon) ? 'row-pull' : '');

    const bannerAvatarHtml = ch.avatar
      ? `<img class="banner-avatar ${ch.faction === 'Hero' ? 'avatar-hero' : 'avatar-monster'}" src="${escapeAttr(ch.avatar)}" alt="${escapeAttr(ch.nameTh)}" loading="lazy" title="ชี้เพื่อดูสกิลแบบเต็ม" onmouseenter="showCharPopup('${escapeAttr(b.characterId)}', this)" onmouseleave="scheduleHideCharPopup()" onclick="showCharPopup('${escapeAttr(b.characterId)}', this)" onerror="this.style.display='none'" />`
      : '';

    const decisionButtonsHtml = allowedDecisions.map(d => {
      const lbl = d === 'skip' ? 'ข้าม' : getDecisionLabel(d);
      return `<button class="dec-btn ${decision === d ? 'active-' + d : ''}" onclick="setDecision(${idx}, '${d}')">${lbl}</button>`;
    }).join('');

    const weaponBtnHtml = canShowWeaponBtn
      ? `<button class="dec-btn ${pullWeapon ? 'active-weapon' : ''}" onclick="toggleWeapon(${idx})">🗡️ กดอาวุธ</button>`
      : '';

    const upgradeNote = (b.bannerType === 'rerun' && baseLevel > 0)
      ? `<span class="badge badge-confirmed">ต่อจากพาส ${baseLevel}</span>`
      : '';

    return `
      <tr class="${rowClass}">
        <td class="cell-period" data-label="ช่วงเวลา" style="white-space:nowrap;">
          <div class="period-wrap">
            <button type="button" class="acc-toggle-btn" onclick="toggleCollapseBanner(${idx})" title="พับตู้นี้">▾</button>
            <div>
              <strong>${escapeHtml(b.monthLabel || formatMonthTh(b.month))}</strong>
              <div class="proj-sub">${b.half === 'early' ? 'ต้นเดือน' : 'กลางเดือน'} • ${arrived ? '<span style="color:#facc15;">กำลังเปิด (+0)</span>' : `+${income}${weaponIncome > 0 ? ` / +${weaponIncome}` : ''}`}</div>
            </div>
          </div>
        </td>
        <td class="cell-char" data-label="ตัวละคร">
          <div class="banner-char-row">
            ${bannerAvatarHtml}
            <div style="flex:1; min-width:0;">
              <div>
                <strong>${escapeHtml(ch.nameTh)}</strong> <span class="muted">(${escapeHtml(ch.name)})</span>
                <span class="badge ${b.bannerType === 'new' ? 'badge-new' : 'badge-rerun'}">${b.bannerType === 'new' ? 'ใหม่' : 'รีรัน'}</span>
                <span class="badge ${ch.faction === 'Hero' ? 'badge-hero' : 'badge-monster'}">${ch.faction === 'Hero' ? 'ฮีโร่' : 'ปีศาจ'}</span>
                ${ch.isCore ? `<span class="badge badge-core">CORE</span>` : ''}
                ${upgradeNote}
              </div>
              <div class="proj-sub" style="margin-top:2px;">${escapeHtml(ch.role || '')}</div>
            </div>
          </div>
        </td>
        <td class="cell-decision" data-label="การตัดสินใจ">
          <div class="decision-group">
            ${decisionButtonsHtml}
            ${weaponBtnHtml}
          </div>
          ${activePull ? `<div class="proj-sub" style="margin-top:4px;">ใช้หิน ${awakenCost.stones} / ลูกแก้ว ${awakenCost.orbs} • <span style="color:#86efac;">การันตี +${milestones.bonusStones} หิน, +${milestones.bonusOrbs} ลูกแก้ว</span></div>` : ''}
        </td>
        <td class="cell-expected" data-label="ตั๋วคาดการณ์">
          <input type="number" class="ticket-input" min="0" value="${activePull ? expectedTickets : 0}" ${!activePull ? 'disabled' : ''} onchange="updatePlannedTickets(${idx}, this.value)" title="จำนวนตั๋วดำที่คาดว่าจะใช้ (แก้ไขได้)" />
          ${canSpendWeapon ? `<div class="proj-sub" style="margin-top:3px; color:#fb923c;">🗡️ อาวุธ: ${WEAPON_PITY}</div>` : ''}
        </td>
        <td class="cell-remain" data-label="ตั๋วคงเหลือ" style="white-space:nowrap;">
          <div class="proj-flow" style="color:${isDeficit ? '#fca5a5' : (activePull ? '#facc15' : '#86efac')}">
            ${(startTickets === afterPull && !activePull) ? `${afterPull} ใบ` : `${startTickets} → ${afterPull} ใบ`}
          </div>
          ${isDeficit
            ? `<div class="deficit-tag">⚠️ มี ${beforePull} • ขาด ${deficitAmount} ใบ!</div>`
            : (activePull
                ? `<div class="proj-sub">${getDecisionLabel(decision)} (${income > 0 ? `+${income} / ` : ''}-${spend})</div>`
                : (income > 0 ? `<div class="proj-sub">+${income} ใบ</div>` : ''))}
          ${canSpendWeapon
            ? (isWeaponDeficit
                ? `<div class="proj-sub" style="color:#fca5a5;">🗡️ ${weaponStart} → ${weaponAfter} (ขาด ${weaponDeficitAmount})</div>`
                : `<div class="proj-sub" style="color:#fdba74;">🗡️ ${weaponStart} → ${weaponAfter} ใบ (${weaponIncome > 0 ? `+${weaponIncome} / ` : ''}-${WEAPON_PITY})</div>`)
            : (weaponIncome > 0
                ? `<div class="proj-sub" style="color:#fdba74;">🗡️ ${weaponStart} → ${weaponAfter} ใบ (+${weaponIncome})</div>`
                : `<div class="proj-sub" style="color:#94a3b8;">🗡️ คงเหลือ ${weaponAfter} ใบ</div>`)}
        </td>
      </tr>
    `;
  }).join('');

  document.getElementById('bannerTableBody').innerHTML = rowsHtml;

  const hiddenBtn = document.getElementById('btnToggleHiddenBanners');
  if (hiddenBtn) {
    hiddenBtn.classList.toggle('hidden', hiddenCount === 0);
    hiddenBtn.textContent = showHiddenBanners
      ? `🙈 ซ่อนตู้ที่ปิดไว้ (${hiddenCount})`
      : `👁️ แสดงตู้ที่ซ่อน (${hiddenCount})`;
  }

  const effectiveHeroStones = inv.heroRedStones + bonusHeroStones;
  const effectiveMonsterStones = inv.monsterRedStones + bonusMonsterStones;
  const heroShortfall = Math.max(0, needHeroStones - effectiveHeroStones);
  const monsterShortfall = Math.max(0, needMonsterStones - effectiveMonsterStones);
  const boxesNeeded = heroShortfall + monsterShortfall;
  const stonesOk = boxesNeeded <= inv.redStoneSelectorBoxes;

  document.getElementById('planSummaryStrip').innerHTML = `
    <div class="sum-box">
      <div class="sum-title">เป้าหมายที่เลือก "กดพาส"</div>
      <div class="sum-val gold">${totalPulls} ตัว (ใช้ ${totalSpent} ตั๋วดำ)</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">🗡️ อาวุธเฉพาะ / ตั๋วอาวุธคงเหลือ</div>
      <div class="sum-val ${hasWeaponDeficit ? 'warn' : (totalWeaponPulls > 0 ? 'gold' : 'ok')}">${totalWeaponPulls} ชิ้น (${totalWeaponSpent} ใบ) • เหลือ ${runningWeaponTickets}</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">หินแดงฮีโร่ (ใช้ / มี+การันตี)</div>
      <div class="sum-val ${heroShortfall > 0 ? 'gold' : 'ok'}">${needHeroStones} / ${effectiveHeroStones} เม็ด ${bonusHeroStones > 0 ? `(+${bonusHeroStones})` : ''}</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">หินแดงปีศาจ (ใช้ / มี+การันตี)</div>
      <div class="sum-val ${monsterShortfall > 0 ? 'gold' : 'ok'}">${needMonsterStones} / ${effectiveMonsterStones} เม็ด ${bonusMonsterStones > 0 ? `(+${bonusMonsterStones})` : ''}</div>
    </div>
    <div class="sum-box">
      <div class="sum-title">กล่องเลือกหินแดงที่ต้องแกะ / มี</div>
      <div class="sum-val ${stonesOk ? 'ok' : 'warn'}">${boxesNeeded} / ${inv.redStoneSelectorBoxes} กล่อง ${stonesOk ? '✓ พอ' : '⚠️ ไม่พอ'}</div>
    </div>
  `;
}

function buildCharCardHtml(c) {
  return `
    <article class="char-card">
      <div class="char-top">
        <div class="char-head-left">
          ${c.avatar ? `<img class="char-avatar ${c.faction === 'Hero' ? 'avatar-hero' : 'avatar-monster'}" src="${escapeAttr(c.avatar)}" alt="${escapeAttr(c.nameTh)}" loading="lazy" onerror="this.style.display='none'" />` : ''}
          <div>
            <div class="char-name">${escapeHtml(c.nameTh)} <span class="muted" style="font-size:0.85rem">(${escapeHtml(c.name)})</span></div>
            <div class="char-sub">${escapeHtml(c.role || '')}</div>
          </div>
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
        ${c.releasedOnGlobal ? `<span class="badge badge-confirmed">เข้า Global แล้ว</span>` : `<span class="badge badge-predicted">ยังไม่เข้า Global</span>`}
      </div>
      <div class="char-meta-row">
        <span>🇨🇳 CN: <b>${escapeHtml(c.cnRelease || '-')}</b></span>
        <span>•</span>
        <span>🌐 Global: <b>${escapeHtml(c.globalRelease || '-')}</b></span>
      </div>
      <div class="char-skills">
        ${c.skills ? `
          <div class="skill-row"><span class="skill-tag skill-basic">โจมตีทั่วไป</span><span>${escapeHtml(c.skills.basic)}</span></div>
          <div class="skill-row"><span class="skill-tag skill-ult">อัลติเมท</span><span>${escapeHtml(c.skills.ultimate)}</span></div>
          <div class="skill-row"><span class="skill-tag skill-passive">พาสซีฟ</span><span>${escapeHtml(c.skills.passive)}</span></div>
          ${c.skills.awaken ? `<div class="skill-row"><span class="skill-tag skill-awaken">ปลุกพลัง</span><span>${escapeHtml(c.skills.awaken)}</span></div>` : ''}
          ${c.skills.core ? `<div class="skill-row"><span class="skill-tag skill-core">สกิลคอร์</span><span>${escapeHtml(c.skills.core)}</span></div>` : ''}
        ` : escapeHtml(c.skillsSummary || '')}
      </div>
    </article>
  `;
}

let hoverPopupTimer = null;

window.showCharPopup = (charId, anchorEl) => {
  const ch = getCharById(charId);
  const popup = document.getElementById('charHoverPopup');
  if (!ch || !popup) return;

  clearTimeout(hoverPopupTimer);
  popup.innerHTML = buildCharCardHtml(ch);
  popup.classList.remove('hidden');

  if (window.innerWidth <= 640) {
    popup.style.left = '12px';
    popup.style.right = '12px';
    popup.style.top = '50%';
    popup.style.transform = 'translateY(-50%)';
    return;
  }

  popup.style.right = 'auto';
  popup.style.transform = 'none';
  const rect = anchorEl.getBoundingClientRect();
  const popRect = popup.getBoundingClientRect();
  const pad = 12;

  let left = rect.right + 12;
  if (left + popRect.width > window.innerWidth - pad) {
    left = Math.max(pad, rect.left - popRect.width - 12);
  }
  let top = rect.top - 10;
  if (top + popRect.height > window.innerHeight - pad) {
    top = Math.max(pad, window.innerHeight - popRect.height - pad);
  }
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
};

window.scheduleHideCharPopup = () => {
  clearTimeout(hoverPopupTimer);
  hoverPopupTimer = setTimeout(() => {
    const popup = document.getElementById('charHoverPopup');
    if (popup) popup.classList.add('hidden');
  }, 160);
};

function renderCharacters() {
  const q = (document.getElementById('charSearch').value || '').toLowerCase().trim();
  const filter = document.getElementById('charFilterFaction').value;

  const filtered = state.characters.filter(c => {
    if (filter === 'UR+' && c.rarity !== 'UR+') return false;
    if (filter === 'UR' && c.rarity !== 'UR') return false;
    if (filter === 'Hero' && c.faction !== 'Hero') return false;
    if (filter === 'Monster' && c.faction !== 'Monster') return false;
    if (filter === 'CORE' && !c.isCore) return false;
    if (q) {
      const skillsText = c.skills ? Object.values(c.skills).join(' ') : (c.skillsSummary || '');
      const hay = `${c.name} ${c.nameTh} ${c.rarity} ${c.role} ${c.skillsSummary || ''} ${skillsText} ${c.classType}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const grid = document.getElementById('charGrid');
  if (filtered.length === 0) {
    grid.innerHTML = `<p class="muted">ไม่พบตัวละครที่ตรงกับเงื่อนไข</p>`;
    return;
  }

  grid.innerHTML = filtered.map(c => buildCharCardHtml(c)).join('');
}

// =========================================================
// Tier List (TierMaker Style + Public Community Sharing)
// =========================================================
function buildTierItemHtml(c, interactive = true) {
  const isSelected = interactive && selectedTierCharId === c.id;
  const factionClass = c.faction === 'Hero' ? 'item-hero' : 'item-monster';
  const shortName = c.rarity === 'UR+' ? `${c.nameTh} (UR+)` : `${c.nameTh} (UR)`;
  if (interactive) {
    return `
      <div class="tier-item ${factionClass} ${isSelected ? 'selected' : ''}"
           draggable="true"
           data-char-id="${escapeAttr(c.id)}"
           title="${escapeAttr(shortName)} — ลากวาง หรือแตะเพื่อย้าย"
           ondragstart="handleTierDragStart(event, '${escapeAttr(c.id)}')"
           ondragend="handleTierDragEnd()"
           onclick="handleTierItemClick(event, '${escapeAttr(c.id)}')">
        <img src="${escapeAttr(c.avatar || '')}" alt="${escapeAttr(c.nameTh)}" loading="lazy" />
        <span class="tier-item-badge">${escapeHtml(c.nameTh)}</span>
      </div>
    `;
  }
  return `
    <div class="tier-item ${factionClass}"
         title="${escapeAttr(shortName)} — แตะเพื่อดูสกิล"
         onclick="showCharPopup('${escapeAttr(c.id)}', this)">
      <img src="${escapeAttr(c.avatar || '')}" alt="${escapeAttr(c.nameTh)}" loading="lazy" />
      <span class="tier-item-badge">${escapeHtml(c.nameTh)}</span>
    </div>
  `;
}

function renderTierList() {
  if (!state) return;
  ensureTierListState(state);
  const tl = state.tierList;

  const titleEl = document.getElementById('tierTitleInput');
  const toggleEl = document.getElementById('tierPublicToggle');
  const labelEl = document.getElementById('tierPublicLabel');
  if (titleEl && document.activeElement !== titleEl) {
    titleEl.value = tl.title || 'Tier List ของฉัน';
  }
  if (toggleEl) {
    toggleEl.checked = Boolean(tl.isPublic);
  }
  if (labelEl) {
    labelEl.textContent = tl.isPublic ? '🌍 เผยแพร่สาธารณะ' : '🔒 ส่วนตัว';
  }

  const placedIds = new Set();
  TIER_KEYS.forEach(k => (tl.tiers[k] || []).forEach(id => placedIds.add(id)));

  const board = document.getElementById('tierBoard');
  if (board) {
    board.innerHTML = TIER_KEYS.map(tierKey => {
      const itemsHtml = (tl.tiers[tierKey] || [])
        .map(id => getCharById(id))
        .filter(Boolean)
        .map(c => buildTierItemHtml(c, true))
        .join('');
      return `
        <div class="tier-row"
             data-tier="${tierKey}"
             ondragover="handleTierDragOver(event)"
             ondragleave="handleTierDragLeave(event)"
             ondrop="handleTierDrop(event, '${tierKey}')"
             onclick="handleTierRowClick('${tierKey}')">
          <div class="tier-label tier-${tierKey}">${tierKey}</div>
          <div class="tier-dropzone">${itemsHtml}</div>
        </div>
      `;
    }).join('');
  }

  const poolFilter = (document.getElementById('tierPoolFilter') || {}).value || 'ALL';
  const unranked = (state.characters || []).filter(c => {
    if (placedIds.has(c.id)) return false;
    if (poolFilter === 'UR+' && c.rarity !== 'UR+') return false;
    if (poolFilter === 'UR' && c.rarity !== 'UR') return false;
    if (poolFilter === 'Hero' && c.faction !== 'Hero') return false;
    if (poolFilter === 'Monster' && c.faction !== 'Monster') return false;
    return true;
  });

  const pool = document.getElementById('tierPool');
  if (pool) {
    pool.innerHTML = unranked.length > 0
      ? unranked.map(c => buildTierItemHtml(c, true)).join('')
      : `<span class="muted" style="padding:12px;">จัดอันดับตัวละครในหมวดนี้ครบทั้งหมดแล้ว 🎉</span>`;
  }

  const hintEl = document.getElementById('tierSelectHint');
  if (hintEl) {
    if (selectedTierCharId) {
      const selCh = getCharById(selectedTierCharId);
      hintEl.innerHTML = `เลือกอยู่: <b style="color:#facc15;">${escapeHtml(selCh ? selCh.nameTh : '')}</b> → แตะแถว SSS – F หรือกล่องนี้เพื่อย้าย`;
    } else {
      hintEl.textContent = 'ลากไปวางในแถวด้านบน หรือแตะที่รูปเพื่อเลือกแล้วแตะแถว Tier';
    }
  }
}

function moveCharToTier(charId, targetTier) {
  if (!state || !charId) return;
  ensureTierListState(state);
  TIER_KEYS.forEach(k => {
    state.tierList.tiers[k] = state.tierList.tiers[k].filter(id => id !== charId);
  });
  if (targetTier !== 'POOL' && TIER_KEYS.includes(targetTier)) {
    state.tierList.tiers[targetTier].push(charId);
  }
  selectedTierCharId = null;
  renderTierList();
  scheduleSave();
}

window.handleTierDragStart = (e, charId) => {
  draggedTierCharId = charId;
  if (e.dataTransfer) {
    e.dataTransfer.setData('text/plain', charId);
    e.dataTransfer.effectAllowed = 'move';
  }
};

window.handleTierDragEnd = () => {
  draggedTierCharId = null;
  document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
};

window.handleTierDragOver = (e) => {
  e.preventDefault();
  if (e.currentTarget) e.currentTarget.classList.add('drag-over');
};

window.handleTierDragLeave = (e) => {
  if (e.currentTarget) e.currentTarget.classList.remove('drag-over');
};

window.handleTierDrop = (e, targetTier) => {
  e.preventDefault();
  if (e.currentTarget) e.currentTarget.classList.remove('drag-over');
  const charId = draggedTierCharId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
  if (charId) {
    moveCharToTier(charId, targetTier);
  }
};

window.handleTierItemClick = (e, charId) => {
  e.stopPropagation();
  selectedTierCharId = (selectedTierCharId === charId) ? null : charId;
  renderTierList();
};

window.handleTierRowClick = (targetTier) => {
  if (!selectedTierCharId) return;
  moveCharToTier(selectedTierCharId, targetTier);
};

async function loadPublicTierLists() {
  const container = document.getElementById('publicTierListsContainer');
  if (!container) return;

  if (!supabaseClient) {
    container.innerHTML = `<p class="muted">ยังไม่ได้เชื่อมต่อระบบคลาวด์ Supabase</p>`;
    return;
  }

  container.innerHTML = `<p class="muted">กำลังโหลด Tier List สาธารณะ...</p>`;
  try {
    const { data, error } = await supabaseClient
      .from('public_tier_lists')
      .select('user_id, username, title, tiers, updated_at')
      .eq('is_public', true)
      .order('updated_at', { ascending: false });

    if (error) {
      container.innerHTML = `<p class="muted">⚠️ ยังไม่ได้สร้างตาราง <code>public_tier_lists</code> ใน Supabase (กรุณารันสคริปต์ใน <code>supabase/schema.sql</code>)</p>`;
      return;
    }

    if (!data || data.length === 0) {
      container.innerHTML = `<p class="muted">ยังไม่มีผู้เล่นเปิดเผยแพร่ Tier List สาธารณะในตอนนี้ — ลองจัดของคุณแล้วเปิดสวิตช์เผยแพร่ได้เลย!</p>`;
      return;
    }

    container.innerHTML = data.map(row => {
      const tiersObj = row.tiers || {};
      const dateStr = row.updated_at ? String(row.updated_at).slice(0, 10) : '';
      const rowsHtml = TIER_KEYS.map(k => {
        const ids = Array.isArray(tiersObj[k]) ? tiersObj[k] : [];
        if (ids.length === 0) return '';
        const items = ids
          .map(id => getCharById(id))
          .filter(Boolean)
          .map(c => buildTierItemHtml(c, false))
          .join('');
        return `
          <div class="tier-row">
            <div class="tier-label tier-${k}">${k}</div>
            <div class="tier-dropzone">${items}</div>
          </div>
        `;
      }).join('');

      return `
        <div class="public-tier-card">
          <div class="public-tier-head">
            <div>
              <div class="public-tier-title">${escapeHtml(row.title || 'Tier List')}</div>
              <div class="proj-sub">อัปเดตเมื่อ ${escapeHtml(dateStr)}</div>
            </div>
            <span class="user-pill">👤 ${escapeHtml(row.username || 'Unknown')}</span>
          </div>
          <div class="tier-board">
            ${rowsHtml || `<div style="padding:12px;" class="muted">ยังไม่ได้จัดวางตัวละคร</div>`}
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    container.innerHTML = `<p class="muted">โหลดข้อมูลไม่สำเร็จ: ${escapeHtml(err.message || '')}</p>`;
  }
}

function populateBannerCharSelect() {
  const sel = document.getElementById('banCharId');
  sel.innerHTML = state.characters.map(c =>
    `<option value="${escapeAttr(c.id)}">${escapeHtml(c.nameTh)} (${escapeHtml(c.name)} ${escapeHtml(c.rarity || 'UR+')})</option>`
  ).join('');
}

// Inline handlers
window.setDecision = (idx, decision) => {
  const pity = Number(state.meta.pityTickets ?? 180);
  const banner = state.banners[idx];
  const baseLevel = banner.bannerType === 'rerun' ? getBaseLevelBeforeIndex(idx) : 0;
  banner.decision = decision;
  if (isPullDecision(decision)) {
    banner.plannedTickets = getDefaultTicketsForUpgrade(baseLevel, decision, pity);
  } else {
    banner.plannedTickets = 0;
  }
  renderPlanner();
  scheduleSave();
};

window.toggleCollapseBanner = (idx) => {
  const cur = Boolean(state.banners[idx].collapsed || state.banners[idx].hidden);
  state.banners[idx].collapsed = !cur;
  delete state.banners[idx].hidden;
  renderPlanner();
  scheduleSave();
};

window.toggleWeapon = (idx) => {
  state.banners[idx].pullWeapon = !state.banners[idx].pullWeapon;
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

window.removeOrb = (idx) => {
  state.inventory.orbs.splice(idx, 1);
  renderOrbs();
  renderPlanner();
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

function isSafeImageUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  return /^https:\/\/[a-zA-Z0-9.-]+\/[^\s"'<>]+$/.test(url);
}

function safeAvatarAttr(url) {
  return isSafeImageUrl(url) ? escapeAttr(url) : '';
}

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
  // Keep hover popup open while mouse is over it, hide when leaving or clicking outside
  const hoverPopup = document.getElementById('charHoverPopup');
  if (hoverPopup) {
    hoverPopup.addEventListener('mouseenter', () => clearTimeout(hoverPopupTimer));
    hoverPopup.addEventListener('mouseleave', () => scheduleHideCharPopup());
  }
  document.addEventListener('click', (e) => {
    if (hoverPopup && !hoverPopup.classList.contains('hidden') && !e.target.closest('.banner-avatar') && !e.target.closest('.public-tier-card .tier-item') && !e.target.closest('#charHoverPopup')) {
      hoverPopup.classList.add('hidden');
    }
  });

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
    ['invWeaponTickets', 'weaponTickets'],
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

  // Orbs form (restricted to characters already released on Global server)
  const orbForm = document.getElementById('orbForm');
  document.getElementById('btnAddOrbToggle').addEventListener('click', () => orbForm.classList.toggle('hidden'));
  document.getElementById('btnCancelOrb').addEventListener('click', () => orbForm.classList.add('hidden'));
  orbForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const charId = document.getElementById('orbCharSelect').value;
    const ch = getCharById(charId);
    if (!ch || !ch.releasedOnGlobal) {
      return showToast('เลือกได้เฉพาะตัวละครที่เข้าเซิฟ Global แล้วเท่านั้น');
    }
    const addCount = Math.max(1, parseInt(document.getElementById('orbCount').value, 10) || 1);
    const existing = state.inventory.orbs.find(o => o.characterId === ch.id);
    if (existing) {
      existing.count += addCount;
    } else {
      state.inventory.orbs.push({
        id: 'orb-' + ch.id,
        characterId: ch.id,
        characterName: ch.name,
        characterNameTh: ch.nameTh,
        faction: ch.faction,
        rarity: ch.rarity || 'UR+',
        avatar: ch.avatar || '',
        count: addCount
      });
    }
    document.getElementById('orbCount').value = 1;
    orbForm.classList.add('hidden');
    renderOrbs();
    renderPlanner();
    scheduleSave();
    showToast(`เพิ่มลูกแก้ว ${ch.nameTh} +${addCount} เรียบร้อยแล้ว`);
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

  document.getElementById('settingWeaponIncome').addEventListener('change', (e) => {
    const val = Math.min(32, Math.max(0, parseInt(e.target.value, 10) || 0));
    e.target.value = val;
    state.meta.weaponTicketsPerMonth = val;
    renderPlanner();
    scheduleSave();
  });

  document.getElementById('settingPity').addEventListener('change', (e) => {
    const val = Math.max(1, parseInt(e.target.value, 10) || 180);
    state.meta.pityTickets = val;
    renderPlanner();
    scheduleSave();
  });

  // Re-render planner when orbs are added/removed (since owned orbs unlock Pass 2/3 on reruns)
  const hiddenToggleBtn = document.getElementById('btnToggleHiddenBanners');
  if (hiddenToggleBtn) {
    hiddenToggleBtn.addEventListener('click', () => {
      showHiddenBanners = !showHiddenBanners;
      renderPlanner();
    });
  }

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

  // Tier List events
  document.querySelectorAll('.tier-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tier-mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const isPublicView = btn.dataset.tierView === 'public';
      document.getElementById('tierViewMine').classList.toggle('hidden', isPublicView);
      document.getElementById('tierViewPublic').classList.toggle('hidden', !isPublicView);
      if (isPublicView) loadPublicTierLists();
    });
  });

  const tierPoolEl = document.getElementById('tierPool');
  if (tierPoolEl) {
    tierPoolEl.addEventListener('dragover', (e) => handleTierDragOver(e));
    tierPoolEl.addEventListener('dragleave', (e) => handleTierDragLeave(e));
    tierPoolEl.addEventListener('drop', (e) => handleTierDrop(e, 'POOL'));
    tierPoolEl.addEventListener('click', () => handleTierRowClick('POOL'));
  }

  document.getElementById('tierPoolFilter').addEventListener('change', renderTierList);

  document.getElementById('tierTitleInput').addEventListener('input', (e) => {
    if (!state) return;
    ensureTierListState(state);
    state.tierList.title = e.target.value;
    scheduleSave();
  });

  document.getElementById('tierPublicToggle').addEventListener('change', async (e) => {
    if (!state) return;
    ensureTierListState(state);
    const wantPublic = e.target.checked;
    if (wantPublic && !currentUser) {
      e.target.checked = false;
      openAuthModal();
      showToast('กรุณาเข้าสู่ระบบก่อนเปิดเผยแพร่ Tier List สู่สาธารณะ');
      return;
    }
    state.tierList.isPublic = wantPublic;
    document.getElementById('tierPublicLabel').textContent = wantPublic ? '🌍 เผยแพร่สาธารณะ' : '🔒 ส่วนตัว';
    scheduleSave();
    if (supabaseClient && currentUser) {
      try {
        await syncPublicTierListNow(false);
        showToast(wantPublic ? 'เปิดเผยแพร่ Tier List สู่สาธารณะแล้ว!' : 'เปลี่ยนเป็นส่วนตัวแล้ว');
      } catch (err) {
        showToast('บันทึกสถานะสาธารณะไม่สำเร็จ (กรุณาตรวจสอบตาราง public_tier_lists ใน Supabase)');
      }
    }
  });

  document.getElementById('btnResetTierList').addEventListener('click', () => {
    if (!state || !confirm('ต้องการรีเซ็ตการจัด Tier List ทั้งหมดกลับไปที่คลังใช่ไหม?')) return;
    ensureTierListState(state);
    TIER_KEYS.forEach(k => { state.tierList.tiers[k] = []; });
    selectedTierCharId = null;
    renderTierList();
    scheduleSave();
    showToast('รีเซ็ต Tier List เรียบร้อย');
  });

  document.getElementById('btnRefreshPublicTiers').addEventListener('click', loadPublicTierLists);

  loadInitialData();
});
