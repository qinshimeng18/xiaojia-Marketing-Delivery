import assert from 'node:assert/strict'
import test from 'node:test'

import { CLIENT_SOURCE, CLIENT_VERSION, XiaojiaClient } from '../client.js'

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function queuedFetch(responses, calls = []) {
  return async (url, options) => {
    calls.push({ url, options })
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch call.')
    return typeof next === 'function' ? next(url, options) : next
  }
}

test('request adds bearer auth and DeepSeek Harness attribution headers', async () => {
  const calls = []
  const client = new XiaojiaClient({
    apiKey: 'secret-key',
    baseUrl: 'https://example.test/',
    fetchImpl: queuedFetch([jsonResponse({ status: 'ok' })], calls),
  })

  const result = await client.request('/openapi/projects/list', {})

  assert.equal(result.status, 'ok')
  assert.equal(calls[0].url, 'https://example.test/openapi/projects/list')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer secret-key')
  assert.equal(calls[0].options.headers['X-Xiaojia-Source'], CLIENT_SOURCE)
  assert.equal(calls[0].options.headers['X-Xiaojia-Version'], CLIENT_VERSION)
})

test('chat submits once and polls until the final result', async () => {
  const calls = []
  const client = new XiaojiaClient({
    apiKey: 'key',
    pollIntervalMs: 1,
    fetchImpl: queuedFetch([
      jsonResponse({ status: 'accepted', conversation_id: 'cvt_1' }),
      jsonResponse({ status: 'running', conversation_id: 'cvt_1' }),
      jsonResponse({ status: 'completed', conversation_id: 'cvt_1', content: 'done' }),
    ], calls),
  })

  const result = await client.chat({
    message: '生成营销方案',
    projectIds: ['project_1'],
    skillIds: ['skill_1'],
    timeoutMs: 1_000,
  })

  assert.equal(result.status, 'completed')
  assert.equal(result.content, 'done')
  assert.equal(result.web_url, 'https://justailab.com/pages/agent/preview?conversation_id=cvt_1')
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    message: '生成营销方案',
    project_id: ['project_1'],
    skill_id: ['skill_1'],
  })
  assert.equal(calls.filter(call => call.url.endsWith('/openapi/agent/chat_result')).length, 2)
})

test('image generation maps the friendly model and keeps reference images', async () => {
  const calls = []
  const client = new XiaojiaClient({
    apiKey: 'key',
    fetchImpl: queuedFetch([
      jsonResponse({ status: 'ok', generation_status: 'pending', job_id: 'job_1' }),
    ], calls),
  })

  const result = await client.generateImage({
    prompt: '咖啡店开业海报',
    model: 'image-2',
    imageUrls: ['https://example.test/reference.png'],
    waitForCompletion: false,
  })

  assert.equal(result.job_id, 'job_1')
  const payload = JSON.parse(calls[0].options.body)
  assert.equal(payload.req_key, 'apimart-gpt-image-2')
  assert.equal(payload.wait_for_completion, false)
  assert.deepEqual(payload.image_urls, ['https://example.test/reference.png'])
  assert.match(payload.idempotency_key, /^[a-f0-9]{32}$/)
})

test('HTTP errors redact the configured API key', async () => {
  const client = new XiaojiaClient({
    apiKey: 'top-secret',
    fetchImpl: queuedFetch([
      jsonResponse({ status: 'error', message: 'bad top-secret credential' }, 401),
    ]),
  })

  await assert.rejects(
    client.request('/openapi/projects/list', {}),
    error => {
      assert.doesNotMatch(error.message, /top-secret/)
      assert.match(error.message, /\[REDACTED\]/)
      return true
    },
  )
})

test('missing API key fails before any network request', async () => {
  let called = false
  const client = new XiaojiaClient({
    fetchImpl: async () => {
      called = true
      return jsonResponse({})
    },
  })

  await assert.rejects(client.request('/openapi/projects/list', {}), /JUSTAI_OPENAPI_API_KEY/)
  assert.equal(called, false)
})


test('video approval returns accepted immediately without polling or reposting', async () => {
  const calls = []
  const client = new XiaojiaClient({ apiKey: 'key', fetchImpl: queuedFetch([jsonResponse({ status: 'accepted', job_id: 'j1', conversation_id: 'c1' })], calls) })
  const result = await client.approveVideo({ conversationId: 'c1', actionId: 'a1', revision: 2, priceConfirmationToken: 'fresh' })
  assert.equal(result.status, 'accepted')
  assert.equal(calls.length, 1)
  assert.equal(JSON.parse(calls[0].options.body).pending_action.price_confirmation_token, 'fresh')
})

