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
| `/ux-craft build <需求>` | Build：新页面、新界面或主要组件，也包括照截图或现有页面重做。重做时先列参考清单，再写 5 行设计简报，加载路由表里所有匹配的 reference，然后实现，最后按“验证”一节核对。新建 Web 应用或页面时，先出一个双击就能打开的静态 HTML 预览，你确认后再做 SPA |
| `/ux-craft polish <文件>` | Polish：在现有设计系统上做小范围修整。只改你点名的组件，只对改过的文件跑静态审计 |
| `/ux-craft review <目录或文件>` | Review：只读评审。输出 `file:line` 问题清单，并列出没验证到的部分 |
| `/ux-craft rsi` | 开一轮 RSI：处理本 skill 记录最多的自身缺陷条目，改动经你批准后写入（见下文“RSI 自进化”） |
| 在需求里写“不要测试” | 静态审计和浏览器检查都不跑，只读源码，并说明哪些没跑 |

## 默认值与优先级

- **你的需求、项目品牌和现有设计系统优先。** 本 skill 的审美默认值包括配色、具体色值、阴影配方、字阶，以及它默认避开的装饰写法。这些默认值只在新建项目、且三者都没有时才生效；即便这样，只要简报第 2 行写明理由（用户群、领域、任务），也可以换成更合适的做法，没写理由就沿用默认值。
- **以下几项不是默认值，始终要守：**
  - 无障碍（WCAG 2.2 AA）
  - 安全的 DOM 写法（不直接写 `innerHTML`）
  - ARIA、`tabIndex`、`dataset` 契约
  - Tailwind v4 的层叠规则
  - 新增依赖前先确认（新建 SPA 的默认技术栈已算你点名；你明确要拖拽布局又没指定库时用 `react-grid-layout`，同样不再问）
  - 所有圆角用连续曲率（`corner-shape: squircle`）
  - 分支任务用右侧抽屉、居中弹窗只用于高风险确认、阻断警告和 1–2 个字段的小操作
  - 导航：顶部导航栏默认 sticky（除非开发者要求不要）；页面没有顶部导航栏就不做左侧栏，左侧栏只用来给某个栏目再分类；左侧栏必须能收起成图标栏，切换按钮带 `aria-expanded` 和 `aria-controls`，每项保留隐藏文字并带 tooltip
- **项目已有设计系统时就沿用它，不换皮。** 设计系统包括设计 token、组件库（Radix、Base UI、React Aria、MUI、AntD、shadcn/ui、SwiftUI 或 Compose 主题）和品牌样式。
- **照截图或现有页面重做时，先列参考清单。** 清单写明参考里的面板排布、每个面板的字段和顺序、标签、图标、数据格式、品牌色。接着写**操作映射表**，每个操作一行：`操作 | 参考里在哪 | 新位置（所在区域的主按钮、常驻在它作用的对象旁边，或放进哪个菜单） | 保留，或改了：原因`，按"操作层级"规则排。两份都在写代码前写完。参考图在桌面上的顶部占了不止一行时，先把归类收纳后的布局（哪些常驻、其余放进哪个菜单）给你看，问过你再写代码；没人可问时（子代理或无人值守）直接按收纳后的布局做，并在报告里写明。它们就是现有设计系统：每一项和每个操作都保留，除非你要求改；只把敏感值（人名、公司名、账号、个人证件号）换成格式相同的示例数据，标签、列名和产品术语照原样保留。

## 设计简报（Build）

新建页面或主要界面前，先写 5 行，写的是这个页面自己的决定。某一行完全沿用默认值时直接写 `defaults`，不要照抄默认内容；第 2 行、第 3 行里的操作部分、第 5 行要采集的状态必须写具体。

1. **模式、表面和技术栈。**
   - 界面类型：Operate（工具、后台）、Read（阅读）、Persuade（营销）、Experience（体验）。
   - 表面风格：沿用现有设计系统；默认用干净画布加真实阴影（True Shadow-First）；毛玻璃（Clear Optical Glass）要你明确要求才用；也可以自定风格，理由写在第 2 行；或者用平台原生风格。
   - 视口；技术栈（沿用现有的，新建 SPA 用默认技术栈，并写明其中要选的项，比如 Jotai 还是 Zustand）；以及要用哪些库。
