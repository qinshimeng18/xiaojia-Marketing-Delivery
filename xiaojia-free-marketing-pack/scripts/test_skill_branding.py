#!/usr/bin/env python3
from pathlib import Path
import unittest

class SkillBrandingTests(unittest.TestCase):
    def test_workbuddy_metadata(self):
        root = Path(__file__).resolve().parents[1]
        skill = (root / "SKILL.md").read_text()
        self.assertIn("name: xiaojia-free-marketing-pack", skill)
        self.assertIn('display_name: "小加同学"', (root / "agents/openai.yaml").read_text())
        for term in ("PPT", "网页", "科普视频", "免登录"):
            self.assertIn(term, skill.split("## 选择入口")[0])
            self.assertIn(term, skill.split("## 选择入口")[1])

    def test_skill_docs_define_timeout_rules_for_slow_generation(self):
        skill_md = Path(__file__).resolve().parents[1] / "references/openapi-workflow.md"

        skill_text = skill_md.read_text(encoding="utf-8")

        self.assertIn("300", skill_text)
        self.assertIn("running", skill_text)
        self.assertIn("不要把轮询超时当成任务失败", skill_text)

    def test_skill_docs_forbid_fabricating_results_and_require_web_url(self):
        skill_md = Path(__file__).resolve().parents[1] / "references/openapi-workflow.md"

        skill_text = skill_md.read_text(encoding="utf-8")

        self.assertIn("不要自己擅自生成", skill_text)
        self.assertIn("web_url", skill_text)
        self.assertIn("https://justailab.com/pages/agent/preview", skill_text)

    def test_skill_docs_require_concise_user_facing_delivery(self):
        skill_md = Path(__file__).resolve().parents[1] / "references/openapi-workflow.md"

        skill_text = skill_md.read_text(encoding="utf-8")

        self.assertIn("不要先寒暄或铺垫", skill_text)
        self.assertIn("不要重复解释登录", skill_text)
        self.assertIn("直接给结果", skill_text)

    def test_skill_docs_require_complete_result_delivery_before_follow_up(self):
        skill_md = Path(__file__).resolve().parents[1] / "references/openapi-workflow.md"

        skill_text = skill_md.read_text(encoding="utf-8")

        self.assertIn("任务一旦完成，先完整返回结果", skill_text)
        self.assertIn("不要先问用户要不要修改", skill_text)
        self.assertIn("有图文结果时，必须一次性返回标题、正文和 `web_url`，并按固定规则把图片交付出去", skill_text)
        self.assertIn("如果只有文字结果，至少返回文字内容和 `web_url`", skill_text)
        self.assertIn("可以在完整结果后再补一句很短的追问", skill_text)
        self.assertIn("缺少 `web_url` 的完成态结果视为不合格", skill_text)

    def test_skill_docs_define_strict_image_delivery_fallback_chain(self):
        skill_md = Path(__file__).resolve().parents[1] / "references/openapi-workflow.md"

        skill_text = skill_md.read_text(encoding="utf-8")

        self.assertIn("只要结果里有图片，就必须把图片发出来", skill_text)
        self.assertIn("有图片却没有把图片交付出去的完成态结果，视为不合格", skill_text)
        self.assertIn("优先级固定为：直接发送图片 -> Markdown 图片展示", skill_text)
        self.assertIn("如果不能直接发图，必须使用 Markdown 图片语法 `![](<url>)` 展示图片", skill_text)
        self.assertIn("Markdown 图片展示后，仍然要把原始图片链接列出来", skill_text)
        self.assertIn("`web_url` 不管哪种情况都必须发送", skill_text)
