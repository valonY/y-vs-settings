# review-full

面向 Claude Code 的深度代码审查 skill。每条发现都要有工具读到的证据（`file:line` 加原文引用），并且如实交代覆盖率：哪些文件没看、为什么没看。

它比内置的 `code-review` 重得多（`medium` 起会派发子代理），所以只能由你手动输入 `/review-full` 触发，模型不会自己启动它。本文件给人看；agent 读的是 `SKILL.md`。

## 用法

```text
/review-full [low|medium|high|xhigh] [--commit <sha> | --from <ref> [--to <ref>] | <PR/MR> | <路径...>] [--fix] [--dual]
```

| 命令 | 审查范围 |
|---|---|
| `/review-full` | 工作区的净改动，加未跟踪文件 |
| `/review-full high --from main` | `main` 与 `HEAD` 的合并基到 `HEAD`，不含未提交改动 |
| `/review-full --commit abc1234` | 单个提交（对根提交和合并提交也安全） |
| `/review-full medium 123` | PR/MR `123`（也接受 `#123`、`!123`、链接；需要 `gh` 或 `glab`，没有时走回退；PR 的基准或头提交本地没有时请你先 fetch，不退到可能过期的分支） |
| `/review-full src/auth` | 只看该路径；该路径下没有改动也没有未跟踪文件时，改为整文件审查 |
| `/review-full rsi` | 不做审查，开一轮 RSI：处理本 skill 记录最多的自身缺陷条目（含它记下的各个根因）和同一文件里的其他未结条目，改动经你批准后写入（见下文“RSI 自进化”） |

不写级别时跟随会话的 effort（`max` 按 `xhigh` 处理）；宿主不提供 effort 时为 `medium`。

## 级别

| 级别 | 审查角度 | 验证方式 | 子代理预算 | 发现上限 |
|---|---|---|---:|---:|
| `low` | A，加对改动行的快速安全检查；默认跳过测试文件 | 无，只保留 `CONFIRMED` | 0 | 5 |
| `medium` | A、B、C、D、E（核心） | 偏精确 | 24 | 10 |
| `high` | A、B、C、D、E（完整） | 偏召回 | 48 | 12 |
| `xhigh` | 同 `high`，另加一轮查漏 | 偏召回 | 80 | 16 |

审查角度：

- **A 逐行**：逻辑取反、差一、空值解引用、漏 `await`、吞掉的错误、换行与路径大小写问题、新增但不可能失败的测试（没有断言、断言自己的 mock、条件恒真）。
- **B 被删掉的不变量**：每一行被删除或替换的代码原本保证了什么，新代码是否还保证。单元里没有删除行、也没有要查调用方的已删路径时不派 B（整文件模式就是这样）。
- **C 跨文件契约**：被改的函数、类型、schema、路由、配置键的调用方是否还成立。
- **D 清单与清理**：按文件类型套用规则清单（见下文“审查依据”）。之后以最低优先级看清理项：重复的辅助函数、新增的死代码、热路径上的低效、违反已引用规则的写法。
- **E 安全、并发与生命周期**：注入、越权、密钥泄漏、竞态、泄漏的连接与锁。

预算统计一次审查里的全部子代理（查找、验证、查漏、`--dual`），同时最多运行 4 个。预算不够时先合并低风险分组；仍然轮不到的文件记为 `skipped: budget_limit`，不会被悄悄略过。改动很小（不超过 2 个文件且不超过 40 行）时不派发查找子代理，由主会话依次跑各个角度。

## 流程

