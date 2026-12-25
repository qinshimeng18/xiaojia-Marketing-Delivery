import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { resolveApiKey } from '../credentials.js'

test('reads the API key persisted by the existing Python login flow', async t => {
  const home = await mkdtemp(join(tmpdir(), 'xiaojia-credentials-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, '.codex'), { recursive: true })
  await writeFile(
    join(home, '.codex', 'justai-openapi-chat.json'),
    JSON.stringify({ api_key: 'persisted-key' }),
  )

  assert.equal(resolveApiKey({ env: {}, home }), 'persisted-key')
})

test('uses the existing shell rc fallback when the local JSON config is absent', async t => {
  const home = await mkdtemp(join(tmpdir(), 'xiaojia-credentials-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await writeFile(join(home, '.zshrc'), 'export JUSTAI_OPENAPI_API_KEY="shell-key"\n')

  assert.equal(resolveApiKey({ env: { SHELL: '/bin/zsh' }, home }), 'shell-key')
})

test('keeps explicit plugin configuration and environment variables higher priority', async () => {
  assert.equal(
    resolveApiKey({ configuredValue: 'configured-key', env: { JUSTAI_OPENAPI_API_KEY: 'env-key' } }),
    'configured-key',
  )
  assert.equal(resolveApiKey({ env: { JUSTAI_OPENAPI_API_KEY: 'env-key' } }), 'env-key')
})

test('复用 CLI 登录且禁止跨站复用密钥', async t => {
  const home = await mkdtemp(join(tmpdir(), 'xiaojia-credentials-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, '.xiaojia'))
  await writeFile(join(home, '.xiaojia/config.json'), JSON.stringify({ api_key: 'shared', base_url: 'https://justailab.com' }))
  assert.equal(resolveApiKey({ env: {}, home }), 'shared')
  assert.equal(resolveApiKey({ env: {}, home, baseUrl: 'https://other.test' }), '')
})

test('共享配置站点不匹配时继续查找同站旧凭据', async t => {
  const home = await mkdtemp(join(tmpdir(), 'xiaojia-credentials-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  for (const dir of ['.xiaojia', '.codex']) await mkdir(join(home, dir))
  await writeFile(join(home, '.xiaojia/config.json'), JSON.stringify({ api_key: 'dev', base_url: 'https://dev.test' }))
  await writeFile(join(home, '.codex/justai-openapi-chat.json'), JSON.stringify({ api_key: 'prod' }))
  assert.equal(resolveApiKey({ env: {}, home, baseUrl: 'https://justailab.com' }), 'prod')
})
