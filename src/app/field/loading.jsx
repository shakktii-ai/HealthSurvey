export default function FieldLoading() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-24 rounded-2xl bg-slate-200/80" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="h-24 rounded-xl bg-slate-200/70" />
        <div className="h-24 rounded-xl bg-slate-200/70" />
        <div className="h-24 rounded-xl bg-slate-200/70" />
      </div>
      <div className="h-64 rounded-xl bg-slate-200/60" />
    </div>
  );
}