test('video approval network timeout is unknown pending, not failed or retried', async () => {
  let calls = 0
  const client = new XiaojiaClient({ apiKey: 'key', fetchImpl: async () => { calls++; throw Object.assign(new Error('timeout'), { name: 'AbortError' }) } })
  const result = await client.approveVideo({ conversationId: 'c1', actionId: 'a1', revision: 1 })
  assert.equal(result.status, 'pending')
  assert.equal(result.submission_status, 'unknown')
  assert.equal(result.conversation_id, 'c1')
  assert.match(result.web_url, /conversation_id=c1$/)
  assert.equal(calls, 1)
  client.fetchImpl = async () => jsonResponse({ status: 'error', message: 'forbidden' }, 403)
  await assert.rejects(client.approveVideo({ conversationId: 'c1', actionId: 'a1', revision: 1 }), /forbidden/)
})

test('网关异常和截断的批准响应只返回未知结果及网页', async () => {
  for (const response of [new Response('{'), new Response(''), jsonResponse({}, 502), new Response('断线', { status: 503 }), jsonResponse({}, 504)]) {
    const calls = []
    const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([response], calls) })
    const result = await client.approveVideo({ conversationId: 'c', actionId: 'a', revision: 2 })
    assert.equal(result.submission_status, 'unknown')
    assert.match(result.web_url, /conversation_id=c$/)
    assert.equal(calls.length, 1)
  }
})

test('引擎选择只影响规划，实际方式由返回卡决定', async () => {
  const card = { status: 'input_required', conversation_id: 'c', input_required: { action_id: 'a', revision: 1, display_estimated_credits: 8 } }
  for (const engine of ['code', 'auto', 'model']) {
    const calls = []
    const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([jsonResponse(card)], calls) })
    const result = await client.chat({ videoPlan: true, engine, message: '讲解' })
    const body = JSON.parse(calls[0].options.body)
    assert.equal(body.allow_code_video, engine === 'model' ? undefined : true)
    assert.equal(body.message.startsWith('用代码制作：'), engine === 'code')
    assert.equal(body.stream, undefined)
    assert.ok(calls[0].url.endsWith('/chat_submit'))
    assert.deepEqual(result.input_required, card.input_required)
  }
})

test('单次按动作查询，导出只提交归属 ID', async () => {
  const calls = []
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([
    jsonResponse({ status: 'ok', engine: 'code', generation_status: 'queued' }),
    jsonResponse({ status: 'ok', pptx_url: 'https://example.org/a.pptx' }),
  ], calls) })
  await client.videoResult({ conversationId: 'c', actionId: 'a' })
  await client.exportPpt({ conversationId: 'c', slides: [{}] })
  assert.deepEqual(calls.map(call => JSON.parse(call.options.body)), [{ conversation_id: 'c', action_id: 'a' }, { conversation_id: 'c' }])
})

test('空白模型不影响默认路由，显式 auto 与指定模型互斥', async () => {
  const calls = []
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([jsonResponse({ status: 'ok' })], calls) })
  await assert.rejects(client.chat({ videoPlan: true, engine: 'auto', videoModel: 'm1', message: '教程' }), /model/)
  await client.chat({ videoPlan: true, videoModel: '  ', message: '教程' })
  assert.equal(calls.length, 1)
  assert.equal(JSON.parse(calls[0].options.body).allow_code_video, true)
})

test('普通对话和视频规划均按确认卡处理，不返回原始结果', async () => {
  for (const videoPlan of [true, false]) {
    const calls = []
    const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([
      jsonResponse({ status: 'accepted', conversation_id: 'c' }),
      jsonResponse({ status: 'completed', content_type: 'agent_pending_action', result: { private: true } }),
      jsonResponse({ status: 'ok', action: { action_id: 'a', revision: 2, display_estimated_credits: 10 } }),
    ], calls) })
    const result = await client.chat({ message: '宣传', videoPlan, teamId: '7', billingMode: 'team', referenceImageUploadIds: ['img'] })
    assert.equal(result.status, 'input_required')
    assert.equal(result.action.revision, 2)
    assert.equal(result.result, undefined)
    assert.deepEqual(calls.map(item => item.url.split('/').pop()), ['chat_submit', 'chat_result', 'result'])
    const body = JSON.parse(calls[0].options.body)
    assert.deepEqual(body.reference_image_upload_ids, ['img'])
    assert.equal(body.team_id, '7')
    assert.equal(body.billing_mode, 'team')
  }
})

