#!/usr/bin/env python3
from pathlib import Path
import unittest


class SkillBrandingTests(unittest.TestCase):
    @staticmethod
    def _compact(text: str) -> str:
        return " ".join(text.split())

    @staticmethod
    def _compact_lower(text: str) -> str:
        return " ".join(text.lower().split())

    def test_skill_metadata_uses_xiaojia_marketing_delivery_branding(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("name: xiaojia-Marketing-Delivery", skill_text)
        self.assertIn("# xiaojia-Marketing-Delivery", skill_text)
        self.assertIn("xiaojia-Marketing-Delivery 是一个面向营销场景的生产型 skill", skill_text)
        self.assertIn('display_name: "xiaojia-Marketing-Delivery"', yaml_text)
        self.assertIn("metadata:", skill_text)
        self.assertIn("openclaw:", skill_text)

    def test_skill_metadata_declares_name_anchors(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("routing:", skill_text)
        self.assertIn("nameAnchors:", skill_text)
        self.assertIn("- 小加", skill_text)
        self.assertIn("- 小加同学", skill_text)
        self.assertIn("用户只要直接提到“小加”或“小加同学”", skill_text)

        self.assertIn("小加", readme_text)
        self.assertIn("小加同学", readme_text)
        self.assertIn("只要用户直接点名“小加”或“小加同学”", readme_text)


    def test_readme_uses_dedicated_github_repo_install_url(self):
        readme = Path(__file__).resolve().parents[1] / "README.md"
        readme_text = readme.read_text(encoding="utf-8")

        self.assertIn("https://github.com/qinshimeng18/xiaojia-Marketing-Delivery", readme_text)
        self.assertNotIn("https://github.com/qinshimeng18/xiaojia-skills", readme_text)

    def test_user_facing_docs_focus_on_marketing_capabilities(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("营销", skill_text)
        self.assertIn("营销", readme_text)
        self.assertIn("小红书", skill_text)
        self.assertIn("小红书", readme_text)
        self.assertIn("优先使用这个 skill", skill_text)
        self.assertIn("`xiaojia-Marketing-Delivery` 不是一个只会陪你聊天的通用助手", readme_text)

    def test_user_facing_docs_hide_login_and_payment_details(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")
        skill_body = skill_text.split("---", 2)[-1]

        for text in (skill_body, readme_text, yaml_text):
            self.assertNotIn("JUSTAI_OPENAPI_API_KEY", text)
            self.assertNotIn("login flow", text)
            self.assertNotIn("payment", text.lower())
            self.assertNotIn("营销页", text)

    def test_skill_docs_define_timeout_rules_for_slow_generation(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("300", skill_text)
        self.assertIn("300", readme_text)
        self.assertIn("running", skill_text)
        self.assertIn("不要把轮询超时当成任务失败", skill_text)
        self.assertIn("不要把轮询超时当成任务失败", readme_text)

    def test_skill_docs_forbid_fabricating_results_and_require_web_url(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("不要自己擅自生成", skill_text)
        self.assertIn("不要自己擅自生成", readme_text)
        self.assertIn("web_url", skill_text)
        self.assertIn("web_url", readme_text)
        self.assertIn("https://justailab.com/pages/agent/preview", skill_text)
        self.assertIn("https://justailab.com/pages/agent/preview", readme_text)

    def test_skill_docs_require_concise_user_facing_delivery(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("不要先寒暄或铺垫", skill_text)
        self.assertIn("不要重复解释登录", skill_text)
        self.assertIn("直接给结果", skill_text)
        self.assertIn("先给结果", readme_text)
        self.assertIn("不要重复解释登录", readme_text)

    def test_skill_docs_require_complete_result_delivery_before_follow_up(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("任务一旦完成，先完整返回结果", skill_text)
        self.assertIn("不要先问用户要不要修改", skill_text)
        self.assertIn("有图文结果时，必须一次性返回标题、正文和 `web_url`，并按固定规则把图片交付出去", skill_text)
        self.assertIn("如果只有文字结果，至少返回文字内容和 `web_url`", skill_text)
        self.assertIn("可以在完整结果后再补一句很短的追问", skill_text)
        self.assertIn("缺少 `web_url` 的完成态结果视为不合格", skill_text)

        self.assertIn("完成后先把结果全部给用户", readme_text)
        self.assertIn("有图文就把标题、正文和 `web_url` 一次性给全，并按固定规则把图片交付出去", readme_text)
        self.assertIn("如果只有文字，就返回文字内容和 `web_url`", readme_text)
        self.assertIn("可以在结果后补一句很短的追问", readme_text)
        self.assertIn("没有 `web_url` 的完成态结果就是不合格", readme_text)


    def test_skill_docs_define_strict_image_delivery_fallback_chain(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("只要结果里有图片，就必须把图片发出来", skill_text)
        self.assertIn("有图片却没有把图片交付出去的完成态结果，视为不合格", skill_text)
        self.assertIn("优先级固定为：直接发送图片 -> Markdown 图片展示", skill_text)
        self.assertIn("如果不能直接发图，必须使用 Markdown 图片语法 `![](<url>)` 展示图片", skill_text)
        self.assertIn("Markdown 图片展示后，仍然要把原始图片链接列出来", skill_text)
        self.assertIn("`web_url` 不管哪种情况都必须发送", skill_text)

        self.assertIn("只要结果里有图片，就必须把图片发给用户", readme_text)
        self.assertIn("有图片但没有把图片交付出去的完成态结果，就是不合格", readme_text)
        self.assertIn("优先级固定为：直接发图片 -> Markdown 展示图片", readme_text)
        self.assertIn("如果不能直接发图，必须用 Markdown 图片语法 `![](<url>)` 展示图片", readme_text)
        self.assertIn("Markdown 展示之后，仍然要把原始图片链接列出来", readme_text)
        self.assertIn("`web_url` 不管什么情况都必须发", readme_text)


    def test_skill_docs_define_trigger_keywords(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("营销", skill_text)
        self.assertIn("小红书", skill_text)
        self.assertIn("种草", skill_text)
        self.assertIn("卖点", skill_text)
        self.assertIn("campaign", skill_text)
        self.assertIn("XHS", skill_text)
        self.assertIn("短视频脚本", skill_text)
        self.assertIn("直播脚本", skill_text)
        self.assertIn("海报", skill_text)
        self.assertIn("banner", skill_text)
        self.assertIn("landing page", skill_text)
        self.assertIn("小加", skill_text)
        self.assertIn("小加同学", skill_text)
        self.assertIn("电商主图", skill_text)
        self.assertIn("朋友圈文案", skill_text)
        self.assertIn("触发关键词", readme_text)
        self.assertIn("短视频脚本", readme_text)
        self.assertIn("直播脚本", readme_text)
        self.assertIn("海报", readme_text)
        self.assertIn("banner", readme_text)
        self.assertIn("landing page", readme_text)
        self.assertIn("小加", readme_text)
        self.assertIn("小加同学", readme_text)
        self.assertIn("电商主图", readme_text)
        self.assertIn("朋友圈文案", readme_text)

    def test_skill_docs_use_the_same_skill_name_everywhere(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("xiaojia-Marketing-Delivery", skill_text)
        self.assertIn("xiaojia-Marketing-Delivery", readme_text)

    def test_openclaw_metadata_declares_system_managed_envs(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        skill_text = skill_md.read_text(encoding="utf-8")

        self.assertIn("JUSTAI_OPENAPI_API_KEY", skill_text)
        self.assertIn("JUSTAI_OPENAPI_BASE_URL", skill_text)
        self.assertIn("JUSTAI_OPENAPI_TIMEOUT", skill_text)
        self.assertIn("System-managed JustAI API key created after login", skill_text)
        self.assertIn("required: false", skill_text)
        self.assertIn("sensitive: true", skill_text)

    def test_internal_prompt_uses_agent_market_not_agent_default(self):
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("agent_market", yaml_text)
        self.assertNotIn("agent_default", yaml_text)

    def test_installation_guidance_requires_login_first(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("先静默完成登录检查，不要把登录状态确认问题抛给用户", skill_text)
        self.assertIn("先静默完成登录检查，不要把登录状态确认问题抛给用户", readme_text)
        self.assertIn("不要先收集需求", skill_text)
        self.assertIn("也不会急着让你填一堆需求", readme_text)

    def test_login_guidance_forbids_user_facing_login_gatekeeping_lines(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("不要输出“如果已经登录", skill_text)
        self.assertIn("不要让用户回“已登录”", skill_text)
        self.assertIn("不要输出“如果已经登录", readme_text)
        self.assertIn("不要让用户回“已登录”", readme_text)


    def test_login_guidance_explains_automatic_api_key_setup(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("不需要自己准备任何环境变量", skill_text)
        self.assertIn("不需要自己准备任何环境变量", readme_text)
        self.assertIn("不需要自己准备 API key", skill_text)
        self.assertIn("不需要自己准备 API key", readme_text)
        self.assertIn("自动创建需要的 API key", skill_text)
        self.assertIn("自动帮你创建需要的 API key", readme_text)
        self.assertIn("权限 600", skill_text)
        self.assertIn("权限 600", readme_text)

    def test_login_guidance_uses_conditional_language(self):
        skill_md = Path(__file__).resolve().parents[1] / "SKILL.md"
        readme = Path(__file__).resolve().parents[1] / "README.md"
        openai_yaml = Path(__file__).resolve().parents[1] / "agents" / "openai.yaml"

        skill_text = skill_md.read_text(encoding="utf-8")
        readme_text = readme.read_text(encoding="utf-8")
        yaml_text = openai_yaml.read_text(encoding="utf-8")

        self.assertIn("如果登录检查通过，直接继续后续营销任务，不要再和用户确认登录", skill_text)
        self.assertIn("如果登录检查失败或确认未登录，再进入登录流程", skill_text)
        self.assertIn("如果登录检查通过，就直接继续使用，不会再反复要求你确认是否登录", readme_text)
        self.assertIn("只有登录检查失败或确认未登录，我们才会让你进入登录流程", readme_text)


if __name__ == "__main__":
    unittest.main()
