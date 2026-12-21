import React from 'react';
import { AlertOctagon, RefreshCw } from 'lucide-react';
import Button from './Button.jsx';
import styles from './ui.module.css';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className={styles.errorPage} role="alert">
          <div className={styles.errorCard}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 14,
                background: 'var(--missing-bg)',
                color: 'var(--missing-accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16,
              }}
            >
              <AlertOctagon size={26} />
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>
              Something went wrong
            </h1>
            <p
              style={{
                fontSize: 13.5,
                color: 'var(--text-muted)',
                marginBottom: 20,
                lineHeight: 1.55,
              }}
            >
              ORBIT encountered an unexpected UI error. Your saved briefs remain safe
              in browser storage.
            </p>
            <Button
              variant="primary"
              size="lg"
              icon={RefreshCw}
              onClick={this.handleReset}
            >
              Reload Workspace
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
