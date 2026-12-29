"""Run with python3 tests/test_reader.py. Set UML_BROWSER=1 to include offline Chromium."""

import base64
import json
import os
import re
import subprocess
import tempfile
import unittest
from html import unescape
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1] / "skills" / "answer-with-uml"
CLI = SKILL / "scripts" / "uml.mjs"
FLOW = """@startuml
hide footbox
box "Module A" #F1F9F4
participant Web
end box
box "Module B" #F2F7FC
participant Job
participant Runner
end box
Web ->> Job : <b>C7</b> submit
Job -> Runner : (C7) start
Runner --> Job : done
@enduml"""
DRAFT = f"""---
title: 任务执行
---

# 总结

**第一段** 任务交接后在后台执行。

还有第二段说明。

## 如何执行？ {{id=flow}}

按模块分组。

~~~plantuml
{FLOW}
~~~

> reading: C7 任务交接｜后台执行。
> evidence: source.py#L2-L3
> status: fact

补充说明也应留在第一张图下方。

## 哪个模块执行？ {{id=parts}}

~~~plantuml
@startuml
component "C7 Worker" as B
[Web] ..> B
@enduml
~~~

> reading: C7 执行者｜后台模块负责执行。
> status: inference
"""


def manifest(html):
    encoded = re.search(r'id="uml-document"[^>]*>([^<]+)', html)[1]
    return json.loads(base64.b64decode(encoded))


def svg_labels(html):
    return [unescape(t) for t in re.findall(r"<text\b[^>]*>([^<]+)</text>", html)]


