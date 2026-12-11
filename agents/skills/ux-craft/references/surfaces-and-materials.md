# Surface Archetypes, True Shadow-First Contours & Material Fallbacks

本手册定义「先定表面原型，再以 True Shadow-First（真漫射层次，零伪边框）建立空间深度与无障碍回退」的工程规范。核心吸收自 Josh W. Comeau（*Designing Beautiful Shadows in CSS*）、Tobias Ahlin（*Smoother & Sharper Shadows*）、*Refactoring UI*、Paul Bakaus（`impeccable` `craft-floor.md`）、`interface-design`、Apple HIG 与 Fluent 2。

---

## 1. 四种表面原型选型表（每次只选一种，绝不混搭）

| 原型 | 适用场景 | 核心特征 | 严禁项 |
| :--- | :--- | :--- | :--- |
| **Archetype 0 · Existing DS** | 任何已有设计系统/UI 库的存量仓库 | 100% 沿用既有令牌、阴影与组件表面；只叠加 `ux-craft` 通用层级、动效、ARIA/`dataset` 与无障碍规则 | 严禁擅自引入毛玻璃、改色盘或推翻既有边框/阴影策略 |
| **Archetype 1 · Clean Canvas / True Shadow-First（新建默认）** | **绝大多数 Web 应用、Setup 向导、SaaS 控制台、工具与文档** | **纯净无装饰中性画布**（极轻色温中性底，零彩色渐变光斑、零装饰壁纸）+ **表面明度微差** + **真多层漫射阴影（`blur > 0`）** + **内凹浅槽输入框**，全程零硬边框、零无谓 `backdrop-filter` 性能税 | **严禁把 `0 0 0 1px` / `1.5px` 零模糊扩散影伪装成 Shadow-First**；禁卡片套卡片套娃；禁无故满屏饱和蓝框 |
| **Archetype 2 · Clear Optical Glass（按需可选）** | **仅当用户明确要求**液态玻璃 / iOS 26 / Win 11 质感，或个人桌面/移动伴侣工具主动选用清透玻璃风格时启用 | 严格 **Z0–Z3 四层材质分家** + 表镜无色切割控件（静透明、动追光）+ 完整降透实底回退 | **禁玻璃叠玻璃**、禁 `opacity >= 0.50` 多团浓彩极光汤、禁厚白塑料枕头倒角 |
| **Archetype 3 · Platform Native** | SwiftUI / React Native / Flutter 原生应用 | 映射操作系统原生材质（iOS 26 `.glassEffect()` / Win 11 Mica & Acrylic / M3 Surface Tones） | 见 `native-and-cross-platform.md` |

---

## 2. True Shadow-First 铁律（真阴影层次，彻底杜绝伪边框）

### 2.1 为什么 `0 0 0 1px` / `0 0 0 1.5px` 是伪 Shadow-First
把 `border: 1px solid` 机械改写成 `box-shadow: 0 0 0 1px rgba(..., 0.13)` 或 `0 0 0 1.5px var(--accent)` 是**自欺欺人**：零模糊（`blur = 0`）+ 正扩散（`spread > 0`）在人眼和渲染像素上就是一条死板硬边框。正如 `impeccable/craft-floor.md` 指出：**阴影必须带自然位移与柔和模糊（offset + soft blur）；零位移硬色环只是廉价描边。**

### 2.2 真 Shadow-First 的四条物理构建法则（Josh Comeau + Tobias Ahlin + `interface-design`）
1. **多层真实光影衰减（Umbra + Penumbra + Ambient）**：每一层投影都带 **`blur > 0`**（严禁纯零模糊实线框），用 **2–3 层递增位移与模糊** 模拟真实光影——第一层紧贴物体底部产生干净接触影（Contact Umbra），第二/三层宽幅低透明漫射（Ambient Penumbra）配合轻微负 `spread` 收紧边缘不显脏。
2. **阴影同色温着色（Shadow Tinting）**：绝不用死板纯黑 `rgba(0,0,0,0.2)` 产生灰泥感；提取画布色相降低明度与饱和度（如暖石画布用 `hsl(30 8% 12% / α)` 或冷岩画布用 `hsl(220 18% 12% / α)`），让阴影与底面自然融合。
3. **以表面明度差与凹槽代替线框**：
   - **画布 → 主表面（抬升）**：极克制的浅暖/浅冷中性画布（如 `#F6F6F4`）托起纯净主表面（`#FFFFFF`），凭柔和多层影自然浮起，**不需要任何 1px 外框**；
   - **主表面 → 输入框/滑轨（内凹）**：输入框与分段滑轨比所在卡片略深一阶（如 `#F1F1EE` 轻暖灰凹槽）+ 极轻内柔影（`inset 0 1px 2px`），一眼传达“此处可输入/可滑动”，**静止态零外描边**；
   - **卡片内去套娃**：主表面内部靠**留白节奏 + 极浅表面色差**分区，绝不在卡片里再套一层带框白卡。
