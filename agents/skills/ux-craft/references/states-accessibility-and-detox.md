# ARIA, `tabIndex`, `dataset` (`data-*`), States, WCAG 2.2 & L0 Detox

本手册整合 W3C WAI-ARIA 1.2 / Authoring Practices Guide（APG）、WCAG 2.2、Vercel Web Interface Guidelines、Sara Soueidan、Adrian Roselli、Scott O'Hara、Heydon Pickering（*Inclusive Components*）、以及 Radix UI / Base UI / React Aria / Zag.js / shadcn/ui 的现代无障碍与 DOM 状态契约。

---

## 1. ARIA 第一铁律与完整 `aria-*` 工程契约

> **First Rule of ARIA（W3C / Scott O'Hara / Adrian Roselli）**：能用原生语义 HTML（`<button>`、`<a href>`、`<input>`、`<label>`、`<dialog>`、`<details>`、`<fieldset>`）解决的，**绝不**拿 `<div>`/`<span>` 糊 ARIA 硬凑。**"No ARIA is better than Bad ARIA."**

### 1.1 高频组件 `aria-*` 标准契约矩阵（生成任何交互组件必核）

| 组件模式 | 必配 `role` 与结构 | 必配动态 `aria-*` 状态与关联 | 关键陷阱与红线 |
| :--- | :--- | :--- | :--- |
| **Tabs 选项卡** | `role="tablist"`（可配 `aria-label`）→ `role="tab"` → `role="tabpanel"` | 激活 Tab：`aria-selected="true"`；`aria-controls="<panelId>"`；Panel：`id="<panelId>"` + `aria-labelledby="<tabId>"` | 必须保证 `aria-controls` 指向真实存在的 DOM ID（零悬空 IDREF）；Heydon Pickering 提醒：同时保持 DOM 顺序紧邻，不单靠 `aria-controls` 跳转 |
| **RadioGroup / 分段控件** | `role="radiogroup"` + `aria-label` 或 `aria-labelledby` → 选项 `role="radio"` | `aria-checked="true" \| "false"` | 与 Tab 区分：选中某项改变**数据值**用 `radiogroup`/`radio`；切换**显示面板**用 `tablist`/`tab` |
| **Switch 开关** | `<button type="button" role="switch">` | `aria-checked="true" \| "false"` + 关联 `aria-labelledby` 或可见文本 | 即时生效的二态开关用 `switch`；表单提交才生效的多选仍用原生 `<input type="checkbox">` |
| **Toggle 切换钮** | 原生 `<button type="button">` | `aria-pressed="true" \| "false"` | 表达按下/弹起（如静音、粗体、筛选激活），无需加 `role` |
| **Disclosure / 展开区** | 触发器 `<button type="button">` | `aria-expanded="true" \| "false"` + `aria-controls="<regionId>"` | 折叠时对隐藏内容用 `hidden` 或 `inert`，避免键盘落入不可见区 |
| **多步向导 Stepper** | `<nav aria-label="...">` + `<ol>` | 当前步骤项：`aria-current="step"`；已完成/锁定步骤给出清晰状态文字 | 导航当前页用 `aria-current="page"`，步骤进度用 `aria-current="step"`（勿滥用 `aria-selected`） |
| **表单字段与校验** | 显式 `<label htmlFor="id">` + `<input id="id" name="...">` | 仅在**校验失败后**置 `aria-invalid="true"`（未触碰初始空字段绝不标 invalid！）；绑定 `aria-describedby="<hintOrErrId>"`；必填配 `required` / `aria-required="true"` | `aria-describedby` 指向的元素必须在 DOM 中真实存在；**不可用 `aria-invalid="error"`**（合法值仅 `true`/`false`/`grammar`/`spelling`） |
| **异步状态与通知** | 预挂载状态容器（`role="status"` 或 `aria-live="polite"`） | 常规反馈 `aria-live="polite" aria-atomic="true"`；表单/按钮提交中 `aria-busy="true"` | **Sara Soueidan 铁律**：`aria-live` 容器必须在页面初始加载时就已存在于 DOM，且**严禁 `display: none` 或 `aria-hidden="true"`**（视觉隐藏用 `.sr-only`）；95% 用 `polite`，仅致命超时/阻断才用 `assertive` |
| **弹窗 / 抽屉** | 原生 `<dialog>` 或 `role="dialog" aria-modal="true"` | `aria-labelledby="<titleId>"`（可选 `aria-describedby`） | 打开时给背景主容器加 HTML **`inert`** 属性隔离键盘与读屏；关闭后焦点归还触发按钮 |
| **图标按钮与装饰元素** | 纯图标 `<button>` 必填 `aria-label`；内部 `<svg>` 加 `aria-hidden="true" focusable="false"` | 仅对纯视觉装饰元素使用 `aria-hidden="true"` | **头号无障碍雷区（Scott O'Hara）**：**严禁把 `aria-hidden="true"` 放在可聚焦元素（`button`/`a`/`input`/`tabindex="0"`）或其祖先上**！需要同时禁交互与隐藏读屏时改用 **`inert`** |