class Reader(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.root / "source.py"
        self.source.write_text(
            "pass\ndef original():\n    return '<b>plain & safe</b>'", encoding="utf8"
        )
        self.page = self.root / "test.html"

    def run_cli(self, *args, text=None):
        return subprocess.run(
            ["node", CLI, *args],
            check=False,
            input=text,
            cwd=self.root,
            capture_output=True,
            encoding="utf8",
        )

    def cli(self, *args, text, ok=True):
        result = self.run_cli(*args, text=text)
        self.assertEqual(result.returncode == 0, ok, result.stderr or result.stdout)
        return json.loads(result.stdout if ok else result.stderr)

    def render(self, draft=DRAFT):
        self.cli("render", "-", "--no-open", "-o", self.page, text=draft)
        return self.page.read_text(encoding="utf8")

    def test_opt_guard(self):
        draft = """## 导出任务 {id=export}

~~~plantuml
@startuml
opt [job.state == "queued"]
  A -> B : export
end
@enduml
~~~
"""
        html = self.render(draft)
        self.assertIn('[job.state == "queued"]', svg_labels(html))
        self.assertEqual(manifest(html)["source"], draft)

    def test_sequence_fragment_guards(self):
        draft = """## 支付 {id=payment}
~~~plantuml
@startuml
alt [payment approved]
  opt #LightBlue [任务状态为 queued]
    A -> B : export
  end
else [payment declined]
  B -> A : reject
end
loop retries < 3
  A -> B : retry
end
opt [[#export-docs Export docs]]
  A -> B : read
end
note over A
opt [literal note text]
end note
@enduml
~~~
"""
        html = self.render(draft)
        labels = svg_labels(html)
        self.assertIn('href="#export-docs"', html)
        for expected in (
            "[payment approved]",
            "[任务状态为 queued]",
            "[payment declined]",
            "[retries < 3]",
            "Export docs",
            "opt [literal note text]",
        ):
            self.assertIn(expected, labels)

    def test_guard_links_survive_check_and_patch(self):
        flow = """@startuml
opt [C7 任务就绪]
  Web -> Job : submit
end
@enduml"""
        draft = DRAFT.split("## 哪个模块执行？")[0].replace(FLOW, flow)
        self.cli("check", "-", text=draft)
        self.render(draft)
        revised = flow.replace("任务就绪", "已收到任务")
        self.cli("patch", self.page, "--diagram", "flow", "--stdin", text=revised)
        saved = self.page.read_text(encoding="utf8")
        self.assertIn("[C7 已收到任务]", svg_labels(saved))
        self.assertEqual(manifest(saved)["source"], draft.replace(flow, revised))

    def test_narrative_example(self):
        guide = (SKILL / "NARRATIVE.md").read_text(encoding="utf8")
        draft = guide.split("~~~markdown\n", 1)[1].split("\n~~~", 1)[0]
        self.cli("check", "-", text=draft)
        data = manifest(self.render(draft))
        self.assertEqual([story["id"] for story in data["stories"]], ["payment-flow"])
        self.assertEqual([n["key"] for n in data["stories"][0]["notes"]], ["C1", "C2"])
        self.assertEqual(data["evidence"], [])

    def test_extract_then_refresh_evidence(self):
        original = self.render()
        flow = self.run_cli("extract", self.page, "--diagram", "flow")
        self.assertEqual(flow.returncode, 0, flow.stderr)
        self.assertEqual(flow.stdout, FLOW)
        self.assertEqual(self.page.read_text(encoding="utf8"), original)

        revised = flow.stdout.replace("submit", "enqueue")
        self.cli("patch", self.page, "--diagram", "flow", "--stdin", text=revised)
        self.source.write_text("pass\ndef updated():\n    return 42", encoding="utf8")
        draft = self.run_cli("extract", self.page)
        self.assertEqual(draft.returncode, 0, draft.stderr)
        self.assertEqual(draft.stdout, DRAFT.replace(FLOW, revised))
        self.assertEqual(
            self.run_cli("extract", self.page, "--diagram", "flow").stdout, revised
        )

        self.cli("check", "-", text=draft.stdout)
        refreshed = manifest(self.render(draft.stdout))
        self.assertIn(revised, refreshed["source"])
        self.assertIn("def updated()", refreshed["evidence"][0]["content"])

    def test_extract_fails_without_writing(self):
        original = self.render()
        missing = self.run_cli("extract", self.page, "--diagram", "absent")
        self.assertNotEqual(missing.returncode, 0)
        self.assertEqual(missing.stdout, "")
        diagnostic = json.loads(missing.stderr)["diagnostics"][0]
        self.assertEqual(diagnostic["diagramId"], "absent")
        self.assertIn("flow", diagnostic["hint"])
        self.assertEqual(self.page.read_text(encoding="utf8"), original)

        self.page.write_text("<html></html>", encoding="utf8")
        invalid = self.run_cli("extract", self.page)
        self.assertNotEqual(invalid.returncode, 0)
        self.assertEqual(invalid.stdout, "")
        self.assertEqual(self.page.read_text(encoding="utf8"), "<html></html>")

    def test_single_reader(self):
        html = self.render()
        for marker in (
            'id="article"',
            "article-mode",
            "read-mode",
            "focus-toggle",
            "theme-toggle",
            "查看全文",
            "互动读图",
        ):
            self.assertNotIn(marker, html)
        self.assertEqual(html.count("<main "), 1)
        self.assertEqual(html.count('class="study"'), 2)
        self.assertIn("<strong>第一段</strong>", html)
        self.assertLess(html.index("还有第二段说明"), html.index('id="story-flow"'))
        self.assertLess(html.index('id="story-flow"'), html.index('id="story-parts"'))
        self.assertEqual(len(re.findall(r"<svg [^>]*data-diagram-id=", html)), 2)

    def test_highlight(self):
        html = self.render()
        data = manifest(html)
        self.assertEqual(data["snippets"][0]["name"], "Python")
        markup = data["snippets"][0]["html"]
        self.assertIn("hljs-keyword", markup)
        self.assertIn("&lt;b&gt;plain &amp; safe&lt;/b&gt;", markup)
        self.assertIn("return '<b>plain & safe</b>'", data["evidence"][0]["content"])
        self.source.rename(self.root / "source.unknown")
        plain = manifest(self.render(DRAFT.replace("source.py", "source.unknown")))
        self.assertEqual(plain["snippets"][0]["name"], "纯文本")
        self.assertNotIn("<b>", plain["snippets"][0]["html"])

    def test_patch(self):
        original = self.render()
        self.source.write_text("changed", encoding="utf8")
        args = ("patch", self.page, "--stdin", "--diagram", "flow")
        self.cli(*args, text=FLOW.replace("C7", "C8"), ok=False)
        self.assertEqual(self.page.read_text(encoding="utf8"), original)
        self.cli(*args, text=FLOW.replace("submit", "enqueue"), ok=True)
        saved = self.page.read_text(encoding="utf8")
        self.assertIn("enqueue", saved)
        other = re.search(
            r'<svg [^>]*data-diagram-id="parts".*?</svg>', original, re.DOTALL
        )[0]
        self.assertIn(other, saved)
        self.assertEqual(manifest(saved)["evidence"], manifest(original)["evidence"])
        self.assertEqual(manifest(saved)["snippets"], manifest(original)["snippets"])
        self.assertEqual(manifest(saved)["stories"][0]["notes"][0]["key"], "C7")

    def test_invalid_links(self):
        first = DRAFT.split("## 哪个模块执行？")[0]
        for change, diagnostic in [
            (first.replace("C7 任务", "C9 任务"), "缺少结论编号"),
            (first.replace("(C7)", "C7"), "主位置"),
            (first.replace("(C7)", "C8"), "缺少对应"),
            (first + "> reading: C7 重复｜说明\n> status: fact\n", "重复"),
            (first.replace("> status: fact", ""), "缺少 status"),
        ]:
            with self.subTest(diagnostic):
                error = self.cli("check", "-", text=change, ok=False)["diagnostics"][0]
                self.assertEqual(error["diagramId"], "flow")
                self.assertGreater(error["line"], 0)
                self.assertIn(diagnostic, error["message"])

    def test_legacy(self):
        old = DRAFT.split("## 哪个模块执行？")[0].replace("C7 任务交接｜", "")
        old = old.replace(
            "@enduml",
            """legend left
<b>C7 任务交接</b>
后台执行。
<b>配色图例</b>
旧配色
endlegend
@enduml""",
        )
        html = self.render(old)
        self.assertNotIn("旧配色", html)
        self.assertEqual(manifest(html)["source"], old)
        self.assertEqual(manifest(html)["stories"][0]["notes"][0]["title"], "任务交接")

    @unittest.skipUnless(os.environ.get("UML_BROWSER") == "1", "optional browser test")
    def test_interaction(self):
        from playwright.sync_api import sync_playwright

        self.render()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page(
                offline=True, viewport={"width": 1320, "height": 800}
            )
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(self.page.as_uri())
            page.set_default_timeout(4000)
            first = page.locator("#story-flow")
            second = page.locator("#story-parts")
            self.assertIn("还有第二段说明", page.inner_text("#overview"))
            self.assertIn("补充说明", page.inner_text("#chapters"))
            self.assertEqual(
                page.locator(".outline a").all_inner_texts(),
                ["总结", "如何执行？", "哪个模块执行？"],
            )
            self.assertTrue(first.is_visible() and second.is_visible())
            self.assertGreater(
                second.bounding_box()["y"],
                first.bounding_box()["y"] + first.bounding_box()["height"],
            )
            card = first.locator(".claim[data-key=C7]")
            card.hover()
            page.wait_for_selector("#story-flow [data-ui=linker]:visible")
            self.assertEqual(
                first.locator("[data-ui=stage] .on-story:visible").count(), 2
            )
            card.click()
            inline = first.locator("[data-ui=stage]")
            initial = inline.locator("svg").bounding_box()["width"]
            inline.hover()
            page.mouse.wheel(0, 1400)
            page.wait_for_function("() => window.scrollY > 200")
            self.assertEqual(inline.locator("svg").bounding_box()["width"], initial)
            page.wait_for_selector("[data-view=parts][aria-current=location]")
            self.assertEqual(
                second.locator(".claim").get_attribute("aria-pressed"), "true"
            )
            page.mouse.wheel(0, -1400)
            page.wait_for_function("() => window.scrollY === 0")
            page.click("[data-view=parts]")
            page.wait_for_function("() => window.scrollY > 200")
            page.click("[data-view=flow]")
            page.wait_for_selector("[data-view=flow][aria-current=location]")
            first.locator("[data-ui=refs]").click()
            self.assertIn("original", page.inner_text("#drawer"))
            self.assertEqual(
                page.locator(".evidence-code .gutter").text_content(), "2\n3"
            )
            self.assertTrue(page.is_visible(".evidence-code .hljs-keyword"))
            self.assertEqual(
                page.locator(".evidence-code code").text_content(),
                self.source.read_text().split("\n", 1)[1],
            )
            self.assertEqual(page.locator(".evidence-code b").count(), 0)
            page.keyboard.press("Escape")
            previous_y = page.evaluate("scrollY")
            inline.click()
            page.wait_for_selector("body.immersive")
            page.wait_for_function(
                "() => !document.fullscreenEnabled || !!document.fullscreenElement"
            )
            page.evaluate(
                "() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))"
            )
            svg = inline.locator("svg")
            before = svg.bounding_box()
            stage = inline.bounding_box()
            x, y = stage["x"] + stage["width"] / 2, stage["y"] + stage["height"] / 2
            page.mouse.move(x, y)
            page.dispatch_event(
                "#story-flow [data-ui=stage]",
                "wheel",
                {"clientX": x, "clientY": y, "deltaY": -180},
            )
            page.wait_for_function(
                "w => document.querySelector('#story-flow [data-ui=stage] svg').getBoundingClientRect().width>w",
                arg=before["width"],
            )
            zoomed = svg.bounding_box()
            page.mouse.down()
            page.mouse.move(x + 42, y - 25, steps=5)
            page.mouse.up()
            self.assertAlmostEqual(svg.bounding_box()["x"] - zoomed["x"], 42, delta=1)
            page.keyboard.press("Escape")
            page.wait_for_selector("body.immersive", state="detached")
            self.assertAlmostEqual(page.evaluate("scrollY"), previous_y, delta=2)
            self.assertEqual(
                page.locator("#article-mode,#read-mode,#article").count(), 0
            )
            self.assertEqual(page.locator("svg[data-diagram-id]").count(), 2)
            first.locator("[data-ui=src]").click()
            self.assertEqual(page.locator("#drawer pre").text_content().strip(), FLOW)
            page.click(".drawer-close")
            self.assertFalse(page.locator("#drawer").is_visible())
            self.assertTrue(page.locator("#reader").is_visible())
            page.emulate_media(media="print")
            self.assertTrue(first.locator("svg[data-diagram-id]").is_visible())
            self.assertTrue(page.locator("#overview").is_visible())
            page.emulate_media(media="screen")
            page.set_viewport_size({"width": 390, "height": 780})
            page.wait_for_function(
                "() => document.querySelector('#story-flow [data-ui=mini]').textContent.length > 0"
            )
            self.assertIn("任务交接", first.locator("[data-ui=mini]").inner_text())
            self.assertFalse(first.locator("[data-ui=linker]").is_visible())
            browser.close()
            self.assertFalse(errors, errors)


if __name__ == "__main__":
    unittest.main()