2. **用户任务与方向。** 写清谁在用、最常做的 3 件事、每件事需要什么能力（比如挑选列、调列宽、筛选，排布面板，刷新后保留这些设置）。Operate 界面还要写清每件事要同时看到哪些字段才能做判断。配色要克制，并点名 3 个要避开的常见套路；重做时，参考清单里的内容照留。
3. **间距、操作与表面。** 每个区域只有一个填充主按钮，写清哪些操作常驻、哪些放进哪个菜单（重做时引用操作映射表），以及桌面和 393px 下顶部各占几行；4/8px 节奏，不做卡片套卡片，嵌套圆角同心，用多层漫射阴影，不用 `0 0 0 1px` 冒充边框。
4. **动效与流程。** 只动 `transform`、`opacity`、`clip-path`，时长 300ms 以内，不用 `ease-in`。流程可以中途打断，并照顾减弱动态的偏好。
5. **ARIA、`tabIndex`、`dataset` 和验证计划。**

写代码前，把简报（重做时连同参考清单和操作映射表）存成 `ux-brief.md`，放在会话的 scratchpad 目录，没有就放系统临时目录；除非你要求，不放进项目。决定有变就同步更新；审查代理会从这个文件里引用原文。

## 静态预览与默认 SPA 架构

新建 Web 应用或页面时，Build 分两步：先出静态 HTML 预览，你确认后再做 SPA。你说跳过就直接做 SPA；只要预览时，预览就是交付物。改现有界面（Polish）和原生端不出预览。

**静态预览**
- 只有一个 `.html` 文件，CSS 和脚本都内联。不用 `type="module"`、CDN、网络字体和 `fetch`，断网时双击也能打开。
- 假数据内联，字段和格式与将来的接口一致，行数够滚动、筛选。
- 操作映射表里的每个操作都要能在假数据上真实生效，没有点了没反应的按钮。需要真实系统的步骤（上传、登录、外部服务），走完界面后提示"这一步是模拟的"。
- 拖拽、缩放、放大、选列、视图保存、浮层、键盘操作、动效、1024px 和 393px 布局，都按所用 reference 做出来。
- 页面底角有一个"Preview"浮动按钮，可以把页面切到简报第 5 行列出的每种状态（空、加载、错误、超长文本等）。所选状态写进地址的 hash（`#state=empty`），链接直接打开这个状态。这个按钮不属于产品，SPA 里不带。
- 存在你指定的目录，否则放工作目录，文件名 `<页面>-preview.html`，并给出绝对路径。没人可问时，做完预览就停下汇报。
- 你确认后，预览就是 SPA 的参考：参考清单、操作映射表、状态和交互都照搬，要改先问你。

**默认 SPA 技术栈**（你的需求、项目的 AGENTS.md 或架构文档、现有代码库优先；简报第 1 行写明用的技术栈、要选的项和改动理由）

| 用途 | 包 |
| :--- | :--- |
| 构建与开发服务 | `vite` 8 及以上 + `@vitejs/plugin-react` |
| 界面 | `react`、`react-dom` |
| 语言 | `typescript` 7 及以上，`strict`，用 `tsc --noEmit` 做类型检查 |
| 路由与 URL 状态 | `@tanstack/react-router` + `@tanstack/router-plugin`（文件路由、类型化的 search params） |
| 服务端数据 | `@tanstack/react-query` |
| 客户端状态 | `jotai` 或 `zustand`，每个项目只用其中一个，写在简报第 1 行 |
| 样式 | `tailwindcss` 4 及以上 + `@tailwindcss/vite` |
| 组件 | `shadcn` CLI，基于上面的 Tailwind（含 CLI 自带的依赖） |
| 表单 | `react-hook-form` |
| 动效 | `motion`（`motion/react`），根节点包 `<MotionConfig reducedMotion="user">` |
| 着色器效果 | `shaders`（`shaders/react`），只用在营销和体验类页面 |
| Lint 与格式化 | `oxlint`、`oxfmt` |

