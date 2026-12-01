# agd｜交互动画 HTML 演示

<img src="assets/agd-html-presentation-icon.png" alt="可爱的小摄影机导演，投出可交互的音画场景" width="180">

**版本：2.4.0**。只给主题，自主完成场景因果衔接、镜头光影、极简直接交互、隐形演讲套件与状态声景，交付可离线打开的独立 HTML 与可编辑工程。

[技能指令](SKILL.md) · [制作与验收标准](references/production-and-acceptance.md) · [下载 2.4.0 技能包](https://github.com/BetterZflyee/ai-ggbond-skills/releases/tag/agd-html-presentation-v2.4.0)

## 默认标准

- 内容按场景因果递进，主体、空间与观察尺度随解释任务变化。
- **双引擎起点**：原生 Three.js 电影级底座（`--engine three`，内置 `samples: 4` MSAA、PMREM 程序环境反射、GPU 顶点着色器实例化、静止帧 Pass 旁路与 EMA 动态降级）与全屏 WebGL2 Raymarching 起点（`--engine interactive`）。
- **真实节拍推进**：每个节拍具备独立 `dur / delay / hold / notes` 并与永续 `envTime` 解耦，停留时画面保持呼吸微动；过渡期间连击平滑 `3.5×` 提速收敛，不锁死用户输入。
- **零常驻干扰 + 可发现交互 + 隐形演讲套件**：默认画面无常驻箭头/教程/HUD/播放器，悬停交互体切换光标并浮出自动淡出的微参数胶囊，支持触摸屏横滑翻页；按 `O` 章节总览、`N` 讲者备注、`P` 双屏提词窗、`A` 自动播放、`.`/`B` 黑屏、`?` 快捷键、`M` 静音、`R` 视角复位，并同步 URL `#scene-beat` 哈希直达。
- 声景、动作音和转场音共享画面状态，首次点击或有效按键解锁；交付带版本单文件 HTML、可编辑工程、素材账本、预览、同源试听与验收记录。

## 安装与使用

将本目录完整放入支持 Agent Skills 的宿主技能目录。例如，在已克隆本仓库的根目录执行：

```bash
mkdir -p ~/.agents/skills ~/.codex/skills
ln -s "$PWD/skills/agd-html-presentation" ~/.agents/skills/agd-html-presentation
ln -s "$PWD/skills/agd-html-presentation" ~/.codex/skills/agd-html-presentation
```

之后调用技能并给主题即可：

> 使用 agd-html-presentation，以“一滴水如何进入城市”为主题，完整生成一版。

## 代码起点与构建

```bash
# Three.js 三维空间/产品/系统演示（需本地安装 three 与 esbuild）
python3 scripts/deck.py init --engine three --topic "主题" --project /path/to/project
npm install --prefix /path/to/project/.deps three esbuild
python3 scripts/deck.py build --project /path/to/project --output /path/to/project/presentation-V1.0.html

# 全屏 WebGL2 着色器世界（仅需 Python 3 标准库）
python3 scripts/deck.py init --engine interactive --topic "主题" --project /path/to/project
python3 scripts/deck.py build --project /path/to/project --output /path/to/project/presentation-V1.0.html
```

## 自动验收

```bash
# Three.js 起点烟测（含 Draw Calls 预算 <= 80、停留活度、O/Esc 隐形总览与音频输出）
node scripts/verify-interactive.cjs /path/to/project/presentation-V1.0.html \
  --out /path/to/new-verification --three-starter \
  --playwright-module /path/to/node_modules/playwright

# WebGL2 起点烟测
node scripts/verify-interactive.cjs /path/to/project/presentation-V1.0.html \
  --out /path/to/new-verification --starter \
  --playwright-module /path/to/node_modules/playwright
```

## 本版验证（v2.4.0）

- **Three.js 起点（`--three-starter`）**：54 / 54 项 Playwright 真实浏览器检查通过，5 拍实测全部为 `calls: 12`、`geometries: 11`、`msaaSamples: 4`、`glError: 0`。
- **WebGL2 起点（`--starter`）**：51 / 51 项 Playwright 真实浏览器检查通过，覆盖停留活度、真实悬停/拖动、隐形总览 `O/Esc`、声音解锁与静音恢复、快速往返、同源离线 PCM、后台暂停与窄屏验证。
