# 太阳系手势控制

基于 Three.js 和 MediaPipe 的交互式太阳系 3D 可视化项目，支持手势控制和传统键鼠操作。

> **English**: An interactive solar system built with Three.js and MediaPipe hand tracking — gesture and mouse/keyboard controls, time reversal with a simulated date, schematic/real scale modes, and 9 demo moons. UI supports 中文 / English (`?lang=en`), zero build step.

![solar-system-gesture](https://img.shields.io/badge/Three.js-black?style=flat&logo=three.js&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-4285F4?style=flat&logo=google&logoColor=white)

![预览](assets/preview.png)

## 功能特性

- **逼真的太阳系模拟**：包含八大行星、土星环、地球大气层和云层
- **手势控制**：通过摄像头识别手势操控视角（Web Worker 满帧推理 + 模型/几何混合分类 + 离合器式抓转，参数可通过 URL 调整）
  - ✊ 握拳拖拽：抓住太阳系旋转视角（默认对齐鼠标左键抓球方向，`?invert=1` 可切回摇杆方向；聚焦态下保持绕星环视不跑丢）
  - 🖐️ 张开手掌：松手归位（离合器松开，允许同时用鼠标点选/滚轮协同）
  - ☝️ 竖食指：沿视线前进（近天体表面自动软防撞减速至微距速度）
  - 🤟 伸拇指+食指+小指（ILoveYou）：单手沿视线平滑后退拉远
  - ✌️ 比 V：按指尖左右倾角或轻挥方向双向切换上/下一颗天体（自动取景、持续跟随并打开详情卡）
  - 🖐️🖐️ 双手：2D 开合缩放视距（支持绕聚焦行星微距缩放防穿模）+ **旋转手对调速**（正交解耦防误触，含 0.5×～60× 与倒放档）
  - 👍 竖拇指：重置视图（回到太阳并恢复全景标准视距）
- **真实星历、天文奇观剧场与互动实验**：
  - **JPL J2000 真实星历与日期跳转**：内置八大行星、**冥王星（Pluto）**与**哈雷彗星（Halley，太阳风动态双彗尾）**开普勒轨道六根数；点击底部模拟日期可跳转到任意真实日期（今天、生日星空、1977 旅行者2号启航、1986 哈雷近日点等）
  - **真实四季与光环季节本影**：惯性定向自转轴唤醒地球四季昼夜城市灯光晨昏线摆动、土星/天王星三维环影季节演化、金星真实逆向自转与水星 3:2 潮汐共振
  - **5 大天文奇观导览剧场（🎬）**：一键体验「日全食与钻石环」「1977 旅行者2号大巡游」「穿越小行星带与卡西尼环缝」「八星连珠与开普勒拆散实验」「地月暗面回望」
  - **同屏真实比大小陈列馆（📏）与重力实验**：将太阳局部巨弧（109× 地球）与八大行星按 1:1 真实赤道半径并排检阅；详情卡内嵌 SVG 地球对比图、「🔭 地表仰望 / 伴飞」第一人称视角、可点击卫星跳转胶囊与 10m 自由落体微实验
  - **零流量宇宙声景（🔊）与移动端陀螺仪舷窗（🧭）**：纯原生 Web Audio API 合成深空共鸣与手势盲操音效；移动端支持零带宽 IMU 陀螺仪体感微调视角
- **手势隐私开关**：控制条上的「启用手势 / 关闭手势」按钮；未启用时右下角摄像头面板自动收起不占画面，关闭后立即停止摄像头轨道（熄灭指示灯），选择会写入 localStorage 记住（`?nogesture=1` 可一次性禁用且不记忆）。首次访问默认不启用手势，点击后才下载模型并请求摄像头（避免首屏下载 17.6MB 与权限弹窗）
- **视角工具与星体导航**：控制条支持「巡航」「截图」「分享」「全屏」——巡航每 10 秒按太阳→海王星顺序自动取景并缓慢环绕（`C`）；截图把当前 canvas 保存为 PNG；分享一键复制当前聚焦天体、比例档、倍速与暂停状态的深链；全屏使用浏览器 Fullscreen API；右上角提供可折叠「🪐 星体导航」，支持桌面与移动端一键跳转到太阳或八大行星并同步聚焦高亮
- **键鼠控制**：
  - 左键拖拽：旋转
  - 滚轮：前进/后退
  - 右键拖拽：平移
  - 点击行星：自动取景（平滑推近 + 持续跟随）并显示信息
  - 点击卫星：自动取景并显示卫星信息（母星、半径、公转周期）
  - 双击：回到太阳
  - 按 F：切换自由飞行模式
- **时间控制**：暂停/继续、0.25×～5× 倍速与**倒放**（`X` 或控制条按钮），作用于行星公转/自转等全部仿真运动；控制条实时显示**模拟日期**（1× 时 60 秒 = 1 地球年，自 2026-01-01 起算，与地球公转周期严格同步，倒放时日期回退）
- **快捷键**：空格 暂停/继续 | `[` `]` 减速/加速 | X 倒放 | R / Esc 回到太阳 | ←/→ 上一个/下一个行星 | C 巡航 | G 手势开关
- **加载进度**：纹理加载进度条，加载完成后进入场景
- **健壮性与省电**：
  - 页面切到后台自动暂停手势检测；后台超过 60 秒自动**释放摄像头**（熄灭指示灯），回到前台自动恢复（不改变你的开关偏好）
  - WebGL 上下文丢失/恢复时给出提示并自动恢复渲染
  - 低帧率设备持续低于 40 FPS 约 3 秒后自动降低渲染分辨率（只降不升，`?noadapt=1` 关闭）
  - 手势推理默认运行在独立 **Web Worker** 中（`ImageBitmap` 零拷贝传输，主线程 3D 渲染零阻塞，不支持环境自动无感回退主线程），且耗时偏高时自动放宽检测间隔
  - **PWA 离线支持**：内置 `manifest.webmanifest` 与 `sw.js`，对 17.6MB 手势模型及行星纹理采用 Cache-First 本地持久化缓存（二次开启手势秒开，支持离线浏览与安装到桌面，`?nosw=1` 可跳过）
- **卫星系统**：9 颗代表性卫星——月球、火卫一/二、木卫一~四（伽利略卫星）、土卫六、海卫一（逆行）。尺寸按对数压缩、轨道按母星半径 **2.0~4.6 倍**压缩并保序排布、周期采用真实相对快慢（内快外慢，1× 下约 6~75 秒），**尺寸与轨道已放大以便观察**（信息面板有注明）
- **比例切换**：控制条可切换「示意 / 真实」——真实档按 `10×(半径/地球半径)^0.42` 缩放体积、`70×√AU` 压缩轨道（水星 43.5 → 海王星 383.9），切换时平滑过渡并同步相机取景范围
- **选中指示**：自动取景的太阳/行星带青色高亮环，摄像头面板内实时显示当前手势与置信度
- **无障碍**：遵循系统「减少动态效果」（相机过渡改为瞬时、关闭装饰性脉动、UI 过渡关闭）；移动端适配刘海屏安全区（`safe-area-inset`）
- **国际化**：中文 / English 界面（控制条「EN / 中文」切换、`?lang=en|zh`、选择记忆到 localStorage）；覆盖静态文案、手势 HUD 与状态、行星/卫星信息面板、行星标签重绘
- **丰富的视觉效果**：
  - 太阳多层日晕和镜头光晕（出屏前边缘平滑淡出，被行星遮挡时自动呈现日食消隐）
  - 地球晨昏线夜晚城市灯光遮罩（仅背阳面与晨昏线发光）、大气 Fresnel 辉光与月球环形山 3D 凹凸贴图
  - 土星宽环、天王星 98° 垂直淡青细暗环（共用逐像素 3D 行星本影着色器）与赤道面卫星轨道倾角对齐
  - 火星与木星之间 560 颗双层差速公转实例化小行星带（2 次 Draw Call）
  - 行星自转和公转动画
  - 行星标签按距离自适应缩放并近远淡出（恒定屏幕尺寸）
  - 轨道共享几何体与 `InstancedMesh` 流动粒子效果
  - 15000 颗多色温柔光星空粒子
- **行星信息面板**：展示真实天文数据

## 在线演示

[点击体验](https://solar.gaozhiang.com/)

## 快速开始

### 前置要求

- 现代浏览器（Chrome 90+、Firefox 90+、Edge 90+）
- 摄像头（手势控制功能需要）
- HTTPS 或 localhost 环境（摄像头 API 要求）

### 本地运行

```bash
# 克隆项目
git clone https://github.com/gaoqi12345/solar-system-gesture.git
cd solar-system-gesture

# 启动本地服务器（任选一种方式）

# 方式一：Node（仓库自带，无需安装依赖）
npm run serve

# 方式二：Python
python -m http.server 8000

# 方式三：Node.js 通用工具
npx serve .

# 方式四：VS Code Live Server 插件
# 右键 index.html → Open with Live Server
```

访问 `http://localhost:8000`

## 项目结构

```
solar-system-gesture/
├── index.html              # 入口页面
├── main.js                 # 入口（场景初始化 + 调试钩子，约 90 行）
├── js/                     # Three.js 场景与交互模块（ESM，单向依赖）
│   ├── data.js             # 行星/卫星/太阳数据、纹理表、URL 配置
│   ├── state.js            # 单一可变状态容器（场景对象/手势/时间/比例/画质/临时向量）
│   ├── assets.js           # 纹理加载（LoadingManager + 进度事件 + 512/1K WebP LOD）与上下文提示
│   ├── labels.js           # 行星标签（Canvas 文字、i18n 重绘）
│   ├── sun.js              # 日晕着色器、太阳、镜头光晕
│   ├── planets.js          # 行星、土星环、卫星系统（含卫星轨道半径）
│   ├── orbits.js           # 轨道线与流动粒子
│   ├── stars.js            # 星空（15000 点）
│   ├── focus-ring.js       # 聚焦目标高亮环
│   ├── lights.js           # 环境光与太阳点光源
│   ├── panels.js           # 行星/太阳/卫星信息面板（i18n）
│   ├── focus.js            # 聚焦跟随、点击拾取、最近目标、行星切换
│   ├── time.js             # 时间（暂停/倍速/倒放/模拟日期）与比例档
│   ├── gesture-control.js  # 手势 → 相机/时间消费逻辑
│   ├── animate.js          # 渲染循环（时间/FPS/画质/标签 LOD/光晕）
│   ├── input.js            # 键盘快捷键、resize、上下文丢失、F/B 模式
│   └── api.js              # window.SSG（time/camera/gesture/scale）
├── gesture-core.js         # 手势纯逻辑（滤波/判定/稳定器，可在 Node 下直接单测）
├── ui.js                   # UI 装配（控制条/加载进度/手势开关/HUD，不含渲染逻辑）
├── i18n.js                 # 国际化字典与 SSG_I18N（t/setLang/applyStatic + ssg-lang-state 事件）
├── style.css               # 样式文件
├── assets/
│   └── preview.png         # README 头图 / og:image 预览图
├── tests/
│   └── gesture-core.test.mjs   # 手势逻辑单元测试（node --test）
├── tools/                  # 开发与验证工具（零构建友好，Node 脚本）
│   ├── gen-textures.mjs    # 由 2K JPEG 生成 1K/512 WebP 纹理档位
│   ├── shots.mjs           # 截图（桌面/移动端/加载中）
│   ├── preview.mjs         # 重新生成 assets/preview.png
│   ├── check.mjs           # 全部 JS 语法检查
│   ├── serve.mjs           # 本地静态服务器
│   └── lib/harness.mjs     # 服务器/浏览器/状态读取共享库
├── textures/               # 行星纹理贴图（2K 原始 JPEG）
│   ├── 1k/                 # 1K WebP（桌面默认，约 0.57MB）
│   ├── 512/                # 512 WebP（移动端默认，约 0.17MB）
│   ├── 2k_sun.jpg
│   ├── 2k_earth_daymap.jpg
│   ├── 2k_earth_clouds.jpg
│   ├── 2k_earth_nightmap.jpg
│   └── ...
└── vendor/                 # 第三方库
    ├── three/              # Three.js r165（ESM + import map；addons/ 下为 OrbitControls/FlyControls）
    └── mediapipe/          # MediaPipe：wasm + gesture_recognizer.task（8MB）
```

## 技术栈

| 技术 | 用途 |
|------|------|
| [Three.js](https://threejs.org/) r165 | WebGL 3D 渲染引擎（ESM + import map，`decay:0` 点光源以匹配统一照明） |
| [MediaPipe](https://ai.google.dev/edge/mediapipe) | 实时手势识别（首次启用手势时按需加载） |
| GLSL Shaders | 日晕、大气层、土星环等视觉效果 |

## 手势控制说明

| 手势 | 动作 | 说明 |
|------|------|------|
| ✊ 握拳拖拽 | 抓转视角 | 按住抓住太阳系拖拽旋转（默认对齐鼠标抓球方向，`?invert=1` 切回摇杆方向；聚焦态绕星环视） |
| 🖐️ 张开手掌 | 松手归位 | 离合器松开，不转动画面，允许鼠标点选/滚轮协同 |
| ☝️ 竖食指 | 沿视线前进 | 沿视线推进，靠近天体表面平滑软防撞减速并吸附注视点 |
| 🤟 单手后退 | 沿视线拉远 | 拇指+食指+小指伸展（ILoveYou），单手平滑后退拉远 |
| ✌️ 比 V | 双向切换天体 | 默认/右倾切下一颗，左倾/左挥切上一颗（覆盖八大行星与冥王星/哈雷） |
| 🖐️🖐️ 双手 | 缩放 / 旋转调速 | 双手 2D 开合缩放视距；旋转手对按档位调整时间倍速（0.5×～60× 含倒放） |
| 👍 竖拇指 | 重置视图 | 注视点回到太阳、恢复全景视距并关闭信息面板 |

识别流程：Web Worker 中运行 MediaPipe **GestureRecognizer**（~25 FPS 零阻塞，检测 0.55 / 追踪 0.38）→ 官方类别与高置信手部（`≥ 0.75`）几何弯曲分类器**混合兜底**（仅兜底连续手势 `fist / open / point`）→ 分级滞回门控（连续进入 0.50 / 离散切星与重置 0.62 / 退出 0.35 + 2 帧 `None` 宽容）→ 时间稳定器（连续 75ms / 离散 130~180ms）+ 120ms 断手宽容 + 归一化 1€ 滤波（`mincutoff=0.6, beta=2.0`）与 `0.0015` 微死区 → 写入 `window.gestureState` 供场景消费。

## 参数调优（URL 参数）

手感参数都可以通过 URL 覆盖，无需改代码，例如：`http://localhost:8000/?sens=4.5&speed=50&debug=1`。分享固定视角：`?focus=Saturn&paused=1&tex=2k`；自动巡航：`?cruise=1`。

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `sens` | 3.8 | 握拳拖拽旋转灵敏度 |
| `invert` | - | `1` / `true` 切换握拳旋转为旧版摇杆方向（默认对齐鼠标抓球拖拽方向） |
| `speed` | 45 | 竖食指前进速度基准（实际按到注视点距离 30~90 自适应，持续按住最多 ×2；该值作为倍率基准） |
| `edge` | 0.9 | 画面边缘死区（超出后暂停旋转） |
| `mincutoff` | 0.6 | One Euro 最小截止频率（静止强抗抖） |
| `beta` | 2.0 | One Euro 归一化速度系数（对应像素空间 `0.007×320`，快移零拖影） |
| `hold` | 75~180 | 手势稳定门槛（毫秒：连续手势 75ms，比 V 130ms，点赞 180ms） |
| `interval` | 36 | 两次推理的最小间隔（毫秒，约 25 FPS 功耗与响应甜点） |
| `res` | 640x480 | 摄像头分辨率（如 `1280x720`） |
| `cpu` | - | `1` 强制 CPU 推理（默认 GPU，失败自动回退 CPU） |
| `worker` | `1` | `0` 强制在主线程执行手势推理（默认在独立 Web Worker 中离屏推理） |
| `nosw` | - | `1` 跳过注册 PWA Service Worker |
| `nogesture` | - | `1` 完全禁用手势（不请求摄像头，纯键鼠浏览） |
| `gesture` | - | `1` 跳过"点击启用"，首屏加载完成后自动加载模型并开启手势（已记住开启偏好的用户无需该参数） |
| `debug` | - | `1` 状态栏显示调试信息，并在控制台暴露 `window.__ssgDebug` |
| `noadapt` | - | `1` 关闭低帧率自适应降分辨率 |
| `lang` | 跟随浏览器 | `zh` / `en` 指定界面语言（选择会写入 localStorage） |
| `classifier` | `model` | 手势分类器（当前固定为官方 GestureRecognizer） |
| `seed` | - | 数字种子：固定行星/卫星/轨道粒子/星空的初始分布（便于截图对比与视觉回归） |
| `focus` | - | 初始聚焦天体（支持 `Sun`、八大行星、`Pluto`、`Halley` 及 `Europa`/`Titan` 等 9 颗卫星） |
| `t` | 当前时刻 | 真实星历 UTC 秒级时间戳（如 `?t=240883200` 重返 1977 旅行者2号启航星空） |
| `tour` | - | 打开即启动奇观导览剧本（`eclipse` / `voyager2` / `cassini` / `alignment` / `earthMoon`） |
| `ofs` / `cam` | - | 聚焦局部相机偏移 `dx,dy,dz` 或自由相机位姿 `x,y,z,lx,ly,lz`（由「分享」自动生成精确复现机位） |
| `paused` | - | `1` 以暂停状态打开（配合 `?focus=...` 可分享固定视角） |
| `speed_x` | `1` | 初始仿真时间倍速（支持负值倒放，如 `?speed_x=-2`） |
| `cruise` | - | `1` 打开即进入自动巡航（优先于 `?focus`；与手势互斥，按 C 或点击巡航按钮退出） |
| `tex` | `1k`（移动端 `512`） | `512` / `1k` / `2k` 强制档位；默认桌面 1K WebP、触屏或内存 ≤2GB 用 512 WebP，`?tex=2k` 切到 2K JPEG |

`sens=3.8`、`mincutoff=0.6` 与 `beta=2.0` 为按归一化空间标定的黄金默认值（握拳静止不抖、快拽零拖影、防半程误触）；偏好更激进或更缓和时可通过 URL 覆盖。

## 加载与性能

首屏只加载渲染必需资源：Three.js（约 700KB）+ 场景模块（约 160KB）+ 1K WebP 纹理（约 0.57MB），合计约 **1.45MB**。MediaPipe 运行时（`vision_bundle` + wasm + 手势模型，合计 17.6MB）在首次点击「启用手势」时才按需下载；已记住开启偏好的用户（或 `?gesture=1`）则自动加载。

优化点：
- **纹理默认 1K WebP**：`textures/1k/` 由 2K 派生（5.7MB → 0.57MB）；移动端/低内存自动用 `textures/512/`（0.17MB），`?tex=512|1k|2k` 可强制档位。
- **手势模型按需三路并发加载 + 实时百分比进度**：首次访问不下载 17.6MB、不请求摄像头；点击「启用手势」瞬间同时发起**摄像头权限请求 + WASM 下载 + `.task` 模型下载**（利用用户点击权限弹窗的时间并行传输，权限被拒立即中断流以节省带宽），并在右下角面板展示 `0% ~ 100%` 真实字节进度条；配合服务端 `brotli -q 11` 最高等级预压缩与 PWA `sw.js` 本地持久化缓存，二次启用 0 秒瞬开。
- **`modulepreload`**：`main.js` 与 three.js 入口提前并行获取，减少 ESM 发现瀑布。
- **`?nogesture=1`**：纯键鼠浏览时完全不加载手势相关资源。

`textures/` 下为 2K 原始 JPEG；`textures/1k/`、`textures/512/` 为 WebP 派生档位（`npm run textures` 可重新生成）。路径改写集中在 `js/assets.js` 的 `texturePath()`；不支持 WebP 的旧浏览器自动回退 2K JPEG。

手势开关状态会写入 `localStorage['ssg-gesture']`（`?nogesture=1` 时除外，不会被记忆）。

## 运行时 API

页面加载后可在控制台调用（UI 与扩展脚本使用同一套接口）：

```js
// 时间控制
SSG.time.togglePause();          // 返回新的 paused
SSG.time.setPaused(true);
SSG.time.setSpeed(2);            // 允许负值（倒放），幅度 clamp 0.05 ~ 20
SSG.time.toggleReverse();        // 翻转速度符号，返回新速度
SSG.time.getState();             // { paused, speed, simDays }（simDays 自 2026-01-01 起）

// 相机
SSG.camera.focusByName('Earth'); // 自动取景并持续跟随；找不到返回 false
SSG.camera.resetView();          // 回到太阳

// 巡航 / 截图 / 全屏
SSG.cruise.enable();             // 每 10 秒切换行星 + 缓慢环绕；与手势互斥
SSG.cruise.toggle();             // 返回新的开启状态
SSG.cruise.isEnabled();
SSG.capture();                   // Promise<Blob|null>：下一帧渲染后的 canvas PNG
SSG.fullscreen.toggle();         // Promise<boolean>：进入/退出全屏
SSG.fullscreen.isSupported();

// 手势开关（关闭会停止摄像头轨道，熄灭指示灯）
SSG.gesture.enable();            // 等价 ssgGesture.enable() -> Promise<boolean>
SSG.gesture.disable();
SSG.gesture.isEnabled();

// window 事件
// 'ssg-time-state'    { paused, speed, simDays }（运行中约每 500ms 派发一次以刷新日期）
// 'ssg-gesture-state' { enabled, reason: 'init' | 'user' | 'url' | 'error' }
// 'ssg-cruise-state'  { enabled }
// 'ssg-load-progress' { loaded, total }
// 'ssg-load-done'     {}
// 'ssg-quality-state' { pixelRatio, level }   // 低帧率自适应降分辨率时派发
```

配合 `?debug=1` 可在控制台访问 `window.__ssgDebug`（planets / camera / renderer / controls / config）观察与调参。

## 开发与验证

项目保持零构建：直接推送即可部署。仓库内置单元测试与基础检查；浏览器端冒烟/视觉回归工具为本地开发辅助，不随仓库分发（已在 `.gitignore` 忽略）。

### 单元测试（无需浏览器）

手势判定/滤波/稳定器为纯逻辑模块：

```bash
npm test        # 等价于 node --test "tests/*.test.mjs"
```

### 开发命令

```bash
npm install          # 安装唯一开发依赖 playwright（截图/预览工具需要）
npm run check        # JS 语法检查（28 个文件）+ i18n 键覆盖检查
npm run check:i18n   # 仅检查 zh/en 字典是否齐全且与代码/HTML 中的键一致
npm run serve        # 本地静态服务器（默认 8000 端口）
npm run shots        # 截图到 tools/output/
npm run preview      # 重新生成 assets/preview.png（README 头图）
npm run textures     # 由 textures/2k_*.jpg 重新生成 1K/512 WebP 档位
```

- 默认使用系统 Chrome；`SSG_CHANNEL=chromium` 可改用已安装的 Chromium；
- 本地若保留 `tools/smoke.mjs` / `tools/visual-baseline.mjs` / `tools/baseline/`（不纳入版本控制），可直接运行 `node tools/smoke.mjs [--long]`、`node tools/visual-baseline.mjs [--check]` 做浏览器回归；
- 上述工具覆盖：时间/聚焦/比例档/手势开关/后台摄像头释放/上下文恢复/移动端触屏/i18n，以及 3 个固定视角的像素基线；


## 行星数据

项目包含真实的天文数据：

| 行星 | 距太阳 (AU) | 公转周期 | 赤道半径 (km) | 已知卫星 |
|------|------------|----------|---------------|----------|
| 水星 | 0.387 | 88 天 | 2,440 | 0 |
| 金星 | 0.723 | 225 天 | 6,052 | 0 |
| 地球 | 1.000 | 365 天 | 6,371 | 1 |
| 火星 | 1.524 | 687 天 | 3,390 | 2 |
| 木星 | 5.203 | 11.86 年 | 69,911 | 95 |
| 土星 | 9.537 | 29.46 年 | 58,232 | 146 |
| 天王星 | 19.19 | 84.01 年 | 25,362 | 28 |
| 海王星 | 30.07 | 164.8 年 | 24,622 | 16 |

> 演示卫星：月球（地球）、火卫一/火卫二（火星）、木卫一~四（木星）、土卫六（土星）、海卫一（海王星，逆行）。真实比例下除月球外基本不可见（火卫一在 720p 下约 1 像素），因此卫星尺寸与轨道经过**对数压缩并保持顺序**（月球比例最接近真实），详见代码中的卫星数据表。

## 致谢

- 行星纹理来自 [Solar System Scope](https://www.solarsystemscope.com/textures/) - CC BY 4.0
- 3D 引擎 [Three.js](https://threejs.org/) - MIT License
- 手势识别 [MediaPipe](https://ai.google.dev/edge/mediapipe) - Apache 2.0 License

## 许可证

本项目采用 [MIT License](LICENSE) 开源协议。

行星纹理素材遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 协议，来源：Solar System Scope。