- 每个包都装 npm 的 `latest` 标签，不用 alpha、beta、rc、next、canary 等预发布版本；安装前用 `npm view <包> dist-tags` 查。`latest` 低于表里的最低版本时停下汇报。`oxfmt` 是你特批的例外：官方仍标 beta（0.x）也照装它的 `latest`。
- 这张表已算你点名了这些包，新建 SPA 时直接装，不用再问；其他包仍要先确认。
- 目录：`routes/` 只读参数、组装功能；`features/<功能>/` 放组件、`api.ts`（请求函数、query key 工厂、query 和 mutation hook）、`state.ts`、`types.ts`，对外只暴露 `index.ts`；`components/ui/` 放 shadcn 组件；`components/` 放共享组件；`lib/` 放工具函数；`mocks/` 放还没有后端时的假数据。
- 依赖方向：`routes` → `features` → `components/ui`、`components`、`lib`；功能之间只经 `index.ts` 互相引用。
- 每类状态只有一个归处：服务端数据只放 TanStack Query；筛选、排序、分页、选中记录、打开的抽屉、放大的卡片放进路由 search params；布局、列设置、保存的视图、主题放 Jotai 或 Zustand 并持久化；单个组件的临时状态用 `useState`；表单用 React Hook Form。
- 组件只调本功能的 hook，不直接 `fetch`。还没有后端时，`api.ts` 带一点延迟去读 `mocks/`，换真实接口时只改 `api.ts`。
- 滚动容器（表格面板、列表、抽屉内容、菜单、侧栏）默认用 shadcn 的 `ScrollArea`，各平台滚动条外观一致；你明确要求用原生滚动条时才回退。整页自身的滚动和 `<textarea>` 这类原生控件保持原生。
- 不用 `any`；接口返回、search params、`localStorage` 这些外部数据在入口处校验。
- 收尾：`tsc --noEmit`、`oxlint`、`oxfmt --check`、`vite build` 都通过，再做静态审计和运行态检查。

## 六个支柱

1. **视觉层次与留白**：Operate 类界面除了精确、克制、顺手，还要让用户自己决定看什么、怎么看，并记住这些选择。信息层级：一件事做判断时要一起看的内容，不滚动、不点击、不配置就同时可见；没有任务用到的空间让给数据，字号层级不降。操作层级：按钮按作用对象分组、放在对象旁边，每个区域最多一个实心主按钮，不常用的收进带文字的菜单，首个内容上方的顶部区域在桌面上只占一行，窄于 1024px 时最多两行；放不下的按使用频率先收进菜单。用字重和墨色分出 4 个层级，4/8px 节奏，外层留白大于内层，嵌套圆角同心，光学对齐。
   - **导航**（只有你或开发者能豁免）：
     - 品牌、顶层栏目、搜索和账号菜单放在顶部导航栏（`<header>` 里放 `<nav aria-label="Main">`），桌面上只占一行。它默认 sticky（`position: sticky; top: 0`，或只有内容区滚动的应用外壳），除非开发者要求它随页面滚走；背景不透明、层级高于内容，`scroll-padding-top` 设为它的高度，避免聚焦或跳转的目标被它挡住；内容滚到它下面时才显示底部阴影或细线。
     - 只有页面已经有顶部导航栏、而当前栏目还要再分类（子页面、文件夹、保存的视图）时，才做左侧栏。没有顶部导航栏时，把栏目放进顶部导航栏，不做左侧栏。重做时参考图只有侧栏没有顶栏，就把顶层条目移到顶栏，侧栏只留二级分类，每次移动都记在操作映射表里。
     - 左侧栏放在顶栏下方：`position: sticky; top: <顶栏高度>; height: calc(100dvh - <顶栏高度>)`，自己滚动。
     - 侧栏头部放一个切换按钮，两种状态下位置不变；带 `aria-expanded`、指向侧栏的 `aria-controls`，名字固定（如 "Sidebar"），tooltip 写动作和快捷键。
     - Ctrl+B（macOS 上 ⌘B）也能切换，但在输入框、富文本和 `contenteditable` 里不触发；点击侧栏内侧边缘也能切换。
     - 收起后是 48–64px 的图标栏，每项点击区至少 40×40px，图标在两种状态下横向位置不变。每项的文字留在 DOM 里，用 `sr-only` 隐藏，不用 `display: none`。
     - 悬停或键盘聚焦时，图标右侧出现同名 tooltip：首次悬停等 300–400ms，沿图标栏移动时立即出现；Esc 可关，指针能移上去不消失；渲染在顶层（`popover="manual"`）避免被裁掉。
     - 当前页带 `aria-current="page"`，两种状态都有明显的选中样式；数字角标收起后变成小圆点，数字放进 tooltip 和可访问名称。
     - 有子项的条目：展开时是折叠区（`aria-expanded`）；收起时向右弹出子菜单，Enter、空格或右方向键打开，Esc 或左方向键关闭并把焦点还给父项。
     - "Main" 这个名字留给顶栏的 `<nav>`；侧栏的 `<nav>` 按所属栏目命名（如 "Orders sections"）。换页的条目用带真实地址的 `<a href>`。
     - 不对 `width` 或 `grid-template-columns` 做过渡；切换时一步到位，或在支持的浏览器里用 `document.startViewTransition` 过渡；减弱动态时一步到位。
     - 收起状态按用户保存，并在首次绘制前生效，刷新不闪。
     - 窄于 1024px 时默认收起；窄于 768px 时改成从顶栏菜单按钮打开的左侧模态抽屉，导航后自动关闭。顶栏在所有宽度都保持 sticky，放不下的栏目收进它的菜单。
