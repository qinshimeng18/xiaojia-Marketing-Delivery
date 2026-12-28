import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CLIClient, loadConfig, saveConfig, validateBaseUrl } from '../cli/api.js'
import { publicAddress, collectArtifacts, mediaUrl } from '../cli/media.js'
import { renderMarkdown, safe, inlineImagesSupported, humanResult, main } from '../cli/main.js'
import terminalImage from 'term-img'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'xiaojia-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('CLI专用配置优先，原Skill凭证不被覆盖', async t => {
  const home = await fixture(t), path = join(home, '.xiaojia/config.json')
  await saveConfig({ path, baseUrl: 'http://127.0.0.1:18917' }, 'trial-key')
  const config = await loadConfig({ JUSTAI_OPENAPI_BASE_URL: 'https://justailab.com', JUSTAI_OPENAPI_API_KEY: 'legacy-production-key' }, home)
  assert.equal(config.apiKey, 'trial-key')
  assert.equal(config.baseUrl, 'http://127.0.0.1:18917')
  await assert.rejects(loadConfig({ XIAOJIA_BASE_URL: 'https://other.example.org' }, home), /不匹配/)
})

test('配置绑定服务器，不向新服务器泄露旧密钥', async t => {
  const root = await fixture(t), path = join(root, 'config.json')
  await saveConfig({ path, baseUrl: 'https://justailab.com' }, 'test-key')
  assert.equal((await loadConfig({ JUSTAI_OPENAPI_CONFIG: path }, root)).apiKey, 'test-key')
  await assert.rejects(loadConfig({ JUSTAI_OPENAPI_CONFIG: path, JUSTAI_OPENAPI_BASE_URL: 'https://example.org' }, root))
  assert.throws(() => validateBaseUrl('http://example.org'))
  assert.throws(() => validateBaseUrl('https://user:secret@example.org'))
  assert.equal(validateBaseUrl('http://127.0.0.1:8123'), 'http://127.0.0.1:8123')
})

test('媒体下载拒绝内网和IPv6映射地址', () => {
  for (const value of ['127.0.0.1', '10.1.1.1', '172.20.0.1', '192.168.1.1', '169.254.169.254', '::ffff:127.0.0.1']) assert.equal(publicAddress(value), false)
  assert.equal(publicAddress('8.8.8.8'), true)
})

test('Markdown 正常排版，过滤终端控制序列和实体转义注入', () => {
  assert.match(safe(renderMarkdown('**完成**\n\n- 小猫照片')), /^完成\n\n\s+\* 小猫照片$/)
  assert.equal(safe('正文\x1b[2J\x1b]52;c;c2VjcmV0\x07结束'), '正文结束')
  assert(!renderMarkdown('&#27;[2J').includes('\x1b'))
  assert(!renderMarkdown('[查看](https://example.org)').includes('[查看]('))
})

test('媒体只取结构化工具结果，兼容实际 picture_urls，拒绝危险链接和失败结果', () => {
  const url = 'https://example.org/cat.png'
  assert.deepEqual(collectArtifacts({ picture_urls: [url, url], prompt: 'https://example.org/prompt.png', text: 'https://example.org/text.png' }), [{ type: 'image', url }])
  for (const bad of ['file:///etc/a.png', 'https://user:pass@example.org/a.png', 'https://example.org:444/a.png', 'https://example.org/a.png\n', 'javascript:alert(1)']) assert.equal(mediaUrl(bad), null)
  assert.deepEqual(collectArtifacts({ denied: true, picture_urls: [url] }), [])
  assert.deepEqual(collectArtifacts({ generation_status: 'failed', picture_urls: [url] }), [])
})

