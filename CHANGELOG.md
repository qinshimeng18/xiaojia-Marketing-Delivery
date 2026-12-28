# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## 0.3.1（2026-12-28）

- 插件支持逐次授权后通过 `file_path` 上传本地图片，旧 data URI 和封面文件参数标记为弃用（#21）。
- COS PUT 超时独立按文件大小增加，保留取消能力（#22）。
- `doctor` 改用模型目录鉴权，积分工具明确禁止轮询，OpenAPI 限频时提示等待时间且不自动重试（#23）。

## 0.3.0（2026-12-28）

- 支持交付回复附件、读取公开视频确认卡和积分错误，新增本人定时任务查询、暂停、恢复与确认删除。
- 代码视频支持按动作查询、余额提示及附带文件下载，PPT 支持导出。
- 统一使用 `@qinshimeng81/dsh-xiaojia-marketing-delivery`。CLI、插件与 Python 共用登录配置，支持分步登录。
- 视频规划先提交后查询，保留会话 ID。普通对话遇到视频确认单转查公开报价，鉴权失败立即结束。
- 支持参考图、历史会话引用、计费账户、模型和输出语言。网页交付物通过网页查看。

### Added

- **DeepSeek Harness plugin** — Added an installable DSH bundle exposing Xiaojia chat, projects, Skill management, image generation and credit tools, together with the bundled `xiaojia-marketing-delivery` Skill.
- **npm distribution** — Added public package metadata, Web/headless installation guidance, package-content tests and a repeatable release checklist for `@qinshimeng81/dsh-xiaojia-marketing-delivery`.
- **Internal Skill automation scripts** — Added `create_skill.py`, `update_skill.py`, `get_skill.py`, and `delete_skill.py` for managing JustAI internal Skills through OpenAPI API keys. These scripts support automated test setup and cleanup without requiring `Session-Id`.
- **Internal Skill list filters** — Expanded `list_skills.py` to match the backend Skill query options, including `source`, `enabled`, `category`, `sort_by`, pagination, details, and featured filters.
- **Skill enablement updates** — Added `update_skill.py --enabled true/false` so existing Skills can be explicitly enabled or disabled during updates.
- **OpenAPI upload helper scripts** — Added `upload_image.py` for general image uploads and `upload_thumbnail.py` for local Skill thumbnail uploads.

### Fixed

- **Backend: chat_submit background task executor error** — Fixed a server-side issue where tasks submitted via `chat_submit` would fail with `CurrentThreadExecutor already quit or is broken`. Tasks now execute reliably in the background. No client-side changes needed.

### Changed

- **Credits API polling guidance** — Documented that credit endpoints must not be polled or used to detect task completion; scheduled callers should query no more than once per 60 seconds per API key and honour `Retry-After` on HTTP 429.
- **Credential reuse** — The DSH plugin reuses explicit plugin configuration, the current environment or existing Xiaojia Skill login configuration without writing credentials into a DSH profile.
- **Python 3.7+ support** — Added `from __future__ import annotations` to support Python 3.7 and above. Previously required Python 3.10+ due to `X | Y` type annotation syntax.
