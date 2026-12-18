import { useEffect, useState } from 'react';
import { auth } from '../utils/firebase';

/** On Safari Firebase prepares its popup iframe during auth initialization.
 * Wait before enabling the button so the tap itself can open the window. */
export function useGoogleSignInReady(enabled: boolean): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const finish = () => {
      if (active) setReady(true);
      window.clearTimeout(timer);
    };
    // A stalled SDK must not disable manual retries indefinitely.
    const timer = window.setTimeout(finish, 15000);
    void auth.authStateReady().then(finish, finish);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [enabled]);
  return enabled && ready;
}
