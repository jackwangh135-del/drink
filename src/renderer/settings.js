'use strict';

const DEFAULTS = {
  intervalMinutes: 45,
  maxDisplaySeconds: 60,
  sound: true,
  volume: 0.8,
  dndEnabled: false,
  dndStart: '22:00',
  dndEnd: '08:00',
  multiMonitor: 'primary',
  autoLaunch: false,
  dailyGoal: 8,
  snoozeMinutes: 10,
  panelVisible: true,
  panelAlwaysOnTop: true
};

const $ = (id) => document.getElementById(id);

const els = {
  intervalMinutes: $('intervalMinutes'),
  maxDisplaySeconds: $('maxDisplaySeconds'),
  snoozeMinutes: $('snoozeMinutes'),
  dailyGoalInput: $('dailyGoalInput'),
  sound: $('sound'),
  volume: $('volume'),
  volumeText: $('volumeText'),
  volumeRow: $('volumeRow'),
  dndEnabled: $('dndEnabled'),
  dndStart: $('dndStart'),
  dndEnd: $('dndEnd'),
  dndRow: $('dndRow'),
  autoLaunch: $('autoLaunch'),
  panelVisible: $('panelVisible'),
  panelAlwaysOnTop: $('panelAlwaysOnTop'),
  resetPanelBtn: $('resetPanelBtn'),
  testBtn: $('testBtn'),
  resetBtn: $('resetBtn'),
  saveBtn: $('saveBtn'),
  toast: $('toast'),
  todayCount: $('todayCount'),
  dailyGoal: $('dailyGoal'),
  goalRing: $('goalRing'),
  ringLabel: $('ringLabel'),
  chart: $('chart')
};

const RING_CIRCUMFERENCE = 2 * Math.PI * 50;

let toastTimer = null;

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2000);
}

function applyConfig(cfg) {
  els.intervalMinutes.value = cfg.intervalMinutes;
  els.maxDisplaySeconds.value = cfg.maxDisplaySeconds;
  els.snoozeMinutes.value = String(cfg.snoozeMinutes);
  els.dailyGoalInput.value = cfg.dailyGoal;
  els.sound.checked = !!cfg.sound;
  els.volume.value = Math.round((Number(cfg.volume) || 0) * 100);
  els.volumeText.textContent = els.volume.value + '%';
  els.dndEnabled.checked = !!cfg.dndEnabled;
  els.dndStart.value = cfg.dndStart;
  els.dndEnd.value = cfg.dndEnd;
  els.autoLaunch.checked = !!cfg.autoLaunch;
  els.panelVisible.checked = !!cfg.panelVisible;
  els.panelAlwaysOnTop.checked = !!cfg.panelAlwaysOnTop;

  const radio = document.querySelector(
    `input[name="multiMonitor"][value="${cfg.multiMonitor === 'all' ? 'all' : 'primary'}"]`
  );
  if (radio) radio.checked = true;

  updateToggleStates();
}

function updateToggleStates() {
  els.dndRow.classList.toggle('disabled', !els.dndEnabled.checked);
  els.volumeRow.classList.toggle('disabled', !els.sound.checked);
}

function collectConfig() {
  const interval = Number(els.intervalMinutes.value);
  const maxDisplay = Number(els.maxDisplaySeconds.value);
  const goal = Number(els.dailyGoalInput.value);
  const multi = document.querySelector('input[name="multiMonitor"]:checked');

  return {
    intervalMinutes: interval,
    maxDisplaySeconds: maxDisplay,
    snoozeMinutes: Number(els.snoozeMinutes.value),
    dailyGoal: goal,
    sound: els.sound.checked,
    volume: Number(els.volume.value) / 100,
    dndEnabled: els.dndEnabled.checked,
    dndStart: els.dndStart.value || DEFAULTS.dndStart,
    dndEnd: els.dndEnd.value || DEFAULTS.dndEnd,
    multiMonitor: multi ? multi.value : 'primary',
    autoLaunch: els.autoLaunch.checked,
    panelVisible: els.panelVisible.checked,
    panelAlwaysOnTop: els.panelAlwaysOnTop.checked
  };
}

