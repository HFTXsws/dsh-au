## 知识库（Wiki）— 仅存私人同步仓库，禁止落盘本开源仓

本仓库为**开源项目**。为防止真实域名、设备名、绝对路径、内网 IP、私人仓库名或凭据意外混入开源提交，**本仓库不维护 `docs/wiki/`，严禁在本仓库新建或写入任何 Wiki 页面**。

- **唯一 Wiki 位置**：维护者私人同步仓库下的 `dsh-au` 专属目录——若存在叠加同步仓则优先 `<overlayRepoRoot>/docs/dsh-au/wiki/`（含自动探测的 `<syncRepoRoot>/private/docs/dsh-au/wiki/`），否则 `<syncRepoRoot>/docs/dsh-au/wiki/`（包含 `SCHEMA.md`、`index.md`、`log.md` 与具体页）。
- **如何定位 `<syncRepoRoot>` / `<overlayRepoRoot>`**：依次读取 `~/.dsh/dsh-au.config.json` 中的 `syncRepoRoot` / `overlayRepoRoot` 字段，或环境变量 `DSH_AU_SYNC_REPO` / `DSH_AU_OVERLAY_SYNC_REPO`（留空时若 `<syncRepoRoot>/private/dsh-sync` 存在则自动识别 `<syncRepoRoot>/private`）；若本机未配置私人同步仓库（例如外部协作者环境），则跳过 Wiki，直接以本仓库 `README.md`、`sync/README.md` 与源码为准。
- **读写规范**：需要项目历史背景、架构取舍或踩坑记录时，先读对应 `docs/dsh-au/wiki/index.md` 再按索引读具体页；对话里出现「下次还会踩」的结论，列出候选页，经用户确认后写回私人仓库 `docs/dsh-au/wiki/`（绝不写入本开源仓库）。

## 开源脱敏与隐私红线

本仓库为公开开源项目，**所有新增或修改的代码、测试、文档与截图都必须满足零隐私残留**：

- **运行逻辑零私有硬编码**：不在 `lib/`、`client/`、`scripts/` 中写死特定私人扩展 ID/名称、私人项目会话前缀、私人同步仓目录名、本机绝对路径或内部网关名；展示标题、排除规则与目录清单须改为从扩展 manifest、同步仓库声明或通用模式动态读取。
- **测试夹具与示例强制脱敏**：`tests/`、fixture 与示例文档中禁止直接粘贴真实姓名、真实设备名/主机名、本机盘符路径、个人域名或真实宽带前缀；一律使用中性占位名（如 `示例 MacBook Pro`、`example-laptop`、`demo-workspace`、`custom-bot`），IP 示例统一使用 RFC 文档保留段（IPv6 用 `2001:db8::/32`，IPv4 用 `192.0.2.0/24` 或 `127.0.0.1`）。
- **文档截图与内嵌图片硬遮罩**：新增或更新 `docs/` 截图及内嵌 base64 的 HTML 图解前，必须人工看图复核顶栏、设备名、绑定文件名、侧边栏分组与对话正文；敏感明文须用纯色覆写或替换为示例文字，避免仅用弱模糊留存可辨认内容。
- **提交与推送前必检**：提交前检查 `git diff --cached` 与本地署名邮箱，不保留带个人/公司邮箱的遗留本地分支；推送时明确指定分支与标签（如 `git push origin main`），禁止使用 `git push --all`。

## 双分支开发与开源发版流程

本仓库采用**同仓库双分支 + 双远端**模式，隔离日常开发提交与公开开源历史：

- **分支与远端职责**：
  - `dev`：日常开发分支，允许随手提交或同步半成品；仅推送至维护者私有远端（如本地配置的 `private` 远端，远端地址只保留在 `.git/config`，严禁写入仓库文件）。
  - `main`：公开开源分支，仅推送至 GitHub `origin` 远端与 `v*` 版本标签。
- **新机器初始化钩子**：克隆或首次配置本仓库时，执行一次 `git config --local core.hooksPath scripts/hooks` 启用跨平台防呆钩子：
  - `pre-push`：向 `origin` 推送时拦截 `dev` 或非 `main` 分支（及删除 `main`），避免开发提交误推公开仓。
  - `commit-msg`：`dev` 分支不限制格式；`main` 分支强制校验 Conventional Commits（`type(scope): 摘要`），并拦截凭据字面量与维护者私有环境语境词。
- **标准发版步骤（`dev` → `main`）**：
  1. 在 `dev` 完成验证与全量测试（`npm test`）后切到 `main`：`git checkout main`。
  2. 压缩合入改动：`git merge --squash dev`（若含多个独立大主题，可按主题拆分为 1～3 笔独立提交，避免一笔塞入无关变更）。
  3. 复核 `git diff --cached` 满足开源脱敏红线，以通用开源用户视角编写 Conventional Commits 提交信息（不出现维护者私有环境、公司/家庭区分等措辞），提交并推送：`git push origin main`。
  4. 切回 `dev` 对齐主干，避免后续重复冲突：`git checkout dev && git rebase main && git push --force-with-lease private dev`。

