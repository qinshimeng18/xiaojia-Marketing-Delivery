# 小加 Agent Chat Stream API 接入文档

本文档描述 `xiaojia-Marketing-Delivery` 调用小加 Agent 的稳定流式接口。适用于 AI Agent、Skill、自动化宿主和能够消费 HTTP SSE 的服务端程序。

## 1. 接口定位

- 接口：`POST /openapi/agent/chat_stream`
- 鉴权：Bearer API Key
- 请求：JSON
- 流式响应：Server-Sent Events（SSE）
- 默认生产地址：`https://justailab.com`
- Skill 环境变量：`JUSTAI_OPENAPI_BASE_URL`

推荐始终从环境变量读取地址和 API Key：

```bash
export JUSTAI_OPENAPI_BASE_URL="${JUSTAI_OPENAPI_BASE_URL:-https://justailab.com}"
export JUSTAI_OPENAPI_API_KEY="YOUR_API_KEY"
```

不要把 API Key 写进代码、日志、Skill 文档或提交记录。

## 2. 最小可用请求

`curl` 必须使用 `-N` 或 `--no-buffer`，否则客户端缓冲可能让流式响应看起来像一次性返回。

```bash
curl -N --no-buffer \
  "${JUSTAI_OPENAPI_BASE_URL}/openapi/agent/chat_stream" \
  -H "Authorization: Bearer ${JUSTAI_OPENAPI_API_KEY}" \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  --data-raw '{
    "message": "帮我做一份咖啡店开业营销方案",
    "stream": true
  }'
```

典型响应：

```text
event: meta
data: {"conversation_id":"cvt_123"}

event: message
data: {"content":"下面是咖啡店开业营销方案。"}

: ping

event: result
data: {"content_type":"plan","data":{"pages":[]}}

event: done
data: {"finish_reason":"stop"}

```

`: ping` 是 SSE 注释心跳，不是业务事件，调用方应忽略。

## 3. 请求头

| Header | 必填 | 值 | 说明 |
| --- | --- | --- | --- |
| `Authorization` | 是 | `Bearer <API_KEY>` | API Key 由登录流程或运行环境注入 |
| `Content-Type` | 是 | `application/json` | 请求体必须是 JSON 对象 |
| `Accept` | 建议 | `text/event-stream` | 明确请求 SSE |
| `X-Lang` | 否 | 如 `en-US` | 指定输出语言。非空时优先于 JSON 中的 `language` |

## 4. 请求参数