2. **表面与材质**：新建项目默认用多层漫射投影，输入框做浅内凹，聚焦态和报错态各由一个元素负责。深色模式默认用石墨色，不用近黑。`forced-colors` 下恢复边框。毛玻璃要你明确要求才用。所有圆角都用连续曲率：在基础层统一加 `corner-shape: squircle`，真正的圆（头像、单选点、状态点、加载圈）标 `data-shape="circle"` 保持正圆；不用 `clip-path` 或 `mask` 伪造。
3. **动效与库选型**：先决定该不该动。合成层动画，分段控件和 Tab 滑块走 GPU，并照顾减弱动态的偏好。新增 npm 包按依赖确认规则处理（`library-selection.md` §1）。
4. **ARIA、`tabIndex`、`dataset` 和 Tailwind v4**：优先原生 HTML，组件的 `aria-*` 要齐，复合组件用 roving `tabIndex`，禁止 `tabIndex > 0`。布尔型 `data-*` 只看有没有、不写 `="false"`。全局样式放进 `@layer base`。
5. **状态、表单与 WCAG 2.2**：界面能到达的每种状态都要覆盖，包括空、加载、错误、禁用、破坏性操作。数据视图还要分清单元格空值、整个集合为空、筛选后无匹配和加载出错，当前视图写进 URL，并在刷新后保留用户的视图设置。不提前禁用提交按钮，不拦粘贴，对比度、点击区域和焦点都达标。反馈与可发现性：每次点击立刻有反应，超过约 400ms 就在操作处显示进度，大概率成功的修改先显示结果、失败时回滚或给撤销；完成任务需要的操作不能只靠悬停、右键或手势才出现；每个状态都给下一步；未保存的修改不会丢；日期和数字按地区格式显示。浮层：新建或编辑（超过 2 个字段）、详情预览、高级筛选、属性配置这类分支任务用右侧抽屉，顶栏和底部操作栏固定、中间单独滚动；居中弹窗只用于高风险确认、必须阻断的警告和 1–2 个字段的小操作；卡片放大查看用全视图浮层（四周留约 24px 的模态窗，内容和状态不变），不在网格里铺满挤开其他卡片；同一时间只开一层浮层。
6. **界面文案**：不把内部设计术语写进界面，不放编造的数字和占位文本。报错要写清哪里错了、怎么改。

## 验证

