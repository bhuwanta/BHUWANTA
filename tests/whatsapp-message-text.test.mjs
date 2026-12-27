import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

function load(file, imports = {}) {
  const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
  const exports = {}
  new Function('require', 'exports', outputText)(id => imports[id], exports)
  return exports
}
const { readIncoming } = load('lib/whatsapp/message-text')
const { incomingEvidence } = load('lib/whatsapp/evidence', { 'node:crypto': crypto })
const read = message => readIncoming(incomingEvidence({ id: 'wamid.1', timestamp: '1798132861', ...message }))
const saved = (type, message, ...rest) => [
  'Message ID: wamid.1', 'Provider timestamp: 1798132861', `Type: ${type}`, `Message: ${message}`, ...rest,
  'Acquisition source and buying interest require verification.',
].join('\n')

test('a system notice shows WhatsApp’s own sentence and is never a customer message', () => {
  const body = 'User Asha changed from 919000000001 to 919000000002'
  assert.deepEqual(read({ type: 'system', system: { body, type: 'user_changed_number', wa_id: '919000000002' } }),
    { kind: 'notice', text: `WhatsApp notice: ${body}`, media: null })
  assert.match(read({ type: 'system', system: { type: 'user_changed_number', wa_id: '919000000002' } }).text, /changed their WhatsApp number to \+919000000002/)
})

test('system notices saved before the sentence was kept say the customer typed nothing', () => {
  const view = readIncoming(saved('system', '(no text content)'))
  assert.equal(view.kind, 'notice')
  assert.match(view.text, /customer did not type anything/)
})

test('unsupported messages explain why, without guessing', () => {
  const unsupported = (code, type) => read({ type: 'unsupported', errors: [{ code, title: 'Message type unknown', error_data: { details: 'Message type is currently not supported.' } }], unsupported: type && { type } }).text
  assert.match(unsupported(131060), /First message hidden by WhatsApp/)
  assert.equal(unsupported(131051, 'poll_creation'), 'Sent a poll. WhatsApp does not share its content')
  assert.equal(unsupported(131051, 'something_new'), 'WhatsApp did not share this message (Message type is currently not supported.)')
  for (const old of ['(no text content)', 'Chat Initiated (Ad CTA / Interactive Button)']) {
    assert.equal(readIncoming(saved('unsupported', old)).text, 'WhatsApp did not share this message (often an ad click)')
  }
  assert.equal(read({ type: 'unsupported', referral: { headline: 'Shabad plots' } }).text, '[Ad: Shabad plots]')
})

test('text with several lines is shown in full, even when it looks like saved evidence', () => {
  const body = 'Hi\n\nType: system\nMedia ID: 99\nCall me tomorrow'
  assert.deepEqual(read({ type: 'text', text: { body } }), { kind: 'message', text: body, media: null })
})

test('menu choices, media and older records still read correctly', () => {
  assert.equal(read({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'area_SHABAD', title: 'Shabad' } } }).text, 'Shabad')
  assert.equal(readIncoming(saved('interactive', '(no text content)', 'Selection: proj_VIAN_VALLEY')).text, 'Selected: VIAN VALLEY')
  assert.equal(readIncoming(saved('unsupported', '(no text content)', 'WhatsApp referral source type: ad')).text, 'Ad Interaction (Click-to-WhatsApp)')
  assert.equal(readIncoming(saved('sticker', '(no text content)')).text, '[Sticker message]')
  assert.equal(readIncoming('Plain old note').text, 'Plain old note')
  assert.equal(readIncoming('').text, '(no text content)')
  const photo = read({ type: 'image', image: { id: '55', mime_type: 'image/jpeg', caption: 'Site\nphoto' } })
  assert.equal(photo.text, '📷 [Photo: Site\nphoto]')
  assert.deepEqual(photo.media, { mediaId: '55', type: 'image', mime: 'image/jpeg' })
})