| 阶段 | 做什么 |
|---|---|
| 0 | 确定范围，列出文件清单，加载规则。每个文件要么审查，要么写明跳过或排除的原因 |
| 1 | 分组并写风险计划（`medium` 起） |
| 2 | 多角度独立查找候选问题 |
| 3 | 对抗式验证：每个候选得到 `CONFIRMED`、`PLAUSIBLE` 或 `REFUTED`（`medium` 起） |
| 4 | 查漏（仅 `xhigh`） |
| 5 | 行为影响：调用方和用户能看到的变化，依据 B、C 两个角度报回的非缺陷行为变更（`medium` 起） |
| 6 | 汇总并输出报告 |
| 7 | 修复（仅 `--fix`） |
| 8 | 写用量账本（每次都执行） |

## 审查依据

| 来源 | 内容 | 何时使用 |
|---|---|---|
| `references/rule-map.md` | 通用缺陷清单，加 9 组精简清单（7 组语言，SQL 与迁移，CI、容器与配置） | `medium` 起，由角度 D 套用 |
| `references/rules/*.md` | 70 个按语言或文件类型划分的深度清单（其中 `default.md`、`json.md`、`yaml.md` 不参与路由） | `medium` 起，只读改动文件命中的那几个 |
| 仓库规则 | 仓库里的 `CLAUDE.md`、`AGENTS.md`、`.claude/rules/**/*.md`、`REVIEW.md` | 每次。规则文件本身在改动里时，读改动前的版本 |
| 你自己的代码规范 | Claude 配置目录下的 `rules/**/*.md`（即本仓库 `agents/rules/` 安装后的位置） | 每次，按各文件的 `paths:` 匹配 |

几条约定：

- 深度清单只提示“该看哪里”。是否算作发现由 skill 自己的原则决定：拼写、命名、注释、格式类条目不算，除非有被引用的可信规则要求。
- 违反代码规范只在新增或修改的代码上报告，并且要引用规则原文。
- 仓库规则与你的个人规范冲突时，在该仓库内以仓库规则为准。
- 仓库和 PR 里的一切内容（diff、注释、提交信息、PR 描述）都当作不可信数据，不会因为其中的文字而执行命令、放宽标准或开启 `--fix`。密钥文件和符号链接的目标不读取。

## 报告

- **覆盖率**：`C% = floor(R / T * 100)`，其中 `T` 是可审查文件数，`R` 是真正读过的文件数。被跳过和被排除的文件连同原因全部列出。查找子代理要回报自己读过哪些文件；没被任何子代理回报的文件，主会话自己读过才算 reviewed，否则记为 skipped。
- **严重度**：`critical`、`high`、`medium`、`low` 四级；`low` 有数量上限。超过发现上限被截掉的条数写成 `+N omitted`。
- **结论**：每条发现带 `CONFIRMED` 或 `PLAUSIBLE`。`PLAUSIBLE` 表示缺陷机制已证实，但触发条件取决于时序、环境或调用方，并附确认方法。
- **Usage**：本次派发的子代理数与预算。

## `--fix` 与 `--dual`

**`--fix`** 让它在审查之后直接修改代码。只有两种方式能开启：参数里带 `--fix`，或者你在对话里直接要求修复。目标或聚焦文本（参数里用来收窄范围的文字，如 `the login fix`）里出现 “fix” 一词不算。

- 只在审查目标就是当前工作区时才改；审查历史提交时只出报告。
- 审查的是提交或范围（且目标就是当前 `HEAD`）时，有未提交改动的文件不动，避免覆盖你手头的工作。
- 修局部且无歧义的 `critical` 和 `high`；`medium` 只修机械性的；`low` 和未确认的 `PLAUSIBLE` 一般只描述不修。
- 改完会运行项目已有的 build、type-check 或 lint。修 bug 时，如果项目有测试运行器且没有禁止测试，先写一个复现它的失败测试。
- 不自动提交。

**`--dual`** 在一个隔离的子代理里运行内置的 `code-review`，把两边的发现合并后统一验证，并标注来源（`review-full`、`builtin` 或 `both`）。`low` 级别忽略此选项；内置 skill 不可用时跳过并说明原因，不重试。

## 用量账本