- **静态审计（`ux-audit.ts`）**：只读，不改文件。
  - 它检查不安全的 DOM 写法、WCAG 和基础卫生项、Tailwind v4 的层叠问题（`UX-TW4-01`、`UX-TW4-02`）、伪边框阴影（`UX-SHD-01`）、正数 `tabindex`（`UX-A11Y-07`）、`aria-hidden` 包住可聚焦元素（`UX-A11Y-08`）、悬空的 ARIA 引用（`UX-A11Y-09`）、`data-*="false"`（`UX-DATA-01`）、过慢或会引起重排的动效，以及泄露到界面上的内部术语。
  - Review 只报告不修。其他模式只修你这次新建或改过的代码里的问题，或按停止条件有意保留；其他的报告给你。最后一次改代码之后要再跑一遍，只有这次结果才算数。
- **运行态检查（浏览器加 `ux-runtime-eval.ts`）**：
  - 有能跑的 Web 或 PWA 地址、你也没禁止验证时才做。优先用 `ego-browser`；没有它时，用当前会话里任何能在页面里执行 JavaScript 并截图的浏览器工具，步骤不变。两者都没有就跳过，并在报告里说明运行态和截图检查没做。
  - 必拍浅色桌面。界面有、且这次改动涉及的状态也要拍：报错聚焦、组合输入框聚焦、Tab 或分段切换、收起的侧栏、深色、393px 移动端、卡片拖拽进行中。
  - 用评估脚本打分。点击区域把能激活控件的 `<label>` 算进去（包住控件的，或同一行挨着的）。采集脚本在有焦点的状态里测焦点有没有被遮挡（`RT-A11Y-05`）；从同一页面的第二次调用起，它记录未捕获的错误和未处理的 Promise 拒绝（`RT-RUN-01`），页面加载时的错误和 `console.error` 要靠能读控制台的浏览器工具补进去。所有状态都没有这两项数据时，列在 "Not checked" 下。滑块位移（`RT-MOT-01`）只在采集数据带 `motionChecks` 时才检查；深色层差（`RT-THM-02`）按 `[data-slot="sheet"]`、`[data-slot="card"]`、`main > section` 的顺序找第一个背景不透明的元素，找不到就不检查。至少半屏宽的容器用 `overflow-x: hidden` 或 `clip` 剪掉自己的横向溢出时，报 `RT-LAY-02` 警告。浏览器支持 `corner-shape` 时，可见的圆角元素（真正的圆除外）不是 squircle 就报 `RT-SHP-01`；不支持时列在 "Not checked" 下。每个状态还会输出一行顶部信息：内容从多高开始、上面的控件排成几行、有哪些控件。首个内容上方的控件在桌面（视口宽至少 1024px）超过一行、更窄时超过两行（`role="tablist"` 的 Tab 栏不算一行），或一组控件折到了第二行，报 `RT-CMD-01` 错误；同一区域（顶栏、底栏、工具栏、section、弹窗、卡片及其头尾、表格行、表单）里有不止一个填充按钮，报 `RT-CMD-02` 警告，选中的 Tab、开关和菜单项不算，拆分按钮算一个。视口宽至少 768px 时，贴着左边、高度至少半屏的面板如果没有带 `aria-expanded` 且 `aria-controls` 指向它的按钮，报 `RT-NAV-01` 错误；它的导航区没有 `aria-label` 或 `aria-labelledby`，或者在 96px 宽以内（收起状态）时有链接或按钮没有可访问名称，报 `RT-NAV-02` 错误。有这样的左侧栏、页面却没有顶部导航栏，报 `RT-NAV-03` 错误；顶部导航栏既不是 sticky 也不是 fixed、会随页面滚走，报 `RT-NAV-04` 错误。tooltip 的行为脚本测不到，要人工检查。没跑的检查列在 "Not checked" 下，报告里写“没跑”，不算通过。
  - 逐张看截图。再在浏览器里把简报第 2 行的每件事、以及加载的 reference 里列出的每项验收任务逐步走一遍：分别以第一次用的人和常用的人的视角，每一步问用户会不会想到这么做、能不能看到这个操作、能不能把操作和结果对上、做完能不能看到结果，任何一个答“否”就是问题。再按尼尔森 10 条启发式扫一遍。每个问题标 P0（阻断任务）、P1（很难或容易出错）、P2（有绕行办法）、P3（纯打磨）。能开子代理时，这一步交给一个没参与构建的新代理做，只给它 `ux-brief.md` 的路径、页面地址和截图路径；开不了就在报告里写明是自评。重做时，把参考图和同视口截图放在一起看，清单里每一项标成保留、改了（按你的要求或按操作层级）或漏了，漏了就是问题。