test('原生图片协议与不支持终端的降级，不输出字符画', () => {
  const previous = process.env.TERM_PROGRAM, version = process.env.TERM_PROGRAM_VERSION
  try {
    process.env.TERM_PROGRAM = 'vscode'; process.env.TERM_PROGRAM_VERSION = '1.100.0'
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO1kAAAAASUVORK5CYII=', 'base64')
    assert.match(terminalImage(png, { width: 20, fallback: () => '' }), /1337;File=/)
    assert.equal(inlineImagesSupported(), true)
    process.env.TERM_PROGRAM = 'iTerm.app'; process.env.TERM_PROGRAM_VERSION = '3.7.2'
    const original = terminalImage(png, { width: 64, height: 20, preserveAspectRatio: true, fallback: () => '' })
    assert.equal(inlineImagesSupported(), true)
    if (process.platform === 'darwin') {
      assert.match(original, /1337;File=/)
      assert.ok(original.includes(png.toString('base64')), '传输原始图片字节，不转换为字符画或重编码')
    } else assert.equal(original, '', 'term-img 的 iTerm2 检测仅支持 macOS')
    process.env.TERM_PROGRAM = 'Apple_Terminal'
    assert.equal(inlineImagesSupported(), false)
    assert.equal(terminalImage(png, { fallback: () => '' }), '')
  } finally {
    if (previous === undefined) delete process.env.TERM_PROGRAM; else process.env.TERM_PROGRAM = previous
    if (version === undefined) delete process.env.TERM_PROGRAM_VERSION; else process.env.TERM_PROGRAM_VERSION = version
  }
})

async function runCLI(args, env = {}) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../cli/main.js', import.meta.url)), ...args], { env: { ...process.env, ...env } })
  let stdout = '', stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk })
  child.stderr.on('data', chunk => { stderr += chunk })
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve) })
  return { code, stdout, stderr }
}

test('doctor 使用模型目录，不占积分查询额度并拒绝业务错误', async () => {
  const client = new CLIClient({ apiKey: 'private-key', fetchImpl: async (url, options) => {
    assert.ok(url.endsWith('/openapi/models'))
    assert.equal(options.method, 'GET')
    assert.equal(options.body, undefined)
    return Response.json({ models: { video: [] } })
  } })
  assert.deepEqual((await client.checkReady()).models, { video: [] })
  assert.equal(client.model, undefined)
  client.fetchImpl = async () => Response.json({ status: -2, msg: 'bad private-key' })
  await assert.rejects(client.checkReady(), error => !error.message.includes('private-key'))
  client.fetchImpl = async () => Response.json({ status: 'ok' })
  await assert.rejects(client.checkReady(), /响应异常/)
})

test('无参数只显示帮助；旧 Agent 命令和授权参数不再可用', async () => {
  assert.match((await runCLI([])).stdout, /轻量命令行封装/)
  for (const args of [['run', 'hello'], ['sessions'], ['chat', 'hello', '--allow-shell']]) {
    const result = await runCLI([...args, '--json'])
    assert.equal(result.code, 1)
    assert.equal(JSON.parse(result.stdout).status, 'error')
  }
  for (const file of ['agent.js', 'session.js', 'tools.js']) {
    await assert.rejects(stat(new URL('../cli/' + file, import.meta.url)), { code: 'ENOENT' })
  }
})

