// A popup must open in the user's click handler. Never retry it in a timer.
// Only the user id is retained to resume an interrupted session exchange.
export type GoogleRetry = { step: 'popup' } | { step: 'session'; uid: string };
type Failure = { error: string; googleRetry?: GoogleRetry };

export async function googleLogin<T extends { user: unknown }>(options: {
  popup: () => Promise<string>;
  currentUid: () => string | undefined;
  exchange: () => Promise<T | Failure>;
  describe: (error: unknown) => string;
  retry?: GoogleRetry;
}): Promise<T | Failure> {
  const { popup, currentUid, exchange, describe, retry } = options;
  let uid: string;
  try {
    uid = retry?.step === 'session' ? retry.uid : await popup();
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'auth/network-request-failed' || code === 'auth/internal-error') {
      return {
        error: 'Не вдалося з’єднатися з Google. Повторіть вхід. Якщо помилка повториться, відкрийте Studio в новій вкладці або змініть мережу.',
        googleRetry: { step: 'popup' },
      };
    }
    return { error: describe(error) };
  }
  if (!uid || currentUid() !== uid) {
    return { error: 'Обліковий запис змінився. Увійдіть через Google ще раз.' };
  }
  try {
    return await exchange();
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code && code !== 'auth/network-request-failed') return { error: describe(error) };
    return {
      error: 'Google підтвердив вхід, але Studio не отримала відповідь сервера. Спробуйте завершити вхід ще раз.',
      googleRetry: { step: 'session', uid },
    };
  }
}
