import LeadsView from '../LeadsView'

/** One page per lead source. A source added in Modules → Lead Sources has its page at once. */
export default async function SourceLeadsPage({ params }: { params: Promise<{ source: string }> }) {
  const { source } = await params
  return <LeadsView sourceKey={decodeURIComponent(source)} />
}