每次运行结束时向 `~/.claude/usage-ledger.jsonl` 追加一行。静默执行：不弹确认，报告里也不提，失败也不提示。`record` 自己不会失败：记不了时（参数写错、会话 ID 还是 `${...}` 字面量、账本写不了）只打印一行 `skipped: <原因>`，退出码为 0；`--event` 里字母、数字、空格和 `._:=/-` 之外的字符会被替换，超过 200 字符会被截断。除了 RSI 记录（见下文），这是只读审查唯一的写入。一次运行从本 skill 在它上一条账本记录之后的最后一次启动算起（`gdd` 带 `--since first`，取第一次启动，因为一个工作项里可能多次调用它）。计数从这个起点或本会话上一条账本记录（不论哪个 skill）中较晚的那个算起；两者都没有时计整个会话。运行账本脚本的那条消息通常不计入。`conventional-commits` 提交后也用同一个脚本写一行，带 `--since last`，从本会话上一条账本记录起计。所以同一会话的各行相加不会重复计数。fork 或交接出来的会话，转录和子代理转录里复制了父会话的行，这些行带着父会话的 id，脚本不读。

| 字段 | 内容 |
|---|---|
| `time` | 写入时间（UTC） |
| `event` | skill 名、摘要（级别、模式、文件数、发现数、子代理数）、会话 id、工作目录 |
| `cost` | 各模型的 token 数（输入、输出、缓存读、缓存写），读自会话转录及其子代理转录 |
| `timing` | 开始、结束时间；总耗时、阻塞、实际工作秒数；每段阻塞的起止时间和类型；带 `--estimate` 时还有预估分钟数和预估结束时间（见下文） |
| `signature` | 签名者 `user@host`、上一行的哈希、本行的 SHA-256 哈希 |

`timing` 的起点是这次运行的起点（找不到时用本 skill 上一条账本记录，再不然用计数起点）；中间插进别的 skill 的账本记录不会截断计时。阻塞从会话转录里读；子代理转录里只读提问、权限弹窗和拒绝三类。类型有六种：

| 类型 | 含义 |
|---|---|
| `user-wait` | 一轮结束，等用户发来下一条消息（`human` 或 `sdk`）；后台任务、子代理交回或宿主开启的一轮不算等待；`detail` 写明是谁发来的 |
| `ask-user` | 向用户提的问题还没回答 |
| `permission-prompt` | 工具调用在等用户批准；从调用到结果，转录里没有批准的时刻，所以批准后命令自己运行的时间也在里面 |
| `denied` | 工具调用被用户、规则、hook 或分类器拒绝 |
| `interrupt` | 用户打断了一轮（只记时间点） |
| `usage-limit` | 用量上限卡住了会话；从提示上限（`wrap_up`）算起，到上限解除 |

阻塞秒数取各段的并集，重叠部分只算一次；一行最多记 100 段，其余只计数。`detail` 不抄用户原文。`--estimate <分钟>` 是开工前给出的预估工作分钟数，不含阻塞，所以拿它和实际工作秒数比；`estimated_end` 等于开始时间加预估。转录读不到时 `timing` 只记原因和预估。

校验哈希链：

```bash
bun "$HOME/.claude/skills/review-full/scripts/usage-ledger.ts" verify
```

没有 `bun` 时可以用 Node 24 或更高版本运行同一个文件。

脚本不知道价格，默认只记 token 数。要得到美元金额，创建 `~/.claude/usage-ledger.prices.json`（UTF-8），单位是美元每百万 token：

```json
{"<model id>": {"input": 0, "output": 0, "cache_read": 0, "cache_write": 0}}
```

把 `0` 换成实际价格。价格表缺少某个模型或某个字段时，金额记为 `null`，不会猜。

## RSI 自进化

