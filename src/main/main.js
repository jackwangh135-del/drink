'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  powerMonitor,
  nativeImage,
  shell
} = require('electron');
const path = require('path');
const fs = require('fs');
const db = require('./db');

// 允许提醒页面自动播放语音/环境音（无需用户手势）
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// 本机显卡驱动/音频增强注入 (如 Nahimic) 会导致 Electron GPU 进程在提醒窗口
// 出现时崩溃，造成角色上浮的瞬间卡死；改用软件渲染并保留 DirectComposition 兼容开关。
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-direct-composition');
app.commandLine.appendSwitch('disable-gpu-sandbox');
// 海浪背景使用软件视频解码，避免 GPU 进程偶发崩溃时视频管线断开、背景变黑
app.commandLine.appendSwitch('disable-accelerated-video-decode');

const ASSETS = path.join(__dirname, '..', '..', 'assets');
const RENDERER = path.join(__dirname, '..', 'renderer');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

let tray = null;
let settingsWindow = null;
let reminderWindows = [];
let reminderActive = false;
let reminderClosing = false;
let closingByUs = false;
let autoCloseTimer = null;
let tickTimer = null;
let isQuitting = false;
let tickCounter = 0;

const MINUTE = 60 * 1000;
const REMINDER_FADE_IN_MS = 1100;
const REMINDER_FADE_OUT_MS = 600;

/* ------------------------------------------------------------------ */
/* 工具函数                                                            */
/* ------------------------------------------------------------------ */

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTime(ts) {
  if (!ts) return '--:--';
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseHM(str, fallbackMinutes) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
  if (!m) return fallbackMinutes;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return fallbackMinutes;
  return h * 60 + min;
}

function minutesOfDay(d) {
  return d.getHours() * 60 + d.getMinutes();
}