test('CLI 直接调用图片/对话/视频 API，不运行本地 Agent、不写会话', async t => {
  const home = await fixture(t), calls = [], url = 'https://example.org/cat.png'
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk
    calls.push({ path: req.url, body: JSON.parse(raw || '{}') })
    res.setHeader('Content-Type', 'application/json')
    if (calls.at(-1).body.stream === true) {
      res.setHeader('Content-Type', 'text/event-stream')
      res.write('event: meta\ndata: {"conversation_id":"v1"}\n\n')
      res.end('event: input_required\ndata: {"action_id":"a1","revision":1}\n\nevent: done\ndata: {"finish_reason":"input_required"}\n\n')
      return
    }
    const responses = {
      '/openapi/models': { models: { video: [{ id: 'm1' }] } },
      '/openapi/images/generate': { status: 'ok', generation_status: 'completed', picture_urls: [url] },
      '/openapi/agent/chat_submit': { status: 'accepted', conversation_id: 'c1' },
      '/openapi/agent/chat_result': { status: 'completed', conversation_id: 'c1', text: '服务端结果' },
      '/openapi/agent/chat_stream': { status: 'input_required', conversation_id: 'v1' },
      '/openapi/ppt/export': { status: 'ok', pptx_url: 'https://example.org/a.pptx' },
      '/openapi/videos/result': { status: 'ok', action: { action_id: 'a1', revision: 1 } },
    }
    res.end(JSON.stringify(responses[req.url] || { status: 'error' }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const env = { HOME: home, XIAOJIA_BASE_URL: `http://127.0.0.1:${server.address().port}`, XIAOJIA_API_KEY: 'test-only' }
  const models = await runCLI(['models', '--json'], env)
  assert.equal(JSON.parse(models.stdout).models.video[0].id, 'm1')
  const image = await runCLI(['image', '小猫', '--json'], env)
  assert.equal(image.code, 0, image.stderr)
  assert.equal(image.stderr, '')
  assert.deepEqual(JSON.parse(image.stdout).artifacts, [{ type: 'image', url }])
  assert.equal(calls.filter(call => call.path === '/openapi/images/generate').length, 1)
  const chat = await runCLI(['chat', 'hello', '--conversation', 'c1', '--project', 'p1', '--skill', 's1'], env)
  assert.equal(chat.code, 0, chat.stderr)
  assert.match(chat.stdout, /服务端结果/)
  assert.deepEqual(calls.find(call => call.path.endsWith('chat_submit')).body, { message: 'hello', conversation_id: 'c1', project_id: ['p1'], skill_id: ['s1'] })
  assert.equal((await runCLI(['models', '--job-id', 'j', '--json'], env)).code, 1)
  const ppt = await runCLI(['ppt', 'export', 'c', '--job-id', ' j ', '--json'], env)
  assert.equal(JSON.parse(ppt.stdout).pptx_url, 'https://example.org/a.pptx')
  assert.deepEqual(calls.at(-1).body, { conversation_id: 'c', job_id: 'j' })
  const plan = await runCLI(['video', 'plan', '宣传视频', '--video-model', 'm1', '--json'], env)
  assert.equal(plan.code, 0, plan.stderr)
  assert.equal(JSON.parse(plan.stdout).input_required.action_id, 'a1')
  assert.equal(calls.find(call => call.body.video_plan).path, '/openapi/agent/chat_stream')
  assert.equal(calls.find(call => call.body.video_plan).body.video_model, 'm1')
  assert.equal(calls.find(call => call.body.video_plan).body.video_plan, true)
  const before = calls.length
  assert.equal((await runCLI(['video', 'approve', 'v1', '--action', 'a1', '--json'], env)).code, 1)
  assert.equal(calls.length, before)
  await runCLI(['video', 'approve', 'v1', '--action', 'a1', '--revision', '1', '--confirm', '--json'], env)
  assert.equal(calls.at(-1).body.pending_action.op, 'approve_pending_action')
  assert.ok(calls.every(call => !call.path.includes('/model/')))
  await assert.rejects(stat(join(home, '.xiaojia/sessions')), { code: 'ENOENT' })
})

test('JSON 预览不下载、不输出终端转义序列', async () => {
  const result = await runCLI(['preview', 'https://example.org/a.png', '--json'])
  assert.equal(result.code, 0)
  assert.equal(result.stderr, '')
  assert.doesNotMatch(result.stdout, /\x1b/)
  assert.equal(JSON.parse(result.stdout).artifacts[0].url, 'https://example.org/a.png')
})

test('CLI 上传本地原图并输出确认后的地址', async t => {
  const home = await fixture(t)
  const path = join(home, '原图 sample.PNG')
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO1kAAAAASUVORK5CYII=', 'base64')
  await writeFile(path, bytes)
  const uploadUrl = 'https://staging.example.org/file'
  const finalUrl = 'https://public.example.org/file.png'
  const env = process.env
  t.mock.method(console, 'log', () => {})
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/openapi/images/upload_url')) {
      assert.equal(JSON.parse(options.body).filename, '原图 sample.PNG')
      return Response.json({ status: 'ok', upload_id: 'u1', upload_url: uploadUrl, method: 'PUT', headers: { 'Content-Type': 'image/png', 'x-cos-acl': 'private' } })
    }
    if (url === uploadUrl) {
      assert.equal(Buffer.compare(options.body, bytes), 0)
      return new Response(null, { status: 200 })
    }
    assert.ok(url.endsWith('/openapi/images/upload_complete'))
    return Response.json({ status: 'ok', upload_id: 'u1', url: finalUrl })
  })
  try {
    process.env = { ...env, HOME: home, XIAOJIA_BASE_URL: 'https://api.example.org', XIAOJIA_API_KEY: 'test-only' }
    await main(['upload-image', path, '--json'])
  } finally {
    process.env = env
  }
  assert.equal(JSON.parse(console.log.mock.calls[0].arguments[0]).url, finalUrl)
})


