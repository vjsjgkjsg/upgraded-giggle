/**
 * script.js — ЯДРО HashRent v3
 * Исправлено: утечка интервалов, localStorage guard, кастомный модал,
 * депозит/демо-баланс, toast-система, редактирование профиля.
 */

// ─── КОНСТАНТЫ ───────────────────────────────────────────────
const STORAGE_KEYS = {
  USER:        'hr_user',
  BALANCE:     'hr_balance',
  EARNED:      'hr_earned',
  RENTED:      'hr_rented',
  TRANSACTIONS:'hr_transactions',
  THEME:       'hr_theme',
};

const MAX_ACTIVE_MINERS = 5;

// ─── SAFE STORAGE (Safari Private Mode guard) ─────────────────
const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, val) {
    try { localStorage.setItem(key, val); return true; } catch { return false; }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch {}
  },
};

// ─── ГЕНЕРАЦИЯ ID ─────────────────────────────────────────────
function generateUserId() {
  return 'HR-' + Math.floor(100000 + Math.random() * 900000);
}

// ─── ИНИЦИАЛИЗАЦИЯ ПОЛЬЗОВАТЕЛЯ ───────────────────────────────
function initUser() {
  let user = loadJSON(STORAGE_KEYS.USER);
  if (!user || !user.id) {
    user = {
      id:       generateUserId(),
      name:     'Алексей Нуров',
      initials: 'АН',
      email:    'user@hashrent.kz',
      phone:    '+7 700 *** **12',
      region:   'Казахстан',
      tier:     'Gold',
    };
    saveJSON(STORAGE_KEYS.USER, user);
  }
  return user;
}

