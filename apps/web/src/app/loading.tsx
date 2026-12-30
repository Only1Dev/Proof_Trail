export default function Loading() {
  return (
    <div className="space-y-6 animate-fade-up">
      {/* Top golden progress shimmer */}
      <div className="fixed inset-x-0 top-14 z-40 h-0.5 overflow-hidden bg-amber-100/60">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-amber-500 via-amber-300 to-amber-600" />
      </div>

      <div className="ivory-card p-6 space-y-4">
        <div className="h-5 w-48 animate-pulse rounded-lg bg-[#ede5d8]" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-lg bg-[#f3ece1]" />
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="ivory-card p-5 space-y-2">
            <div className="h-3 w-20 animate-pulse rounded bg-[#f3ece1]" />
            <div className="h-7 w-12 animate-pulse rounded bg-[#ede5d8]" />
          </div>
        ))}
      </div>

      <div className="ivory-card p-6 space-y-3">
        <div className="h-4 w-40 animate-pulse rounded bg-[#ede5d8]" />
        <div className="h-12 w-full animate-pulse rounded-xl bg-[#f3ece1]" />
        <div className="h-12 w-full animate-pulse rounded-xl bg-[#f3ece1]" />
      </div>
    </div>
  );
}
