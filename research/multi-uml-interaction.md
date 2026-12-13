# 多 UML 交互与本地版本保存：最小 seam 审查

**范围**：只读审查，不修改代码，不扩展 draw.io 官方研究。目标是“每张图源码编辑 + 本地重渲染 + 保存版本供 Agent 读取”，并保留现有 draw.io actor/participant、`A -> B` 子集。

## 1. 现状与可复用边界

- manifest `format:2` 包含完整 `source`、`meta`、逐图 `{id,hash,panelTitle,status,sourceLine,endLine}`、claims 和 evidence；页面可按 ID 截取图源码。见 `skills/answer-with-uml/scripts/uml.mjs:13862-13888,13900-13908`。
- 每个 `## {id=...}` 是 panel；首图 ID 为 panel ID，后续图为 `<panel-id>.2/.3`，全局查重。HTML figure 同时带 `data-diagram`/`data-panel-id`，SVG 带 `data-diagram-id`，因此入口必须挂在 **diagram ID**，不能只挂在 panel。见 `uml.mjs:12050-12089,12284-12287,14044-14047`。
- `replaceDiagramSource` 只替换对应 fence 的内容，保留其余 Markdown、legend 和图。见 `uml.mjs:12151-12168`。
- `check` 会解析、采集证据并渲染所有图；`render` 从 Markdown 重建整个页面并捕获新证据。见 `uml.mjs:14117-14145,14279-14296`。
- `patch <page.html> --diagram <id> (--source <file>|--stdin)` 从页面内嵌 manifest 取基线，仅渲染目标图，复用其他 SVG 和旧 evidence，然后**原子 rename 覆盖同一 HTML**；没有输出路径、基线 hash、互斥锁或版本目录。见 `uml.mjs:14148-14183,14302-14307`。
- 原型只取 `manifest.diagrams[0]` 和首个 SVG，状态在浏览器内存；`serve.mjs` 只读静态 HTML，无保存 API。见 `prototypes/drawio-editor/editor.js:8-18,78-82`，`serve.mjs:17-31`。
- draw.io 子集解析遇不支持行会禁用编辑；消息 ID 按原顺序 `message-N`，participant/lifeline/port 为布局模型。见 `editor.js:20-74`。现有验收只覆盖单图编辑、Export XML、复制/下载和撤销。见 `acceptance.mjs:51-165`。

**建议 seam**：新增很薄的本地交互服务，复用 parser/CLI 与 draw.io 子集；不要在浏览器中实现第二套 PlantUML patch/render。服务端只接收 `{documentId,diagramId,baseRevision,source}` 或 `{...,drawioXml}`，绝不接收任意 HTML/source/output 路径。

## 2. 推荐保存布局与最小流程

```text
<workspace>/
  manifest.json                    # 当前 currentRevision 和各图索引
  revisions/<revisionId>/
    source.md                      # 本 revision 唯一完整 Markdown 权威源
    page.html                      # 与该 source 对应的渲染页
    result.json                    # CLI 结果、各图 hash、诊断/状态
    edits/<diagramId>.drawio       # 可选：该图的 draw.io 最新已保存模型
    edits/<diagramId>.json         # drawio baseline/current/changes，非 PlantUML 权威源
  requests/<requestId>/            # 临时源码、日志；完成可清理
```

`revisionId` 用服务端生成的单调序号加随机后缀（如 `000042-k7…`），不使用浏览器提供的目录名。原稿 `answer.md`/初始 revision 永不覆盖；每个成功保存产生不可变 revision。HTML 是派生物，Agent 默认读取 manifest 和指定 revision 的 `source.md`，不解析浏览器 DOM。

### 服务端调用

1. 校验 `diagramId ∈ 当前 manifest.diagrams`、`baseRevision == 当前服务锁定的基线`、source 大小/UTF-8；不从请求取路径、JAR 或 root。
2. 每文档串行处理。对 stale revision 返回 `409 {currentRevision}`，禁止静默覆盖另一轮修改。锁进程内即可用于单服务原型；若跨进程部署需文件锁/单 writer。
3. 用**固定绝对 CLI 路径 + argv 数组** `spawn(process.execPath,[cli,'check',candidate,'--root',fixedRoot,'--json'],{shell:false})`，再执行 `patch <immutableBase/page.html> --diagram <id> --stdin --no-open`。PlantUML 经 stdin 传入，限制输入与 stdout/stderr 大小，设置超时、捕获非零 exit，禁止 shell 拼接。
4. **现有限制**：`patch` 只接受 HTML、原地覆盖，且 CLI 不识别 `--no-open`（只有 render 使用它）。因此不能直接把共享原 HTML 交给它。二选一：
   - **最小代码改动（推荐）**：给 patch 增加显式 `--output <new.html>`，默认行为保留；服务端指定新 revision 路径，禁止输入输出相同。
   - **零 CLI 改动的临时方案**：先把基线 HTML 复制到隔离 request 目录，在那里 patch，成功后把完整 source + HTML 发布为新 revision。不要在共享副本上运行，也不要把 `--no-open` 当成 patch 的既有能力。
