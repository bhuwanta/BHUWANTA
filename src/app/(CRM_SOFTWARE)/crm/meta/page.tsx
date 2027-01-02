import React from 'react'
import { getProjectsWithFormCounts } from './actions'
import { ProjectsClient } from './ProjectsClient'
import { getCrmStaff, requireAccess } from '@/lib/auth/permissions'

export const dynamic = 'force-dynamic'

export default async function MetaPage() {
  const accessLevel = await requireAccess('meta')
  const [{ data: projects }, staff] = await Promise.all([getProjectsWithFormCounts(), getCrmStaff()])

  return <ProjectsClient initialProjects={projects || []} canEdit={accessLevel === 'edit'} ownOnly={staff?.ownLeadsOnly ?? true} />
}
