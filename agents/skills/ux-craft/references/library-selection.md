# Library Selection & Ecosystem Fit (Web / React)

本手册指导按真实产品需求挑选前端 UI、动效与图形 npm 生态库，避免“全靠手搓半残组件”与“简单页面硬塞重型引擎”两个极端。

---

## 1. 选型铁律（对接 `AGENTS.md` 依赖门禁）

1. **先查 `package.json`，绝不重复造轮子或双栈混装**：
   - 已有 Radix UI / Base UI / React Aria / MUI / AntD 时，严格复用现有组件库，**禁止**在同一项目里再引入第二套无障碍原语或第二套动效库（如已有 `motion` 不再叠加 `gsap`，除非存在明确的滚动时间轴/SVG 变形刚需）。
2. **新增依赖必须走确认门禁（One-Way Door）**：
   - 除非用户请求中已点名该包（或明确授权选型安装），否则安装任何新 npm 包前必须列出：**精确包名、引入理由、包体/维护代价、以及是否核验过非废弃状态**，经用户确认后再执行安装。
3. **杀鸡不用牛刀**：
   - 纯 CSS 过渡、原生 `<dialog>`/`popover`、单页轻量交互或零依赖单文件原型，优先零外部依赖实现；
   - 当需求涉及复杂 ARIA 焦点/键盘状态机、共享布局弹簧动画、复杂滚动时间轴、虚拟滚动大数据表、或实时 Shader/3D 渲染时，果断选用成熟生态库，绝不手写脆弱替代品。

---

## 2. 按场景选型矩阵

| 场景类别 | 首选库（按现代主流顺序） | 适用触发条件 | 避坑与不适用场景 |
| :--- | :--- | :--- | :--- |
| **组件体系与无障碍原语** | `shadcn/ui`（源码归属仓库；Tailwind v4 下默认 `@base-ui/react`，也支持 `radix-ui` / `@radix-ui/react-*`）<br>`react-aria-components` | 需要 Dialog、Select、Combobox、Popover、Tabs、Switch、Tooltip 等完整键盘导航与 ARIA 语义；需要完全掌控 Shadow-First / 品牌视觉样式 | 不在已有 AntD / MUI / Chakra 的老项目里再套一层 `shadcn/ui` |
| **高频配套微组件** | 图标：`lucide-react` / `@tabler/icons-react`<br>通知：`sonner`<br>命令面板：`cmdk`<br>表格与虚拟列表：`@tanstack/react-table`、`@tanstack/react-virtual` | 标准图标系统、带 Undo 的 Toast 队列、`Cmd/Ctrl K` 指令栏、>100 行数据表或排序筛选 | 仅 3–5 个图标的轻量单页直接内联同线宽 SVG，不必整库引入 |
| **UI 状态与布局动效** | `motion`（原 `framer-motion`，导入 `motion/react`）<br>移动抽屉：`vaul` | React 多步向导（Setup / Onboarding）方向感知切换、共享元素 `layoutId`、条件分支高度平滑过渡、可打断弹簧手势与 `AnimatePresence` 退场 | 仅简单 hover/opacity 切换用原生 CSS；全局必须包 `<MotionConfig reducedMotion="user">` |
| **复杂时间轴与滚动叙事** | `gsap`（含 `ScrollTrigger` / `Flip` / `SplitText` / `MorphSVG`）<br>平滑滚动：`lenis` | 营销着陆页、滚动驱动分镜叙事、多段精确编排时间轴、SVG 路径变形、精细文字拆分入场 | **许可注意**：Webflow 收购后 GSAP 与全插件对商业及客户项目均免费（Standard "No Charge" License），但**非 MIT 开源**，禁止用于构建与 Webflow 竞争的无代码可视化动效编辑器。<br>`lenis` 仅用于展示/品牌页，**慎用于高密度后台、长表单或内嵌多滚动区工具** |
| **轻量 2D Shaders / 流体光效** | 原生 WebGL2 Canvas、`ogl`、`twgl.js` | 品牌 Hero 实时噪点/渐变/流体片元着色器、交互式光场背景、轻量化视觉特效 | 仅需 2D Shader 时绝不为一张片元图引入完整 `three` 引擎；常规 Setup 表单与后台工具默认**不引入** |
| **完整 3D 场景与 WebGL/WebGPU** | `three`（React 栈：`@react-three/fiber` + `@react-three/drei`） | 3D 产品展示、空间数据可视化、交互式硬件/模型预览、创意实验页 | 严禁在常规表单/管理台硬塞 3D 装饰；必须动态懒加载（`React.lazy` / dynamic import）防止拖垮首屏 LCP |

---

## 3. `shadcn/ui` + `motion` 组合的 Shadow-First 落地要点

因为 `shadcn/ui` 组件源码直接落在仓库（如 `src/components/ui/`），非常适合与 `ux-craft` 深度结合：

1. **用 Shadow-First 替换默认硬边框**：将生成组件里的 `border border-input` / `border bg-card` 升级为语义环影 + 多层自然影（例如 `shadow-control` / `shadow-card`），并在 `@media (forced-colors: active)` 保留 `forced-colors:border forced-colors:border-[ButtonText]` 保边。
2. **无障碍原语 + 共享布局动效解耦**：由 Radix / Base UI 管理 `role`、`aria-selected`、键盘方向键与焦点陷阱，由 `motion` 渲染视觉滑块（`layoutId`）和步骤内容进退场（`AnimatePresence`），避免手写状态机破坏无障碍语义。
3. **全局减动效守卫**：React 根部统一包裹 `<MotionConfig reducedMotion="user">`，确保用户开启系统减动效时所有弹簧与位移自动安全降级。

---

## 4. Shaders / WebGL / GSAP 强制性能与无障碍护栏

只要页面引入了 WebGL、Fragment Shader、Three.js 或 GSAP 持续动效，必须同时落齐以下 5 条红线：

1. **DPR 封顶**：`const dpr = Math.min(window.devicePixelRatio || 1, 2);`（防止 3× 视网膜屏像素数暴涨 9 倍卡顿掉帧）。
2. **双路暂停防空转**：
   - `IntersectionObserver`：画布滚出视口立即暂停渲染循环，进入视口再恢复；
   - `document.addEventListener("visibilitychange", ...)`：切后台立即停帧，恢复可见再继续；
   - 组件卸载时必须完整释放（`gl.getExtension("WEBGL_lose_context")` / `renderer.dispose()` / `gsap.context().revert()`）。
3. **减动效降级（`prefers-reduced-motion: reduce`）**：
   - Shader / 3D 场景：只渲染 1 帧静止画面或切换为静态低成本底色，停止持续时间推进（`uTime` 冻结）；
   - GSAP：通过 `gsap.matchMedia()` 注册 `(prefers-reduced-motion: no-preference)`，在减动效模式下跳过滚动视差与复杂入场位移，直接呈终态。
4. **失败与不支持兜底**：监听 `webglcontextlost` 并在创建 WebGL 上下文失败时静默回退到静态 CSS 背景或占位图，绝不白屏或抛未捕获异常。
5. **不抢正文可读性与首屏 LCP**：Shader/WebGL 画布加 `aria-hidden="true"` 与 `pointer-events: none`（非交互背景时），保证上方文字满足 WCAG 2.2 AA `>= 4.5:1` 对比度，且重型 3D 资源通过懒加载延迟到首屏关键内容之后。