- **停止条件**（Review 只报告不修）：需求范围内的问题先修 P0 和 P1，修完后再采集、评估一轮。两种问题可以保留：一是这条发现不适用（比如脚本误报），要附上能证明的代码位置或测量结果；二是修了会违背你的需求、品牌或设计系统，或者妨碍简报第 2 行的某件事，这种有意保留不能用在上面列为"始终要守"的几项上。两种都要在报告里写明保留和原因。第二轮仍不过的问题，以及需求范围外的问题，都写进报告，不再循环。
- **报告**：静态、运行态、截图和没验证的部分分开写。只有在最后一次改动之后跑的结果才算数，否则写成没验证。

脚本用法如下。Git Bash 下照原样执行。在 PowerShell 里，路径要写成 `"$HOME/.claude/skills/ux-craft/scripts/<脚本>"`；`bun.ps1` 被拦时，用 `bun.cmd`。skill 没装在 `~/.claude/skills/ux-craft` 时，改用 skill 所在目录（`${CLAUDE_SKILL_DIR}`）下的 `scripts/`。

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
│   ├── visual-hierarchy-and-layout.md        界面模式、审美方向、操作层级与顶部高度、sticky 顶栏与二级侧栏、字阶、间距节奏、光学对齐、文案
│   ├── surfaces-and-materials.md             投影令牌、内凹输入框、连续曲率圆角、Tailwind v4 层叠、可选的毛玻璃及降级
│   ├── interaction-motion-and-gestures.md    动效决策、分段控件与 Tab 滑块、弹簧、动态流程、减弱动态
│   ├── library-selection.md                  npm 库选型、新增依赖的确认、性能护栏
│   ├── states-accessibility-and-detox.md     aria-* 矩阵、roving tabIndex、dataset 状态、反馈与响应时间、可发现性、地区格式、WCAG 2.2
│   ├── data-dense-operate.md                 数据表格：选列、拖拽列宽与最小宽度、筛选、排序、空值、视图持久化（默认基线）
│   ├── overlays-drawer-and-modal.md          浮层：抽屉、弹窗与卡片全视图怎么选，抽屉结构、焦点、未保存修改、移动端
│   ├── workspace-layout.md                   卡片与面板工作区（GridStack 手感）：按住卡片头即可拖拽、拖动时其他卡片实时让位并上浮补空、自由缩放、放大用全视图浮层、按断点各存一套布局、布局持久化（默认基线）
│   ├── static-preview.md                     静态 HTML 预览：单文件、双击可开、操作全部可用、状态切换菜单、确认后再做 SPA
│   ├── spa-architecture.md                   默认 SPA 技术栈、目录分层、依赖方向、各类状态的归处、滚动容器、收尾检查
│   ├── native-and-cross-platform.md          SwiftUI、React Native、Flutter 的对应写法与触觉反馈
│   └── runtime-verification.md               浏览器采集步骤（优先 ego-browser）、运行态规则、截图审查、任务走查与 P0–P3 严重度
├── scripts/
│   ├── ux-audit.ts                           静态审计
│   └── ux-runtime-eval.ts                    运行态采集脚本与评估
└── evals/                                    供 /skill-patch 衡量本 skill 改动的评测用例
```

部署目录里另有 `.config/rsi/`，放本 skill 的缺陷队列，不在仓库里。

## 安装与依赖

- **安装位置**：把目录放到 `~/.claude/skills/ux-craft`。用量账本和 RSI 需要 `review-full` 装在 `~/.claude/skills/review-full`。重新部署时保留 `.config/`。
- **必需**：`bun`。两个脚本、用量账本和 RSI 都只用 `bun` 运行，没有 `bun` 时账本和 RSI 静默跳过。
- **可选**：`ego-browser`（skill 和 CLI 都要装），运行态检查优先用它；没有它时改用会话里其他能执行页面 JavaScript 并截图的浏览器工具，都没有才跳过。