---

## 2. `tabIndex` 纪律与 Roving Tabindex 模式

1. **严格禁止正数 `tabIndex`（`tabindex="1"`, `tabindex="2"`, ...）**：正数 `tabindex` 会强行打乱自然 DOM 阅读与 Tab 顺序，是 WCAG 2.4.3 灾难源。合法取值**仅有 `0` 与 `-1`**。
2. **`tabindex="-1"`（程序化焦点落点）**：
   - 不加入顺序 `Tab` 环，但允许 JS 调用 `.focus()`；
   - 典型场景：多步向导切步后的新步骤 `<h1>` 标题、弹窗容器、错误汇总框、Skip Link 目标 `<main id="main" tabindex="-1">`、以及 Roving Tabindex 中的非当前项。
3. **`tabindex="0"`（克制纳入自然 Tab 顺序）**：
   - 仅用于：原生不可聚焦但已赋予完整角色与 `Enter`/`Space` 键盘处理的自定义控件、Roving Tabindex 中的当前唯一活动项、或需要键盘上下滚屏的可滚动代码/预览区（`overflow: auto` + `aria-label`）。
4. **复合控件强制实现 Roving Tabindex（WAI-ARIA APG）**：
   - 适用于 `role="tablist"`、`role="radiogroup"`、`role="toolbar"`、`role="menu"`（含 2+ 选项时）；
   - **单一入口规则**：整组内**有且仅有 1 个**元素是 `tabindex="0"`（当前选中/激活项），其余同级全部为 `tabindex="-1"`——用户按一次 `Tab` 进入整组，再按一次 `Tab` 直接离开整组，不用逐项 Tab 穿行；
   - **组内方向键导航**：监听 `ArrowRight` / `ArrowLeft`（垂直组用 `ArrowDown` / `ArrowUp`）循环移动焦点并同步更新 `tabindex="0"` / 选中态；支持 `Home`（跳首项）与 `End`（跳末项）。

```ts
/** Roving tabindex + Arrow/Home/End keyboard handler for horizontal tablist/radiogroup. */
export function getNextRovingIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
```

---

## 3. `dataset`（`data-*`）状态机契约与 Tailwind v4 协同

吸收自 **Radix UI**、**Base UI**、**React Aria**、**Zag.js / Ark UI** 与 **shadcn/ui v4**：把结构解剖与运行时状态显式投影到 DOM 的 `data-*` 属性，形成 **JS 逻辑 ↔ CSS 样式 ↔ ARIA 语义 ↔ 自动化验证** 的单一事实源（Single Source of Truth）。

### 3.1 标准 `data-*` 词汇表
- **结构解剖（Anatomy）**：`data-slot="..."`（如 `data-slot="input-group"`、`data-slot="segmented-control"`、`data-slot="segmented-thumb"`、`data-slot="tabs-list"`、`data-slot="tab-trigger"`、`data-slot="button"`、`data-slot="step-panel"`）。既清晰标明组件角色，也给样式与运行态断言提供稳定锚点。
- **离散状态（Enumerated State）**：`data-state="active | inactive | open | closed | checked | unchecked | idle | loading | ready | error"`；方向 `data-orientation="horizontal | vertical"`；主题 `data-theme="light | dark"`；向导阶段 `data-step="0..n"`；动效类型 `data-motion="spatial | fade"`。
- **布尔标志（Presence-Only — 必避坑！）**：
  - **绝对禁止写 `data-invalid="false"` 或 `data-disabled="false"`**！CSS 选择器 `[data-invalid]` 只检查属性是否存在，`"false"` 字符串依然命中！
  - 正确写法：**存在即为真、为假则移除属性**——React 中写 `data-invalid={hasError ? "true" : undefined}`（或 `""`），原生 JS 中写：
    ```ts
    if (hasError) el.dataset.invalid = "true";
    else delete el.dataset.invalid;
    ```