| 字段 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `message` | string | 条件必填 | `""` | 本轮用户输入；普通请求必填，提交表单时允许为空；首尾空白会被移除 |
| `conversation_id` | string | 否 | `""` | 续聊时传上一轮 `meta` 或 `input_required` 返回的会话 ID |
| `stream` | boolean | 否 | `true` | `true` 返回 SSE；必须传 JSON 布尔值，不能传字符串 `"true"` |
| `image_model` | string | 否 | 服务端默认生图模型 | 取模型目录 `models.image` 中的 `id`，也可传 `auto`。需要指定模型的生图轮次都传 |
| `video_model` | string | 否 | 优先沿用会话已选模型，否则用服务端默认模型 | 在视频规划请求中传 `models.video` 中的 `id`，或用 `auto` 恢复默认。确认请求省略此字段 |
| `text_model` | string | 否 | 优先沿用会话中仍可用的已选模型，否则由服务端自动选择 | 取模型目录 `models.text` 中的 `id`，或用 `auto` 恢复自动选择 |
| `language` | string | 否 | 沿用服务端语言规则 | 本轮输出语言代码，例如 `zh-CN`、`en-US`、`ja-JP` |
| `project_id` | string 或 string[] | 否 | `[]` | 限定一个或多个资料库项目 |
| `skill_id` | string 或 string[] | 否 | `[]` | 预加载一个或多个小加内部 Skill |
| `form_id` | string | 条件必填 | `""` | 回答 `input_required` 时传入 |
| `form_data` | object | 否 | `{}` | 表单字段值，采用扁平的 `字段 key -> 值` 结构；非空时必须同时提供 `form_id` |
| `reference_image_upload_ids` | string[] | 否 | `[]` | 对话或视频方案参考图，最多 9 个当前用户已确认的上传 ID；详见 [原图直传](images-api.md#原图直传) |
| `reference_conversation_id` | string 或 string[] | 否 | `[]` | 引用当前用户有权访问的历史会话 |
| `reference_conversation_url` | string 或 string[] | 否 | `[]` | 通过小加会话 URL 引用历史会话 |

兼容字段 `project_ids`、`skill_ids`、`reference_conversation_ids`、`reference_conversation_urls` 仍接受字符串数组。新调用方优先使用上表中的字段名；多个值直接给对应字段传数组。

### 参数校验规则

- 请求体必须是 JSON 对象。
- `message` 必须是字符串。
- `conversation_id` 和 `form_id` 必须是字符串。
- `stream` 必须是 JSON 布尔值。
- ID/URL 数组中的每个元素都必须是字符串。
- `form_data` 必须是 JSON 对象。
- `form_data` 非空时必须同时提供 `form_id`。
- `message` 为空时必须提供 `form_id`。
- 续聊、表单和引用会话只能访问当前 API Key 所属用户有权访问的会话。

### 模型选择与目录

用同一个 API Key 调用 `GET /openapi/models`，查询该账号可用的模型。目录按 `models.image`、`models.video` 和 `models.text` 分组。每项的 `name` 用于展示，`id` 用于提交。可用 ID 随账号权益和服务端配置变化。需要按团队或历史会话查询时，使用与聊天相同的 `billing_mode`、`team_id` 或 `conversation_id`。

```bash
curl --fail-with-body \
  "${JUSTAI_OPENAPI_BASE_URL}/openapi/models" \
  -H "Authorization: Bearer ${JUSTAI_OPENAPI_API_KEY}"
```

把 `name` 显示在下拉菜单里，把 `id` 保存为选项的值。用户选中一项后，把对应的 `id` 填进请求。以下名称和 ID 来自生产目录示例。

| 类型 | 用户在下拉菜单里看到的 `name` | API 请求字段 | 程序提交的 `id` |
| --- | --- | --- | --- |
| 生图 | Image-flash 速度快 | `image_model` | `vertex-flash-image-preview` |
| 视频 | Seedance 2.5 | `video_model` | `doubao-seedance-2-5-260628` |
| 文本 | doubao21 一般效果 | `text_model` | `xiaojia-db21` |

例如，用户选择「Image-flash 速度快」后，发给 `POST /openapi/agent/chat_stream` 的请求可以是

```json
{
  "message": "生成一张咖啡店海报",
  "image_model": "vertex-flash-image-preview",
  "stream": false
}
```

三类字段均接受 `auto`。提交其他 ID 会收到 `invalid_request`，此时应重新查询目录。

- **生图**。需要固定模型的每个生图轮次都带 `image_model`。本轮省略或传 `auto` 时，使用服务端当前默认生图模型。
- **视频**。在 `video_plan: true` 的方案请求中选择 `video_model`。同一会话后续规划可以沿用已选模型。`pending_action` 确认或拒绝时省略 `video_model`，服务端按已有方案处理。
- **文本**。在同一会话选过 `text_model` 后，续聊可以省略。需要切换时传新的公开 ID，恢复自动时传 `auto`。
- **语言**。使用 `zh`、`en`、`ja`、`fr`、`vi`、`th`、`de`、`ko`、`es`、`pt`、`id`、`ru`、`it` 或对应的地区写法，例如 `en-US`。如果每轮都需要指定语言，每轮传 `language` 或 `X-Lang`。

服务端的默认模型可随配置和任务变化，目录也不标记默认模型。需要固定模型时选择目录中的具体 ID。

目录没有结构化的价格、积分或倍率字段。部分 `name` 含有面向用户的积分提示，按展示文本使用。视频生成前可读取方案确认回包中的积分估算 `display_estimated_credits` 或报价 `quote_credits`。聊天与媒体结果不会新增实际执行模型字段。

## 5. 常用请求

### 5.1 新建会话

新会话不要自行生成 `conversation_id`，保存服务端 `meta` 事件返回的值。

```json
{
  "message": "帮我生成一份新品 campaign plan",
  "stream": true
}
```

### 5.2 自然语言续聊

```bash
curl -N --no-buffer \
  "${JUSTAI_OPENAPI_BASE_URL}/openapi/agent/chat_stream" \
  -H "Authorization: Bearer ${JUSTAI_OPENAPI_API_KEY}" \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  --data-raw '{
    "message": "把表达调整得更适合小红书种草",
    "conversation_id": "cvt_123",
    "stream": true
  }'
```

同一轮创作必须复用原 `conversation_id`，否则会创建新会话并丢失当前上下文。

### 5.3 指定资料库和 Skill

```json
{
  "message": "基于品牌资料生成三条小红书图文笔记",
  "project_id": ["fld_brand", "fld_product"],
  "skill_id": ["skill_xhs_notes"],
  "stream": true
}
```

`project_id` 和 `skill_id` 只影响本轮可用上下文或能力，不会在响应里暴露内部配置。

### 5.4 引用历史会话

```json
{
  "message": "沿用参考会话的品牌语气，生成本次新品内容",
  "reference_conversation_id": ["cvt_reference_1"],
  "reference_conversation_url": [
    "https://justailab.com/pages/agent/preview?conversation_id=cvt_reference_2"
  ],
  "stream": true
}
```

### 5.5 提交表单

当服务端返回 `input_required` 时，保存 `conversation_id`、`form_id` 和 `fields`。向用户收集答案后，把字段值按 `fields[].key` 组成扁平对象：

```bash
curl -N --no-buffer \
  "${JUSTAI_OPENAPI_BASE_URL}/openapi/agent/chat_stream" \
  -H "Authorization: Bearer ${JUSTAI_OPENAPI_API_KEY}" \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  --data-raw '{
    "message": "",
    "conversation_id": "cvt_123",
    "form_id": "form_456",
    "form_data": {
      "shop_name": "梧桐咖啡",
      "budget": 5000
    },
    "stream": true
  }'
```

AI 宿主没有网页点击能力时，不需要模拟点击。宿主只需：

1. 把 `input_required` 中的字段转成自然语言问题。
2. 从用户回答中提取字段值。
3. 使用原 `conversation_id + form_id + form_data` 继续请求。
4. 无法可靠提取时继续向用户确认，不要猜测必填值。

## 6. SSE 帧格式

每个业务事件由 `event:` 和 `data:` 两行组成，以空行结束：

```text
event: message
data: {"content":"第一段内容"}

```

处理要求：

- 按空行组装完整 SSE 帧，不能假设一次网络读取就是一条事件。
- 同一帧可能跨多个 TCP/HTTP chunk。
- 一个 chunk 也可能包含多条事件。
- 同时兼容 `\n\n` 和 `\r\n\r\n`。
- `data` 是 JSON；解析后再按 `event` 分发。
- `: ping` 是注释心跳，直接忽略。
- 按到达顺序拼接所有 `message.content`，不要只保留最后一段。
- 收到 `done` 才结束本轮；HTTP 200 本身不代表业务成功。
- 每条流只会有一个公开 `done` 终态。

## 7. 公开事件

对外只公开六类事件：

| 事件 | 是否可能多次 | 用途 |
| --- | --- | --- |
| `meta` | 最多一次 | 返回 `conversation_id` |
| `message` | 可以多次 | 用户可见的文本增量 |
| `input_required` | 最多一次 | 本轮需要用户补充结构化信息 |
| `result` | 最多一次 | 最终结构化方案、笔记或图片 |
| `error` | 最多一次 | 本轮错误；部分成功时可能出现在 `result` 之后 |
| `done` | 恰好一次 | 唯一终态 |

内部思考、工作流进度、分支、Prompt、模型、provider、任务 ID、计费收尾和隐藏消息不会通过该接口公开。

### 7.1 `meta`

```text
event: meta
data: {"conversation_id":"cvt_123"}

```

收到后立即保存 `conversation_id`，后续续聊和表单提交都需要复用它。

### 7.2 `message`

```text
event: message
data: {"content":"这是第一段可见文本。"}

```

`content` 固定为字符串。调用方应按事件到达顺序追加：

```text
visible_text = visible_text + event.data.content
```

服务端不会把 `thinking`、`workflow_progress`、`guide`、`auto_hide` 或内部配置映射为公开 `message`。

### 7.3 `input_required`

```text
event: input_required
data: {
  "conversation_id": "cvt_123",
  "form_id": "form_456",
  "title": "资料确认",
  "description": "请补充以下信息",
  "fields": [
    {
      "key": "shop_name",
      "type": "input",
      "title": "门店名称",
      "required": true,
      "default": "",
      "placeholder": "请输入门店名称"
    }
  ]
}

event: done
data: {"finish_reason":"input_required"}

```

顶层字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `conversation_id` | string | 当前会话 ID |
| `form_id` | string | 下一次提交必须原样传回 |
| `title` | string | 表单标题，可能为空 |
| `description` | string | 表单说明，可能为空 |
| `fields` | array | 对外可填写字段 |

每个 `fields[]` 固定为：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `key` | string | 写入 `form_data` 时使用的键 |
| `type` | string | `input`、`upload`、`textarea`、`number` 之一 |
| `title` | string | 展示给用户的字段名 |
| `required` | boolean | 是否必填 |
| `default` | string/number/boolean/array/null | 默认值；不支持的内部值会投影为空字符串 |
| `placeholder` | string | 输入提示，可能为空 |

`input_required` 是已确认的最终表单，不是内部过程快照。调用方不要读取或依赖表格之外的字段。

### 7.4 `result`

```text
event: result
data: {
  "content_type": "notes",
  "data": {
    "components": []
  }
}

```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `content_type` | string | `plan`、`notes`、`images` 之一 |
| `data` | object 或 array | 最终业务结果；具体组件可随业务能力扩展 |

类型含义：

- `plan`：营销方案、页面方案或 Markdown 方案。
- `notes`：小红书笔记、图文笔记等结构化内容。
- `images`：最终图片结果，通常是包含图片 URL 的对象或数组。

调用方应优先保留并交付完整 `data`，不要只从中提取一段摘要。服务端只提交最后一份已确认的结构化结果，中间草稿不会作为公开 `result` 返回。

图片示例：

```text
event: result
data: {
  "content_type": "images",
  "data": [
    {"url": "https://example.com/final.png"}
  ]
}

```

### 7.5 `error`

```text
event: error
data: {"code":"internal_error","message":"internal server error"}

event: done
data: {"finish_reason":"error"}

```

| 错误码 | 含义 | 建议处理 |
| --- | --- | --- |
| `method_not_allowed` | 请求方法不是 `POST` | 改用 `POST`，不要重试原请求 |
| `missing_api_key` | 缺少 Authorization Bearer Key | 补充 API Key |
| `invalid_api_key` | API Key 不存在、格式错误或校验失败 | 重新登录或更换有效 Key |
| `disabled_api_key` | API Key 已停用 | 重新启用或更换 Key |
| `expired_api_key` | API Key 已过期 | 重新登录或申请新 Key |
| `invalid_request` | JSON、字段类型或业务参数不合法 | 修正请求后再提交 |
| `internal_error` | 内部 Agent、模型或流式链路异常 | 先检查本轮是否已有结果，再按业务幂等策略决定是否重试 |

流式请求中，除方法错误可能使用 HTTP 405 外，鉴权、参数和业务错误也可能使用 HTTP 200 建立 SSE，再通过 `error + done(error)` 表达失败。因此不能只判断 HTTP 状态码。

### 7.6 `done`

成功结束：

```text
event: done
data: {"finish_reason":"stop"}

```

等待用户输入：

```text
event: done
data: {"finish_reason":"input_required"}

```

错误结束：

```text
event: done
data: {"finish_reason":"error"}

```

| `finish_reason` | 处理 |
| --- | --- |
| `stop` | 本轮正常结束，交付累计文本和最终结果 |
| `input_required` | 展示表单问题，等待用户回答后续聊 |
| `error` | 展示安全错误；如果之前收到 `result`，仍需保留并交付该部分结果 |

## 8. 部分成功和异常终止

批量生图等任务可能先成功生成部分已计费内容，随后因积分不足或其他原因停止：

```text
event: result
data: {"content_type":"images","data":[{"url":"https://example.com/paid.png"}]}

event: error
data: {"code":"internal_error","message":"积分不足，剩余图片生成已暂停。"}

event: done
data: {"finish_reason":"error"}

```

调用方必须同时处理结果和错误：

- 不要因为最终是 `done(error)` 就丢弃前面的 `result`。
- 向用户交付已生成内容，同时说明剩余任务未完成。
- 不要自动重放整轮请求，否则可能重复生成和重复扣费。

如果内部流在完成前断开，服务端会丢弃尚未确认的结构化候选，返回：

```text
event: error
data: {"code":"internal_error","message":"internal server error"}

event: done
data: {"finish_reason":"error"}

```

此前已经公开发送的 `message` 文本可能仍存在，但不能把未收到的 `result` 当成完成结果。

## 9. 推荐消费状态机

```text
初始化:
  conversation_id = ""
  messages = []
  final_result = null
  input_required = null
  terminal_error = null

逐帧消费:
  注释帧 ": ping"       -> 忽略
  meta                   -> 保存 conversation_id
  message                -> messages 追加 content
  input_required         -> 保存表单
  result                 -> 保存完整结构化结果
  error                  -> 保存错误，但不要清空 final_result
  done(stop)             -> 交付 messages + final_result
  done(input_required)   -> 向用户收集表单字段
  done(error)            -> 交付已有 final_result，再报告错误
```

连接结束但没有收到 `done` 时，按异常终止处理，不要自行补造成功终态。

## 10. AI/Skill 宿主边界

OpenAPI 会逐块发送 SSE，但用户能否实时看到增量内容取决于 AI 宿主是否支持 Tool/Skill 的流式结果。

- 宿主支持工具流式输出：边收 `message` 边展示。
- 宿主能消费长连接但不能增量展示：完整消费 SSE，收到 `done` 后一次性交付聚合结果。
- 宿主不适合维护长连接：继续使用 Skill 现有的 `chat.py`/`chat_result.py`，即 `chat_submit + chat_result` 流程。

本接口不要求网页按钮，也不要求官方 CLI。遇到 `input_required` 时，AI Agent 可通过自然语言向用户收集答案，再提交结构化 `form_data`。

## 11. 超时、断线和重试

- 生成方案、笔记和图片可能持续数分钟，客户端读取超时建议不低于 300 秒。
- 心跳只用于保持连接，不表示业务有新进展。
- 收到 `done` 前不要主动关闭连接。
- 客户端断线不等于服务端任务已经取消。
- 当前请求没有公开的幂等键。收到任何 `meta`、`message` 或 `result` 后，不要自动重放整轮请求。
- `invalid_request` 和 API Key 错误应先修正，不要指数重试。
- `internal_error` 只有在调用方能保证业务幂等、并确认不会重复生成或扣费时才重试。

## 12. Skill 结果交付

完成态应按以下优先级交付：

1. 完整保留 `result.data`。
2. 按顺序拼接并返回所有 `message.content`。
3. `result` 中有图片时直接展示图片，并保留原始 URL。
4. 返回网页版结果链接：

```text
https://justailab.com/pages/agent/preview?conversation_id=<conversation_id>
```

5. 部分成功时先交付已生成结果，再说明 `error.message`。

不要把内部 SSE、心跳、错误堆栈、API Key 或未公开工作流字段直接返回给用户。

## 13. 相关文档

- [积分余额与消耗明细 API](credits-api.md)

## 异步对话与视频确认

以下均为 POST。以本节的异步调用为脚本默认流程，批准和拒绝仍用非流式请求。

1. 不指定模型和语言时，`/openapi/agent/chat_submit` 提交 message，保存 conversation_id。指定 video_model、image_model、text_model 或 language 时一律使用 `/openapi/agent/chat_stream`（stream=true），收到 meta 立即记录 conversation_id，持续读到 done。此时即使要求立即返回也要消费流，以免中断制作。断流后凭 ID 查询，不重发。两种入口均可带 reference_image_upload_ids（已确认直传的 ID，最多 9 个）、reference_conversation_id。billing_mode 可选 personal 或 team，团队可传 team_id。团队空间默认扣团队积分。视频规划另传 video_plan=true，规划也可能产生费用。
2. `/openapi/agent/chat_result` 只传 conversation_id。running 超时保留 ID 续查。error、failed 立即停止，保留 code 与 message，invalid_api_key 需重新登录。遇到 input_required 先处理确认。即使 completed，只要 content_type 为 agent_pending_action 也不可交付原始卡片。普通文本追问直接展示，非视频确认或找不到视频单时仅提供 web_url。已有 job_id 或动作、生成状态非 pending 时不得重新批准。PPT、HTML 和代码视频按下节交付。
3. `/openapi/videos/result` 传 conversation_id，读取 action 的 action_id、revision、summary 和 display_estimated_credits，改价卡读取 quote_credits。缺报价只给 web_url。用户看过当前报价并明确同意后才调用 `/openapi/agent/chat_stream`，传 conversation_id、stream=false 和 pending_action。批准用 op=approve_pending_action、action_id、revision，按返回值附 price_confirmation_token。拒绝用 op=reject_pending_action 和 action_id。改版或改价重新确认。
4. accepted、unknown、超时或断线只查 videos/result，不重发。仅 generation_status=completed 且有 video_urls 才交付。permission_denied 检查权限，creation_in_progress 查询现有任务，insufficient_credits 核对余额，member_monthly_credit_limit_exceeded 核对团队月限额。

## 代码视频与 PPT 导出

- 视频规划在上述入口传 video_plan=true。自动选择和代码视频加 allow_code_video=true，指定代码制作时消息前缀为「用代码制作：」。模型模式省略 allow_code_video，可传 video_model。以返回 action.params.creation_mode=code 为准。
- 确认前展示 estimated_credit_range.min/max、reserve_credits、max_credits、billing_notice 和可选 balance_notice。credit_balance_low 为真且无余额文案时提醒余额偏低。批准即预占，排队期间同样占用。
- videos/result 传 conversation_id 和已知的 action_id。queued、running 至少间隔 60 秒查询。paused 只展示 waiting_for_input.questions 和 message，转 web_url。failed 说明 error.message 与 billing.refunded_credits。completed 交付 video_urls 和 files 中的 name、url，非视频文件链接 5 分钟后过期。
- chat_result 的 ppt/html 读取 result.components。HTML 可取 html 或给 web_url。PPT 展示 slide_count 和 slides 的 title。用户明确要文件且 result.export_available 为真时 POST `/openapi/ppt/export`，仅传 conversation_id 和可选 job_id（多份时指定）。返回 pptx_url、slide_count、job_id。ppt_pages_incomplete 时等待页面完成，ppt_too_many_slides、ppt_slide_invalid、ppt_export_failed 时说明原因并提供网页入口。

## 回复附件、定时任务与积分

- 轮询顶层读取 files（每项 name、url）和 scheduled_tasks。流式 result 从 data 读取，列表型 data 则从事件顶层读取。input_required 事件可同时携带两者。仅交付实际返回的附件，自有 COS 链接有效期 300 秒，过期重新查询最新轮次，签名链接不记入日志。
- 轮询返回 status=input_required 且 input_required.type=video_confirmation 时直接取公开卡，保留改价事件的嵌套 action 与 price_confirmation_token，不读历史原始卡片。与旧版兼容的 videos/result 兜底仅在没有公开卡时使用。
- SSE error、非流式 error 或轮询 failed 仍可能伴随已交付文件、图片和已创建任务。保留这些结果，不重新创建。insufficient_credits 或 member_monthly_credit_limit_exceeded 时展示 code、message 和可用的 credits_required、credits_current。仅 can_top_up=true 时说明 jump_info 的 modal_title、modal_content、action_list 中的 text、type、jump_paths、jump_paths_ios，禁止代付。

定时任务仍由对话创建，先确认频率与费用。管理仅限本人，均使用 POST。

| 路径 | 请求 | 返回 |
|---|---|---|
| `/openapi/scheduled_tasks/list` | limit 默认 50，范围 1～100，offset 从 0 起 | tasks、has_more，不含已取消任务 |
| `/openapi/scheduled_tasks/detail` | task_id | task |
| `/openapi/scheduled_tasks/pause` | task_id | task |
| `/openapi/scheduled_tasks/resume` | task_id | task，恢复会继续执行 |
| `/openapi/scheduled_tasks/delete` | task_id，客户端先让用户明确确认 | task.status=cancelled，不可恢复 |

显示 task_id、title、status、next_run_at（北京时间）。无权或不存在返回 HTTP 404 task_not_found。状态变更断线后先查详情，不自动重发。
