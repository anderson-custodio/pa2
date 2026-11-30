import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 space-y-3 text-sm">
        <p className="font-semibold text-rose-300">Algo deu errado</p>
        <p className="text-xs text-rose-200 break-words">{this.state.error.message}</p>
        <button
          onClick={() => window.location.reload()}
          className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg transition"
        >
          Recarregar
        </button>
      </div>
    );
  }
}
