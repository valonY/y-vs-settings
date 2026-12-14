# skill-patch

给 skill 做评测、给 skill 的改动把关的 skill。它从目标 skill 的 `evals/` 目录读用例，在隔离的无头会话里分别跑主干版本（baseline）和工作树版本（candidate），比较两者，并专门识破“伪增益”。没有 `evals/` 的 skill，它也能先搭好骨架、带着 agent 把用例写出来，供以后每次改动复用。本文件给人看；agent 读的是 `SKILL.md`。

只能手动输入 `/skill-patch` 启动（耗额度：要跑很多无头会话）。

## 用法

| 命令 | 作用 |
|---|---|
| `/skill-patch status <名字>` | 校验 `evals/`，找出“空跑也能过”的废断言，报告基线是否已测、是否过期，以及用量账本里这个 skill 的真实使用情况。不调用模型 |
| `/skill-patch init <名字>` | 给没有评测的 skill 建 `evals/` 骨架，基线钉在 `origin/main`，再由 agent 按规则写触发用例和任务用例，直到校验通过 |
| `/skill-patch gate <名字>` | 对当前改动走一轮把关：确认基线、只看 dev 用例改 skill、经你同意后跑 candidate、盲评、出裁决、读抽检 |
| `/skill-patch rsi` | 手动开一轮 RSI，修 skill-patch 自己的缺陷 |

跑会话（`run`、`judge`）之前，agent 先算出要开多少个会话、花费上限是多少，告诉你，你同意后才跑：`run` 用同样参数的 `run --plan` 算；`judge` 按对数算（带盲评标准的任务用例 × 模型 × 两个版本都跑过的次数），每对两个会话，每个最多 $0.50。

## 测量基线

`init` 建出的 `baseline.json` 还没测过，`status` 显示 `not measured`；测过之后评测文件或主干上的 skill 又变了，`status` 显示 `STALE`。门控要用当前评测文件、在本次被测模型上测过的基线。可以交给 agent 在 `/skill-patch gate` 第 1 步测，也可以自己在仓库根目录跑脚本（`<名字>` 换成 `gdd`、`conventional-commits` 等）：

```bash
bun ~/.claude/skills/skill-patch/scripts/evals.ts check --dir agents/skills/<名字>
bun ~/.claude/skills/skill-patch/scripts/evals.ts run --plan --dir agents/skills/<名字> --variant baseline --models <模型A>,<模型B> --k 3
bun ~/.claude/skills/skill-patch/scripts/evals.ts run --dir agents/skills/<名字> --variant baseline --models <模型A>,<模型B> --k 3
bun ~/.claude/skills/skill-patch/scripts/evals.ts snapshot --dir agents/skills/<名字> --models <模型A>,<模型B>
```

PowerShell 里把 `~` 写成 `"$HOME/..."`（整段路径加引号）；`bun.ps1` 被拦时用 `bun.cmd`。

- **模型**：`--models` 至少两个（阈值 `min_models`），名字原样交给 `claude --model`，所以写你的 `claude` 认的名字，走 API 网关时就写网关的模型名。之后的 `run --variant candidate`、`gate` 用同一组模型；`judge` 的 `--judge-model` 另选一个不在这组里的。
- **登录和接入**：每个评测会话是一次无头 `claude -p`，只加载项目设置，不读 `~/.claude/settings.json`（其中的 `env`、`apiKeyHelper` 都不生效）；环境变量照常继承，只去掉所在 Claude Code 会话的 `CLAUDE*` 变量（登录和服务商相关的保留）。所以 `claude` 要么已登录，要么接入用的变量（如 `ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_API_KEY`）已经在启动脚本的环境里：在终端自己跑就先 `export`（PowerShell 用 `$env:名字 = "值"`）。开跑前在同一个终端执行 `claude -p "hi" --setting-sources project`，能正常回答再跑。
- **结果目录**：默认 `<系统临时目录>/skill-patch/<名字>`，`--out` 可改。中断后重跑同一条命令，会跳过已记录的运行；`--fresh` 先删掉这个版本的全部运行和盲评结果再跑。某次运行输出 `no result, not recorded`，表示会话没给出结果（没登录、接不上模型、用量到顶等），这次不记录，下次 `run` 会补跑。
- **写入快照**：要保留这次测量时才跑 `snapshot`，它改的是 `evals/baseline.json`。每个模型都要跑全所有用例才写入；有运行破坏隔离则什么都不写。

