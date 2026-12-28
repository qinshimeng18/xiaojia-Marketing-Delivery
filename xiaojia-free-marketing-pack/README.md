# 小加同学 1.2.0

登录后可以制作并导出 PPT、生成网页、用动画讲解科普知识，也可以查询模型和管理定时任务。回复中的文件请及时下载。视频规划可能消耗积分，代码视频须先展示积分区间、预占、扣费上限和计费说明，用户同意后再制作。

使用 Python 3.10 或更高版本。在技能目录运行 `python3 scripts/login.py check`，已有账号沿用 `~/.workbuddy/skills/xiaojia-openapi-chat.json`。仅在需要登录时运行 `python3 scripts/login.py start`，打开链接授权后用 `python3 scripts/login.py status` 查询。

小加同学的免登录营销工具与登录后的创作能力。

## 免登录能力

- 本地生成 `client_id`，保存到 `~/.workbuddy/skills/xiaojia-free-marketing-pack.json`，服务端按来源做日志和 cache 统计。
- 输入内容，返回可用于内容创作的 Skill 创意点。
- 查询今日节日热点。
- 输入内容，返回大字报截图；小红书笔记封面可用大字报，也可用 WorkBuddy 内置「多模态内容生成」。
- 附带小红书、微信、抖音内容营销说明。

## 快速开始

```bash
python3 scripts/init_key.py
python3 scripts/skill_ideas.py --content "咖啡店新店开业"
python3 scripts/today_hotspots.py --content "周末活动"
python3 scripts/poster_screenshot.py --content "把今天过成值得发光的一天"
```

## AI 调用约定

- 直接运行脚本，不需要手写 curl。
- 默认请求正式服务域名。
- `init_key.py` 会自动生成并保存本地 `client_id`，不请求服务端创建 key。
- 需要指定服务地址时，免费脚本都可以加 `--base-url "https://justailab.com"`。
- 后续脚本会自动读取保存的 `base_url` 和 `client_id`；默认读写 `~/.workbuddy/skills/xiaojia-free-marketing-pack.json`。
- 默认输出 ASCII-safe JSON，`\uXXXX` 不是乱码；需要直接显示中文时设置 `XIAOJIA_FREE_UNICODE_OUTPUT=1`。
- 整包联调运行：`python3 scripts/smoke_test.py`。
- `skill_ideas.py` 的结果不是普通推荐列表；AI 应把返回的 skill 转成内容角度、结构、表达策略或检查点，再用于创作。
- 如果现有 skill 不贴合用户目标，可以先创建对应 skill，再用新 skill 辅助完成内容创作。
- 用户要生成小红书笔记封面时，可以运行 `poster_screenshot.py` 复用 `/openapi/free/poster_screenshot` 大字报截图接口，也可以使用 WorkBuddy 内置「多模态内容生成」能力；后者底层调用腾讯混元生图 3.0（`SubmitTextToImageJob`）。
- 用户没有明确指定封面生成方式时，按大约 6:4 的倾向选择：WorkBuddy 内置多模态生图约 60%，大字报截图约 40%；用户明确指定时，以用户指定为准。
- 免费大字报接口本身会排除 `schema.render_mode == "ai_image"` 的 AI 生图模板。
- 生成小红书笔记 Markdown 时，`note.md` 只放可发布笔记内容；创作建议、合规检查、风险提示和修改说明放到 `note_review.md` 或 `compliance_notes.md`，不要混写。

## 登录后的营销创作

按 [技能说明](SKILL.md) 使用 `scripts/login.py` 完成登录。登录后可使用资料库，创作营销方案、小红书图文、营销图片和视频。需要的命令、结果查询和交付方式见 [OpenAPI 创作工作流](references/openapi-workflow.md)。
