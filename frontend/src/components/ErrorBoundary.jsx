import React from "react";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error("Uncaught UI error:", error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const errorMessage =
        typeof this.state.error?.message === "string" &&
        this.state.error.message.trim()
          ? this.state.error.message
          : null;

      return (
        <div className="status-shell">
          <section className="status-card" role="alert">
            <div className="brand-mark">
              <span className="brand-mark-badge">P</span>
              <span>Project Camp</span>
            </div>
            <h1>Something went wrong</h1>
            <p className="status-card-desc">
              An unexpected error interrupted this view. You can try again or
              reload the page.
            </p>
            {errorMessage && (
              <p className="status-error-detail">{errorMessage}</p>
            )}
            <div className="status-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={this.handleReset}
              >
                Try again
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={this.handleReload}
              >
                Reload page
              </button>
            </div>
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