## `evals/` 目录

```text
<skill>/evals/
  trigger_cases.json   该加载 / 不该加载的用户消息，含字面相近但需求不同的“近似反例”
  task_cases.json      夹具 + 提示 + 预期结果 + 边界条件 + 确定性检查 + 盲评标准
  graders/checks.ts    这个 skill 自己的确定性检查脚本
  graders/rubric.md    盲评裁判的评分标准（J1、J2……）
  baseline.json        主干版本的基准快照：钉住的文件哈希、阈值、实测的通过率
```

每条用例都标 `dev` 或 `holdout`。dev 用例指导改动；holdout 用例决定裁决，改 skill 时不读它们，也不读它们的运行结果。字段说明见 `references/evals-format.md`。

## 评测维度

| 维度 | 怎么量 |
|---|---|
| 触发精准度 | 每条触发用例看会话是否尝试调用 skill（发出指名它的 Skill 工具调用，被拒也算），算 F1；手动 skill 只放反例，用来发现 `disable-model-invocation` 丢失 |
| 结果与过程达标 | 一条任务用例的全部确定性检查都过才算过；检查既看结果（文件、提交、答复），也看过程（问没问你、有没有尝试被禁的命令） |
| 抗随机稳定性 | 每个模型每条用例跑 k 次（默认 3）；增益要超过两倍标准误；“时过时不过”的用例占比上升超过容差（默认 0.15）就判失败（主干上还没有这个 skill 时只报告） |
| 效率 | 每次运行的花费、轮数、token 取中位数，超出容差（默认花费 15%、轮数 20%）就判失败（主干上还没有这个 skill 时只报告） |
| 回归门控 | 和 `baseline.json` 或同目录的 baseline 运行逐用例配对比较；holdout 上任一模型退步超过噪声就判失败 |

判分方式三种：确定性代码断言（内置检查 + `checks.ts`）、LLM 盲评（换位各评一次，两次一致才算赢，否则算平局；裁判模型不能是被测模型）、抽检（按种子随机抽若干对 baseline/candidate，并排列出答复和改动，由 agent 和你核对自动判定）。

## 识破伪增益

| 伪增益 | 怎么识破 |
|---|---|
| 面向测试集打补丁 | holdout 决定裁决；只在 dev 上涨判 UNPROVEN；把用例原文抄进 skill 判失败（`leak`）；把检查要找的字面量新加进 ref 上已有的 skill 判 UNPROVEN（`literal-hint`） |
| 用废断言注水 | 一条用例全部检查都过才算过，多加检查拉不高通过率；空跑也能过的检查判失败（`vacuous`）；dev 用例里两个版本每次都过的检查单独列出（`low-signal`） |
| 改卷子 | 每次运行记下评测文件和所跑 skill 的摘要，只比较当前评测、当前 skill 版本的运行；相对主干删了或改了用例（任何字段，含 dev/holdout 划分）、新增了 holdout 用例、改了 `graders/checks.ts` 或 `rubric.md`、改了阈值或 ref，判 UNPROVEN |
| 沙盒串味、偷看 | 每次运行一个临时夹具，不继承所在 Claude Code 会话的 `CLAUDE*` 环境变量（登录和服务商相关的除外），skill 副本不带 `evals/`，用 `--setting-sources project` 屏蔽你自己的用户设置、skill、hook、权限规则和 CLAUDE.md，禁用 WebFetch/WebSearch；任何指名评测文件、源仓库、结果目录或已部署 skill 的调用都判失败（`isolation`；运行已部署脚本的命令除外） |
| 单模型幸存者偏差 | 增益必须在每个被测模型上都成立，至少 2 个模型；模型或次数不够判 UNPROVEN |