function inDnd(now, cfg) {
  if (!cfg.dndEnabled) return false;
  const start = parseHM(cfg.dndStart, 22 * 60);
  const end = parseHM(cfg.dndEnd, 8 * 60);
  if (start === end) return false;
  const cur = minutesOfDay(now);
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

/** DND 结束时刻（严格大于 now 的下一次结束时间） */
function dndEndTime(now, cfg) {
  const end = parseHM(cfg.dndEnd, 8 * 60);
  const d = new Date(now);
  d.setHours(Math.floor(end / 60), end % 60, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d.getTime();
}

function clampNumber(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizeConfig(input) {
  const cur = db.getConfig();
  const c = { ...cur, ...(input || {}) };
  return {
    intervalMinutes: clampNumber(c.intervalMinutes, 5, 240, cur.intervalMinutes),
    maxDisplaySeconds: clampNumber(c.maxDisplaySeconds, 5, 300, cur.maxDisplaySeconds),
    sound: !!c.sound,
    volume: Math.min(1, Math.max(0, Number.isFinite(Number(c.volume)) ? Number(c.volume) : cur.volume)),
    dndEnabled: !!c.dndEnabled,
    dndStart: /^\d{1,2}:\d{2}$/.test(String(c.dndStart)) ? c.dndStart : cur.dndStart,
    dndEnd: /^\d{1,2}:\d{2}$/.test(String(c.dndEnd)) ? c.dndEnd : cur.dndEnd,
    multiMonitor: c.multiMonitor === 'all' ? 'all' : 'primary',
    autoLaunch: !!c.autoLaunch,
    dailyGoal: clampNumber(c.dailyGoal, 1, 30, cur.dailyGoal),
    snoozeMinutes: clampNumber(c.snoozeMinutes, 1, 60, cur.snoozeMinutes)
  };
}

/* ------------------------------------------------------------------ */
/* 托盘                                                                */
/* ------------------------------------------------------------------ */

function trayIconPath() {
  const p = path.join(ASSETS, 'tray.png');
  return fs.existsSync(p) ? p : path.join(ASSETS, 'tray-64.png');
}

function isPaused() {
  const st = db.getState();
  return !!(st.pausedUntil && st.pausedUntil > Date.now());
}

function updateTray() {
  if (!tray) return;
  const cfg = db.getConfig();
  const st = db.getState();
  const paused = isPaused();
  let tip;
  if (paused) {
    tip = `少爷请喝水 · 已暂停（${formatTime(st.pausedUntil)} 恢复）`;
  } else {
    tip = `少爷请喝水 · 下次提醒 ${formatTime(st.nextRemindAt)}`;
  }
  tray.setToolTip(tip);

  const menu = Menu.buildFromTemplate([
    { label: '打开设置', click: openSettingsWindow },
    {
      label: paused ? '恢复提醒' : '暂停提醒 1 小时',
      click: togglePause
    },
    { type: 'separator' },
    {
      label: '立即提醒（预览）',
      enabled: !reminderActive,
      click: () => triggerReminder(true)
    },
    {
      label: paused ? '状态：已暂停' : `下次提醒：${formatTime(st.nextRemindAt)}`,
      enabled: false
    },
    { type: 'separator' },
    {
      label: '退出少爷请喝水',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
}

function togglePause() {
  const cfg = db.getConfig();
  const st = db.getState();
  const now = Date.now();
  if (st.pausedUntil && st.pausedUntil > now) {
    db.setState({ pausedUntil: null, nextRemindAt: now + cfg.intervalMinutes * MINUTE });
  } else {
    const until = now + 60 * MINUTE;
    db.setState({ pausedUntil: until, nextRemindAt: until + cfg.intervalMinutes * MINUTE });
  }
  updateTray();
}

/* ------------------------------------------------------------------ */
/* 提醒窗口                                                            */
/* ------------------------------------------------------------------ */

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function cancelOpacityFade(win) {
  if (win.__opacityFadeTimer) {
    clearInterval(win.__opacityFadeTimer);
    win.__opacityFadeTimer = null;
  }
}

/** 提醒窗口从全透明柔和淡入，避免瞬间铺满屏幕的突兀感 */
function fadeInReminderWindow(win) {
  if (win.isDestroyed()) return;
  cancelOpacityFade(win);
  try {
    win.setOpacity(0);
  } catch (e) {
    return;
  }
  const start = Date.now();
  win.__opacityFadeTimer = setInterval(() => {
    if (win.isDestroyed()) {
      cancelOpacityFade(win);
      return;
    }
    const t = Math.min(1, (Date.now() - start) / REMINDER_FADE_IN_MS);
    win.setOpacity(easeOutCubic(t));
    if (t >= 1) cancelOpacityFade(win);
  }, 16);
}

/** 所有提醒窗口同步淡出，结束后销毁窗口 */
function fadeOutReminderWindows(wins, onDone) {
  const alive = wins.filter((w) => !w.isDestroyed());
  if (!alive.length) {
    if (onDone) onDone();
    return;
  }

  const startOpacities = new Map();
  for (const w of alive) {
    let cur = 1;
    try {
      cur = w.getOpacity();
    } catch (e) {
      cur = 1;
    }
    startOpacities.set(w, cur);
    cancelOpacityFade(w);
  }

  const start = Date.now();
  const timer = setInterval(() => {
    const t = Math.min(1, (Date.now() - start) / REMINDER_FADE_OUT_MS);
    const factor = 1 - easeOutCubic(t);
    for (const w of alive) {
      if (w.isDestroyed()) continue;
      try {
        w.setOpacity(startOpacities.get(w) * factor);
      } catch (e) {
        /* ignore */
      }
    }
    if (t >= 1) {
      clearInterval(timer);
      for (const w of alive) {
        try {
          if (!w.isDestroyed()) w.destroy();
        } catch (e) {
          /* ignore */
        }
      }
      if (onDone) onDone();
    }
  }, 16);
}

function createReminderWindow(display) {
  const win = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: false,
    backgroundColor: '#063a5e',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: true,
    show: false,
    focusable: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch (e) {
    /* 非必要能力，失败忽略 */
  }

  win.loadFile(path.join(RENDERER, 'reminder.html'));

  let revealed = false;
  const reveal = () => {
    if (revealed || win.isDestroyed()) return;
    revealed = true;
    // 重新套用该显示器边界，确保覆盖整屏（含任务栏）
    win.setBounds(display.bounds);
    win.setOpacity(0);
    win.show();
    win.focus();
    win.setAlwaysOnTop(true, 'screen-saver');
    fadeInReminderWindow(win);
  };

  win.once('ready-to-show', reveal);

  // 兜底：某些显卡/虚拟显示器环境下 ready-to-show 可能不会触发，超时后强制显示
  setTimeout(() => {
    if (!revealed && !win.isDestroyed()) reveal();
  }, 800);

  win.on('closed', () => {
    reminderWindows = reminderWindows.filter((w) => w !== win);
    if (reminderActive && !closingByUs && reminderWindows.length === 0) {
      // 用户通过 Alt+F4 等方式关闭了提醒窗口
      finishReminder('close');
    }
  });

  return win;
}

function triggerReminder(force = false) {
  if (reminderActive || reminderClosing) return false;

  const cfg = db.getConfig();
  const now = new Date();
  if (!force && inDnd(now, cfg)) {
    db.setState({ nextRemindAt: dndEndTime(now.getTime(), cfg) });
    updateTray();
    return false;
  }

  reminderActive = true;
  reminderClosing = false;
  closingByUs = false;
  updateTray();

  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const targets = cfg.multiMonitor === 'all' ? all : [primary];

  reminderWindows = targets.map((display) => createReminderWindow(display));

  if (autoCloseTimer) clearTimeout(autoCloseTimer);
  autoCloseTimer = setTimeout(() => {
    if (reminderActive) finishReminder('close');
  }, cfg.maxDisplaySeconds * 1000);

  return true;
}

function finishReminder(action, snoozeMinutes) {
  if (reminderClosing) return;
  if (!reminderActive && reminderWindows.length === 0) return;

  const cfg = db.getConfig();
  const now = Date.now();

  if (autoCloseTimer) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }

  reminderClosing = true;

  if (action === 'drink') {
    db.addDrink(new Date(now));
    db.setState({ pausedUntil: null, nextRemindAt: now + cfg.intervalMinutes * MINUTE });
    refreshSettingsWindow();
  } else if (action === 'snooze') {
    const mins = clampNumber(snoozeMinutes, 1, 60, cfg.snoozeMinutes);
    db.setState({ nextRemindAt: now + mins * MINUTE });
  } else {
    // close / timeout
    db.setState({ nextRemindAt: now + cfg.intervalMinutes * MINUTE });
  }
  updateTray();

  // 先淡出整个窗口，结束后再销毁；期间 reminderActive 保持 true，
  // 避免定时器在淡出过程中又触发新的提醒。
  closingByUs = true;
  const wins = reminderWindows.slice();
  reminderWindows = [];
  fadeOutReminderWindows(wins, () => {
    reminderActive = false;
    reminderClosing = false;
    closingByUs = false;
    updateTray();
  });
}

/* ------------------------------------------------------------------ */
/* 设置窗口                                                            */
/* ------------------------------------------------------------------ */

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 720,
    height: 780,
    minWidth: 640,
    minHeight: 640,
    title: '少爷请喝水 - 设置',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    backgroundColor: '#eaf6ff',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(RENDERER, 'settings.html'));
  settingsWindow.once('ready-to-show', () => {
    settingsWindow.show();
    settingsWindow.focus();
  });
  // 兜底：即使 GPU 合成异常也保证设置窗口能出现
  setTimeout(() => {
    if (settingsWindow && !settingsWindow.isDestroyed() && !settingsWindow.isVisible()) {
      settingsWindow.show();
      settingsWindow.focus();
    }
  }, 800);
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function refreshSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('stats:updated');
  }
}

/* ------------------------------------------------------------------ */
/* 定时循环                                                            */
/* ------------------------------------------------------------------ */

function tick() {
  tickCounter += 1;
  const cfg = db.getConfig();
  const st = db.getState();
  const now = Date.now();

  // 暂停期间不计时
  if (st.pausedUntil && now < st.pausedUntil) {
    return;
  }
  if (st.pausedUntil && now >= st.pausedUntil && !st.nextRemindAt) {
    db.setState({ pausedUntil: null, nextRemindAt: now + cfg.intervalMinutes * MINUTE });
  }
  if (st.pausedUntil && now >= st.pausedUntil) {
    db.setState({ pausedUntil: null });
  }

  let next = st.nextRemindAt;
  if (!next) {
    next = now + cfg.intervalMinutes * MINUTE;
    db.setState({ nextRemindAt: next });
  }

  if (reminderActive) return;

  if (now >= next) {
    const date = new Date(now);
    if (inDnd(date, cfg)) {
      db.setState({ nextRemindAt: dndEndTime(now, cfg) });
    } else {
      triggerReminder();
    }
    return;
  }

  // 每 15 秒刷新一次托盘提示（避免每秒重建菜单）
  if (tickCounter % 15 === 0) updateTray();
}

/* ------------------------------------------------------------------ */
/* 配置应用 / 自启                                                     */
/* ------------------------------------------------------------------ */

function applyAutoLaunch(enabled) {
  try {
    // 便携版运行时位于临时解压目录，登录项必须指向便携 exe 本身。
    const launchPath =
      app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE
        ? process.env.PORTABLE_EXECUTABLE_FILE
        : process.execPath;
    const launchArgs = app.isPackaged
      ? ['--hidden']
      : [app.getAppPath(), '--hidden', '--no-sandbox', '--user-data-dir=' + path.join(app.getAppPath(), 'data')];
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      path: launchPath,
      args: launchArgs
    });
  } catch (e) {
    console.warn('[autoLaunch]', e.message);
  }
}

