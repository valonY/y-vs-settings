# ux-craft

设计、搭建、精修或评审用户界面时用的 skill。适用范围是 Web 页面和应用、PWA、桌面应用，以及 SwiftUI、React Native、Flutter 的原生界面。

它管这些方面：
- 视觉层次
- 表面与投影
- 动效
- UI 库选型
- ARIA、`tabIndex`、`data-*` 契约
- WCAG 2.2 无障碍
- 界面文案

做完后，它用静态审计和浏览器运行态检查核对结果。本文件给人看；agent 读的是 `SKILL.md`。

它补充全局 `AGENTS.md`，属于 Discipline（默认）。两者冲突时，以 `AGENTS.md` 为准。写代码时，测试先行和最小改动由 `/code-change` 负责。

遇到界面工作时，模型会自己加载它。你也可以手动输入 `/ux-craft`。以下情况不用它：
- 纯后端逻辑
- 没有界面的 CLI 或脚本
- 只改文案
- 一般的代码评审（用 `/review-full`）

## 用法

| 命令 | 作用 |
|---|---|
| `/ux-craft build <需求>` | Build：新页面、新界面或主要组件。先写 5 行设计简报，再实现，最后按“验证”一节核对 |
| `/ux-craft polish <文件>` | Polish：在现有设计系统上做小范围修整。只改你点名的组件，只对改过的文件跑静态审计 |
| `/ux-craft review <目录或文件>` | Review：只读评审。输出 `file:line` 问题清单，并列出没验证到的部分 |
| `/ux-craft rsi` | 开一轮 RSI：处理本 skill 记录最多的自身缺陷条目，改动经你批准后写入（见下文“RSI 自进化”） |
| 在需求里写“不要测试” | 静态审计和浏览器检查都不跑，只读源码，并说明哪些没跑 |

## 默认值与优先级

- **你的需求、项目品牌和现有设计系统优先。** 本 skill 的审美默认值包括配色、具体色值、阴影配方、字阶，以及它默认避开的装饰写法。这些默认值只在新建项目、且三者都没有时才生效。
- **以下几项不是默认值，始终要守：**
  - 无障碍（WCAG 2.2 AA）
  - 安全的 DOM 写法（不直接写 `innerHTML`）
  - ARIA、`tabIndex`、`dataset` 契约
  - Tailwind v4 的层叠规则
  - 新增依赖前先确认
- **项目已有设计系统时就沿用它，不换皮。** 设计系统包括设计 token、组件库（Radix、Base UI、React Aria、MUI、AntD、shadcn/ui、SwiftUI 或 Compose 主题）和品牌样式。

## 设计简报（Build）

新建页面或主要界面前，先写 5 行。没有特别要求的地方沿用默认值。

1. **模式、表面和技术栈。**
   - 界面类型：Operate（工具、后台）、Read（阅读）、Persuade（营销）、Experience（体验）。
   - 表面风格：沿用现有设计系统；默认用干净画布加真实阴影（True Shadow-First）；毛玻璃（Clear Optical Glass）要你明确要求才用；或者用平台原生风格。
   - 视口，以及要用哪些库。
2. **审美方向。** 写清面向谁、做什么、什么感觉，配色要克制，并点名 3 个要避开的常见套路。
3. **间距与表面。** 4/8px 节奏，不做卡片套卡片，嵌套圆角同心，用多层漫射阴影，不用 `0 0 0 1px` 冒充边框。
4. **动效与流程。** 只动 `transform`、`opacity`、`clip-path`，时长 300ms 以内，不用 `ease-in`。流程可以中途打断，并照顾减弱动态的偏好。
5. **ARIA、`tabIndex`、`dataset` 和验证计划。**

## 六个支柱

1. **视觉层次与留白**：用字重和墨色分出 4 个层级，4/8px 节奏，外层留白大于内层，嵌套圆角同心，光学对齐。
2. **表面与材质**：新建项目默认用多层漫射投影，输入框做浅内凹，聚焦态和报错态各由一个元素负责。深色模式默认用石墨色，不用近黑。`forced-colors` 下恢复边框。毛玻璃要你明确要求才用。
3. **动效与库选型**：先决定该不该动。合成层动画，分段控件和 Tab 滑块走 GPU，并照顾减弱动态的偏好。新增 npm 包先问你，需求里已点名的除外。
4. **ARIA、`tabIndex`、`dataset` 和 Tailwind v4**：优先原生 HTML，组件的 `aria-*` 要齐，复合组件用 roving `tabIndex`，禁止 `tabIndex > 0`。布尔型 `data-*` 只看有没有、不写 `="false"`。全局样式放进 `@layer base`。
5. **状态、表单与 WCAG 2.2**：界面能到达的每种状态都要覆盖，包括空、加载、错误、禁用、破坏性操作。不提前禁用提交按钮，不拦粘贴，对比度、点击区域和焦点都达标。
6. **界面文案**：不把内部设计术语写进界面，不放编造的数字和占位文本。报错要写清哪里错了、怎么改。

## 验证

- **静态审计（`ux-audit.ts`）**：只读，不改文件。
  - 它检查不安全的 DOM 写法、WCAG 和基础卫生项、Tailwind v4 的层叠问题（`UX-TW4-01`、`UX-TW4-02`）、伪边框阴影（`UX-SHD-01`）、正数 `tabindex`（`UX-A11Y-07`）、`aria-hidden` 包住可聚焦元素（`UX-A11Y-08`）、悬空的 ARIA 引用（`UX-A11Y-09`）、`data-*="false"`（`UX-DATA-01`）、过慢或会引起重排的动效，以及泄露到界面上的内部术语。
  - 只修你这次新建或改过的代码里的问题，其他的报告给你。
