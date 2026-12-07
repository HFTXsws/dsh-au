# Git 工作区状态弹窗（Alt+3）

- 档位：轻档
- 日期：2026-12-02
- 状态：done

## 目标与边界

- **目标**：在 DSH AU 中新增独立弹窗（默认快捷键 `Alt+3`，macOS 为 `Ctrl+3`，支持设置页自定义），支持配置 N 个本机监控目录，递归识别目录及子目录中的 Git 仓库，并纯本地展示每个仓库的当前分支与工作区是否干净。
- **不做什么（Out of Scope）**：
  - 严禁任何远端/网络 Git 操作（不执行 `fetch`、`pull`、`push`、`ls-remote` 等）；未推送状态仅基于本地分支跟踪缓存只读展示，不发起远端探测。
  - 不做 Git 写操作（不提交、不切分支、不暂存、不清理工作区）。
  - 不做后台定时轮询（仅打开弹窗时或点击刷新按钮时触发扫描）。
  - 监控目录列表（`gitWatchDirs`）仅按本机事实保存于本机配置（`~/.dsh/dsh-au.config.json`）并随单机备份留存，不进入跨机共享云清单。
  - 不展示逐行 diff 内容（仅展示干净/有改动状态、变更计数摘要及必要时简短文件计数）。
- **验收缝（Seam）**：
  - 后端验收缝：本地 Git 扫描服务函数与 `/dsh-au/api` 的 `getGitWatchStatus` / `saveGitWatchDirs` 动作（用临时真实 Git 仓库夹具验证，含干净、未提交修改、未跟踪文件、detached HEAD、嵌套子目录、无权限/不存在目录、非 Git 目录）。
  - 前端验收缝：`client/client.js` 构建一致性校验（`npm run check:client`）、快捷键注册与触发单测（含 `Alt+3`、受控 iframe 转发、设置页冲突检测）、弹窗渲染单测，以及全量 `npm test`。

## 关键决策

- **纯本地只读与锁安全**：统一通过 `git --no-optional-locks status --porcelain=v1 --branch` 获取工作区状态与分支，避免读写 `.git/index.lock` 与其他工具冲突；分支为空或 detached HEAD 时回退 `git --no-optional-locks rev-parse --short HEAD`（空仓标为无提交）。
- **递归扫描边界**：
  - 若配置目录自身包含 `.git`（目录或文件，兼容 worktree / submodule），直接识别为仓库并停止向其内部下钻。
  - 否则递归遍历子目录，默认最大深度 4 层、跳过常见非仓库大目录（`node_modules`、`.git`、`dist`、`build`、`target`、`venv`、`.venv`、`__pycache__` 等），防止误配根目录导致整盘卡死。
  - 不存在的目录或非 Git 目录不阻断其余目录扫描，按条目返回明确状态提示。
- **快捷键与弹窗体系复用**：
  - 在既有快捷键动作表新增 `gitStatus.open`（Windows/Linux 默认 `Alt+3`，macOS 默认 `Ctrl+3`，`forward: true`），自动纳入设置页改键与冲突检测、DSH 宿主快捷键注册及受控 iframe 转发。
  - 弹窗通过独立 Portal 挂载在主壳层，再次按快捷键、`Esc` 或点击遮罩关闭；支持「只看未干净」筛选、按配置根目录分组展示与目录增删管理。
- **开源脱敏红线**：代码与测试夹具均使用临时目录或中性占位路径（如 `demo-workspace/repo-a`），不硬编码任何本机路径或私有名称。

## 纵向切片清单

- [x] **S1：本机 Git 目录扫描引擎与只读状态检测**（依赖：无｜底座：`lean-build`）
  - 交付行为：给定 N 个目录路径，递归识别目录自身及子目录中的所有 Git 仓库，并发受限执行纯本地只读状态检测，返回每个根目录的扫描结果（仓库路径、相对名称、当前分支/detached 信息、是否干净、修改/暂存/未跟踪计数、异常提示）。
  - 验收方式：自动化单测在临时目录创建真实 Git 仓库（干净、已修改、未跟踪、detached HEAD、多级子目录仓库、无效目录）并断言输出与零远端命令调用。

- [x] **S2：监控目录本机持久化与 `/dsh-au/api` 接口**（依赖：S1｜底座：`lean-build`）
  - 交付行为：在 `~/.dsh/dsh-au.config.json` 读写并规范化 `gitWatchDirs`（去重、去空、纯本机不进云清单）；后端接口提供读取配置+扫描状态与增删保存监控目录能力。
  - 验收方式：自动化单测验证配置读写、归一化、异常输入容错与 `/dsh-au/api` 路由响应。

- [x] **S3：`Alt+3` 快捷键接入与 Git 状态弹窗 UI**（依赖：S2｜底座：`lean-build`）
  - 交付行为：注册 `gitStatus.open`（默认 `Alt+3` / macOS `Ctrl+3`），在壳层与受控 iframe 均可一键开关弹窗；弹窗内支持添加/删除监控目录、手动刷新、全部/仅看有改动切换，以及按目录展示各仓库分支与干净状态；同步更新前端构建产物 `client/client.js`。
  - 验收方式：执行 `npm run build:client` 与新增/更新快捷键、弹窗渲染自动化单测。

- [x] **S4：整单回归验证与文档回写**（依赖：S3｜底座：`verify-and-stop`）
  - 交付行为：运行全量测试与客户端构建一致性检查，复核开源脱敏红线，将最终验证证据与任何偏差回写本文档。
  - 验收方式：`npm test` 全绿，核对 `git diff` 零私有残留。

## 验证与偏差回写

- **验证命令与结果**：
  - `node --test tests/git-watch.test.mjs`：5/5 通过（覆盖目录归一化、`~` 展开、porcelain 解析、真实临时仓库多状态与子目录深度/忽略目录、spy 断言零远端命令且必带 `--no-optional-locks`）。
  - `node --test tests/git-watch-integration.test.mjs tests/shortcuts.test.mjs`：全通过（覆盖本机 `gitWatchDirs` 持久化、`Alt+3` / macOS `Ctrl+3` 默认绑定与 iframe 转发、弹窗组件渲染与筛选）。
  - `npm run build:client && npm test`：`client/client.js` 与源文件一致，全量 1135 项测试 **1131 通过 / 0 失败 / 4 跳过**。
  - 脱敏复核：新增与改动文件零私有路径、零私仓名残留。
- **施工偏差与顺带修复**：
  - 保持 `scripts/build-client.js` 末尾 `return` 字面量不变，兼容 13 处依赖精确字符串替换的既有前端测试；新测试沿用同样的按需替换注入方式。
  - 将 `AuFleetShell` 中 `gitWatchOpen` 的 `useState` 声明追加在既有状态末尾，避免平移既有壳层单测按索引注入的 `useState` 槽位。
  - 实机 DSH 桌面端按下 `Alt+3` 的视觉/交互体验待人工验收（前提：设置页已开启「快捷键总开关」）。
- **后续能力演进与边界对齐**：
  - 全程保持零远端网络命令（绝不执行 `fetch`、`pull`、`push`、`ls-remote`），已支持基于本地分支跟踪缓存只读展示未推送（`ahead` / 未关联远程）状态。
  - `gitWatchDirs` 除保存在本机配置外，亦随单机备份（`machines/<machineId>.json`）留存，不进入跨机共享云清单。
  - 弹窗顶部自定义快捷动作支持通过弹窗内「AI 提示词接入」配置（写入本机 `gitWatchActions` 或在同步仓声明均可生效）。