function broadcastConfig() {
  const cfg = db.getConfig();
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('config:updated', cfg);
  }
  for (const w of reminderWindows) {
    if (!w.isDestroyed()) w.webContents.send('config:updated', cfg);
  }
  updateTray();
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('config:get', () => db.getConfig());

  ipcMain.handle('config:save', (_e, input) => {
    const prev = db.getConfig();
    const next = sanitizeConfig(input);
    const saved = db.setConfig(next);

    if (prev.autoLaunch !== saved.autoLaunch) {
      applyAutoLaunch(saved.autoLaunch);
    }

    // 间隔变化后，重新安排下一次提醒（保持“从现在开始计时”的直觉）
    const st = db.getState();
    if (!st.pausedUntil || st.pausedUntil <= Date.now()) {
      const now = Date.now();
      if (!st.nextRemindAt || st.nextRemindAt - now > saved.intervalMinutes * MINUTE) {
        db.setState({ nextRemindAt: now + saved.intervalMinutes * MINUTE });
      }
    }

    broadcastConfig();
    refreshSettingsWindow();
    return saved;
  });

  ipcMain.handle('stats:get', () => db.getStats());

  ipcMain.handle('reminder:test', () => {
    // 预览不受免打扰影响
    setTimeout(() => triggerReminder(true), 200);
    return true;
  });

  ipcMain.handle('reminder:action', (_e, payload) => {
    const action = payload && payload.action;
    const snooze = payload && payload.snoozeMinutes;
    finishReminder(action, snooze);
    return true;
  });

  ipcMain.handle('app:open-settings', () => {
    openSettingsWindow();
    return true;
  });

  ipcMain.handle('settings:close', () => {
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
    return true;
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* 应用生命周期                                                        */
/* ------------------------------------------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    openSettingsWindow();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.drink.waterreminder');

    db.init(app.getPath('userData'));

    // 首次启动：从现在开始计时
    const st = db.getState();
    if (!st.nextRemindAt) {
      db.setState({ nextRemindAt: Date.now() + db.getConfig().intervalMinutes * MINUTE });
    }

    registerIpc();

    // 托盘
    const icon = nativeImage.createFromPath(trayIconPath());
    tray = new Tray(icon);
    tray.setToolTip('少爷请喝水');
    tray.on('double-click', openSettingsWindow);
    tray.on('click', openSettingsWindow);
    updateTray();

    // 开机自启状态同步
    applyAutoLaunch(db.getConfig().autoLaunch);

    tickTimer = setInterval(tick, 1000);

    // 休眠唤醒后立即检查一次（补发错过的提醒）
    powerMonitor.on('resume', () => {
      tick();
    });
    powerMonitor.on('unlock-screen', () => {
      tick();
    });

    // 首次启动打开设置窗口，方便用户了解设置；带 --hidden 参数则不打开
    if (!process.argv.includes('--hidden')) {
      openSettingsWindow();
    }
  });

  app.on('activate', () => {
    openSettingsWindow();
  });

  // 关闭所有窗口不退出，常驻托盘
  app.on('window-all-closed', () => {
    /* keep running in tray */
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (tickTimer) clearInterval(tickTimer);
    if (autoCloseTimer) clearTimeout(autoCloseTimer);
  });
}
