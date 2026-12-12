'use server'

import { getCallerIdentity } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'

/** The signed-in user's own name and email, for the sidebar user card. */
export async function getMyIdentityAction() {
  return getCallerIdentity()
}