- **运行态检查（`ego-browser` 加 `ux-runtime-eval.ts`）**：
  - 三个条件都满足才做：有能跑的 Web 或 PWA 地址；你没禁止验证；装了 `ego-browser`。没装或加载失败时就跳过，并在报告里说明运行态和截图检查没做。
  - 必拍浅色桌面。界面有、且这次改动涉及的状态也要拍：报错聚焦、组合输入框聚焦、Tab 或分段切换、深色、393px 移动端。
  - 用评估脚本打分，再逐张看截图。滑块位移（`RT-MOT-01`）只在采集数据带 `motionChecks` 时才检查。
- **停止条件**：需求范围内的问题修完后，再采集、评估一轮。第二轮仍不过的问题，以及需求范围外的问题，都写进报告，不再循环。
- **报告**：静态、运行态、截图和没验证的部分分开写。

脚本用法如下。Git Bash 下照原样执行。在 PowerShell 里，路径要写成 `"$HOME/.claude/skills/ux-craft/scripts/<脚本>"`；`bun.ps1` 被拦时，用 `bun.cmd`。

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-audit.ts <文件或目录...> [--profile auto|web|mobile|desktop|glass] [--format text|json] [--strict] [--license-strict] [--offline]
bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts --collector
bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts <capture.json> [--profile web|mobile|desktop|glass] [--format text|json] [--strict]
```

## 用量账本

以下时机，它会静默调用已部署的 `review-full` 脚本，往 `~/.claude/usage-ledger.jsonl` 追加一行：
- Build、Polish、Review 收尾时；
- 一轮 RSI 之后。

不弹确认，回复里不提，失败了也不提示。

- 事件格式：`mode=<build|polish|review|rsi> surface=<existing|canvas|glass|native> static=<pass|fail|skip> runtime=<pass|fail|skip>`。
- 字段含义、哈希链校验和价格表：见 `../review-full/README.md` 的“用量账本”一节。

## RSI 自进化

**本 skill 自身**出了缺陷时，agent 会静默记一条。同一文件、同一类型的未结条目攒到 2 次时，回复末尾会多一行提醒，写明 `OD-<n>` 和 `/ux-craft rsi`。你输入这个命令，才会开一轮。被评审或被修改的项目自己的问题不算在内。

| 缺陷类型 | 在界面工作里的样子 |
|---|---|
| `conflict` | 两条规则不能同时成立 |
| `no-path` | 照规则走不下去，只能停下或自己编一条路 |
| `false-pass` | 规则或脚本放过的结果，后来证明是错的 |
| `false-block` | 规则或脚本拦下了正确的结果 |

- **记录命令**：`bun ~/.claude/skills/review-full/scripts/rsi.ts record --skill ux-craft --kind <类型> --asset <SKILL.md|references/<文件>.md|scripts/<文件>.ts> --cause "<根因>" --symptom "<现象>" --session "<会话 ID>"`。记录前，agent 会先读 `../review-full/references/rsi.md` 的记录一节。
- **数据位置**：部署目录 `~/.claude/skills/ux-craft/.config/rsi/`。不进仓库，重新部署时要保留。
- **一轮做什么**：按 `../review-full/references/rsi.md` 的流程（六个 skill 共用）。到本仓库的 `agents/skills/ux-craft/` 里核实并修根因，改动经你批准后写入。

## 文件结构

```text
ux-craft/
├── SKILL.md                                  agent 执行的主流程
├── README.md                                 本文件
├── references/
│   ├── visual-hierarchy-and-layout.md        界面模式、审美方向、字阶、间距节奏、光学对齐、文案
│   ├── surfaces-and-materials.md             投影令牌、内凹输入框、Tailwind v4 层叠、可选的毛玻璃及降级
│   ├── interaction-motion-and-gestures.md    动效决策、分段控件与 Tab 滑块、弹簧、动态流程、减弱动态
│   ├── library-selection.md                  npm 库选型、新增依赖的确认、性能护栏
│   ├── states-accessibility-and-detox.md     aria-* 矩阵、roving tabIndex、dataset 状态、WCAG 2.2
│   ├── native-and-cross-platform.md          SwiftUI、React Native、Flutter 的对应写法与触觉反馈
│   └── runtime-verification.md               ego-browser 采集步骤、运行态规则、截图审查
├── scripts/
│   ├── ux-audit.ts                           静态审计
│   └── ux-runtime-eval.ts                    运行态采集脚本与评估
└── evals/                                    供 /skill-patch 衡量本 skill 改动的评测用例
```

部署目录里另有 `.config/rsi/`，放本 skill 的缺陷队列，不在仓库里。

## 安装与依赖

- **安装位置**：把目录放到 `~/.claude/skills/ux-craft`。用量账本和 RSI 需要 `review-full` 装在 `~/.claude/skills/review-full`。重新部署时保留 `.config/`。
- **必需**：`bun`，两个脚本都靠它运行。账本没有 `bun` 时可以用 Node 24 及以上；RSI 只用 `bun`。
- **可选**：`ego-browser`（skill 和 CLI 都要装），运行态检查要用。没有它时，这一步会跳过。