test('价格与版本更新展示嵌套方案、最新报价和确认 token', () => {
  for (const event of ['agent_action_price_changed', 'agent_action_revision_required']) {
    const output = humanResult({ status: 'input_required', conversation_id: 'c1', text: '旧摘要', input_required: {
      type: 'video_confirmation', event, old_quote_credits: 10, quote_credits: 12, price_confirmation_token: 'fresh-token',
      action: { action_id: 'a1', revision: 3, summary: '最新方案', params: { script: '最新分镜' } },
    } }, '')
    assert.match(output, /当前报价：12/)
    assert.match(output, /最新分镜/)
    assert.match(output, /--revision 3 --confirm --price-token 'fresh-token'/)
    assert.doesNotMatch(output, /旧摘要/)
  }
})

test('已提交与结果未知均提示查询，不提示重新批准', () => {
  for (const status of ['accepted', 'pending']) {
    const output = humanResult({ status, conversation_id: 'c1' }, '')
    assert.match(output, /xiaojia video result/)
    assert.doesNotMatch(output, /video approve/)
  }
})

test('缺报价只提供网页，零积分仍是有效报价', () => {
  const result = { conversation_id: 'c', web_url: 'https://example.org', action: { action_id: 'a', revision: 2 } }
  assert.equal(humanResult(result, ''), result.web_url)
  result.action.display_estimated_credits = 0
  assert.match(humanResult(result, ''), /--revision 2 --confirm/)
})

test('代码卡完整报价才展示批准命令，已提交或终态不可重复批准', () => {
  const action = {
    action_id: 'a', revision: 3, params: { creation_mode: 'code', brief: '30 秒横屏' },
    estimated_credit_range: { min: 120, max: 300 }, reserve_credits: 100, max_credits: 1000, billing_notice: '请留意余额',
  }
  const result = { conversation_id: 'c', engine: 'code', web_url: 'https://example.org', action }
  const output = humanResult(result, '')
  for (const text of ['30 秒横屏', '120～300', '预占 100', '上限 1000', '请留意余额', '--revision 3 --confirm']) assert.ok(output.includes(text))
  for (const key of ['estimated_credit_range', 'reserve_credits', 'max_credits', 'billing_notice']) {
    assert.equal(humanResult({ ...result, action: { ...action, [key]: undefined } }, ''), result.web_url)
  }
  for (const generation_status of ['running', 'queued', 'failed', 'paused', 'completed', 'expired', 'cancelled', 'superseded', 'rejected']) {
    const text = humanResult({ ...result, generation_status, waiting_for_input: '选择颜色', error: { message: '制作中断' }, billing: { refunded_credits: 88 } }, '')
    assert.doesNotMatch(text, /approve/)
    if (generation_status === 'paused') assert.match(text, /选择颜色/)
    if (generation_status === 'failed') assert.match(text, /制作中断.*88/s)
    if (generation_status === 'queued') assert.match(text, /60 秒.*--action/s)
  }
  assert.doesNotMatch(humanResult({ ...result, submission_status: 'unknown' }, ''), /approve/)
})

test('演示文稿展示页数标题，网页给链接', () => {
  const deck = { type: 'ppt', job_id: 'j', slide_count: 1, slides: [{ index: 1, title: '市场分析' }] }
  const result = { branch: 'ppt', result: { components: [deck] }, web_url: 'https://example.org' }
  assert.match(humanResult({ ...result, conversation_id: 'c', result: { components: [deck], export_available: true } }, ''), /ppt export 'c' --job-id 'j'/)
  assert.match(humanResult(result, ''), /1 页.*市场分析.*example.org/s)
  assert.equal(humanResult({ ...result, branch: 'html' }, ''), result.web_url)
})

test('异常报价和非待批状态均不提供批准命令', () => {
  const action = { action_id: 'a', revision: 1, display_estimated_credits: 10 }
  const result = { conversation_id: 'c', action, web_url: 'https://example.org' }
  for (const value of [-1, {}, '未知', '-2', true, 'Infinity']) {
    assert.equal(humanResult({ ...result, action: { ...action, display_estimated_credits: value } }, ''), result.web_url)
  }
  for (const state of [{ submission_status: 'unknown' }, { generation_status: 'running' }, { generation_status: 'failed' }]) {
    assert.doesNotMatch(humanResult({ ...result, ...state }, ''), /approve/)
  }
})

test('导出 PPTX 和代码视频附带文件可下载，签名链接不依赖后缀', () => {
  const pptx_url = 'https://example.org/export?sig=1'
  const files = [{ name: '数据.csv', url: 'https://example.org/dl?sig=2' }, { name: '无效', url: 'file:///etc/passwd' }]
  assert.deepEqual(collectArtifacts({ pptx_url, files }), [
    { type: 'file', name: 'presentation.pptx', url: pptx_url },
    { type: 'file', name: '数据.csv', url: files[0].url },
  ])
  assert.match(humanResult({ engine: 'code', generation_status: 'completed', files }, ''), /5 分钟/)
})

