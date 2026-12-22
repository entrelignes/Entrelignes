import React from 'react';

/** Last resort: a crash in the interface shows a message and a Reload button instead of an empty window. */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Interface crashed:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-slate-950 p-8 text-center text-slate-200">
        <p className="text-base font-semibold">Something went wrong · Une erreur est survenue · エラーが発生しました</p>
        <p className="max-w-xl text-xs text-slate-400">{this.state.error.message}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
        >
          Reload · Recharger · 再読み込み
        </button>
      </div>
    );
  }
}
