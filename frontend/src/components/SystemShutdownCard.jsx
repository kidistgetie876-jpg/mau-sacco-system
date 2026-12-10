import { LockKeyhole, RefreshCw, LogIn } from 'lucide-react';

export default function SystemShutdownCard({
  reason,
  onCheckStatus,
  onReturnToLogin,
  checkingStatus = false,
}) {
  return (
    <section
      role="alert"
      className="mx-auto w-full max-w-xl rounded-2xl border-2 border-red-200 bg-white p-8 text-center shadow-xl"
    >
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-red-700">
        <LockKeyhole size={32} aria-hidden="true" />
      </div>
      <h2 className="mt-5 text-3xl font-bold tracking-tight text-slate-950">System Shutdown</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Portal access is temporarily unavailable while the system is closed.
      </p>
      <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-left">
        <p className="text-xs font-bold uppercase tracking-wide text-red-800">Closure Reason</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-red-950">
          {reason || 'No closure reason was provided.'}
        </p>
      </div>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {onCheckStatus && (
          <button
            type="button"
            onClick={onCheckStatus}
            disabled={checkingStatus}
            className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-wait disabled:opacity-70"
          >
            <RefreshCw size={16} className={checkingStatus ? 'animate-spin' : ''} />
            {checkingStatus ? 'Checking…' : 'Check Status Again'}
          </button>
        )}
        {onReturnToLogin && (
          <button
            type="button"
            onClick={onReturnToLogin}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogIn size={16} />
            Return to Login
          </button>
        )}
      </div>
    </section>
  );
}
