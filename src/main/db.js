'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_CONFIG = {
  intervalMinutes: 45,
  maxDisplaySeconds: 60,
  sound: true,
  volume: 0.8,
  dndEnabled: false,
  dndStart: '22:00',
  dndEnd: '08:00',
  multiMonitor: 'primary', // 'primary' | 'all'
  autoLaunch: false,
  dailyGoal: 8,
  snoozeMinutes: 10,
  panelVisible: true,
  panelAlwaysOnTop: true,
  panelX: null,
  panelY: null
};

let dataDir = '';
let configPath = '';
let statePath = '';
let statsPath = '';
let config = { ...DEFAULT_CONFIG };
let state = { nextRemindAt: null, pausedUntil: null };
let stats = { days: {} };

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
  } catch (e) {
    console.error('[db] write failed:', file, e.message);
  }
}

function init(userDataDir) {
  dataDir = userDataDir;
  fs.mkdirSync(dataDir, { recursive: true });
  configPath = path.join(dataDir, 'config.json');
  statePath = path.join(dataDir, 'state.json');
  statsPath = path.join(dataDir, 'stats.json');

  const savedConfig = readJson(configPath, {});
  config = { ...DEFAULT_CONFIG, ...savedConfig };
  const savedState = readJson(statePath, {});
  state = { nextRemindAt: null, pausedUntil: null, ...savedState };
  const savedStats = readJson(statsPath, { days: {} });
  stats = savedStats && savedStats.days ? savedStats : { days: {} };
}

function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getConfig() {
  return { ...config };
}

function setConfig(next) {
  config = { ...DEFAULT_CONFIG, ...next };
  writeJson(configPath, config);
  return getConfig();
}

function getState() {
  return { ...state };
}

function setState(next) {
  state = { ...state, ...next };
  writeJson(statePath, state);
  return getState();
}

function addDrink(now = new Date()) {
  const key = dateKey(now);
  const day = stats.days[key] || { count: 0, times: [] };
  day.count += 1;
  day.times.push(now.toISOString());
  stats.days[key] = day;

  // 保留最近 90 天
  const keys = Object.keys(stats.days).sort();
  while (keys.length > 90) {
    delete stats.days[keys.shift()];
  }
  writeJson(statsPath, stats);
  return day;
}

function getStats() {
  const today = dateKey();
  const todayCount = stats.days[today] ? stats.days[today].count : 0;
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dateKey(d);
    days.push({
      date: key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      count: stats.days[key] ? stats.days[key].count : 0
    });
  }
  return { todayCount, dailyGoal: config.dailyGoal, days };
}

module.exports = {
  DEFAULT_CONFIG,
  init,
  dateKey,
  getConfig,
  setConfig,
  getState,
  setState,
  addDrink,
  getStats
};