// ─── ЧТЕНИЕ / ЗАПИСЬ ──────────────────────────────────────────
function loadJSON(key) {
  try {
    const raw = store.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveJSON(key, value) {
  try {
    store.set(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

// ─── ПОЛЬЗОВАТЕЛЬ ─────────────────────────────────────────────
function getUser()      { return loadJSON(STORAGE_KEYS.USER) || initUser(); }
function saveUser(user) { saveJSON(STORAGE_KEYS.USER, user); }

// ─── БАЛАНС ───────────────────────────────────────────────────
function getBalance() { return parseFloat(store.get(STORAGE_KEYS.BALANCE) || '0'); }
function getEarned()  { return parseFloat(store.get(STORAGE_KEYS.EARNED)  || '0'); }

function setBalance(val) {
  const safe = Math.max(0, parseFloat(val.toFixed(2)));
  store.set(STORAGE_KEYS.BALANCE, safe);
  return safe;
}
function setEarned(val) {
  const safe = parseFloat(Math.max(0, val).toFixed(2));
  store.set(STORAGE_KEYS.EARNED, safe);
  return safe;
}

function updateBalance(delta) {
  const current = getBalance();
  const next    = parseFloat((current + delta).toFixed(2));
  if (next < 0) return { ok: false, newBalance: current };
  setBalance(next);
  if (delta > 0) setEarned(getEarned() + delta);
  return { ok: true, newBalance: next };
}

// ─── ТРАНЗАКЦИИ ───────────────────────────────────────────────
function getTransactions() { return loadJSON(STORAGE_KEYS.TRANSACTIONS) || []; }

function addTransaction(label, amount) {
  const txns = getTransactions();
  txns.push({
    id:     Date.now(),
    label,
    amount: parseFloat(amount.toFixed(2)),
    date:   new Date().toLocaleString('ru-RU', {
      day: 'numeric', month: 'short',
      hour: '2-digit', minute: '2-digit',
    }),
  });
  saveJSON(STORAGE_KEYS.TRANSACTIONS, txns);
}

// ─── АРЕНДОВАННЫЕ МАЙНЕРЫ ─────────────────────────────────────
function getRented()      { return loadJSON(STORAGE_KEYS.RENTED) || []; }
function saveRented(list) { saveJSON(STORAGE_KEYS.RENTED, list); }

// ─── ТЕМА ─────────────────────────────────────────────────────
function getTheme() { return store.get(STORAGE_KEYS.THEME) || 'dark'; }

function applyTheme(t) {
  store.set(STORAGE_KEYS.THEME, t);
  const map = { dark: '', light: 'theme-light', pure: 'theme-pure' };
  document.body.className = map[t] || '';
  document.querySelectorAll('.theme-dot').forEach((d, i) => {
    d.classList.toggle('active', ['dark', 'light', 'pure'][i] === t);
  });
}

// ─── НАВИГАЦИЯ (SPA) — ИСПРАВЛЕНА УТЕЧКА ИНТЕРВАЛОВ ──────────
let _currentScreen = 'home';
let _timerHandle   = null;

function navigate(screen) {
  // Чистим интервал текущего экрана ПЕРЕД сменой
  if (_timerHandle !== null) {
    clearInterval(_timerHandle);
    _timerHandle = null;
  }

  document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.bar-btn').forEach(el => el.classList.remove('active'));

  const screenEl = document.getElementById('screen-' + screen);
  const navBtn   = document.getElementById('nav-' + screen);
  if (!screenEl) return;

  screenEl.classList.add('active');
  if (navBtn) navBtn.classList.add('active');
  _currentScreen = screen;

  const initFns = {
    home:     () => window.initHome?.(),
    mining:   () => {
      window.initMining?.();
      window.updateLimitIndicator?.();
      // Единственный интервал, сохраняем handle
      _timerHandle = setInterval(() => {
        window.tickTimers?.();
        window.updateLimitIndicator?.();
      }, 1000);
    },
    profile:  () => window.initProfile?.(),
    withdraw: () => window.initWithdraw?.(),
    more:     () => {},
  };
  initFns[screen]?.();
}

// ─── ТОСТ ─────────────────────────────────────────────────────
let _toastTimer = null;
function showToast(msg, type = 'default') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show' + (type === 'error' ? ' toast-error' : type === 'success' ? ' toast-success' : '');
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ─── КАСТОМНЫЙ МОДАЛ (вместо alert/confirm) ───────────────────
function showModal({ title, message, confirmText = 'OK', cancelText = null, onConfirm, onCancel, danger = false }) {
  // Удаляем старый если есть
  document.getElementById('hr-modal-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'hr-modal-overlay';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-box">
      <div class="modal-title">${title}</div>
      <div class="modal-msg">${message}</div>
      <div class="modal-actions">
        ${cancelText ? `<button class="modal-btn modal-btn-cancel" id="modal-cancel">${cancelText}</button>` : ''}
        <button class="modal-btn ${danger ? 'modal-btn-danger' : 'modal-btn-confirm'}" id="modal-confirm">${confirmText}</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));

  const close = () => {
    overlay.classList.remove('show');
    setTimeout(() => overlay.remove(), 250);
  };

  document.getElementById('modal-confirm').onclick = () => { close(); onConfirm?.(); };
  document.getElementById('modal-cancel')?.addEventListener('click', () => { close(); onCancel?.(); });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) { close(); onCancel?.(); } });
}

// ─── ДЕПОЗИТ / ПОПОЛНЕНИЕ ─────────────────────────────────────
function showDepositModal() {
  document.getElementById('deposit-modal-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'deposit-modal-overlay';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-box deposit-modal">
      <div class="modal-title">Пополнить баланс</div>

      <div class="deposit-methods">
        <div class="deposit-method-btn dep-sel" data-m="usdt" onclick="selectDepMethod(this)">
          <i class="ti ti-currency-bitcoin"></i><span>USDT TRC-20</span>
        </div>
        <div class="deposit-method-btn" data-m="card" onclick="selectDepMethod(this)">
          <i class="ti ti-credit-card"></i><span>Карта</span>
        </div>
        <div class="deposit-method-btn" data-m="demo" onclick="selectDepMethod(this)">
          <i class="ti ti-test-pipe"></i><span>Демо</span>
        </div>
      </div>

      <div id="dep-method-info" class="dep-method-info">
        <div class="dep-info-text">Отправьте USDT (TRC-20) на адрес ниже. Минимум $10.</div>
        <div class="dep-address-box">
          <span class="dep-address" id="dep-addr">TQn8i5QsFXm2tFjnZH3W97EiDyNJvwvwZE</span>
          <button class="dep-copy-btn" onclick="copyDepAddress()"><i class="ti ti-copy"></i></button>
        </div>
      </div>

      <div class="inp-group" style="margin-top:10px">
        <label class="inp-label" for="dep-amount">Сумма ($)</label>
        <input class="inp" type="number" id="dep-amount" placeholder="50" min="10" step="1">
      </div>

      <div class="dep-presets">
        <button class="dep-preset" onclick="setDepAmt(10)">$10</button>
        <button class="dep-preset" onclick="setDepAmt(50)">$50</button>
        <button class="dep-preset" onclick="setDepAmt(100)">$100</button>
        <button class="dep-preset" onclick="setDepAmt(500)">$500</button>
      </div>

      <button class="btn-gold" style="margin-top:14px" onclick="doDeposit()">
        <i class="ti ti-arrow-bar-down" style="font-size:13px;vertical-align:-2px;margin-right:4px"></i>
        Пополнить
      </button>
      <button class="modal-btn modal-btn-cancel" style="margin-top:8px;width:100%" onclick="closeDepositModal()">Отмена</button>
    </div>`;

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeDepositModal(); });
}

function selectDepMethod(el) {
  document.querySelectorAll('.deposit-method-btn').forEach(b => b.classList.remove('dep-sel'));
  el.classList.add('dep-sel');
  const m = el.dataset.m;
  const info = document.getElementById('dep-method-info');
  if (m === 'usdt') {
    info.innerHTML = `<div class="dep-info-text">Отправьте USDT (TRC-20) на адрес ниже. Минимум $10.</div>
      <div class="dep-address-box"><span class="dep-address" id="dep-addr">TQn8i5QsFXm2tFjnZH3W97EiDyNJvwvwZE</span>
      <button class="dep-copy-btn" onclick="copyDepAddress()"><i class="ti ti-copy"></i></button></div>`;
  } else if (m === 'card') {
    info.innerHTML = `<div class="dep-info-text">Оплата картой Visa/Mastercard. Комиссия 2%. Зачисление до 10 мин.</div>`;
  } else {
    info.innerHTML = `<div class="dep-info-text" style="color:var(--gold2)">⚡ Демо-режим: средства зачисляются мгновенно для тестирования платформы.</div>`;
    const amtEl = document.getElementById('dep-amount');
    if (amtEl && !amtEl.value) amtEl.value = '100';
  }
}

function copyDepAddress() {
  const addr = document.getElementById('dep-addr')?.textContent;
  if (addr) navigator.clipboard?.writeText(addr).catch(() => {});
  showToast('Адрес скопирован');
}

function setDepAmt(n) {
  const el = document.getElementById('dep-amount');
  if (el) { el.value = n; el.focus(); }
}

function doDeposit() {
  const amtEl = document.getElementById('dep-amount');
  const amt   = parseFloat(amtEl?.value || '0');
  if (isNaN(amt) || amt < 10) {
    showToast('Минимальная сумма — $10', 'error');
    amtEl?.focus();
    return;
  }
  const method = document.querySelector('.deposit-method-btn.dep-sel')?.dataset.m || 'usdt';
  updateBalance(+amt);
  const labels = { usdt: 'Депозит USDT', card: 'Депозит картой', demo: 'Демо-пополнение' };
  addTransaction(labels[method] || 'Депозит', +amt);
  closeDepositModal();
  showToast(`✓ ${fmt$(amt)} зачислено на баланс`, 'success');
  // Обновляем отображение баланса на текущем экране
  window.initHome?.();
  if (window.initWithdraw && _currentScreen === 'withdraw') window.initWithdraw();
}

function closeDepositModal() {
  const o = document.getElementById('deposit-modal-overlay');
  if (!o) return;
  o.classList.remove('show');
  setTimeout(() => o.remove(), 250);
}

// ─── РЕДАКТИРОВАНИЕ ПРОФИЛЯ ───────────────────────────────────
function showEditProfile() {
  const user = getUser();
  document.getElementById('edit-profile-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'edit-profile-overlay';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-box">
      <div class="modal-title">Редактировать профиль</div>
      <div class="inp-group">
        <label class="inp-label">Имя</label>
        <input class="inp" id="ep-name" type="text" value="${user.name || ''}" placeholder="Ваше имя">
      </div>
      <div class="inp-group">
        <label class="inp-label">Email</label>
        <input class="inp" id="ep-email" type="email" value="${user.email || ''}" placeholder="email@example.com">
      </div>
      <div class="inp-group" style="margin-bottom:0">
        <label class="inp-label">Телефон</label>
        <input class="inp" id="ep-phone" type="tel" value="${user.phone || ''}" placeholder="+7 700 000 0000">
      </div>
      <div class="modal-actions" style="margin-top:16px">
        <button class="modal-btn modal-btn-cancel" onclick="document.getElementById('edit-profile-overlay').remove()">Отмена</button>
        <button class="modal-btn modal-btn-confirm" onclick="saveEditProfile()">Сохранить</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  document.getElementById('ep-name').focus();
}

function saveEditProfile() {
  const user  = getUser();
  const name  = document.getElementById('ep-name')?.value.trim();
  const email = document.getElementById('ep-email')?.value.trim();
  const phone = document.getElementById('ep-phone')?.value.trim();
  if (!name) { showToast('Введите имя', 'error'); return; }

  // Генерируем инициалы
  const parts    = name.split(' ').filter(Boolean);
  const initials = parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : name.slice(0, 2).toUpperCase();

  Object.assign(user, { name, email, phone, initials });
  saveUser(user);

  document.getElementById('edit-profile-overlay')?.remove();
  showToast('✓ Профиль сохранён', 'success');
  window.initProfile?.();
  window.initHome?.();
}

// ─── ГЛАВНАЯ СТРАНИЦА ─────────────────────────────────────────
function initHome() {
  const user = getUser();
  setText('home-uid',     user.id);
  setText('home-name',    user.name);
  setText('home-av',      user.initials);
  setText('home-balance', fmt$(getBalance()));

  const active = getRented().filter(r => r.status === 'active' || r.status === 'claimable');
  const daily  = active.reduce((sum, r) => {
    const m = (window.MINERS || []).find(x => x.id === r.id);
    return m ? sum + (m.totalProfit / m.durationDays) : sum;
  }, 0);
  setText('home-today', daily > 0 ? '+' + fmt$(daily) : '$0.00');
}

// ─── ХЕЛПЕРЫ ──────────────────────────────────────────────────
function fmt$(n) { return '$' + Math.abs(parseFloat(n)).toFixed(2); }
function fmtTimer(ms) {
  if (ms <= 0) return '00:00:00';
  const s   = Math.floor(ms / 1000);
  const h   = Math.floor(s / 3600);
  const min = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, min, sec].map(x => String(x).padStart(2, '0')).join(':');
}
function el(id)          { return document.getElementById(id); }
function setText(id, val) { const e = el(id); if (e) e.textContent = val; }

// ─── ЭКСПОРТ ──────────────────────────────────────────────────
window.HR = {
  getUser, saveUser,
  getBalance, getEarned, setBalance, setEarned, updateBalance,
  getTransactions, addTransaction,
  getRented, saveRented,
  MAX_ACTIVE_MINERS,
  showToast, showModal, navigate,
  fmt$, fmtTimer, el, setText,
};
window.navigate        = navigate;
window.applyTheme      = applyTheme;
window.showToast       = showToast;
window.showModal       = showModal;
window.showDepositModal = showDepositModal;
window.closeDepositModal = closeDepositModal;
window.selectDepMethod = selectDepMethod;
window.copyDepAddress  = copyDepAddress;
window.setDepAmt       = setDepAmt;
window.doDeposit       = doDeposit;
window.showEditProfile = showEditProfile;
window.saveEditProfile = saveEditProfile;
window.initHome        = initHome;

// ─── СТАРТ ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initUser();
  applyTheme(getTheme());
  navigate('home');
});