4. **单主权聚焦态与错误态（零双环撞车）**：
   - **单主权聚焦态与错误态（零双环撞车）**：
     - **输入框聚焦（`:focus-within`）**：注意浏览器对 `<input type="text">` 即使鼠标点击也会触发 `:focus-visible`——若给组合输入框容器写 `:has(> input:focus-visible) { outline: 2px solid ... }`，每次鼠标点输入框都会出现生硬实线方框！正确做法：内层 `<input>` 在 `@layer components` 置 `outline: none`，外层 `[data-slot="input-group"]` 靠 `:focus-within` 平滑抬升为纯白亮面（`--surface-1`）+ 柔和三层漫射抬升影（`--shadow-well-focus`），仅在 `@media (prefers-contrast: more)` / `(forced-colors: active)` 下追加 `outline`；
     - **校验报错态（`[data-invalid="true"]`）**：输入框平滑切为淡玫瑰底槽（`--surface-danger-well`）+ 柔和暖红漫射影 + 行内图标与恢复建议，**错误态覆盖常规聚焦影，绝不同时绘制红色错框 + 蓝色焦框**；
     - **非输入框按钮/Tab 键盘焦点（`:focus-visible`）**：仅键盘导航可见清晰外部焦点环（`>= 2px`, `>= 3:1` 对比度，WCAG 2.2 SC 2.4.7 / 2.4.13），鼠标点击零丑陋黑/蓝方框；
   - **深色模式明度底线与光泽抬升（严禁黑成一团！）**：
     - 参照 Apple macOS（`#1C1C1E → #2C2C2E → #3A3A3C`）、Clerk（`#131316 → #212126 → #2F3037`）与 Material Design 3 深色明度阶梯：**深色画布严禁压到死黑 `#000000`–`#0D0E12`**（会导致文字光晕 halation、阴影完全融毁、所有卡片糊成纯黑死板）；
     - 画布起步采用**通透石墨深灰（`#15171E`–`#181B23`）**，每一级抬升表面必须拉出肉眼清晰可辨的 **+5%–8% 明度阶梯**（画布 `#171920` → 主纸面 `#21242E` → 浮起滑块/选中卡 `#2C303D`，内凹输入槽 `#1A1D26` 且聚焦抬升至 `#262A36`），叠加**顶光柔泽（`linear-gradient(180deg, rgba(255,255,255,0.035), transparent)`）+ 顶部 `inset 0 1px 0 rgba(255,255,255,0.10)` 镜面微光 + 深漫射环境影**，呈现阳极氧化钛金属般的通透质感，绝非黑洞；
   - **顶光物理质感（杜绝廉价哑光色块）**：高质感主按钮与浮起控件不只涂平色，须配合**极轻自上而下 4%–6% 微渐变**（模拟顶棚柔光打在微弧按键面）、**顶部 `inset 0 1px 0.5px rgba(255,255,255,0.22)` 捕光高光**、**底部微压暗**以及**同色相漫射投影**，让界面从“整齐”跃升为“精致且有实物触感”；
   - **强制高对比度回退（唯一允许 `border` 的场景）**：`@media (forced-colors: active)` 与 `@media (prefers-contrast: more)` 下系统会剥离或弱化 `box-shadow`，必须在此媒体查询内补回 `1px solid CanvasText` / `ButtonText`。

---

## 3. Archetype 1 · Clean Canvas / True Shadow-First 基准令牌（默认推荐）

以下采用「冷瓷白 + 宝石松绿点缀（浅色）/ 通透石墨钛灰 + 荧光薄荷点缀（深色）」作为无背景高质感基准（借鉴 Clerk / Mintlify / Apple 顶光物理与深色明度阶梯；当品牌另有主色相时，按主题明度双轨映射替换 `--brand-*` 与 `--shadow-hsl`）：

