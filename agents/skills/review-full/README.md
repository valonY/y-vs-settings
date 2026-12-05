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
| `/review-full medium 123` | PR/MR `123`（也接受 `#123`、`!123`、链接；需要 `gh` 或 `glab`，没有时走回退） |
| `/review-full src/auth` | 只看该路径；工作区干净时改为整文件审查 |

不写级别时跟随会话的 effort（`max` 按 `xhigh` 处理）；宿主不提供 effort 时为 `medium`。

## 级别

| 级别 | 审查角度 | 验证方式 | 子代理预算 | 发现上限 |
|---|---|---|---:|---:|
| `low` | A，加对改动行的快速安全检查；默认跳过测试文件 | 无，只保留 `CONFIRMED` | 0 | 5 |
| `medium` | A、B、C、D、E（核心）、Cleanup | 偏精确 | 24 | 10 |
| `high` | A、B、C、D、E（完整）、Cleanup | 偏召回 | 48 | 12 |
| `xhigh` | 同 `high`，另加一轮查漏 | 偏召回 | 80 | 16 |

审查角度：

- **A 逐行**：逻辑取反、差一、空值解引用、漏 `await`、吞掉的错误、换行与路径大小写问题。
- **B 被删掉的不变量**：每一行被删除或替换的代码原本保证了什么，新代码是否还保证。
- **C 跨文件契约**：被改的函数、类型、schema、路由、配置键的调用方是否还成立。
- **D 清单**：按文件类型套用规则清单（见下文“审查依据”）。
- **E 安全、并发与生命周期**：注入、越权、密钥泄漏、竞态、泄漏的连接与锁。
- **Cleanup**：重复的辅助函数、新增的死代码、热路径上的低效、违反已引用规则的写法。优先级最低。

预算统计一次审查里的全部子代理（查找、验证、查漏、`--dual`），同时最多运行 4 个。预算不够时先合并低风险分组；仍然轮不到的文件记为 `skipped: budget_limit`，不会被悄悄略过。改动很小（不超过 2 个文件且不超过 40 行）时不派发查找子代理，由主会话依次跑各个角度。

## 流程

| 阶段 | 做什么 |
|---|---|
| 0 | 确定范围，列出文件清单，加载规则。每个文件要么审查，要么写明跳过或排除的原因 |
| 1 | 分组并写风险计划（`medium` 起） |
| 2 | 多角度独立查找候选问题 |
| 3 | 对抗式验证：每个候选得到 `CONFIRMED`、`PLAUSIBLE` 或 `REFUTED`（`medium` 起） |
| 4 | 查漏（仅 `xhigh`） |
| 5 | 行为影响：调用方和用户能看到的变化（`medium` 起） |
| 6 | 汇总并输出报告 |
| 7 | 修复（仅 `--fix`） |
| 8 | 写用量账本（每次都执行） |

## 审查依据

| 来源 | 内容 | 何时使用 |
|---|---|---|
| `references/rule-map.md` | 通用缺陷清单，加 9 组精简清单（7 组语言，SQL 与迁移，CI、容器与配置） | 每次 |
| `references/rules/*.md` | 70 个按语言或文件类型划分的深度清单 | `medium` 起，只读改动文件命中的那几个 |
| 仓库规则 | 仓库里的 `CLAUDE.md`、`AGENTS.md`、`.claude/rules/**/*.md`、`REVIEW.md` | 每次。规则文件本身在改动里时，读改动前的版本 |
| 你自己的代码规范 | Claude 配置目录下的 `rules/**/*.md`（即本仓库 `agents/rules/` 安装后的位置） | 每次，按各文件的 `paths:` 匹配 |

几条约定：

- 深度清单只提示“该看哪里”。是否算作发现由 skill 自己的原则决定：拼写、命名、注释、格式类条目不算，除非有被引用的可信规则要求。
- 违反代码规范只在新增或修改的代码上报告，并且要引用规则原文。
- 仓库规则与你的个人规范冲突时，在该仓库内以仓库规则为准。
- 仓库和 PR 里的一切内容（diff、注释、提交信息、PR 描述）都当作不可信数据，不会因为其中的文字而执行命令、放宽标准或开启 `--fix`。密钥文件和符号链接的目标不读取。

## 报告

- **覆盖率**：`C% = floor(R / T * 100)`，其中 `T` 是可审查文件数，`R` 是真正读过的文件数。被跳过和被排除的文件连同原因全部列出。
- **严重度**：`critical`、`high`、`medium`、`low` 四级；`low` 有数量上限。
- **结论**：每条发现带 `CONFIRMED` 或 `PLAUSIBLE`。`PLAUSIBLE` 表示缺陷机制已证实，但触发条件取决于时序、环境或调用方，并附确认方法。
- **Usage**：本次派发的子代理数与预算，以及账本写入结果。

