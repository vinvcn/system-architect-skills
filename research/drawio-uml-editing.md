# draw.io 嵌入 UML 编辑与 LLM diff 可行性调研

- **调研日期**：2026-12-09。
- **目标**：在 `answer-with-uml` 生成的页面中嵌入 draw.io，让人类编辑 UML，并把编辑前后差异提供给 LLM。
- **结论边界**：本文是源码/文档调研与原型设计，**没有实现或运行浏览器原型**，没有修改产品代码。
- **源码基线**：`jgraph/drawio` `dev` 的 [`b998f67261024ae24fcdf05be8a565fabaeff832`](https://github.com/jgraph/drawio/commit/b998f67261024ae24fcdf05be8a565fabaeff832)，本地 `VERSION` 为 `32.8.2`；官方 integration 示例基线为 [`321f82a19dd7f619bddfe5e0866bf548d98bd8f4`](https://github.com/jgraph/drawio-integration/commit/321f82a19dd7f619bddfe5e0866bf548d98bd8f4)；wiki 快照 HEAD 为 `1a6907f0ad07d660d49d06ea7e17ce45792b8d12`。

> 下文“事实”均有官方来源；“建议/原型”是本报告设计，不是 draw.io 官方承诺。行号均指本次已读取的本地快照。`S1` 等来源标识见第 9 节。

## 1. 结论：可行、需转换、不可承诺三层

| 层级 | 结论 | 依据 |
|---|---|---|
| **可行** | iframe embed JSON 协议能完成 `init → load → autosave/save → export`，宿主可取得完整 draw.io XML，并以 page ID + cell ID 对齐编辑前后模型。 | 官方完整示例和协议表 [S1][S2]；消息入口 `/tmp/drawio-research/EditorUi.js:37374-37448`，`init` 在 `39282-39286`；官方 wrapper `/tmp/drawio-research/diagram-editor.js:327-400`。 |
| **可行** | 官方 `diffSync` 可返回结构化 `patch` 与 `checksum`，适合宿主和当前 editor 同步、发现失配；完整 XML 仍应作为本次原型的权威快照。 | `load/autosave/patch/getDiff/resetDiff` 参考 [S1]；实现 `/tmp/drawio-research/EditorUi.js:38488-38494,38975-39073,39139-39188`。 |
| **需转换** | PlantUML 文本不能直接作为普通 `load.xml` 使用。公开 `load` 文档列出 draw.io XML、含 XML 的 SVG/PNG、Visio/Lucidchart/Gliffy，以及 CSV/Mermaid descriptor，**没有公开 PlantUML descriptor**。 | [S1] “Load action”；直接 XML 提取只处理 XML、图片 data URI、URI 编码和 draw.io 压缩数据，见 `/tmp/drawio-research/EditorUi.js:37450-37485`。 |
| **需转换且有损** | 固定源码里确有 `descriptor.format == 'plantuml'` 的本地单向解析分支，可将 PlantUML 转为 cells/image/wrapper；这不是公开参考列出的稳定契约，更不是 XML → PlantUML 的无损反向转换。若试用必须固定版本、限定图种/语法并单独验收。 | `/tmp/drawio-research/EditorUi.js:38782-38862`；官方 PlantUML 文档明确称为“partial implementation”，仍在开发 [S9]。 |
| **不可承诺** | 不能承诺通用 PlantUML ↔ draw.io XML 无损双向转换，也不能把任意拖动、手动新增节点/连线、样式或自动布局结果可靠写回标准 PlantUML。官方明确说 PlantUML 容器中后加的 shapes/connectors 不会反映到 PlantUML 代码。 | [S9] “While you can now add shapes … they won't be reflected”；PlantUML 有多个布局引擎及布局参数 [S10]。 |
| **可行但不是现成语义** | mxGraph XML 保留 ID、label、vertex/edge、parent/source/target、style、geometry 和 UserObject 自定义属性，足够生成“可识别的图结构 diff”；它不自动携带完整 UML 元模型，UML 类型需由受控 style/metadata 映射补充。 | 文件格式 [S6]；模型与随机 ID 说明 [S7]。 |

**推荐定位**：draw.io XML 是人工编辑的权威格式；PlantUML 是受限语义投影/再生成输入。LLM 读取自定义语义 diff，不直接阅读官方同步 patch。首轮不做自动 PlantUML 回写，避免把视觉编辑误当 UML 语义变更。

## 2. 最小 embed 协议

### 2.1 URL 与生命周期（事实）

在线入口：

```text
https://embed.diagrams.net/?embed=1&proto=json&spin=1&saveAndExit=1
```

- `embed=1` 开启 embed mode，`proto=json` 使用 JSON 字符串消息；官方要求在线 embed 使用 `embed.diagrams.net`，不是 `app.diagrams.net`。自托管时将 iframe 指向自己的 HTTP(S) origin。[S1][S2]
- editor 就绪后发送 `{event:'init'}`；宿主回复 `{action:'load', xml, autosave:1, diffSync:true, title}`。加载结束另有 `load` event。[S1][S2]
- 用户修改后，启用 autosave 时收到 `{event:'autosave', xml, patch?, checksum?}`；点击 Save 收到 `{event:'save', xml}`，Save & Exit 增加 `exit:true`；Exit 发送 `{event:'exit', modified}`。[S1][S2]
- `{action:'export', format:'xml'|'svg'|'xmlsvg'|'png'|'xmlpng'|...}` 返回 `export` event。`xml` 只返回当前 XML；`svg` 是图像；`xmlsvg`/`xmlpng` 同时携带可再编辑 XML。`asText:true` 时 SVG 可直接返回文本，否则是 data URI。[S1]；实现 `/tmp/drawio-research/EditorUi.js:37856-37957,38256-38320`。
- 官方最小宿主例子的核心顺序与按钮配置见 [S2] “A complete page” 和官方 wrapper [S8] `/tmp/drawio-research/diagram-editor.js:272-290,327-400`。

### 2.2 推荐最小协议（建议）

1. 用**未压缩** `<mxfile>`/`<mxGraphModel>` 加载，保存 `baselineXml`；不要从 PlantUML 字符串直接调用普通 `load.xml`。
2. `load` 同时设 `autosave:1`、`diffSync:true`，**不要** `patchOnly`：autosave 只更新草稿和状态，完整 XML 始终可取。
3. 收到 `save` 才形成候选版本：保存 `editedXml`，对 `baselineXml` 与 `editedXml` 自行做规范化结构 diff；autosave patch 只用于诊断，不累加成沟通结果。
4. 需要页面预览时随后请求 `export xmlsvg`；首轮也可以只取 `xml`，继续用现有 PlantUML SVG 作为“原图”，避免把两种渲染误认为同一图。
5. 每轮保存原始 XML、语义 diff、导出物和 editor 版本。模型重载/失配时用完整 XML + `resetDiff`，不试图让 LLM 修复同步 patch。

## 3. 消息安全与 `file://`

### 已证实事实

- 官方要求宿主同时校验 `event.origin === editorOrigin` 和 `event.source === iframe.contentWindow`，发送时使用明确的 editor origin，不用 `*`；返回的 XML/SVG 是不可信内容，不能用 `innerHTML` 注入宿主 DOM。[S2] “Security notes”；完整例子 `/tmp/drawio-wiki/repo/Embedding.md:51-76,242-249`。
- editor 自身在入口只比较消息来源窗口与 `window.opener`/`window.parent`；因此宿主的 origin + source 校验不可省略。[S2]；`/tmp/drawio-research/EditorUi.js:37430-37441`。
- 现代浏览器通常把 `file:` URL 视为 opaque origin，且具体行为依赖浏览器；向 `file:` 上下文发 `postMessage` 目前要求 `targetOrigin:'*'`，`file://` 不能充当安全限制。[S11]。所以“功能上可能收到消息”不等于“能建立稳定的 origin 安全边界”。
- 当前 `answer-with-uml` HTML CSP 是 `default-src 'none'`，没有允许 editor 的 `frame-src`，且 script 使用固定 hash；现有页面不能直接加入在线 iframe 和消息处理器而不调整生成策略。本仓库事实：`skills/answer-with-uml/scripts/uml.mjs:14025`。

### 原型建议

- **不采用 `file://` 作为集成基线**；用 `http://127.0.0.1:<port>/` 同时提供宿主页面和自托管 editor，分别配置明确的 origin。不要通过关闭浏览器安全策略绕过。
- iframe 从官方建议的 `sandbox="allow-scripts allow-same-origin"` 起步；只在验证需要时增加 popups/downloads/modals。[S2]
- 编辑结果以文本/XML 解析器处理；SVG 预览放 `<img>`，不直接注入页面 DOM。

## 4. 官方同步 patch 与 LLM 语义 diff 必须分开

### 4.1 官方 `diffSync`（事实）

- `diffSync:true` 后，`load` 响应带 checksum；autosave 默认同时带完整 XML、patch 和 checksum，`patchOnly:true` 才省略 XML。`patch/getDiff/resetDiff` 用于应用变更、查询当前 shadow 差分及重置基线。[S1] “Diff sync”；`/tmp/drawio-research/EditorUi.js:38975-39073`。
- patch 以 `u/i/r` 表示 update/insert/remove，按 page/cell ID 定位。cell diff 包含 value/xmlValue、parent/source/target、style、geometry 等；style 当前是整串替换，geometry 是编码后的 XML，不是“类重命名”“消息改向”等 UML 语义。[S1]；`/tmp/drawio-research/DiffSync.js:1944-2005,2211-2305,2563-2650`。
- 每次 autosave 后 shadow 更新到当前 pages，因此单个 patch 是**距上次 autosave**的增量，不天然等于“本轮编辑开始至 Save”的总差异。[S1]；`/tmp/drawio-research/EditorUi.js:39151-39183`。
- checksum 是同步一致性机制，不是跨版本、跨表示的语义 hash：实现遍历 pages 编码 XML，忽略部分本地默认，并把几何坐标四舍五入后纳入 hash。[S1]；`/tmp/drawio-research/EditorUi.js:7582-7645`。

### 4.2 面向 LLM 的 diff（建议）

宿主始终比较本轮两个完整 XML，输出确定性 JSON，可选附 Markdown 摘要：

```json
{
  "schema": "uml-edit-diff/v1",
  "page": {"id": "page-1", "name": "Payment"},
  "changes": [
    {"op":"update","id":"node-A","kind":"vertex","field":"label","before":"Gateway","after":"API Gateway"},
    {"op":"update","id":"node-A","kind":"vertex","field":"geometry","before":{"x":40,"y":40},"after":{"x":80,"y":40}},
    {"op":"update","id":"edge-1","kind":"edge","field":"target","before":"node-B","after":"node-C"}
  ],
  "unmapped": []
}
```

规范建议：

- key 固定为 `pageId/cellId`，输出按 page ID、change 类型、cell ID 排序，LF 换行、固定缩进；新增 cell 保留 editor 生成 ID，不根据标签猜“同一个对象”。官方说明自动 ID 是随机前缀加计数器，不能赋语义 [S7]。
- 分通道报告：`label/metadata`、`topology(parent/source/target)`、`style`、`geometry`。几何独立列 `x/y/width/height/relative/offset/waypoints/ports`，不伪装成 PlantUML 可表达变化。
- UserObject 同时保留可读 label 和受控 `umlKind/pumlAlias` 元数据；没有映射的 style/shape 放进 `unmapped`，禁止 LLM 猜测语义。
- 原始 XML 不舍弃。文本 diff 只比较规范化文本值；浮点显示精度、排序和容差属于本原型自定义规则，须通过验收，不能借用官方 checksum 的取整规则冒充无损比较。

## 5. PlantUML 转换策略

### 事实边界

- 公开 embed 参考没有列出 PlantUML descriptor；本基线实现有单向 `plantuml` 分支，两者必须分开表述。[S1]；`/tmp/drawio-research/EditorUi.js:38782-38862`。
- 官方 PlantUML 插入功能支持可编辑 Diagram wrapper 或 Image，可保存原文再生成；但明确只是部分语法实现，且容器内额外图形不会回写原文。[S9]
- embed 的通用 `sourceMetadata:{key,value}` 可把源数据放到 model root cell 并随保存 XML 返回；这能保存原文，**不意味着手工 cells 与原文保持同步**。[S1] “Source metadata”；实现 `/tmp/drawio-research/EditorUi.js:38797-38821`。

### 最小可行范围（建议）

1. 首轮只用受控 draw.io XML 模板验证编辑和 diff；PlantUML 转换另设实验开关。
2. 若接入源码中的 descriptor 分支，固定 draw.io 版本，先只选 sequence/class 的一小组语法做 PlantUML → XML；记录 parser warning/error，不支持即拒绝，不静默降级。
3. 保存原 PlantUML（宿主侧或 `sourceMetadata`）及 cell ↔ alias 映射。LLM 可对支持的 label/topology 变化提出 PlantUML 修订；几何变化仅以 diff 反馈给人，不声称标准 PlantUML 能恢复任意坐标。
4. 不自动覆盖原 `.puml`。遇到新增任意 shape、未知 style、组合/激活/守卫等未映射语义时，保留 draw.io XML 并标记需人工处理；不做“无损往返”承诺。

## 6. 自托管、离线与隐私

### 已证实事实

- 官方称 `src/main/webapp` 是完整静态站点，可直接放 HTTP web server，无需构建；没有 servlets 时失去云登录、proxy 等服务器能力。自托管 embed 使用同一协议，但 `X-Frame-Options`/CSP `frame-ancestors` 必须允许宿主。[S2][S4]
- `offline=1` 会关闭云集成和插件，**不等于自托管实例自动获得可安装离线应用**。官方指出仓库自带 service worker 面向 app.diagrams.net，引用仓库外资源，自托管通常安装失败；官方建议离线使用 Desktop。[S4] “Offline use and the service worker”。
- 自托管不等于所有导出均无服务：server export 只是代理，真正 export service 不在仓库；浏览器导出还可能涉及外部图片/字体/proxy。[S4] “Server endpoints”；PNG fallback `/tmp/drawio-research/EditorUi.js:38205-38242`。
- embed editor 本身不替宿主持久化图，宿主传入并接收 XML。[S2] 但使用 `embed.diagrams.net` 仍需从第三方加载 editor；不得由此推导“任何图数据/资源请求绝不离开本机”。敏感图优先自托管，并禁用不需要的集成；不要把秘密放入图。[S2]

### 原型部署建议

- 第一阶段用本机 loopback HTTP + 自托管静态 editor，明确两个 origin；先验证 XML/SVG，不引入云存储、自定义插件、proxy、协作或 PDF。
- 第二阶段在浏览器 Network 中实测字体、图片、导出请求，再测试断网。只有实测覆盖后才宣称“离线”；静态自托管和 `offline=1` 本身不够。
- 在线 embed 只作为协议对照环境，不放敏感架构内容。

## 7. 推荐原型流程与验收

```text
受控 draw.io XML
  → HTTP 宿主创建 sandbox iframe（固定 editorOrigin）
  → 校验 origin + source，收 init
  → load {xml, autosave:1, diffSync:true}
  → 人类编辑；autosave 仅存草稿
  → Save：保存完整 editedXml
  → 解析 baselineXml/editedXml，按 pageId/cellId 生成语义 + 拓扑 + 几何 diff
  → 可选 export xmlsvg 预览
  → LLM 读取 diff 和必要上下文，提出受限 PlantUML/UML 修改
  → 人确认后进入下一轮；不自动回写任意 PlantUML
```

| 验收场景 | 通过标准 |
|---|---|
| 初始化与伪造消息 | 只收到正确 iframe 的 `init` 才 load；错误 origin/source 不处理；目标不用 `*`。 |
| 文本与关系编辑 | 改 label、改 source/target 后，Save XML 与 diff 的 ID、前后值一致；重新 load editedXml 不丢变化。 |
| 几何编辑 | 移动/缩放只出现在 geometry 通道，坐标/waypoint 与 XML 一致；不被误写成 PlantUML 语义变化。 |
| 新增/删除/跨页 | insert/remove 和 page ID 稳定；新增随机 ID 不被按 label 错配；多页不串 ID。 |
| 连续 autosave | 多个增量 patch 不丢最终状态；最终沟通 diff 等于首轮 baseline 与 Save 快照比较，而非最后一条 patch。 |
| checksum/重载 | 人为失配后能由完整 XML + `resetDiff` 恢复；不把 checksum 当内容寻址 hash。 |
| PlantUML 受限集 | 支持样例得到预期 cells 和 alias；不支持样例明确报错/标记；额外绘图不产生“已回写 PlantUML”的假结论。 |
| 导出 | `xml` 可再载；`xmlsvg`/`xmlpng` 中可提取同一图 XML；普通 SVG/PNG 仅作图像，不承担 diff 源。 |
| HTTP、CSP 与 file | loopback HTTP 全流程可用；现有 CSP 只按最小范围调整；file:// 不作为验收目标。 |
| 隐私/离线 | 自托管下无意外云存储；导出/字体请求有记录；断网结论仅限实际通过的功能集合。 |

## 8. 主要风险与未验证项

- **模型风险**：mxGraph 是通用图模型，不是完整 UML 元模型；style 名称和自定义 metadata 必须形成受控映射。
- **转换风险**：公开文档与源码 PlantUML descriptor 能力不完全一致；升级可能改变行为，必须 pin 版本并做样例回归。
- **保真风险**：PlantUML 自动布局与 draw.io 自由几何不是同一信息模型，双向同步会有单向或丢失信息。
- **diff 风险**：cell ID 只在本页内唯一；删除后重建不能靠同名识别；XML 属性顺序、浮点和压缩表示必须先规范化。
- **安全风险**：跨 iframe 消息、不可信 SVG/XML、CSP、iframe navigation 都是边界；不能因 editor 校验 source 就省略宿主校验。
- **隐私风险**：在线 editor、外部字体/图片及远程 export 都可能形成外部请求，需实测而不是仅凭“client-side”推断。
- **本次未验证**：未运行 iframe 真机流程，未验证本基线 PlantUML descriptor 的实际消息兼容性，未导出 XML/SVG/PNG，未测试 file:// 各浏览器表现，未做断网、CSP、多页、checksum 冲突或往返样例，也未实现规范化 diff。上述均为后续原型验收，不在本文冒充实测结果。

## 9. 官方来源与本地证据索引

- **[S1] draw.io Embed mode reference**：<https://www.drawio.com/docs/reference/embed-mode/>，章节 Initialisation、Load action、Autosave、Save and exit events、export、Diff sync、Source metadata。
- **[S2] 官方 Embedding wiki**：<https://github.com/jgraph/drawio/wiki/Embedding>；本地 `/tmp/drawio-wiki/repo/Embedding.md:12-151,242-249`。官方完整页同时展示精确 origin/source 校验。
- **[S3] 固定版 EditorUi.js**：<https://github.com/jgraph/drawio/blob/b998f67261024ae24fcdf05be8a565fabaeff832/src/main/webapp/js/diagramly/EditorUi.js>；本地 `/tmp/drawio-research/EditorUi.js`，行号见各节。
- **[S4] 官方 Self Hosting wiki**：<https://github.com/jgraph/drawio/wiki/Self-Hosting>；本地 `/tmp/drawio-wiki/repo/Self-Hosting.md:14-20,166-196`。
- **[S5] 固定版 DiffSync.js**：<https://github.com/jgraph/drawio/blob/b998f67261024ae24fcdf05be8a565fabaeff832/src/main/webapp/js/diagramly/DiffSync.js>；本地 `/tmp/drawio-research/DiffSync.js`。
- **[S6] 官方 File Format wiki**：<https://github.com/jgraph/drawio/wiki/File-Format>；本地 `/tmp/drawio-wiki/repo/File-Format.md:174-285,395-474`（未压缩、cell/geometry/UserObject、SVG/PNG 内嵌 XML）。
- **[S7] 官方 Graph Model wiki**：<https://github.com/jgraph/drawio/wiki/Graph-Model>；本地 `/tmp/drawio-wiki/repo/Graph-Model.md:49-83,185-219`。
- **[S8] 官方 integration 示例**：<https://github.com/jgraph/drawio-integration>；固定 wrapper <https://github.com/jgraph/drawio-integration/blob/321f82a19dd7f619bddfe5e0866bf548d98bd8f4/examples/embed-mode/diagram-editor.js>；本地 `/tmp/drawio-research/diagram-editor.js`。
- **[S9] 官方 PlantUML 插入文档**：<https://www.drawio.com/docs/manual/insert/insert_plantuml/>，首段 partial implementation 与额外 shapes/connectors 不回写说明。
- **[S10] PlantUML 官方布局引擎文档**：<https://plantuml.com/layout-engines>，Graphviz/Smetana/VizJs/ELK 与 sequence engines。
- **[S11] MDN 浏览器安全文档**：<https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy#file_origins>；<https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage>（origin/source/targetOrigin 与 file: 注意事项）。

本次仅新增本报告；临时源码/wiki 快照不是仓库交付物。

## 附录：原型视觉保真补充

**反馈解释**：PlantUML SVG 由 PlantUML 渲染器生成；descriptor 走的是 draw.io 自带 `mxPlantUmlToDrawio` 解析和 mxGraph 渲染，不调用 PlantUML server。因此即使语义相同，坐标、尺寸、连线和字体也不应期待与 PlantUML SVG 一致。本附录只依据固定源码与官方文档，没有运行视觉对照。[S3][S9]

### `descriptor:{format:'plantuml'}` 的实际分支（事实）

| descriptor 选项 | 固定源码行为 | 编辑边界 |
|---|---|---|
| `image:true` | `parsePlantUmlImage` 先解析成 draw.io cells，再创建 `shape=image` cell；其 SVG 也是 **draw.io 自己渲染**的图，不是 PlantUML SVG。源文放在 `plantUmlData` 供重新编辑/再生成。 | 内部图形不可单独编辑，不能产生 cell 级语义 diff。源码 `/tmp/drawio-research/EditorUi.js:21083-21102,38837-38846`。 |
| 默认（无 `image`，无 `wrap`） | `parsePlantUmlDiagram → mxPlantUmlToDrawio.parseText` 返回 draw.io XML，随后直接 `afterParse(xml)`。 | 是 draw.io cells，而非一张图片；sequence 的 lifeline/message 等元素可成为图模型对象。但它是 draw.io 的通用图形表示，不等于完整 UML 元模型，也不保证所有 PlantUML sequence 语法。源码 `EditorUi.js:21039-21079,38847-38860`。 |
| `wrap:true` | 在上述 cells 外包一层 `mxPlantUmlToDrawio.wrapGroup`；固定 converter 的 wrapper 保存 `plantUmlData`，子 cell 可带 `plantUmlId/plantUmlBaseStyle/plantUmlBaseValue`。 | **不是单纯图片**，而是携带源文的整体容器及其子 cells；是否锁定及双击重新生成属于 wrapper 交互层，不能误述为 descriptor 本身只返回不可编辑图片。源码 `EditorUi.js:38847-38858`；bundle `/tmp/drawio-research/drawio-plantuml.min.js:500`（压缩长行）。 |

因此，对受支持的 sequence，**默认分支能产生真正可编辑的 draw.io 图形，wrapper 分支也不是图片**；但“真正可编辑”只表示编辑 mxGraph cells，不表示以 PlantUML 原生语义编辑，更不表示保留 PlantUML 的渲染。解析器会返回被丢弃行/忽略指令的 soft warnings，仍可能给出可用 XML，所以调用方必须检查警告，不能把“转换成功”当作完整保真。[S3] `EditorUi.js:21031-21079`。

### layout 与源同步（事实）

- 坐标由 converter 生成。`wrap:true` 时 draw.io 明确不像 Mermaid 那样额外 normalize，而是保留 converter 自身边距；没有恢复 PlantUML SVG 原始坐标的代码路径。[S3] `EditorUi.js:38847-38857`。
- `plantUmlData` 保存源文，wrapper 的编辑入口可以重新解析并替换内容；这不等于监听每个子 cell 的手工变化并回写源文。官方明确说明：PlantUML 容器里后加的 shapes/connectors 不会反映到 PlantUML 代码。[S9]
- 官方 embed `Load action` 的公开格式清单只有 CSV/Mermaid descriptor，**没有 PlantUML descriptor**；以上 PlantUML 参数只能认定为固定版本的源码能力，不能认定为公开稳定协议。公开文档的 Mermaid `wrap/sourceMetadata` 说明也不能自动套成 PlantUML 的稳定性承诺。[S1]

### 采用建议（建议）

1. **需要继续显示原 PlantUML SVG 时，优先自有受限 sequence 映射**：以现有 SVG 作视觉基线，受控生成 lifeline/message cells、稳定 `pumlAlias` 和元数据；明确支持的 actor/participant、同步消息、返回消息与有限组合片段，超出即拒绝。这样视觉、ID 映射和 LLM diff 都可控。
2. **不要为了视觉保真采用官方 converter**：它解决的是“本地把 PlantUML 变为 draw.io 图”，不是“复刻 PlantUML SVG”。`image:true` 仅适合整图再生成，不能承担 cell 级人工编辑；默认/`wrap` 可评估可编辑性，但应接受全新的 draw.io 视觉。
3. **自有映射也不承诺任意几何回写 PlantUML**：只把受支持的文本/关系变化映射回源；自由移动、新增未知图形等保留为 draw.io-only diff。若未来试官方 descriptor，须 pin 当前版本、使用默认或 `wrap` 分支并检查 warnings，通过同一组 sequence 样例后才能采用；不能把未公开分支当作长期兼容接口。
