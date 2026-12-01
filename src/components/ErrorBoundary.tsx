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
      <div className="bg-neg/10 border border-neg/30 rounded-xl p-4 space-y-3 text-sm">
        <p className="font-semibold text-neg-soft">Algo deu errado</p>
        <p className="text-xs text-neg-soft break-words">{this.state.error.message}</p>
        <button
          onClick={() => window.location.reload()}
          className="bg-raised hover:bg-raised-2 border border-line-strong text-fg text-xs font-semibold px-3 py-1.5 rounded-lg transition"
        >
          Recarregar
        </button>
      </div>
    );
  }
}
