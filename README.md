# 少爷请喝水

一款有趣的桌面喝水提醒软件：到点后整个屏幕变成一片海浪，大肥鱼跃出水面，对你说 **"少爷请喝水"**。

基于 Electron 开发，目标平台 Windows 10 / 11。

![提醒界面预览](.screenshots/reminder-character.png)

## 功能

- ⏰ 定时提醒（默认 45 分钟，可设置 5–240 分钟）
- 🌊 全屏海浪动画，铺满屏幕并覆盖任务栏
- 🐟 大肥鱼出场 + 气泡台词"少爷请喝水"
- 🔊 海浪环境音 + 语音播报（可开关、可调音量）
- 🖱 操作：喝过了 / 稍后提醒（5/10/15/30 分钟）/ 先不喝，支持 Enter、Esc 快捷键
- 🌙 免打扰时段（支持跨零点，如 22:00–08:00）
- 🖥 多显示器：仅主屏 / 所有屏幕
- 📊 饮水记录与统计（今日次数、每日目标进度、最近 7 天）
- 🧊 系统托盘常驻：打开设置、暂停提醒 1 小时、立即预览、退出
- 🚀 开机自启（可选）
- ⏳ 最长展示时间（默认 60 秒，到点自动关闭）

## 运行

### 方式一：双击启动脚本

双击 `启动少爷请喝水.bat`，程序会在系统托盘运行（首次安装后直接启动可看到设置窗口）。

### 方式二：命令行

```bash
# 首次使用需要安装依赖（Electron 运行时下载可能较慢）
npm install

# 启动（会同时打开设置窗口）
npm start

# 仅启动到托盘（不打开设置窗口）
node_modules\electron\dist\electron.exe . --hidden
```

> 如果 Electron 运行时下载卡住，可设置镜像后重试安装：
> ```bash
> set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
> node node_modules\electron\install.js
> ```

## 使用说明

1. 启动后程序常驻系统托盘（右下角角色头像图标）。
2. 托盘图标单击/双击打开设置窗口。
3. 点击 **"立即预览"** 可马上看到全屏海浪 + 大肥鱼效果。
4. 到点后：
   - **喝过了**：记录一次饮水，关闭动画，重新开始计时。
   - **稍后提醒**：按选定分钟数稍后再提醒。
   - **先不喝** / Esc：关闭本次提醒，重新开始计时（不记录）。
5. 托盘右键可暂停提醒 1 小时 / 恢复 / 退出。

## 目录结构

```
drink/
├─ package.json
├─ README.md
├─ 需求文档.md
├─ 启动少爷请喝水.bat
├─ assets/                 托盘图标、角色立绘、海浪视频等素材（app-icon-source.png 为图标原图）
├─ build/                  应用图标（icon.png / icon.ico）
├─ scripts/generate_icon.py 由 app-icon-source.png 生成圆形角色图标
└─ src/
   ├─ main/
   │  ├─ main.js           主进程：托盘、定时、窗口、IPC、自启
   │  └─ db.js             配置 / 状态 / 饮水统计的本地持久化
   ├─ preload/
   │  └─ preload.js        安全桥接 API
   └─ renderer/
      ├─ reminder.html/.css/.js   全屏海浪 + 大肥鱼提醒界面
      └─ settings.html/.css/.js   设置与统计界面
```

## 数据存储

配置、定时状态与饮水记录保存在 Electron 的 `userData` 目录：

- 双击 `启动少爷请喝水.bat`：项目下的 `data/` 文件夹
- 命令行 `npm start`：Windows 为 `%APPDATA%\drink-water-reminder\`
  - `config.json` 配置
  - `state.json` 下次提醒 / 暂停状态
  - `stats.json` 饮水记录
- `data/` 下其余缓存目录/文件由 Electron 自动生成，可安全删除，启动后会重建

数据只保存在本地，不联网、不上传。

## 技术说明

- 海浪：`assets/ocean-waves.mp4` 真实海面视频铺满全屏，两侧泡沫向中央合拢，播放一次后停留在浪花合拢的最终画面（不循环重播，避免卡顿）；视频加载前/解码失败时回退到 `assets/ocean-poster.png` 首帧海面，不会黑屏
- 渲染：为避开本机显卡驱动 / 音频增强注入（如 Nahimic）导致的 Electron GPU 进程崩溃，采用软件渲染（`disable-gpu`），保证角色上浮时连贯不卡顿
- 大肥鱼：`assets/whale-maid.png` 透明底立绘 + CSS 动画（在浪花合拢时柔和上浮、入口淡入、轻微漂浮、气泡上浮）
- 窗口过渡：全屏提醒窗口从透明柔和淡入（约 1.1 秒）；点击按钮、按 Esc 或自动超时关闭时，整窗淡出（约 0.6 秒）后再销毁，避免瞬间弹出/消失的突兀感
- 语音：Web Speech API（中文语音取决于系统是否安装中文语音包）；同时预置了轻柔提示音与海浪环境音
- 全屏提醒：无边框窗口 + `alwaysOnTop('screen-saver')` + 覆盖任务栏；支持多显示器与高 DPI
- 定时：主进程每秒检查，休眠/锁屏唤醒后自动补发错过的提醒

## 后续可扩展

- 多套大肥鱼皮肤 / 动作 / 台词包
- 更丰富的饮水统计与导出
- 打包为安装程序（NSIS / MSI）
- macOS 支持
