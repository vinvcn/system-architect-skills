# System Architect Skills

面向系统架构工作的 agent skills 集合。每个 `skills/<name>/` 目录都是自包含的：说明、参考资料、脚本和运行时资产放在同一个目录中，便于按目录复制或安装。

## Skills

- **[answer-with-uml](./skills/answer-with-uml/SKILL.md)** 根据上下文提炼一个核心问题，在同一轮给出可选关注点、推荐理由、图题和图种。回复「按推荐画」、选择编号或直接修改范围即可确认。确认后默认生成并打开带证据快照的离线 HTML。

阅读器在一个纵向页面中展示完整总结和按图标题跳转的目录。每张图下方可以查看证据和 PlantUML 源码。支持时序图边界分组、按编号双向联动、全屏拖拽缩放、证据代码高亮和按图局部修订。

## 安装 answer-with-uml

要求 Node.js 20+ 和 Java。普通渲染不需要 Graphviz、Chrome 或网络。

安装时保留完整的 `scripts/` 和 `vendor/`。渲染时会把阅读器嵌入 HTML。新草稿的写法见 [图文叙事示例](./skills/answer-with-uml/SKILL.md#4-生成并打开有证据的离线-html)。

以下命令将完整目录安装到 OpenCode 的全局 skills 目录。

```bash
mkdir -p ~/.config/opencode/skills/answer-with-uml
cp -a skills/answer-with-uml/. ~/.config/opencode/skills/answer-with-uml/
node ~/.config/opencode/skills/answer-with-uml/scripts/uml.mjs doctor
```

也可以复制到某个项目的 `.opencode/skills/answer-with-uml`，作为项目级 skill 使用。

## 阅读器回归测试

运行 `python3 tests/test_reader.py` 检查编号诊断、旧稿兼容、局部修订和快照保留。已安装 Python Playwright 和 Chromium 时，用 `UML_BROWSER=1 python3 tests/test_reader.py` 加测总结与目录、纵向滚动、离线代码高亮、图文联动、全屏、拖拽、缩放和窄屏布局。这些测试依赖仅用于开发。

## 维护语法高亮

CLI 使用随包附带的 highlight.js 按扩展名高亮代码。HTML 离线阅读只需要生成好的标记和样式。第三方许可见 [BSD-3-Clause](skills/answer-with-uml/vendor/highlight/LICENSE.txt)。更新语言列表时，在可解析 `highlight.js@11.12.0` 和 `esbuild@0.28.2` 的开发环境运行 `node tools/build-highlight.cjs`，同步核对许可并重新运行测试。