test('暂停只显示问题和消息', () => {
  const waiting_for_input = { questions: ['请选择画幅'], message: '确认后继续', internal: '内部字段' }
  const text = humanResult({ engine: 'code', generation_status: 'paused', waiting_for_input }, '')
  assert.match(text, /请选择画幅/)
  assert.match(text, /确认后继续/)
  assert.doesNotMatch(text, /内部字段|questions/)
})

test('非流式 PPT 状态、链接去重与积分不足后的已建任务', () => {
  const deck = { type: 'ppt', slide_count: 2, job_id: 'j' }
  assert.match(humanResult({ status: 'ok', branch: 'ppt', result: { components: [deck] } }, ''), /2 页/)
  assert.doesNotMatch(humanResult({ pptx_url: 'https://example.org/f' }, ''), /https:/)
  const result = { status: 'failed', code: 'insufficient_credits', message: '不足', credits_required: 12, credits_current: 0,
    scheduled_tasks: [{ task_id: 'ast_1', title: '日报', status: 'active' }],
    files: [{ name: '报告', url: 'https://example.org/report' }],
    jump_info: { action_list: [{ text: '充值入口', jump_paths: '/pages/pay' }] } }
  assert.equal(collectArtifacts(result)[0].name, '报告')
  const output = humanResult(result, '')
  for (const term of ['ast_1','日报','不足','12','0']) assert.ok(output.includes(term))
  assert.doesNotMatch(output, /充值入口/)
  assert.match(humanResult({ ...result, can_top_up: true }, ''), /充值入口/)
})

test('CLI 定时任务分页与确认删除', async t => {
  const home = await fixture(t), calls = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    calls.push([req.url, JSON.parse(raw)])
    res.end(JSON.stringify({ status: 'ok', tasks: [{ task_id: 'ast_1', title: '日报', status: 'active' }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const env = { HOME: home, XIAOJIA_BASE_URL: `http://127.0.0.1:${server.address().port}`, XIAOJIA_API_KEY: 'test' }
  assert.match((await runCLI(['tasks','list','--limit','10','--offset','2'],env)).stdout,/日报/)
  assert.equal((await runCLI(['tasks','delete','ast_1'],env)).code,1)
  assert.equal((await runCLI(['tasks','delete','ast_1','--confirm'],env)).code,0)
  assert.deepEqual(calls, [
    ['/openapi/scheduled_tasks/list',{limit:10,offset:2}],
    ['/openapi/scheduled_tasks/delete',{task_id:'ast_1'}],
  ])
})

test('CLI 提交断线不误导用户查询不存在的视频任务', async t => {
  const home = await fixture(t)
  let calls = 0
  const server = createServer(req => { calls++; req.socket.destroy() })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const env = { HOME: home, XIAOJIA_BASE_URL: `http://127.0.0.1:${server.address().port}`, XIAOJIA_API_KEY: 'test' }
  for (const args of [['chat','需求'],['video','plan','宣传','--conversation','c1']]) {
    const result = await runCLI(args, env)
    assert.equal(result.code, 2)
    assert.match(result.stdout, /结果未知.*不要重发/s)
    assert.match(result.stdout, args[0] === 'chat' ? /历史会话/ : /chat-result c1/)
    assert.doesNotMatch(result.stdout, /undefined|video result/)
  }
  assert.equal(calls, 2)
})

test('指定模型与确认卡不一致时不展示批准命令', async () => {
  const { XiaojiaClient } = await import('../client.js')
  for (const model of ['mini', undefined, 'seed']) {
    const client = new XiaojiaClient({ apiKey: 'test', fetchImpl: async () => Response.json({
      status: 'input_required', conversation_id: 'c',
      input_required: { action_id: 'a', revision: 2, params: { model }, display_estimated_credits: 10 },
    }) })
    const result = await client.chat({ videoPlan: true, videoModel: 'seed', message: '视频' })
    const text = humanResult(result, '')
    if (model === 'seed') assert.match(text, /seed.*video approve/s)
    else {
      assert.match(text, /不得批准/)
      assert.doesNotMatch(text, /video approve/)
    }
  }
})