test('鉴权错误立即停止轮询', async () => {
  const calls = []
  const client = new XiaojiaClient({ apiKey: 'test', pollIntervalMs: 1, fetchImpl: queuedFetch([jsonResponse({ status: 'error', code: 'invalid_api_key', message: '失效' })], calls) })
  const result = await client.pollChat('c')
  assert.match(result.message, /失效.*登录/)
  assert.equal(calls.length, 1)
})

test('规划 300 秒未完成保留 ID，下一次只查询即可取卡', async t => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  const calls = []
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([
    jsonResponse({ conversation_id: 'c', status: 'accepted' }),
    () => { now = 300001; return jsonResponse({ status: 'running' }) },
    jsonResponse({ status: 'completed', content_type: 'agent_pending_action' }),
    jsonResponse({ status: 'ok', action: { action_id: 'a' } }),
  ], calls) })
  const pending = await client.chat({ message: '宣传', videoPlan: true })
  assert.match(pending.message, /仍在生成.*xiaojia_chat_result/s)
  assert.equal(pending.conversation_id, 'c')
  assert.equal((await client.pollChat('c')).status, 'input_required')
  assert.equal(calls.filter(item => item.url.endsWith('chat_submit')).length, 1)
})

test('查询网络超时仍可用原会话续查', async () => {
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([
    jsonResponse({ status: 'accepted', conversation_id: 'c' }),
    () => { throw Object.assign(new Error('timeout'), { name: 'AbortError' }) },
  ]) })
  const result = await client.chat({ videoPlan: true, message: '宣传' })
  assert.equal(result.conversation_id, 'c')
  assert.equal(result.status, 'running')
})

test('导出至少允许 150 秒', async () => {
  const client = new XiaojiaClient()
  client.request = async (path, payload, options) => options
  assert.ok((await client.exportPpt({ conversationId: 'c' })).timeoutMs >= 150000)
})

test('指定模型或语言走流式接口，断流保留 meta 且不重发', async () => {
  for (const options of [{ videoPlan: true, videoModel: 'seed' }, { imageModel: 'i' }, { textModel: 't' }, { language: 'en' }]) {
    const calls = [], ids = []
    const response = new Response('event: meta\ndata: {"conversation_id":"c"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([response], calls) })
    const result = await client.chat({ ...options, message: '需求', onSubmitted: id => ids.push(id) })
    assert.equal(calls.length, 1)
    assert.match(calls[0].url, /chat_stream$/)
    assert.equal(JSON.parse(calls[0].options.body).stream, true)
    assert.deepEqual(ids, ['c'])
    assert.match(result.message, /结果未知.*不要重发.*xiaojia_chat_result/)
    assert.equal(result.conversation_id, 'c')
    assert.equal(result.status, 'running')
  }
})

test('追问保留原文，非视频确认单仅引导网页，已执行动作不再要求批准', async () => {
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([jsonResponse({ code: 'video_not_found' }, 404)]) })
  const reply = await client.chatResponse({ status: 'completed', text: '想做什么？' }, 'c', { videoPlan: true })
  assert.equal(reply.text, '想做什么？')
  const card = { status: 'completed', content_type: 'agent_pending_action', result: { private: true } }
  const web = await client.chatResponse(card, 'c')
  assert.equal(web.status, 'input_required')
  assert.ok(web.web_url)
  assert.equal(web.result, undefined)
  for (const state of [{ job_id: 'j' }, { action: { status: 'rejected' } }, { generation_status: 'running' }]) {
    client.fetchImpl = queuedFetch([jsonResponse({ status: 'ok', action: { action_id: 'a' }, ...state })])
    assert.equal((await client.chatResponse(card, 'c')).status, 'ok')
  }
})

test('流式规划保留公开确认卡与付款方，meta 只回调一次', async () => {
  const events = 'event: meta\ndata: {"conversation_id":"c","billing_mode":"team"}\n\nevent: input_required\ndata: {"type":"video_confirmation","action_id":"a","revision":1}\n\nevent: done\ndata: {"finish_reason":"input_required"}\n\n'
  const ids = []
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([
    new Response(events, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }),
  ]) })
  const result = await client.chat({ videoPlan: true, videoModel: 'seed', message: '宣传', onSubmitted: id => ids.push(id) })
  assert.deepEqual(ids, ['c'])
  assert.equal(result.input_required.action_id, 'a')
  assert.equal(result.billing_mode, 'team')
  assert.equal(result.status, 'input_required')
})

