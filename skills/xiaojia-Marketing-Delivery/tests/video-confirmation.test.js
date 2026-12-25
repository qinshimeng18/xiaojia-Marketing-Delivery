import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { humanResult } from '../cli/main.js'

const action = {
  action_id: 'a', revision: 2, params: { creation_mode: 'code' },
  estimated_credit_range: { min: 10, max: 230 }, reserve_credits: 100, max_credits: 1000,
  billing_notice: '按用量结算',
}
const card = { conversation_id: 'c', action, web_url: 'https://example.test/c' }

test('代码卡明确批准即预占，排队提示不冒充制作中', () => {
  assert.match(humanResult(card, ''), /批准即预占 100 积分.*排队期间同样占用/)
  const queued = humanResult({ ...card, generation_status: 'queued' }, '')
  assert.match(queued, /排队中.*预占/)
  assert.doesNotMatch(queued, /正在制作|approve/)
})

test('余额提示独立于计费说明，低余额缺文案也提醒', () => {
  const render = fields => humanResult({ ...card, action: { ...action, ...fields } }, '')
  assert.match(render({ balance_notice: '余额 35 积分' }), /按用量结算.*余额 35 积分/s)
  assert.match(render({ credit_balance_low: true }), /余额偏低/)
  assert.doesNotMatch(render({ credit_balance_low: false }), /余额偏低/)
  assert.match(render({ msg: '方案已变化' }), /方案已变化/)
})

test('仅待批代码卡可批准，即使缺少顶层生成状态', () => {
  for (const status of ['executing', 'completed', 'rejected', 'superseded', 'expired', 'cancelled', 'failed']) {
    assert.doesNotMatch(humanResult({ ...card, action: { ...action, status } }, ''), /approve/)
  }
  assert.match(humanResult({ ...card, action: { ...action, status: 'pending' } }, ''), /approve/)
})

test('所有说明均区分预占、计费和余额提示', async () => {
  for (const path of ['../../../README.md', '../README.md', '../SKILL.md', '../skills/xiaojia-marketing-delivery/SKILL.md', '../agents/openai.yaml', '../index.js']) {
    const content = await readFile(new URL(path, import.meta.url), 'utf8')
    for (const phrase of ['批准即预占', '排队期间同样占用', 'billing_notice 计费说明', 'balance_notice', 'credit_balance_low']) {
      assert.ok(content.includes(phrase), path + ' 缺少 ' + phrase)
    }
  }
})

test('暂停无提问、完成无链接及网页未完成时保留状态', () => {
  assert.doesNotMatch(humanResult({ ...card, generation_status: 'paused', waiting_for_input: null }, ''), /""/)
  assert.match(humanResult({ ...card, generation_status: 'completed', video_urls: [] }, ''), /暂无视频链接/)
  for (const branch of ['ppt', 'html']) {
    assert.match(humanResult({ branch, status: 'failed', message: '失败原因', web_url: card.web_url }, ''), /失败原因/)
    assert.match(humanResult({ branch, status: 'running', web_url: card.web_url }, ''), /running/)
  }
})
