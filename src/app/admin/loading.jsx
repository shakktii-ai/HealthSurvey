export default function AdminLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-28 rounded-2xl bg-slate-200/80" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="h-24 rounded-xl bg-slate-200/70" />
        <div className="h-24 rounded-xl bg-slate-200/70" />
        <div className="h-24 rounded-xl bg-slate-200/70" />
        <div className="h-24 rounded-xl bg-slate-200/70" />
      </div>
      <div className="h-72 rounded-xl bg-slate-200/60" />
    </div>
  );
}
