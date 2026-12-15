/**
 * Plugin-injected memory discipline: section registration contract and the
 * on/off/config-driven text switching.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DISCIPLINE_OFF_TEXT,
  DISCIPLINE_SECTION_NAME,
  DISCIPLINE_TEXT,
  disciplineText,
  registerDiscipline,
} from '../src/discipline.js'

function makeStatus() {
  const lines = []
  return {
    lines,
    info: (m) => lines.push(['info', m]),
    warn: (m) => lines.push(['warn', m]),
    error: (m) => lines.push(['error', m]),
    count: () => {},
  }
}

function makeCtx({ sectionThrows = false } = {}) {
  const sections = []
  const injected = []
  const systemPrompt = {
    getSectionOrder(name) {
      assert.equal(name, 'DEPLOYMENT_PERSONA_PREFIX')
      return 0
    },
    section(definition) {
      if (sectionThrows) throw new Error('refused')
      sections.push(definition)
      return () => {}
    },
  }
  return {
    sections,
    injected,
    inject(deps, callback) {
      injected.push(deps)
      if (deps.includes('systemPrompt')) callback({ systemPrompt })
    },
  }
}

test('the discipline text carries the rules and no template variable', () => {
  assert.ok(DISCIPLINE_TEXT.includes('## 记忆系统怎么分工'))
  assert.ok(DISCIPLINE_TEXT.includes('## 检索纪律'))
  assert.ok(DISCIPLINE_TEXT.includes('## 写入纪律'))
  assert.ok(DISCIPLINE_TEXT.includes('hypatia similar'))
  assert.ok(DISCIPLINE_TEXT.includes('scope 归属由插件决定'))
  assert.equal(DISCIPLINE_TEXT.includes('{{'), false, 'no prompt template variables remain')
  assert.equal(DISCIPLINE_TEXT.includes('你是 {{model}} 驱动的'), false, 'the identity sentence stays with the preset persona')
})

test('disciplineText switches between full text, revocation and disabled', () => {
  assert.equal(disciplineText({ enabled: true }), DISCIPLINE_TEXT)
  assert.equal(disciplineText({ enabled: false }), DISCIPLINE_OFF_TEXT)
  assert.match(DISCIPLINE_OFF_TEXT, /记忆功能已关闭/)
  assert.equal(disciplineText({ enabled: true, configured: false }), '', 'the deployment switch removes the section text')
})

test('registerDiscipline registers one dynamic section after the persona prefix', () => {
  const ctx = makeCtx()
  const status = makeStatus()
  let enabled = true
  registerDiscipline(ctx, {
    getConfig: () => ({ discipline: true }),
    modeOf: () => enabled,
    status,
  })

  assert.deepEqual(ctx.injected, [['systemPrompt']])
  assert.equal(ctx.sections.length, 1)
  const section = ctx.sections[0]
  assert.equal(section.name, DISCIPLINE_SECTION_NAME)
  assert.equal(section.name, 'hypatia:memory-discipline')
  assert.equal(section.order, 1)
  assert.equal(section.interpolate, false)
  assert.equal(typeof section.text, 'function')

  const session = { header: { id: 's1' } }
  assert.equal(section.text({ session }), DISCIPLINE_TEXT)
  enabled = false
  assert.equal(section.text({ session }), DISCIPLINE_OFF_TEXT, 'off switches the next assembly to the revocation')
  assert.equal(section.text({}), DISCIPLINE_TEXT, 'a registry-only assembly without a session shows the full text')
})

test('the discipline config switch turns the section text off without changing mode', () => {
  const ctx = makeCtx()
  registerDiscipline(ctx, { getConfig: () => ({ discipline: false }), modeOf: () => true, status: makeStatus() })
  assert.equal(ctx.sections[0].text({ session: { header: { id: 's' } } }), '')
})

test('registration failure is a warning, not a thrown plugin load', () => {
  const ctx = makeCtx({ sectionThrows: true })
  const status = makeStatus()
  registerDiscipline(ctx, { getConfig: () => ({}), modeOf: () => true, status })
  assert.equal(ctx.sections.length, 0)
  assert.match(status.lines[0][1], /could not be registered: Error: refused/)
})

test('a host without systemPrompt simply never runs the registration', () => {
  const ctx = { inject() {}, sections: [] }
  const status = makeStatus()
  registerDiscipline(ctx, { getConfig: () => ({}), modeOf: () => true, status })
  assert.equal(ctx.sections.length, 0)
  assert.deepEqual(status.lines, [])
})