```css
:root {
  /* 清透冷瓷中性画布（零渐变背景、零沉闷土灰） */
  --bg-canvas: #F5F6F8;
  --surface-1: #FFFFFF;
  --surface-2: #EBEEF2;
  --surface-well: #EFF2F6;
  --surface-well-hover: #E8ECF2;
  --surface-danger-well: #FEF2F2;
  --surface-popover: #1D212B;

  /* 与画布同色相的冷岩阴影基色 */
  --shadow-hsl: 222 24% 16%;

  /* True Shadow-First 多层漫射影 + 顶部柔光捕光（零 0 0 0 1px 伪边框） */
  --shadow-sheet:
    inset 0 1px 0 rgba(255, 255, 255, 0.92),
    0 1px 2px hsl(var(--shadow-hsl) / 0.045),
    0 8px 24px -6px hsl(var(--shadow-hsl) / 0.075),
    0 28px 60px -22px hsl(var(--shadow-hsl) / 0.11);
  --shadow-raised:
    inset 0 1px 0 rgba(255, 255, 255, 0.90),
    0 1px 2px hsl(var(--shadow-hsl) / 0.055),
    0 4px 14px -3px hsl(var(--shadow-hsl) / 0.085);
  --shadow-raised-hover:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 2px 6px hsl(var(--shadow-hsl) / 0.07),
    0 12px 26px -8px hsl(var(--shadow-hsl) / 0.14);
  --shadow-primary:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.28),
    inset 0 -1px 1px rgba(4, 47, 36, 0.24),
    0 2px 4px rgba(11, 122, 86, 0.22),
    0 10px 24px -6px rgba(11, 122, 86, 0.36);
  --shadow-primary-hover:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.34),
    inset 0 -1px 1px rgba(4, 47, 36, 0.26),
    0 4px 8px rgba(11, 122, 86, 0.26),
    0 14px 30px -6px rgba(11, 122, 86, 0.44);

  /* 内凹槽与聚焦抬升漫射影 */
  --shadow-well:
    inset 0 1.5px 3px hsl(var(--shadow-hsl) / 0.07),
    inset 0 0.5px 1px hsl(var(--shadow-hsl) / 0.05);
  --shadow-well-focus:
    0 1px 2px hsl(var(--shadow-hsl) / 0.07),
    0 6px 20px -4px rgba(11, 122, 86, 0.16),
    0 14px 32px -10px hsl(var(--shadow-hsl) / 0.14);
  --shadow-well-error:
    inset 0 1px 2px rgba(185, 28, 28, 0.10),
    0 6px 22px -4px rgba(185, 28, 28, 0.24);

  /* 分段滑轨与顶光浮起滑块 */
  --shadow-track: inset 0 1.5px 3px hsl(var(--shadow-hsl) / 0.08);
  --shadow-thumb:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 1px 2px hsl(var(--shadow-hsl) / 0.08),
    0 5px 14px -3px hsl(var(--shadow-hsl) / 0.13);
  --shadow-selected:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 2px 6px rgba(11, 122, 86, 0.09),
    0 14px 30px -10px hsl(var(--shadow-hsl) / 0.16);
  --shadow-popover:
    inset 0 1px 0 rgba(255, 255, 255, 0.10),
    0 6px 16px hsl(var(--shadow-hsl) / 0.18),
    0 20px 44px -12px hsl(var(--shadow-hsl) / 0.30);

  --ink-1: #11151C;
  --ink-2: #4A5362;
  --ink-3: #5D6676;
  --brand: #0B7A56;
  --brand-top: #10946A;
  --brand-hover-top: #13A376;
  --brand-hover: #0C8860;
  --brand-soft: rgba(11, 122, 86, 0.10);
  --brand-ink: #FFFFFF;
  --focus-ring: #0B7A56;
  --success: #0B7A56;
  --danger: #B91C1C;
  --popover-ink: #F3F5F8;
}

[data-theme="dark"] {
  color-scheme: dark;
  /* 通透石墨钛灰阶梯（绝非死黑 #0B0C0E！每级明度差清晰可辨） */
  --bg-canvas: #171A21;
  --surface-1: #21252F;
  --surface-2: #2A2F3C;
  --surface-well: #1B1E27;
  --surface-well-hover: #1E222C;
  --surface-well-focus: #272C38;
  --surface-danger-well: #321D22;
  --surface-popover: #2E3444;

  /* 顶部柔光 + 清晰深度阴影（不黑成死板） */
  --shadow-sheet:
    inset 0 1px 0 rgba(255, 255, 255, 0.09),
    0 4px 12px rgba(7, 9, 14, 0.32),
    0 24px 54px -16px rgba(6, 8, 12, 0.56);
  --shadow-raised:
    inset 0 1px 0 rgba(255, 255, 255, 0.10),
    0 2px 8px rgba(7, 9, 14, 0.34);
  --shadow-raised-hover:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 10px 26px -6px rgba(6, 8, 12, 0.52);
  --shadow-primary:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.32),
    inset 0 -1px 1px rgba(4, 42, 32, 0.30),
    0 2px 6px rgba(0, 0, 0, 0.28),
    0 10px 26px -6px rgba(34, 211, 155, 0.30);
  --shadow-primary-hover:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.42),
    inset 0 -1px 1px rgba(4, 42, 32, 0.30),
    0 4px 10px rgba(0, 0, 0, 0.32),
    0 14px 32px -6px rgba(34, 211, 155, 0.38);
  --shadow-well:
    inset 0 1.5px 3.5px rgba(6, 8, 12, 0.42);
  --shadow-well-focus:
    inset 0 1px 0 rgba(255, 255, 255, 0.11),
    0 8px 26px -6px rgba(34, 211, 155, 0.22),
    0 12px 30px -10px rgba(6, 8, 12, 0.52);
  --shadow-well-error:
    inset 0 1px 2px rgba(248, 113, 113, 0.22),
    0 8px 24px -6px rgba(239, 68, 68, 0.32);
  --shadow-track:
    inset 0 1.5px 3.5px rgba(6, 8, 12, 0.45);
  --shadow-thumb:
    inset 0 1px 0 rgba(255, 255, 255, 0.13),
    0 2px 8px rgba(6, 8, 12, 0.38),
    0 6px 16px -4px rgba(6, 8, 12, 0.42);
  --shadow-selected:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 4px 14px rgba(34, 211, 155, 0.12),
    0 14px 32px -10px rgba(6, 8, 12, 0.56);
  --shadow-popover:
    inset 0 1px 0 rgba(255, 255, 255, 0.13),
    0 16px 40px -10px rgba(6, 8, 12, 0.65);

  --ink-1: #F2F4F8;
  --ink-2: #B4BCCB;
  --ink-3: #959FB2;
  --brand: #1FC48F;
  --brand-top: #32D9A3;
  --brand-hover-top: #46E3B0;
  --brand-hover: #27CF99;
  --brand-soft: rgba(34, 211, 155, 0.15);
  --brand-ink: #071A14;
  --focus-ring: #38E0AA;
  --success: #34D399;
  --danger: #FB7185;
  --popover-ink: #F2F4F8;
}
```

