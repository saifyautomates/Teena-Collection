"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#FAF7F2] text-[#1A1614] p-6 font-sans">
        <div className="max-w-md w-full rounded-3xl border border-[#E6DDD0] bg-white p-8 text-center shadow-sm space-y-4">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#8B6F4E]">
            Teena Collection
          </p>
          <h1 className="text-2xl font-bold">Application Error</h1>
          <p className="text-sm text-[#6B625B]">
            {error?.message || "An unexpected error occurred."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-[#2D362E] px-5 py-2.5 text-xs font-bold text-white hover:opacity-90 transition cursor-pointer"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
