import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCcw } from 'lucide-react';

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="flex flex-col items-center justify-center min-h-[400px] w-full gap-6 p-8 text-center bg-black/20 backdrop-blur-xl rounded-3xl border border-white/5">
          <div className="p-4 rounded-full bg-red-500/10">
            <AlertTriangle className="text-red-500" size={48} />
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-black italic uppercase tracking-tighter">Something went wrong</h2>
            <p className="text-[#a1a1aa] font-bold text-sm max-w-md">
              The UI encountered an unexpected error. This might be due to a temporary API issue or insufficient data.
            </p>
          </div>
          <button 
            onClick={() => window.location.reload()}
            className="flex items-center gap-2 bg-white text-black px-6 py-3 rounded-full font-black text-sm uppercase tracking-widest hover:scale-105 transition-all shadow-xl"
          >
            <RefreshCcw size={16} /> Reload Page
          </button>
          {process.env.NODE_ENV === 'development' && (
            <pre className="mt-8 p-4 bg-black/40 rounded-xl text-left text-[10px] text-red-400 overflow-auto max-w-full">
              {this.state.error?.message}
            </pre>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
