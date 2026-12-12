export type MfaMode = 'off' | 'optional' | 'required'
export type MfaRequirement = 'none' | 'verify' | 'enroll'
export const MFA_MODES: MfaMode[]
export function isMfaMode(v: unknown): v is MfaMode
export function mfaRequirement(input: { mode: MfaMode; role: string; hasVerifiedFactor: boolean }): MfaRequirement
export function mfaGate(input: { mode: MfaMode; role: string; hasVerifiedFactor: boolean; aal: string }): { requirement: MfaRequirement; satisfied: boolean }
export function aalFromAccessToken(token: string | null | undefined): 'aal1' | 'aal2'
export function hasVerifiedTotp(user: { factors?: { factor_type: string; status: string }[] | null } | null | undefined): boolean
