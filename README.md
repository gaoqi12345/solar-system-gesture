# 太阳系手势控制

基于 Three.js 和 MediaPipe 的交互式太阳系 3D 可视化项目，支持手势控制和传统键鼠操作。

![solar-system-gesture](https://img.shields.io/badge/Three.js-black?style=flat&logo=three.js&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-4285F4?style=flat&logo=google&logoColor=white)

## 功能特性

- **逼真的太阳系模拟**：包含八大行星、土星环、地球大气层和云层
- **手势控制**：通过摄像头识别手势操控视角（One Euro 自适应滤波 + 时间稳定器，参数可通过 URL 调整）
  - 👆 竖食指：前进
  - ✊ 握拳：后退
  - 🖐️ 张开手掌：旋转视角
  - ✌️ V 手势：查看附近行星信息
  - 🖐️🖐️ 双手：缩放
  - 👌 拇指-食指捏合：已识别（预留，暂未绑定动作）
- **键鼠控制**：
  - 左键拖拽：旋转
  - 滚轮：前进/后退
  - 右键拖拽：平移
  - 点击行星：聚焦并显示信息
  - 双击：回到太阳
  - 按 F：切换自由飞行模式
- **丰富的视觉效果**：
  - 太阳多层日晕和镜头光晕
  - 行星自转和公转动画
  - 轨道流动粒子效果
  - 15000 颗星空粒子
- **行星信息面板**：展示真实天文数据

## 在线演示

[点击体验](https://gaoqi12345.github.io/solar-system-gesture/)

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

# 方式一：Python
python -m http.server 8000

# 方式二：Node.js
npx serve .

# 方式三：VS Code Live Server 插件
# 右键 index.html → Open with Live Server
```

访问 `http://localhost:8000`

## 项目结构

```
solar-system-gesture/
├── index.html              # 入口页面
├── main.js                 # 主程序（场景、行星、动画、手势→相机映射）
├── gesture.js              # 手势识别模块（MediaPipe 取样 + 状态输出）
├── gesture-core.js         # 手势纯逻辑（滤波/判定/稳定器，可在 Node 下直接单测）
├── style.css               # 样式文件
├── tests/
│   └── gesture-core.test.mjs   # 手势逻辑单元测试（node --test）
├── textures/               # 行星纹理贴图
│   ├── 2k_sun.jpg
│   ├── 2k_earth_daymap.jpg
│   ├── 2k_earth_clouds.jpg
│   ├── 2k_earth_nightmap.jpg
│   └── ...
└── vendor/                 # 第三方库
    ├── three/              # Three.js 3D 引擎
    └── mediapipe/          # MediaPipe 手势识别
```

## 技术栈

| 技术 | 用途 |
|------|------|
| [Three.js](https://threejs.org/) | WebGL 3D 渲染引擎 |
| [MediaPipe](https://ai.google.dev/edge/mediapipe) | 实时手势识别 |
| GLSL Shaders | 日晕、大气层等视觉效果 |

## 手势控制说明

| 手势 | 动作 | 说明 |
|------|------|------|
| ☝️ 竖食指 | 前进 | 沿视线方向移动 |
| ✊ 握拳 | 后退 | 沿视线反方向移动 |
| 🖐️ 张开手掌 | 旋转 | 掌心移动控制视角旋转 |
| ✌️ V 手势 | 查看信息 | 显示相机前方最近行星信息 |
| 🖐️🖐️ 双手 | 缩放 | 双手间距控制缩放比例 |
| 👌 捏合 | 预留 | 拇指-食指捏合已被识别，暂未绑定动作 |

识别流程：MediaPipe 21 关键点 → 逐指滞回弯曲判定（双阈值防抖）→ One Euro 滤波（自适应降噪）→ 按手势时间稳定（80~120ms 门槛）→ 写入 `window.gestureState` 供 `main.js` 消费；每个检测样本只应用一次（`seq`），位移按样本间隔计算，与渲染帧率无关。

## 参数调优（URL 参数）

手感参数都可以通过 URL 覆盖，无需改代码，例如：`http://localhost:8000/?sens=3&speed=50&debug=1`

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `sens` | 3.5 | 手掌旋转灵敏度 |
| `speed` | 45 | 前进/后退速度（单位/秒） |
| `edge` | 0.8 | 掌心边缘死区（超出后暂停旋转） |
| `mincutoff` | 1.0 | One Euro 最小截止频率（越小越稳，越大越跟手） |
| `beta` | 0.01 | One Euro 速度系数（越大快速移动越跟手） |
| `hold` | 80~120 | 手势稳定门槛（毫秒，按手势不同） |
| `interval` | 33 | 两次推理的最小间隔（毫秒） |
| `res` | 1280x720 | 摄像头分辨率（如 `640x480`） |
| `cpu` | - | `1` 强制 CPU 推理（默认 GPU，失败自动回退 CPU） |
| `nogesture` | - | `1` 完全禁用手势（不请求摄像头，纯键鼠浏览） |
| `debug` | - | `1` 状态栏显示调试信息，并在控制台暴露 `window.__ssgDebug` |

## 测试

手势判定/滤波/稳定器为纯逻辑模块，可脱离浏览器直接单测：

```bash
node --test "tests/*.test.mjs"
```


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

## 致谢

- 行星纹理来自 [Solar System Scope](https://www.solarsystemscope.com/textures/) - CC BY 4.0
- 3D 引擎 [Three.js](https://threejs.org/) - MIT License
- 手势识别 [MediaPipe](https://ai.google.dev/edge/mediapipe) - Apache 2.0 License

## 许可证

本项目采用 [MIT License](LICENSE) 开源协议。

行星纹理素材遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 协议，来源：Solar System Scope。