test('导出空任务 ID 和定时任务管理只传契约字段，删除须明确确认', async () => {
  const calls = []
  const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch(Array.from({length:6}, () => jsonResponse({status:'ok'})), calls) })
  await client.exportPpt({ conversationId: 'c', jobId: null })
  await assert.rejects(client.scheduledTasks({ operation:'delete', taskId:'ast_1' }), /确认/)
  await client.scheduledTasks({ operation:'list', limit:10, offset:2 })
  for (const operation of ['detail','pause','resume','delete']) {
    await client.scheduledTasks({ operation, taskId:'ast_1', confirmed:true })
    assert.ok(calls.at(-1).url.endsWith('/scheduled_tasks/' + operation))
    assert.deepEqual(JSON.parse(calls.at(-1).options.body),{task_id:'ast_1'})
  }
  assert.deepEqual(JSON.parse(calls[1].options.body),{limit:10,offset:2})
  assert.equal(calls.length,6)
})

test('流式结果后积分错误仍保留文件和已建任务，轮询直接使用公开确认单', async () => {
  const events = [
    ['meta',{conversation_id:'c'}],
    ['result',{content_type:'files',data:{files:[{name:'报告',url:'https://example.org/r'}],scheduled_tasks:[{task_id:'ast_1'}]}}],
    ['error',{code:'insufficient_credits',can_top_up:true,credits_current:0}],
    ['done',{finish_reason:'error'}],
  ].map(([event,data]) => 'event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n').join('')
  const card = {type:'video_confirmation',action_id:'a',revision:2}
  const client = new XiaojiaClient({apiKey:'test',fetchImpl:queuedFetch([
    new Response(events,{headers:{'Content-Type':'text/event-stream'}}),
    jsonResponse({status:'input_required',content_type:'agent_pending_action',input_required:card}),
  ])})
  const result = await client.chat({message:'报告',language:'zh'})
  assert.equal(result.status,'error')
  assert.equal(result.credits_current,0)
  assert.equal(result.files[0].name,'报告')
  assert.equal(result.scheduled_tasks[0].task_id,'ast_1')
  assert.deepEqual((await client.pollChat('c')).input_required,card)
})

test('提交超时只发送一次，按已有会话 ID 提供续查途径', async () => {
  for (const videoPlan of [false, true]) {
    for (const conversationId of ['', 'c1']) {
      const calls = []
      const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: queuedFetch([
        () => { throw Object.assign(new Error('timeout'), { name: 'AbortError' }) },
      ], calls) })
      const result = await client.chat({ message: '需求', videoPlan, conversationId })
      assert.equal(calls.length, 1)
      assert.equal(result.submission_status, 'unknown')
      assert.equal(result.status, 'pending')
      assert.match(result.message, /结果未知.*不要重发/)
      assert.match(result.message, conversationId ? /xiaojia_chat_result.*c1/ : /网页.*历史会话/)
      assert.equal(result.conversation_id, conversationId || undefined)
    }
  }
})

test('COS PUT timeout scales independently and caller cancellation reaches PUT', async t => {
  const delays = []
  const timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', ms => { delays.push(ms); return timeout(ms) })
  for (const size of [1024, 10 * 1024 * 1024]) {
    const controller = new AbortController()
    const client = new XiaojiaClient({ apiKey: 'test', requestTimeoutMs: 100, fetchImpl: async (url, options) => {
      if (url.endsWith('/upload_url')) return Response.json({ status: 'ok', method: 'PUT', upload_id: 'id', upload_url: 'https://cos.example.test', headers: {} })
      controller.abort()
      options.signal.throwIfAborted()
      return new Response(null)
    } })
    await assert.rejects(client.uploadImage({ bytes: Buffer.alloc(size), signal: controller.signal }), /upload_put_unknown/)
  }
  assert.deepEqual(delays, [150004, 190000])
})

test('429 is actionable even for non-JSON responses and never retried', async () => {
  let calls = 0
  for (const [value, hint] of [['60', /60 秒/], ['bad', /稍后/], [new Date(Date.now() + 60000).toUTCString(), /等待 \d+ 秒/]]) {
    const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: async () => {
      calls++
      return new Response('limited', { status: 429, headers: { 'Retry-After': value } })
    } })
    await assert.rejects(client.request('/openapi/credits/balance'), error => error.httpStatus === 429 && hint.test(error.message))
  }
  assert.equal(calls, 3)
})
