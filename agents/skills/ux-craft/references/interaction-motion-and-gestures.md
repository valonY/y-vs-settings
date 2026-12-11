# Interaction Design, Motion Physics & Silky Component Choreography

本手册整合 Emil Kowalski（`emil-design-eng` / *animations.dev* / Sonner / Vaul）、Rauno Freiberg（*Invisible Details of Interaction Design*）、Apple WWDC18/23、Google Material 3 Expressive 与 `app-craft-pro` 物理手感精华。核心铁律：**速度与丝滑感优先，GPU 合成层优先，高频操作零阻塞。**

---

## 1. 动效决策四问（Emil Kowalski Animation Decision Framework）

写任何一行动画代码前，必须按顺序回答 4 个问题：

1. **它该不该动？（操作频率决定一切）**
   - **每天 100+ 次 / 键盘快捷键触发**（如命令面板、键盘列表上下移动）：**零动画**（Raycast 原则：动画会让高频动作显得迟钝）；
   - **每天几十次**（常规 Hover、表单切换）：极克制或极速（`100–160ms`）；
   - **偶发操作**（分段切换、步骤切换、下拉菜单、弹窗、Toast）：标准克制动效（`160–240ms`）；
   - **极少/首次操作**（部署完成确认、首次引导）：允许一次精心编排的轻盈点缀。
2. **动效的业务目的是什么？** 空间连续性 / 状态变化指示 / 触觉确认 / 防生硬闪跳——仅因“好看”且高频出现就删掉。
3. **选什么缓动曲线？（严禁对 UI 使用 `ease-in`！）**
   - `ease-in` 起步慢，恰好在人眼最专注的前 50ms 显得拖沓；**所有 UI 入场与控件响应一律用自定义强 `ease-out`**；
   - 屏内元素位移/滑块移动可用强 `ease-out` 或强 `ease-in-out`；颜色/透明渐变用 `ease`；匀速进度用 `linear`：
   ```css
   :root {
     /* Emil Kowalski 经典强缓出：起步极快、落位如丝绸收尾 */
     --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
     /* 屏内大位移/形变 */
     --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
     /* iOS 抽屉曲线 */
     --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
   }
   ```
4. **时长上限**：普通 UI 交互严控在 **`< 300ms`**（按钮按压 `100–160ms`、Tooltip/小浮窗 `125–180ms`、分段滑块/下拉菜单 `180–240ms`、抽屉/弹窗 `200–350ms`；退出应略快于入场）。

---

## 2. 丝滑分段控件（Segmented Control）与 Tab 切换黄金配方

> **社区血泪教训（`emil-design-eng` 实证）**：Motion（Framer Motion）的 `layout` / `layoutId` 共享布局动画在**所有版本均运行在 JS 主线程**。Vercel 控制台曾因 Tab 使用 `layoutId` 在页面渲染期丢帧，最终切换回 **GPU 合成层 CSS `transform` / `clip-path`** 彻底解决。并且 `layoutId` 混用 CSS 类圆角（如 `rounded-lg`）或嵌在父级位移动画内时，FLIP `scaleX` 投影极易引发圆角变形与卡顿感！

### 2.1 等宽分段控件（如 3 档团队规模）：纯 GPU `translate3d` 滑块（首选）
零 JS 测量、零圆角拉伸、120fps 合成层运行、**中途连点 100% 可无缝打断重定向**：

```css
[data-slot="segmented-control"] {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--seg-count, 3), minmax(0, 1fr));
  padding: 4px;
  border-radius: 12px;
  background: var(--surface-well);
  box-shadow: var(--shadow-track);
}
[data-slot="segmented-thumb"] {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc((100% - 8px) / var(--seg-count, 3));
  border-radius: 8px; /* Concentric: 12 - 4 = 8px */
  background: var(--surface-1);
  box-shadow: var(--shadow-thumb);
  transform: translate3d(calc(var(--active-index, 0) * 100%), 0, 0);
  transition: transform 220ms var(--ease-out);
  pointer-events: none;
}
[data-slot="segmented-item"] {
  position: relative;
  z-index: 1;
  font-weight: 500; /* 恒定字重：切态只变 color，绝不切 500→600 引起文字宽度瞬跳 */
  color: var(--ink-3);
  transition: color 180ms ease;
}
[data-slot="segmented-item"][data-state="active"] {
  color: var(--ink-1);
}
```

### 2.2 不等宽 Tab 栏（如 `TOML | package.json | CLI`）：两种零变形丝滑方案
1. **方案 A · 测量 + GPU `translate3d` + `width` 或 `clip-path: inset(...)`（Emil Kowalski 招牌技法）**：
   - **Emil 双层 `clip-path: inset()`**：复制一份视觉上高亮激活的 Tab 层（`aria-hidden="true"`, `pointer-events: none`）叠在原 Tab 栏正上方，用 `clip-path: inset(0px rightPx 0px leftPx round 8px)` + `transition: clip-path 220ms var(--ease-out)` 滑过——滑块边界扫过文字的瞬间连文字颜色都像液体一样逐像素同步切换，**丝滑度天花板**！
   - 若要让滑块自带外部 `box-shadow`（注意 `clip-path` 会裁掉外部投影），则使用一个独立的 `[data-slot="tabs-indicator"]` 层，读取选中按钮 `offsetLeft` / `offsetWidth`，以 `transform: translate3d(x, 0, 0)` + `width`（首帧不动画防页面初次加载滑入，交互后 `transition: transform 220ms var(--ease-out), width 220ms var(--ease-out)`）呈现柔和阴影胶囊，同时保持文字 `font-weight: 500` 恒定不变。
