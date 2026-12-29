# System Architect Skills

面向系统架构工作的 agent skills 集合。每个 `skills/<name>/` 目录都是自包含的：说明、参考资料、脚本和运行时资产放在同一个目录中，便于按目录复制或安装。

## Skills

- **[answer-with-uml](./skills/answer-with-uml/SKILL.md)** 根据上下文提炼一个核心问题，在同一轮给出可选关注点、推荐理由、图题和图种。回复「按推荐画」、选择编号或直接修改范围即可确认。确认后默认生成并打开带证据快照的离线 HTML。

| 你想做什么 | 技能如何处理 |
| --- | --- |
| 只在聊天里看图源 | 确认范围后返回 PlantUML 代码块，不创建文件。 |
| 生成离线文档 | 按 [图文叙事示例](./skills/answer-with-uml/NARRATIVE.md#示例) 组织结论和证据，再 [检查并渲染](./skills/answer-with-uml/RENDER.md)。 |
| 从 HTML 恢复草稿或修改一张图 | [提取与修订](./skills/answer-with-uml/REVISE.md) 使用 HTML 内嵌的最新源稿。只改图时保留其余图和快照，更新代码证据时重新渲染。 |
| 看完图继续追问 | 聊天回复末尾会根据图中细节和未验证项[推荐追问](./skills/answer-with-uml/FOLLOW-UP.md)，用 ⭐ 标出首选。回复编号即可继续。只要源码时省略推荐。 |

### 阅读离线文档

页面按原稿顺序纵向展示总结和每张图。用顶部目录按图题跳转，在图上滚动也能上下阅读。图下方的「证据」和「PlantUML」可查看、复制代码快照和图源。代码高亮保留原文件行号，未知类型按纯文本显示。

- **对照图文**　悬停或聚焦结论可定位到图中相应位置，悬停图中编号也能反查文字。点击结论固定，再点解除。切图保留共有编号，窄屏通过编号切换。
- **查看细节**　正文用按钮或 Ctrl 加滚轮缩放单图。点击图面全屏，拖动平移，滚轮或双指缩放。支持方向键、`+`、`-`，按 `0` 适应窗口，按 `Esc` 回到原阅读位置。

## 安装 answer-with-uml

要求 Node.js 20+ 和 Java。普通渲染不需要 Graphviz、Chrome 或网络。

安装时复制整个技能目录，保留入口旁的参考文档、`scripts/` 和 `vendor/`。渲染时会把阅读器嵌入 HTML。

以下命令将完整目录安装到 OpenCode 的全局 skills 目录。

```bash
mkdir -p ~/.config/opencode/skills/answer-with-uml
cp -a skills/answer-with-uml/. ~/.config/opencode/skills/answer-with-uml/
node ~/.config/opencode/skills/answer-with-uml/scripts/uml.mjs doctor
```

也可以复制到某个项目的 `.opencode/skills/answer-with-uml`，作为项目级 skill 使用。

## 阅读器回归测试

运行 `python3 tests/test_reader.py` 检查草稿示例、编号诊断、旧稿兼容、图源提取、局部修订和证据刷新。已安装 Python Playwright 和 Chromium 时，用 `UML_BROWSER=1 python3 tests/test_reader.py` 加测总结与目录、纵向滚动、离线代码高亮、图文联动、全屏、拖拽、缩放和窄屏布局。这些测试依赖仅用于开发。

## 维护语法高亮

CLI 使用随包附带的 highlight.js 按扩展名高亮代码。HTML 离线阅读只需要生成好的标记和样式。第三方许可见 [BSD-3-Clause](skills/answer-with-uml/vendor/highlight/LICENSE.txt)。更新语言列表时，在可解析 `highlight.js@11.12.0` 和 `esbuild@0.28.2` 的开发环境运行 `node tools/build-highlight.cjs`，同步核对许可并重新运行测试。
