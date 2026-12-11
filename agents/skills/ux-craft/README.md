# ux-craft

通用工程级 UI/UX 设计与前端实现 Skill，覆盖 Web、Mobile PWA、Desktop 与原生平台（SwiftUI / React Native / Flutter）。

## 核心定位

- **真正的高级感审美方向**：按表面模式（Operate / Read / Persuade / Experience）设定克制与张力，动笔前显式拒绝 3 个 AI 常见套路（满屏饱和蓝、卡片套卡片、标题上方彩色眉标），配合真实产品人话文案。
- **True Shadow-First（真阴影层次，零伪边框）**：基于 Josh Comeau / Tobias Ahlin 多层同色温漫射投影（`blur > 0`，杜绝 `0 0 0 1px` / `1.5px` 伪边框）+ 表面明度微差 + 内凹浅槽输入框 + 单主权聚焦/报错态 + `forced-colors: active` 高对比度兜底；清透液态玻璃（Clear Optical Glass）严格作为按需可选主题。
- **丝滑 GPU 合成层动效**：吸收 `emil-design-eng` 动效决策四问、强缓出 `--ease-out`、纯 GPU `translate3d` / `clip-path` 分段控件与 Tab 滑块（恒定字重防抖动、可中途打断）、以及保状态去位移的 `prefers-reduced-motion`。
- **完整 `aria-*` / `tabIndex` / `dataset` 与 Tailwind v4 契约**：遵循 First Rule of ARIA、高频组件 `aria-*` 矩阵、Roving `tabIndex` + 方向键导航（严禁正数 `tabindex`）、`data-slot` / `data-state` / presence-only `data-invalid` 单源状态机，以及 Tailwind v4 `@layer base` 与 `@utility` 防雷规则。
- **反 `false-pass` 双轨验证**：零依赖 Bun TypeScript 静态审计器（`scripts/ux-audit.ts`）+ `ego-browser` 脏状态采集与运行态评估器（`scripts/ux-runtime-eval.ts`），硬拦截聚焦双环冲突、激活 Tab 丢底块、DOM 无障碍契约破损与假边框阴影。

## 使用方式

支持自动按需激活，也可手动调用：

- `/ux-craft build <需求>`：新建页面或核心交互组件（含 5 行设计契约 + 静态审计 + `ego-browser` 脏状态闭环）
- `/ux-craft polish <文件>`：在已有设计系统上做外科手术式精修
- `/ux-craft review <目录或文件>`：只读 UI/UX 与无障碍审计，输出 `file:line` 清单
- `/ux-craft rsi`：显式触发自改进回合

## 脚本用法

```bash
# 静态源码审计（支持 --profile auto|web|mobile|desktop|glass, --format text|json, --strict）
bun agents/skills/ux-craft/scripts/ux-audit.ts <file-or-dir...> --strict

# 导出 ego-browser page.evaluate() 运行态采集函数
bun agents/skills/ux-craft/scripts/ux-runtime-eval.ts --collector

# 评估 ego-browser 采集包（检查对比度、热区、溢出、聚焦双环、激活态分化、ARIA/tabIndex 契约）
bun agents/skills/ux-craft/scripts/ux-runtime-eval.ts <capture.json> --profile mobile --strict
```

## 目录结构

```text
agents/skills/ux-craft/
├── SKILL.md
├── README.md
├── references/
│   ├── visual-hierarchy-and-layout.md     # 审美意图、字阶、非均匀节奏、去套娃与人话红线
│   ├── surfaces-and-materials.md          # True Shadow-First 漫射令牌、Tailwind v4 防雷与可选清透玻璃
│   ├── interaction-motion-and-gestures.md # emil-design-eng 动效框架、GPU 滑块/Tab 与物理弹簧
│   ├── library-selection.md               # shadcn/Base UI/Radix/Motion/GSAP/WebGL 按需选型与确认门禁
│   ├── states-accessibility-and-detox.md  # aria-* 矩阵、Roving tabIndex、dataset 状态机与 WCAG 2.2 / L0
│   ├── native-and-cross-platform.md       # SwiftUI / React Native / Flutter 映射与语义触觉
│   └── runtime-verification.md            # ego-browser 脏状态矩阵、运行态契约评估与对抗式审图
├── scripts/
│   ├── ux-audit.ts
│   └── ux-runtime-eval.ts
└── evals/
```