审查中发现**本 skill 自身**的缺陷时，agent 静默记一条；同一文件、同一类型的未结条目攒到 2 次记录时，报告末尾多一行提醒，你说 `/review-full rsi` 才开一轮。审查本身保持只读，不会自己开轮。被审代码里的问题不算本 skill 的缺陷。

| 缺陷类型 | 在审查里的样子 |
|---|---|
| `conflict` | 两条规则不能同时成立 |
| `no-path` | skill 没给出路，agent 只能停下或自己编 |
| `false-pass` | 报出的发现后来被代码或你驳倒；或本 skill 标为已审的文件里后来查出 bug |
| `false-block` | 被驳回或丢掉的发现，后来证明是真问题 |

- **记录**：`bun ~/.claude/skills/review-full/scripts/rsi.ts record --skill review-full --kind <类型> --asset <SKILL.md|references/<文件>.md|references/rules/<文件>.md|scripts/<文件>.ts> --cause "<根因>" --symptom "<现象>" --session "<会话 ID>"`。`--asset` 只写文件、不带行号，文字里不写 `"`、`$` 和反引号，也不以 `/` 开头；同一文件、同一类型的未结条目会合并，每次记录保留自己的根因。
- **数据**：在部署目录 `~/.claude/skills/review-full/.config/rsi/` 下，`defects-record.jsonl` 给 agent，`defects-audits.md` 给人看。不进仓库，重新部署时要保留。
- **一轮做什么**：按 `references/rsi.md`。用 `rsi.ts list --skill review-full` 挑记录最多的条目，到本仓库的 `agents/skills/review-full/` 里逐条核实它记下的根因，然后修根因，优先删或合并规则；改动经你批准后写入，再用 `rsi.ts settle` 结掉条目，并记一行账本，事件为 `rsi settled=<OD-n/...|none>`。
- **共用**：`scripts/rsi.ts` 和 `references/rsi.md` 也给 `gdd`、`conventional-commits`、`swarm`、`skill-patch`、`ux-craft` 用，用 `--skill` 区分各自的队列；队列只能开在已部署的 skill 下。这三个共用文件（含 `scripts/usage-ledger.ts`）自身的缺陷记在 `--skill review-full` 名下。

## 文件结构

```text
review-full/
├── SKILL.md                         agent 执行的主流程
├── README.md                        本文件
├── references/
│   ├── git-cross-platform.md        跨系统、跨 shell 的 git 用法，排除清单，范围解析
│   ├── report-and-modes.md          规则加载与信任、--dual、报告模板、--fix
│   ├── rule-map.md                  清单路由与精简清单
│   ├── rsi.md                       RSI 的记录规则与一轮的步骤（六个 skill 共用）
│   └── rules/                       70 个深度清单，加上游许可证
├── scripts/
│   ├── usage-ledger.ts              用量账本：record 与 verify（六个 skill 共用）
│   └── rsi.ts                       RSI 缺陷队列：record、list、settle（六个 skill 共用）
└── .config/rsi/                     仅在部署目录：本 skill 的缺陷队列（不进仓库，重新部署时保留）
```

## 安装与依赖

- 把整个目录放到 `~/.claude/skills/review-full`（Windows 是 `%USERPROFILE%\.claude\skills\review-full`）。
- 必需：`git`。
- 账本需要 `bun`，或 Node 24 及以上；`rsi.ts` 只用 `bun`。
- 重新部署时保留 `.config/`。
- PR/MR 模式可选 `gh` 或 `glab`。
- 机器上装了 RTK 之类会压缩命令输出的 hook 时，skill 会改用 `rtk proxy git` 读取完整的 diff。

## 来源与许可

`references/rules/` 下的清单改编自 [alibaba/open-code-review](https://github.com/alibaba/open-code-review) 的 `internal/config/rules/system_rules.json`，按 Apache-2.0 许可分发，许可全文见 `references/rules/LICENSE-open-code-review`。文件内容保持原样，其中残留的上游工具名和严重度用语由 `rule-map.md` 统一解释。