### 3.1 Tailwind CSS v4 级联层与 `@utility` 防雷铁律
1. **全局 reset 与默认 `:focus-visible` 必须包裹在 `@layer base { ... }` 内**：Tailwind v4 将工具类（`outline-none`、`focus-visible:*`）放在 `@layer utilities`；任何**未分层（unlayered）**样式会无条件碾压 `@layer utilities`，导致 `<input className="outline-none">` 彻底失效并产生红蓝双环/中间竖线穿帮。
2. **需要配合 `data-[state=active]:*` / `hover:*` 变体的自定义阴影类必须使用 `@utility` 注册**（或直接用语义属性选择器 `[data-slot="tab-trigger"][data-state="active"]`），严禁把普通 CSS 类直接拼在 Tailwind 变体前缀后（Tailwind v4 会静默丢弃而不报错）。

---

## 4. Archetype 2 · Clear Optical Glass（仅按需启用，Z0–Z3 四层分家）

吸收自 `app-craft-clear` V5C + Apple HIG Liquid Glass + Fluent 2 Mica/Acrylic，**仅在用户明确需要清透液态玻璃风格时启用**（不作通用默认）：

### 4.1 四层职责与硬边界

| 层级 | 职责与面积占比 | 浅色基准 | 深色基准 | 硬禁忌 |
| :--- | :--- | :--- | :--- | :--- |
| **Z0 自然天光底** | 极轻空气感底景（或 Win 11 Mica 窗口底，失焦回退纯色） | 浅天蓝(`0.22–0.32`) + 暖象牙(`0.18–0.26`) + 海玻璃青(`0.14–0.20`) 叠 `#E6ECF2` / `#F3F5F8` + `1.8%` 纸纹 | `#0A0E14` + 极淡冷蓝/翡翠暗光(`0.10–0.18`) | 禁 3+ 团 `>= 0.50` 浓彩极光；禁紫粉 `#7C3AED/#EC4899`；禁波纹丝带壁纸 |
| **Z1 静谧阅读卡** | 承载 **80%+** 文字、列表、表单的主体 | `rgba(255,255,255,0.82)` + True Shadow-First 柔和双层影 | `rgba(24,30,39,0.78)` + 顶部微光 + 深漫射影 | **禁给阅读卡套液态玻璃**；禁宽幅厚白 `inset` 塑料枕头倒角 |
| **Z1.5 主角透镜** | 全屏仅 **1–3 处** 核心视觉锚点 | 减浓 55%+ 极淡青蓝/翡翠内光（`0.14–0.24`）藏于卡内 | 深海微冷蓝/翡翠内光（`0.18–0.26`） | 全屏严格 `<= 3` 处 |
| **Z2 标准毛玻璃（Acrylic）** | 桌面连续侧栏、右键菜单、瞬时轻关闭浮窗、半屏抽屉 | `blur(24–38px) saturate(145%)` + **2%–3% SVG `feTurbulence` 微噪点** | 深色半透 + 同等微噪点 + 固定深色 Smoke 遮罩 | 禁不加微噪点导致廉价光滑塑料膜感；禁在阅读正文大面积滥用 |
| **Z3 表镜无色液态玻璃** | **仅限漂浮在顶层的可交互控件**：悬浮导航、分段滑块、主次按钮 | 静止近无色透明 `rgba(255,255,255,0.46)` + `mask-composite: exclude` `1px` 45° 锐利亮棱；悬停/按下按 `--mx/--my` 亮柔和追光 | `rgba(255,255,255,0.055)` + 同款 45° 锐利亮棱与克制追光 | **严禁玻璃叠玻璃**（同 Z 轴组透光层 `<= 1`）；禁上下两条厚白糖果高光 |

