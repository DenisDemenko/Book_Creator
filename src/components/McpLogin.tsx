import { useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { apiPath } from '../utils/basePath';
import { AuthScreen } from './AuthScreen';

// The opaque ticket never carries credentials, redirect targets or permissions.
// Signing in only opens the server-rendered consent form.
export function McpLogin({ ticket }: { ticket: string }) {
  const auth = useAuth();
  useEffect(() => {
    if (!auth.loading && !auth.isGuest && window.top === window.self) {
      window.location.replace(
        apiPath('/api/author-mcp/oauth/continue') + '?ticket=' + encodeURIComponent(ticket),
      );
    }
  }, [ticket, auth.loading, auth.isGuest]);
  if (window.top !== window.self) return <p>Відкрийте Studio в окремій вкладці.</p>;
  if (auth.loading || !auth.isGuest) return <p role="status">Підключення ChatGPT до Книга Studio…</p>;
  return (
    <AuthScreen
      onLogin={auth.login}
      onRegister={auth.register}
      onLoginWithGoogle={auth.loginWithGoogle}
      onRetryGoogle={auth.retryGoogle}
      onClearError={auth.clearError}
      error={auth.error}
      firebaseEnabled={auth.firebaseEnabled}
      onContinueAsGuest={() =>
        window.location.replace(
          apiPath('/api/author-mcp/oauth/cancel') + '?ticket=' + encodeURIComponent(ticket),
        )
      }
      mcpLogin
    />
  );
}