- **ARIA 与 `dataset` 单源同步**：永远从同一个状态变量同时派生 `aria-*` 和 `data-*`（例如 `const active = draft.teamSize === opt.id` 同时驱动 `aria-checked={active}`、`tabIndex={active ? 0 : -1}`、`data-state={active ? "active" : "inactive"}`），杜绝两者漂移。

### 3.2 Tailwind v4 级联与焦点单主权硬规（杜绝样式静默失效与双框撞车）
1. **所有全局 reset 与默认 `:focus-visible` 必须包进 `@layer base { ... }`**，否则未分层样式碾压 Tailwind `@layer utilities` 的 `outline-none`。
2. **自定义状态样式两条安全路线二选一**：
   - 用 Tailwind v4 `@utility` 注册（如 `@utility shadow-thumb { ... }`）后再写 `data-[state=active]:shadow-thumb`；
   - 或直接用标准 CSS 属性选择器 `[data-slot="tab-trigger"][data-state="active"] { ... }`（零编译黑盒、跨栈通用）。
3. **组合输入控件单主权焦点**：`[data-slot="input-group"]` 内层 `<input>` 在同层明确 `outline: none`，外层容器通过 `:has(> input:focus-visible)` 呈现单一键盘焦点环、通过 `:focus-within` 呈现平滑抬升影、通过 `[data-invalid="true"]` 接管错误外观，**绝不出现内层蓝框 + 外层红影撞车**。

---

## 4. 状态完整度矩阵与表单人体工学

| 状态 | 工程要求 | 常见坏味道 |
| :--- | :--- | :--- |
| **Default** | 清晰单主焦点、真实密度、单主动作按钮 | 假指标或无意义占位 |
| **Empty** | 说明为何为空 + 1 个直接行动入口 | 一片空白或仅写“暂无数据” |
| **Loading** | 空间稳定、按钮内联 loading + `aria-busy="true"` + 幂等锁 | 整页白屏或重复提交 |
| **Error** | 人话说明问题 + 明确恢复操作，保留用户已填内容 | 吐原始状态码、清空表单、红蓝双环碰撞 |
| **Hover / Focus / Active** | `@media (hover: hover)` 悬停；单主权 `:focus-visible`；`:active` 微缩放 `0.97` | 触屏粘滞 hover、`outline: none` 无替代、双焦点环 |
| **Disabled** | 明确降低对比与不可点，必要时就近说明原因 | 静默灰掉无解释 |
| **Destructive** | 优先可撤销 Undo；高危不可逆操作用命名清晰的确认对话框 | 轻操作滥弹确认或删后无回旋 |

表单铁律（Vercel WIG）：
- **提交前绝不预禁用 Submit 按钮**，让用户点击即可见清晰行内错误并自动聚焦首个错误字段；请求发出期间禁用 + `aria-busy="true"`；
- **绝不拦截键盘输入或粘贴（`onPaste` + `preventDefault`）**；
- 字段配 `name`、`type`、`autocomplete`（非认证/技术字段用 `autocomplete="off"` + `spellCheck={false}`）、可见外置 `<label>`、移动端输入框 `>= 16px`。

---

## 5. WCAG 2.2 硬底线与 L0 平台去套壳底座

- **对比度**：正文 `>= 4.5:1`，大字/图标/控件边界/焦点环 `>= 3:1`（SC 1.4.3 / 1.4.11）。
- **热区尺寸**：WCAG SC 2.5.8 `>= 24×24 CSS px` 底线；移动端触控人体工学 `>= 44×44px`（小视觉图标通过 `::after` 代理热区解耦）。
- **焦点不可被吸顶/吸底栏完全遮挡**（SC 2.4.11，配 `scroll-margin-top/bottom`）；**拖拽必有单击/键盘替代**（SC 2.5.7）。
- **L0 视口与去套壳**：`<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content">`（严禁 `user-scalable=no`）；使用 `100dvh` 替代裸 `100vh`；`env(safe-area-inset-*)`；`overscroll-behavior: contain`；`-webkit-tap-highlight-color: transparent`；按钮 Chrome 配 `touch-action: manipulation` + `user-select: none`；严禁未转义用户输入拼入 `innerHTML` / `dangerouslySetInnerHTML`。