5. 成功生成完整新 revision 后，以单次 rename/原子 manifest 替换推进 `currentRevision`；失败只返回诊断，不推进 current，不污染上一版本。浏览器刷新后从服务端 current manifest 恢复。

`check` 虽会渲染所有图，但能先阻止坏草稿；`patch` 再只渲染目标图。若后续优化，可把内部 `patchFile` 暴露为受控库函数，不应复制其实现。

## 3. 路径与覆盖风险

- 服务只监听 loopback 不足以防网页跨站提交：校验 `Origin`/`Host`、只接受固定 JSON content type，并使用启动时生成的不可猜 session token；token 不能写入保存 manifest。无 CORS 放行。
- 所有允许路径由服务端从固定 root 和已验证 ID 构造。`diagramId` 必须精确匹配 manifest，不允许 `..`、slash、反斜杠、NUL、绝对路径；用 `realpath` 检查根，禁止 symlink 跳出。保存 API 不提供通用文件读写。
- 不覆盖原稿、历史 source/HTML、其他图 drawio 文件。request ID 必须唯一，临时文件用 `wx`，最终不可变目录 rename；不要用现有 `atomicWrite` 的“同目标覆盖”作为版本历史。
- 当前 `patch` 本身无 expected-hash/lock，直接并发 patch 同一 HTML 会 last-writer-wins。服务端基线 revision + 单 writer 是必要补偿；长期应在 patch seam 加 `expectedRevision/hash`，而非只依赖 UI disable。
- manifest 中保存相对逻辑路径，不保存用户可控绝对路径。Agent 通过文档服务按 `{revisionId,diagramId}` 读取，避免任意文件读取。

## 4. Agent 可读 manifest 最小字段

```json
{
  "format": "answer-with-uml/interactive-document/v1",
  "documentId": "…",
  "currentRevision": "000042-k7…",
  "baseRevision": "000041-x2…",
  "source": {"path":"revisions/000042-k7…/source.md","sha256":"…"},
  "page": {"path":"revisions/000042-k7…/page.html","sha256":"…"},
  "diagrams": [{
    "id":"payment-flow", "panelId":"payment-flow", "panelTitle":"…",
    "sourceLine":12, "endLine":25, "sourceSha256":"…", "svgSha256":"…",
    "editor":"plantuml", "drawioSupported":true,
    "status":"fact", "changeFromPrevious":"updated"
  }],
  "claims": [], "evidence": [],
  "createdAt":"…", "renderer":{"name":"PlantUML","version":"…","layoutEngine":"smetana"},
  "history":{"previousRevision":"000041-x2…"}
}
```

- ID/hash/revision 足以定位 Agent 修改范围；`sourceLine/endLine` 是当前 revision 内的位置，不能跨 revision 当稳定身份。
- `drawioSupported` 来自真实子集检查，不支持的图仍必须可源码编辑，不能因 draw.io 不支持而禁用整个 panel。
- evidence/claims 继承需显式记录。当前 patch 保留旧 evidence、不刷新；若要求证据新鲜度，必须走全量 `check/render` 并标出证据时间，不能暗示 patch 已更新。
- drawio JSON 另存并链接：`baselineRevision/diagramHash/currentXml/changes/editorDiffSync/unmapped`。它可辅助 Agent 提议 PlantUML，但不得自动替代 source.md。

## 5. 多图、多轮验收重点

1. 两 panel + 同 panel 多图：逐个显示编辑按钮，ID 分别命中；修改 `<panel>.2` 不影响 `.1`，非目标 SVG hash 不变。
2. 连续修改 A→B→C：三个不可变 revision，各自 source/HTML 可重开；每轮基于上一轮，历史不被覆盖，Agent 读到 current=C。
3. 并行保存同基线：先到成功，后到 409；两个不同图从同一基线并发时也不得静默丢其中一项，要求重新基于新 revision 提交或实现明确合并。
4. 失败路径：PlantUML 语法错误、Java 超时、CLI 非零、XML 不支持/压缩/缺字段均不推进 revision，旧 current 可刷新恢复。
5. 输入安全：伪造 diagramId、`../`、绝对路径、shell 字符串、超大 body、错误 Origin/token 全部拒绝；请求路径不能选择 CLI/root/JAR/output。
6. 多图切换：draw.io iframe 每次绑定当前 diagramId 和该图 baseline/current，不能沿用首图；lifeline/port 继续排除在业务 diff 外。
7. 子集与回写：支持图可用 drawio 或源码入口；不支持图明确 `drawioSupported:false` 但仍能 PlantUML 编辑。drawio 自由连线、未知样式和几何只进 unmapped，不伪造 PlantUML。
8. 证据与渲染：patch 后其余 SVG 原样复用；全量 render 后证据快照按约定刷新；HTML 中 manifest source/hash 与磁盘 revision 一致。

## 6. 交付建议

最小闭环先做“所有图 PlantUML 源码编辑 + revision 持久化 + Agent manifest”，draw.io 保持现有受限映射并作为可选编辑入口。优先给 CLI patch 增加安全输出目标和基线校验；服务端不再复制 parser/render 规则。不要在本需求中引入通用 PlantUML 双向转换、数据库、多用户协作或任意路径文件 API。