2. **若确需使用 Motion `layoutId`**：必须用 `<LayoutGroup id="...">` 作用域隔离、脱离父级 `transform` 容器、内联声明 `style={{ borderRadius: 8 }}` 触发自动圆角逆校正，并采用流畅柔和参数 `{ type: "spring", visualDuration: 0.24, bounce: 0.08 }`（切忌高刚度高阻尼发死）。

---

## 3. 通用微交互与性能铁律

1. **按压触觉反馈**：所有可点击按钮配 `:active { transform: scale(0.97); }`（`transition: transform 150ms var(--ease-out)`，绝不低于 `0.95`）。
2. **禁止从 `scale(0)` 入场**：卡片/浮窗/下拉菜单从 `scale(0.95)` + `opacity: 0` 起步；Popover/Dropdown 必须设触发点对齐的 `transform-origin`（居中 Modal 除外）。
3. **悬停态防触屏粘滞**：所有纯视觉 `:hover` 抬升或缩放动效必须包在 `@media (hover: hover) and (pointer: fine)` 中，防止手机轻点后悬停态卡死。
4. **Tooltip 首慢续快**：首次悬浮延迟 `300–400ms` 防误触；同组连续切换时跳过延迟与过渡（`data-instant` 设为 `0ms`）。
5. **用 CSS Transition / `@starting-style` 替代 Keyframes**：高频可中断 UI（Toast、抽屉、滑块、展开区）用 CSS transitions 实现天然可中断重定向；`@keyframes` 中途重触发会生硬归零。
6. **避免高频更新父容器 CSS 变量**：拖拽/跟手交互时绝不在大容器上每帧 `setProperty('--y', ...)`（会触发全部子节点样式重算），直接修改目标元素的 `element.style.transform`。
7. **仅动合成层属性**：严禁 `transition: all`；优先 `transform`、`opacity`、`clip-path`（必要时可搭配极轻 `filter: blur(2px)` 掩盖文字交叉淡入重影，且 blur `< 20px`）。

---

## 4. 弹簧物理引擎（Spatial vs Effects + JS 级防晕与休眠）

用于**真正需要手势惯性/可中断拖拽**的场景（抽屉、侧滑返回、拖拽排序）：
- **Material 3 Expressive 双类分工**：**Spatial Springs**（位移/缩放，可带极克制回弹）；**Effects Springs**（颜色/透明度，必须临界阻尼零过冲）；
- **JS 级 `prefers-reduced-motion` 短路** + **收敛后自动停 `requestAnimationFrame`** + **`IntersectionObserver` / `visibilitychange` 离屏与切后台休眠**（绝不空转 rAF）。

```ts
export const SPRING_PRESETS = {
  effectsSmooth: { stiffness: 300, damping: 35 },
  spatialSmooth: { stiffness: 320, damping: 30 },
  spatialSnappy: { stiffness: 380, damping: 32 },
} as const;

export function projectVelocity(velocityPxPerSec: number, decelerationRate = 0.998): number {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

export function rubberBand(delta: number, maxSpan = 140, coefficient = 0.55): number {
  const sign = delta < 0 ? -1 : 1;
  const distance = Math.abs(delta);
  return sign * (1 - 1 / ((distance * coefficient) / maxSpan + 1)) * maxSpan;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
```

---

## 5. 动态多步流程编排（Setup 向导 / 异步交互 / 实时联动）

1. **方向感知与可打断回退**：多步切换采用轻位移（`±14–18px` + `opacity`，`180–220ms var(--ease-out)`）；随时允许中途回退，**完整保留用户草稿**。
2. **条件分支平滑展开**：React 用 `AnimatePresence` / CSS 用 `grid-template-rows: 0fr → 1fr` + `opacity` 平滑过渡，无瞬闪。
3. **异步校验与分阶段提交**：防抖 `250–320ms` + 请求序号/`AbortController` 竞态丢弃；提交中展示清晰阶段进度，支持失败就地重试且不清空输入；状态变更走 `aria-live="polite"` + 焦点有序迁移。

---

## 6. 有意识的 `prefers-reduced-motion`（保状态、去位移）

遵循 `emil-design-eng` 与 `impeccable/audit.md`：**减弱动态不是粗暴全局 `0.01ms` 抹杀一切反馈**——去除大位移、缩放与晃动动画，**保留短促轻柔的 `opacity` / `color` 过渡（如 `120ms ease`）** 以维持状态可感知性；同时短路 JS 物理与 WebGL 循环：

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    scroll-behavior: auto !important;
  }
  [data-motion="spatial"] {
    transition-duration: 0.01ms !important;
    animation: none !important;
  }
  [data-motion="fade"] {
    transition-property: opacity, color, background-color !important;
    transition-duration: 120ms !important;
    animation-duration: 120ms !important;
  }
}
```
