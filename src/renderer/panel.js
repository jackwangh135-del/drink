'use strict';

const $ = (id) => document.getElementById(id);

const els = {
  panel: $('panel'),
  goalValue: $('goalValue'),
  goalBar: $('goalBar'),
  timerLabel: $('timerLabel'),
  timerHint: $('timerHint'),
  timerValue: $('timerValue'),
  settingsBtn: $('settingsBtn'),
  quitBtn: $('quitBtn')
};

let state = null;
const last = { goal: '', pct: -1, label: '', hint: '', value: '', mode: '' };

function pad2(n) {
  return String(n).padStart(2, '0');
}

function hhmm(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 剩余时间：1 小时内 MM:SS，超过 1 小时 H:MM:SS */
function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  if (total > 3599) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${h}:${pad2(m)}:${pad2(s)}`;
  }
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${pad2(m)}:${pad2(s)}`;
}

function computeView(s) {
  const now = Date.now();
  if (s.reminderActive) {
    return { mode: 'alert', label: '现在', hint: '', value: '该喝水了' };
  }
  if (s.isPaused && s.pausedUntil) {
    return {
      mode: 'paused',
      label: '已暂停',
      hint: `${hhmm(s.pausedUntil)} 恢复`,
      value: formatRemaining(s.pausedUntil - now)
    };
  }
  if (s.dnd && s.dndEnd) {
    return {
      mode: 'dnd',
      label: '免打扰中',
      hint: `${hhmm(s.dndEnd)} 恢复`,
      value: formatRemaining(s.dndEnd - now)
    };
  }
  if (!s.nextRemindAt) {
    return { mode: 'normal', label: '下次提醒', hint: '尚未安排', value: '--:--' };
  }
  return {
    mode: 'normal',
    label: '下次提醒',
    hint: `${hhmm(s.nextRemindAt)} 提醒`,
    value: formatRemaining(s.nextRemindAt - now)
  };
}

function update() {
  if (!state) return;

  const goalText = `${state.todayCount} / ${state.dailyGoal} 次`;
  if (goalText !== last.goal) {
    els.goalValue.textContent = goalText;
    last.goal = goalText;
  }

  const goal = Math.max(1, Number(state.dailyGoal) || 1);
  const pct = Math.max(0, Math.min(100, Math.round((Number(state.todayCount) || 0) / goal * 100)));
  if (pct !== last.pct) {
    els.goalBar.style.width = pct + '%';
    last.pct = pct;
  }

  const view = computeView(state);
  if (view.label !== last.label) {
    els.timerLabel.textContent = view.label;
    last.label = view.label;
  }
  if (view.hint !== last.hint) {
    els.timerHint.textContent = view.hint;
    last.hint = view.hint;
  }
  if (view.value !== last.value) {
    els.timerValue.textContent = view.value;
    last.value = view.value;
  }
  if (view.mode !== last.mode) {
    els.panel.dataset.mode = view.mode;
    els.panel.classList.toggle('mode-paused', view.mode === 'paused');
    els.panel.classList.toggle('mode-dnd', view.mode === 'dnd');
    els.timerValue.classList.toggle('alert', view.mode === 'alert');
    last.mode = view.mode;
  }
}

function setState(next) {
  if (!next) return;
  state = next;
  update();
}

els.settingsBtn.addEventListener('click', () => {
  try {
    window.drinkAPI.openSettings();
  } catch (e) {
    /* ignore */
  }
});

els.quitBtn.addEventListener('click', () => {
  try {
    window.drinkAPI.quit();
  } catch (e) {
    /* ignore */
  }
});

if (window.drinkAPI.onPanelState) {
  window.drinkAPI.onPanelState(setState);
}
window.drinkAPI.getPanelState().then(setState).catch(() => {});

// 用主进程推送的快照在本地每 200ms 重算显示（只在秒数变化时更新 DOM）
setInterval(update, 200);