function validate(cfg) {
  if (!Number.isFinite(cfg.intervalMinutes) || cfg.intervalMinutes < 5 || cfg.intervalMinutes > 240) {
    showToast('提醒间隔需在 5–240 分钟之间');
    return false;
  }
  if (!Number.isFinite(cfg.maxDisplaySeconds) || cfg.maxDisplaySeconds < 5 || cfg.maxDisplaySeconds > 300) {
    showToast('最长展示时间需在 5–300 秒之间');
    return false;
  }
  if (!Number.isFinite(cfg.dailyGoal) || cfg.dailyGoal < 1 || cfg.dailyGoal > 30) {
    showToast('每日目标需在 1–30 次之间');
    return false;
  }
  return true;
}

function renderStats(stats) {
  const count = stats.todayCount || 0;
  const goal = stats.dailyGoal || 8;
  els.todayCount.textContent = String(count);
  els.dailyGoal.textContent = String(goal);

  const pct = Math.min(100, Math.round((count / goal) * 100));
  els.goalRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - pct / 100));
  els.ringLabel.textContent = pct + '%';

  const days = stats.days || [];
  const maxVal = Math.max(goal, ...days.map((d) => d.count), 1);
  els.chart.innerHTML = '';

  days.forEach((d, idx) => {
    const col = document.createElement('div');
    col.className = 'chart-col' + (idx === days.length - 1 ? ' today' : '');

    const barWrap = document.createElement('div');
    barWrap.className = 'chart-bar-wrap';

    const countEl = document.createElement('div');
    countEl.className = 'chart-count';
    countEl.textContent = d.count > 0 ? String(d.count) : '';

    const bar = document.createElement('div');
    bar.className = 'chart-bar';
    const heightPct = Math.max(6, Math.round((d.count / maxVal) * 100));
    bar.style.height = heightPct + '%';

    barWrap.appendChild(countEl);
    barWrap.appendChild(bar);

    const label = document.createElement('div');
    label.className = 'chart-label';
    label.textContent = d.label;

    col.appendChild(barWrap);
    col.appendChild(label);
    els.chart.appendChild(col);
  });
}

async function loadStats() {
  try {
    const stats = await window.drinkAPI.getStats();
    renderStats(stats);
  } catch (e) {
    /* ignore */
  }
}

async function loadAll() {
  try {
    const cfg = await window.drinkAPI.getConfig();
    applyConfig(cfg);
  } catch (e) {
    applyConfig(DEFAULTS);
  }
  await loadStats();
}

els.saveBtn.addEventListener('click', async () => {
  const cfg = collectConfig();
  if (!validate(cfg)) return;
  try {
    const saved = await window.drinkAPI.saveConfig(cfg);
    applyConfig(saved);
    await loadStats();
    showToast('已保存 ✓');
  } catch (e) {
    showToast('保存失败，请重试');
  }
});

els.resetBtn.addEventListener('click', () => {
  applyConfig(DEFAULTS);
  showToast('已恢复默认，点击"保存设置"生效');
});

els.testBtn.addEventListener('click', async () => {
  try {
    await window.drinkAPI.testReminder();
    showToast('预览即将出现～');
  } catch (e) {
    showToast('预览失败');
  }
});

els.resetPanelBtn.addEventListener('click', async () => {
  try {
    await window.drinkAPI.resetPanelPosition();
    showToast('悬浮面板已回到右上角');
  } catch (e) {
    showToast('重置面板位置失败');
  }
});

els.dndEnabled.addEventListener('change', updateToggleStates);
els.sound.addEventListener('change', updateToggleStates);

els.volume.addEventListener('input', () => {
  els.volumeText.textContent = els.volume.value + '%';
});

if (window.drinkAPI.onConfigUpdated) {
  window.drinkAPI.onConfigUpdated((cfg) => applyConfig(cfg));
}
if (window.drinkAPI.onStatsUpdated) {
  window.drinkAPI.onStatsUpdated(() => loadStats());
}

loadAll();