## 裁决

| 裁决 | 含义 |
|---|---|
| `FAIL` | 退步（主干上还没有这个 skill 时，触发只看不该加载的用例）、更不稳定、花费或轮数超出容差（后三项在主干上还没有这个 skill 时只报告）、隔离被破坏、用例泄漏、废断言、评测版本不一致，或必过用例没过。修根因或回退，绝不为了过关削弱用例 |
| `UNPROVEN` | 证据不够：模型不足或某条用例次数不足、跑的是旧版 skill、没有或过期的基线、只在 dev 上涨、新加了检查字面量、相对主干删改了用例或新增了 holdout 用例、改了 `graders/checks.ts` 或 `rubric.md`、改了阈值或 ref。agent 说明缺什么，由你决定要不要花额度补 |
| `IMPROVED` | 每个模型在 holdout 的任务或触发上都涨过噪声，且至少比较了两条用例（主干上还没有这个 skill 时只看任务），且没有失败或待证（UNPROVEN）标记 |
| `NEUTRAL` | 没退步，也没证明变好；适合“不应改变行为”的修复 |

抽检或标记里出现过的 holdout 用例算“用掉了”：这一轮里 skill 不再改；之后要再改，先在单独一步里把这个用例改成 dev，并补一条新的 holdout 用例顶替它。

## 和 RSI、用量账本的关系

- **RSI → 回归用例**：某个 skill 的 RSI 条目结掉后，能在夹具里复现的，写成一条 `source: "OD-<n>"` 的 dev 任务用例；先单独提交评测改动，在 baseline 上跑出失败，再修 skill，用 `gate --require <用例>` 要求它每次都过。
- **RSI 轮里的把关**：带 `evals/` 的 skill 的 RSI 轮写入改动后，agent 会提醒提交前可以用 `/skill-patch gate` 测一下这次改动（耗额度，由你决定）。
- **用量账本**：每次 gate、snapshot、init 后静默记一行 `--skill skill-patch`，事件里带 `evalusd=`。无头会话是独立进程，不在本会话的转录里，所以评测花费只能从脚本输出写进事件。`status` 还会从账本读出被测 skill 的真实运行情况。
- **自身 RSI**：skill-patch 自己出错（把后来证明更差的改动放过去、漏掉伪增益、或拦下了其实没问题的改动）也会静默记进自己的队列，`/skill-patch rsi` 开一轮修。

## 文件结构

```text
skill-patch/
├── SKILL.md                  agent 读的流程
├── README.md                 本文件
├── references/
│   └── evals-format.md       evals/ 各文件的字段说明
└── scripts/
    ├── evals.ts              命令入口：init / check / run / judge / gate / snapshot
    ├── cases.ts              评测文件的结构与校验
    ├── sandbox.ts            隔离的无头会话、夹具、隔离扫描
    ├── grade.ts              确定性检查与空跑（废断言）检测
    ├── judge.ts              换位盲评
    ├── gate.ts               配对比较、稳定性、效率、伪增益审计、裁决
    ├── report.ts             report.md、spot-check.md、gate.json
    └── grader-kit.ts         各 skill 的 checks.ts 引用的接口
```

## 当前评测覆盖

| skill | 有 `evals/` | 说明 |
|---|---|---|
| `gdd` | 是 | 自动加载、触发面宽，触发精准度最要紧；主干上还没有它，基线是“不带 skill” |
| `conventional-commits` | 是 | 自动加载，结果可以用 git 日志确定性地判 |
| `review-full` | 是 | 手动 skill：触发用例只放反例；任务用例用埋好的缺陷判找没找到、有没有误报 |
| 其他 | 否 | 需要时用 `/skill-patch init <名字>` 补 |
