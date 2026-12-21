/** Error bar for a failed Failures load, with a button that fetches again. */
export function FailuresError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border border-[#FF6B6B]/40 bg-[#FF6B6B]/10 px-3 py-2 text-[#FF8A8A]">
      <span>{message}</span>
      <button type="button" onClick={onRetry} className="border border-[#FF6B6B]/50 px-2.5 py-1 text-[#E6E9EE] hover:bg-[#FF6B6B]/20 max-sm:min-h-10">Try again</button>
    </div>
  );
}