## Git 提交署名自检

- 在本仓库执行 `git commit` 前，先检查当前仓库本地是否已单独配置 `user.name` 与 `user.email`（`git config --local user.name` / `git config --local user.email`）。
- 若未单独配置（或当前生效邮箱仍为全局其他邮箱），在提交前先向维护者确认，必要时写入本地署名：
  - `git config --local user.name "HFTXsws"`
  - `git config --local user.email "358544300+HFTXsws@users.noreply.github.com"`
- 该规则仅作为换机防遗忘与防误用其他全局邮箱的提醒；若协作者明确使用自己的署名，不强制覆盖。

## 前端构建校验（Windows CRLF）

- 若 `npm test` / `npm run check:client` 报错 `client/client.js 与 client/src 不一致`，先执行 `npm run build:client` 再重跑 `npm test`（详见私人 Wiki `docs/dsh-au/wiki/index.md` 收录的 `windows-client-bundle-crlf-check.md`）。
- 构建后若仅因 CRLF/LF 差异导致 `git add client/client.js` 无实质变更，无需额外提交。

## 架构蓝图（人类已签字 SSOT）

- 入口：`docs/blueprints/index.md`（若项目无此目录则直接忽略，不打扰）。
- **改前必读**：改动命中某蓝图的 `watch_paths` 时，先读对应 `.blueprint.md`；仅 `status: verified` 且 `mode: as-is` 为现网权威依据。
- **读前防呆**：若该蓝图已有 `verified_commit`，可用 `check_health.py --repo . --blueprint <路径>` 顺手校验是否已严重落后；若判定 `stale`，先提醒用户决定按现代码执行还是先复核。
- **冲突熔断**：实现需求与已盖章 `as-is` 蓝图冲突时，停下来请用户二选一（「按蓝图改代码」或「批准顺带更新蓝图」），禁止私自突破架构红线。
- **改后节奏**：普通 bugfix 与样式微调静默跳过；若本次改动实质改变了模块边界、数据流、红线或界面开关，在回复末尾补问一句是否顺带更新蓝图草稿。

## Au 设计系统索引

- 涉及界面配色、双维主题（DSH / 手账）、通用组件或 L1 图标时，优先查阅本仓受管资产（`au-design.lock.json` 与 `client/au-design-managed/`），存在同级 `au-design-system` 仓时一并参考其 `GLOSSARY.md` 与 `AI-GUIDE.md`。
- `client/au-design-managed/` 为只读受管产物目录，严禁手改；项目专属样式写在局部样式模块中基于 `--au-*` 变量派生。
- 新增或改动工作台私人扩展界面后，优先执行确定性脚本验收而非纯肉眼口头检查：① `node scripts/doctor.mjs --ext <id>`（自动拦截裸色值、原生 `<select>` / checkbox、DSH 深色纯白四周边框与代码字段名括号）；② `node scripts/preview-extension.mjs --ext <id>`（自动以标准 `dsh-dark` + `journal-light` 双主题实渲截图核验）。

## 统一通知规范（全仓复用右下角全局 Toast）

- **唯一悬浮通知出口**：`dsh-au` 全仓所有非阻塞悬浮提示、跨模块操作结果反馈与带操作按钮的常驻状态提醒（如受控远端弱网重试、重连刷新画面）**统一复用右下角全局 Toast**（`client/src/04-actions.js` 中的 `showGlobalToast` / `dismissGlobalToast` / `renderGlobalToastCard`，样式为 `.dsh-au-global-toast-stack` 与 `.dsh-au-global-toast`，并向私人扩展透出 `window.__dshAuShowToast`）。
- **严禁另起炉灶（已接入测试静态护栏）**：禁止在 `client/src/` 中新增顶部/右上角悬浮胶囊（如 `.dsh-au-weak-net-pill` / `.dsh-au-recovery-pill`）、重复的独立 Toast 组件（如 `.dsh-au-handoff-toast`）、宿主居中原生飘字（`uiPrimitives.Toast`）或浏览器阻塞式 `window.alert()`；受控远端 iframe 内的轻提示一律经 `postMessage`（`dsh-au:show-global-toast`）转发到主窗口右下角统一渲染。
- **退场与分层规则**：
  - 普通临时通知（`ok` / `info` / `warn` / `error`）占用唯一临时槽、后到替换前一条并自动定时关闭（`ok` 4s、`info` 3.6s、`warn`/`error` 6s），支持手动点 `×` 关闭。
  - 带操作按钮的受控远端异常提示（弱网重连中、远端刚重连、远端对话区异常）在同一右下角容器内常驻展示，不自动超时，点击操作按钮、手动关闭、远端恢复在线或切换设备时自动清除。
- **合理保留边界（勿滥迁且禁重复播报）**：启动期云同步强确认居中弹窗（`startupCloudSyncNotice`）与紧贴控件的内联状态字（表单红字、卡片「已复制」轻字、弹窗底栏或详情页内联提示）按需保留，但同一事件不得同时在内联条和全局 Toast 重复播报两次。

