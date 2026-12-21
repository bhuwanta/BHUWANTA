import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/**
 * Encrypts secrets (SMTP passwords) before they are stored. AES-256-GCM.
 * Key: SMTP_ENCRYPTION_KEY = 32 random bytes as 64 hex chars or base64.
 * Stored format: v1:<iv b64>:<tag b64>:<ciphertext b64>
 */
function key(): Buffer {
  const raw = (process.env.SMTP_ENCRYPTION_KEY || '').trim()
  if (!raw) throw new Error('SMTP_ENCRYPTION_KEY is not set.')
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  if (buf.length !== 32) throw new Error('SMTP_ENCRYPTION_KEY must be 32 bytes (64 hex characters).')
  return buf
}

export function secretBoxConfigured(): boolean {
  try { key(); return true } catch { return false }
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':')
}

export function openSecret(sealed: string): string {
  const [v, iv, tag, data] = String(sealed || '').split(':')
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Stored secret is not readable.')
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'))
  d.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8')
}
