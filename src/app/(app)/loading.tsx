export default function AppLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <div className="h-8 w-56 rounded-m bg-sunken animate-pulse" />
      <div className="h-4 w-80 max-w-full rounded-s bg-sunken animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
        <div className="h-28 rounded-l bg-surface border border-line animate-pulse" />
        <div className="h-28 rounded-l bg-surface border border-line animate-pulse" />
        <div className="h-28 rounded-l bg-surface border border-line animate-pulse" />
      </div>
      <div className="h-56 rounded-l bg-surface border border-line animate-pulse" />
    </div>
  );
}
