/** Placeholder shown while the sidebar's per-user links (hidden modules,
 * saved order) load, so links never appear and then vanish or re-sort. */
export default function SidebarNavSkeleton({ isCollapsed }: { isCollapsed: boolean }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={`flex items-center gap-3 px-3 py-2.5 ${isCollapsed ? 'justify-center' : ''}`}>
          <span className="w-5 h-5 rounded bg-[#e8ecf2] animate-pulse shrink-0" />
          {!isCollapsed && <span className="h-3 flex-1 rounded bg-[#e8ecf2] animate-pulse" />}
        </div>
      ))}
    </div>
  );
}