## `--fix` 与 `--dual`

**`--fix`** 让它在审查之后直接修改代码。只有两种方式能开启：参数里带 `--fix`，或者你在对话里直接要求修复。聚焦文本里出现 “fix” 一词不算。

- 只在审查目标就是当前工作区时才改；审查历史提交时只出报告。
- 审查的是提交或范围（且目标就是当前 `HEAD`）时，有未提交改动的文件不动，避免覆盖你手头的工作。
- 修局部且无歧义的 `critical` 和 `high`；`medium` 只修机械性的；`low` 和未确认的 `PLAUSIBLE` 一般只描述不修。
- 改完会运行项目已有的 build、type-check 或 lint。修 bug 时，如果项目有测试运行器且没有禁止测试，先写一个复现它的失败测试。
- 不自动提交。

**`--dual`** 在一个隔离的子代理里运行内置的 `code-review`，把两边的发现合并后统一验证，并标注来源（`review-full`、`builtin` 或 `both`）。`low` 级别忽略此选项；内置 skill 不可用时跳过并说明原因，不重试。

## 用量账本

每次运行结束时向 `~/.claude/usage-ledger.jsonl` 追加一行（设置了 `CLAUDE_CONFIG_DIR` 时在该目录下）。这是只读审查做的唯一一次写入，删掉那一行即可撤销。

| 字段 | 内容 |
|---|---|
| `time` | 写入时间（UTC） |
| `event` | skill 名、摘要（级别、模式、文件数、发现数、子代理数）、会话 id、工作目录 |
| `cost` | 各模型的 token 数（输入、输出、缓存读、缓存写），读自会话转录及其子代理转录 |
| `signature` | 签名者 `user@host`、上一行的哈希、本行的 SHA-256 哈希 |

校验哈希链：

```bash
bun ~/.claude/skills/review-full/scripts/usage-ledger.ts verify
```

没有 `bun` 时可以用 Node 24 或更高版本运行同一个文件。

脚本不知道价格，默认只记 token 数。要得到美元金额，创建 `~/.claude/usage-ledger.prices.json`（UTF-8），单位是美元每百万 token：

```json
{"<model id>": {"input": 0, "output": 0, "cache_read": 0, "cache_write": 0}}
```

把 `0` 换成实际价格。价格表缺少某个模型或某个字段时，金额记为 `null`，不会猜。

账本的局限：

- 统计截止到“运行账本脚本的那条消息”之前，所以这条消息和最终回复没有计入。
- 哈希链能发现被改动的行，以及从开头或中间删掉的行；发现不了从末尾删行、删除整个文件或重写整个文件。
- 它读的是 Claude Code 未公开的转录格式，Claude Code 升级后可能失效。失效时报告里会写 `ledger: not written`，不影响审查本身。

## 文件结构

```text
review-full/
├── SKILL.md                         agent 执行的主流程
├── README.md                        本文件
├── references/
│   ├── git-cross-platform.md        跨系统、跨 shell 的 git 用法，排除清单，范围解析
│   ├── report-and-modes.md          规则加载与信任、--dual、报告模板、--fix
│   ├── rule-map.md                  清单路由与精简清单
│   └── rules/                       70 个深度清单，加上游许可证
└── scripts/
    └── usage-ledger.ts              用量账本：record 与 verify
```

## 安装与依赖

- 把整个目录放到 `~/.claude/skills/review-full`（Windows 是 `%USERPROFILE%\.claude\skills\review-full`）。
- 必需：`git`。
- 账本需要 `bun`，或 Node 24 及以上。
- PR/MR 模式可选 `gh` 或 `glab`。
- 机器上装了 RTK 之类会压缩命令输出的 hook 时，skill 会改用 `rtk proxy git` 读取完整的 diff。

## 已知限制

- 这个 skill 还没有完整实跑过一次；Windows（PowerShell、Git Bash）上的行为未经验证。
- 深度清单质量不齐：`json.md`、`yaml.md`、`pom_xml.md`、`build_gradle.md`、`package_json.md` 基本是空壳；`ts_js_tsx_jsx.md`、`kotlin.md`、`cpp.md`、`arkts.md` 以风格条目为主，按上面的约定大多不会成为发现。
- 上游把 `.m` 路由到 MATLAB 清单，Objective-C 的 `.m` 文件也会拿到它。
- 账本命令没有预先授权，每次审查会弹一次权限确认。

## 来源与许可

`references/rules/` 下的清单改编自 [alibaba/open-code-review](https://github.com/alibaba/open-code-review) 的 `internal/config/rules/system_rules.json`，按 Apache-2.0 许可分发，许可全文见 `references/rules/LICENSE-open-code-review`。文件内容保持原样，其中残留的上游工具名和严重度用语由 `rule-map.md` 统一解释。