### 4.2 表镜无色切割按钮 + 微噪点 CSS 配方

```css
:root {
  --grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  --lg-rim: linear-gradient(135deg, rgba(255,255,255,1) 0%, rgba(15,24,36,0.14) 44%, rgba(15,24,36,0.11) 60%, rgba(255,255,255,0.94) 100%);
  --lg-btn-bg: rgba(255, 255, 255, 0.46);
  --lg-btn-bg-hover: rgba(255, 255, 255, 0.68);
  --lg-btn-glow: rgba(120, 192, 255, 0.36);
  --lg-btn-ink: #141C26;
  --surface-solid: #FFFFFF;
}

.acrylic-surface {
  position: relative;
  backdrop-filter: blur(32px) saturate(150%);
  -webkit-backdrop-filter: blur(32px) saturate(150%);
}
.acrylic-surface::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background-image: var(--grain);
  opacity: 0.024;
  mix-blend-mode: overlay;
  pointer-events: none;
}

.glass-control {
  position: relative;
  overflow: hidden;
  background: var(--lg-btn-bg);
  color: var(--lg-btn-ink);
  backdrop-filter: blur(16px) saturate(140%);
  -webkit-backdrop-filter: blur(16px) saturate(140%);
  box-shadow:
    0 2px 6px rgba(15, 24, 36, 0.08),
    0 12px 28px -10px rgba(15, 24, 36, 0.14);
}
.glass-control::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  background: var(--lg-rim);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
}
.glass-control::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: radial-gradient(
    90px circle at var(--mx, 50%) var(--my, 50%),
    var(--lg-btn-glow),
    transparent 70%
  );
  opacity: 0;
  transition: opacity 220ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
}
@media (hover: hover) and (pointer: fine) {
  .glass-control:hover {
    background: var(--lg-btn-bg-hover);
  }
  .glass-control:hover::after {
    opacity: 1;
  }
}
```

---

## 5. 深色模式、降透与高对比度强制回退（必须成对实现）

1. **暗色无白框穿帮**：`[data-theme="dark"]` 下所有弹窗/抽屉/浮窗/输入框/菜单一律引用语义令牌（`--surface-1`/`--surface-well`/`--surface-popover`），并设置 `color-scheme: dark` 修正原生滚动条与表单控件。
2. **双轨降低透明度回退**（仅在使用 `backdrop-filter` 时必须）：同时响应手动切换（`[data-reduce-transparency="true"]`）与系统级媒体查询（`@media (prefers-reduced-transparency: reduce)`），清除全部 `backdrop-filter` 并恢复高可读实底。
3. **系统高对比度模式（`forced-colors: active`）**：Windows 高对比度会清空 `box-shadow`，必须在此处补回明确边框：

```css
@media (prefers-reduced-transparency: reduce) {
  .acrylic-surface,
  .glass-control {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: var(--surface-1) !important;
  }
}

[data-reduce-transparency="true"] .acrylic-surface,
[data-reduce-transparency="true"] .glass-control {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background: var(--surface-1) !important;
}

@media (forced-colors: active) {
  [data-slot="card"],
  [data-slot="input-group"],
  [data-slot="segmented-control"],
  [data-slot="segmented-thumb"],
  [data-slot="tabs-list"],
  [data-slot="tab-trigger"],
  [data-slot="button"] {
    border: 1px solid ButtonText !important;
  }
  :focus-visible {
    outline: 2px solid Highlight !important;
    outline-offset: 2px;
  }
}
```
