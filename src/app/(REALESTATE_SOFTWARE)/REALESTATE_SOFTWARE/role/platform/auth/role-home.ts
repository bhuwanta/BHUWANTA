/** Where each role lands after signing in. Shared by the login and MFA steps. */
export function roleHomePath(role: string): string {
  switch (role) {
    case 'it': return '/REALESTATE_SOFTWARE/role/it'
    case 'ceo': return '/REALESTATE_SOFTWARE/role/ceo'
    case 'governing_council': return '/REALESTATE_SOFTWARE/role/GoverningCouncil'
    case 'operation_manager': return '/REALESTATE_SOFTWARE/role/OperationManager'
    case 'customer': return '/REALESTATE_SOFTWARE/role/Customer/payment'
    // Every sales-tier role (director … lia, or one created on the
    // Commission Rates page) uses its role code as the URL segment.
    default: return `/REALESTATE_SOFTWARE/role/${role}`
  }
}
