# Runtime Verification & Anti-False-Pass Loop (`ego-browser` + `ux-runtime-eval.ts`)

静态源码扫描（`ux-audit.ts`）只能拦截确定性源码硬伤，无法证明真实渲染对比度、聚焦双环碰撞、激活 Tab 胶囊是否真的渲染出来、滑块是否丝滑位移、或页面是否具备真正的高级感。只要目标界面可在浏览器打开且未被用户禁止验证，必须完整走通「静态初检 → 脏状态采集 → 确定性运行态评估 → 对抗式肉眼审图 → 修复复测」闭环。

---

## 1. `ego-browser` 铁律

- 使用系统已安装的 `ego-browser`（macOS 常见路径 `/Users/kaeo/.local/bin/ego-browser`）；
- **单一 TaskSpace**，复用 `p1`；**全部路径用绝对路径**；仅使用已文档化的 API（`taskSpace`、`page.goto`、`page.snapshot`、`page.screenshot`、`page.click`、`page.evaluate`、`page.cdp`、`task.finish`）；
- 收尾验证（非留给用户预览时）以独立最后一条脚本调用 `await task.finish({ keep: [] })` 关闭。

---

## 2. 必采“脏状态”截图矩阵（杜绝漏拍真实 Bug）

绝不只拍“干净初始态”！对动态交互界面，单次 `ego-browser` 采集必须真实触发并**截屏留证**以下 6 类状态：

1. **初始桌面浅色态（`light-desktop`）**：核验整体高级感、无嵌套卡片、无硬边框、视觉层次与留白呼吸；
2. **报错聚焦态（`error-focused`）**：空提交或非法输入触发校验并自动聚焦错误输入框后**立刻截屏**——专查红蓝双环碰撞、错误表面与恢复提示；
3. **组合输入框聚焦态（`input-focused`）**：真实点击/聚焦带后缀/图标的组合输入框（如 Slug）后**立刻截屏**——专查内层 `<input>` 蓝色竖线截断容器；
4. **分段控件 / Tab 切换态（`tabs-switched`）**：点击切换分段选项与 Tab 面板并采集中帧/终帧滑块位移——专查选中胶囊消失、圆角形变、文字字重抖动与 Roving Tabindex；
5. **桌面深色态（`dark-desktop`）**：专查深色真抬升（无 4 面铁丝白框、无弹窗纯白穿帮、对比度充足）；
6. **移动端 `393×852` 态（`mobile-393`）**：通过 `Emulation.setDeviceMetricsOverride` 切换，专查横向溢出、触控热区 `>= 44px` 与小屏排版。

---

## 3. 确定性运行态评估（`ux-runtime-eval.ts`）

先用 `bun "${CLAUDE_SKILL_DIR}/scripts/ux-runtime-eval.ts" --collector` 导出标准浏览器采集函数，在 `ego-browser` 每个关键态调用 `page.evaluate(collector)`，并写入绝对路径 JSON 后运行：

```bash
bun "${CLAUDE_SKILL_DIR}/scripts/ux-runtime-eval.ts" /abs/path/runtime-capture.json --profile <web|mobile|desktop|glass> --strict
```

评估器除溢出、WCAG 对比度、热区尺寸、无名图标钮、断图、深色白框、降透残余模糊、console 报错外，还强制检测 4 项**反 `false-pass` 运行态契约**：
- **`RT-A11Y-06`（聚焦双环冲突）**：检查当前聚焦 `<input>`/`<textarea>` 是否自身渲染了非零 `outlineWidth` 同时包裹它的 `[data-slot="input-group"]` / `.input-wrap` 也绘制了焦点/错误 `boxShadow`；
- **`RT-ST-01`（激活态视觉不可区分）**：对每个 `[role="tablist"]` / `[role="radiogroup"]` 比对激活项与未激活同级项的 `backgroundColor` / `boxShadow` 计算值及是否存在覆盖其上的可见滑块（`[data-slot="segmented-thumb"]` / `[data-slot="tabs-indicator"]`），若激活 Tab 丢失底块且无滑块则直接报 `ERROR`；
- **`RT-A11Y-07`（DOM 无障碍契约）**：实测 `tabindex > 0`、`aria-hidden="true"` 误包可聚焦元素、悬空 `aria-describedby`/`aria-controls`/`aria-labelledby` IDREF、以及 `tablist`/`radiogroup` Roving `tabindex="0"` 数量不等于 1；
- **`RT-MOT-01`（滑块位移实证）**：当采集包附带 `motionChecks` 时，校验点击切换后滑块几何位置是否产生真实平滑位移（而非零位移硬切）。

---

## 4. 对抗式肉眼审图协议（消除绿灯确认偏误）

**“脚本全绿 ≠ 界面过关”（`impeccable/polish.md`：检测器结果只是缺陷证据，不是质量证明）。** 用 `read_file` 逐张审查全部截图时，必须假设存在 Bug 逐项点检：

1. **边缘与阴影**：一眼看过去看到的是柔和光影与表面层次，还是 1px 死板铁丝框？
2. **聚焦与错误**：报错输入框和组合输入框聚焦时，是否干净无双环、无竖线切割？
3. **激活控件**：每个 Tab / 分段选项 / 选中卡片的激活态是否清晰、居中、无丢底块、无圆角变形？
4. **高级感与去套娃**：是否存在卡片套卡片、标题上方的彩色眉标、空白 `min-h` 断层、满屏廉价饱和蓝或泄露到产品界面的技术评审话术？
5. **眯眼与移动端**：眯眼能否 1 秒认清主焦点与唯一主按钮；`393px` 是否有挤压裁切？

发现任何一项缺陷立即修根因并重拍复核，直到代码、运行态报告、肉眼审图三线全部达标。
