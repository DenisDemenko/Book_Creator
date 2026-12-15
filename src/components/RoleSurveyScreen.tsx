import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { PARTICIPATION_ROLES, type ParticipationRole } from '../utils/participationRoles';
import { getRoleInfo } from '../utils/rbac';
import fusionLabStudioBrand from '../assets/fusion-lab-studio-brand.png';

interface RoleSurveyScreenProps {
  onSubmit: (roles: readonly ParticipationRole[]) => Promise<void>;
  onLogout: () => Promise<void>;
}

export function RoleSurveyScreen({ onSubmit, onLogout }: RoleSurveyScreenProps) {
  const { lang, t } = useLanguage();
  const [selected, setSelected] = useState<ParticipationRole[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'required' | 'save' | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (selected.length === 0) {
      setError('required');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      await onSubmit(selected);
    } catch {
      setError('save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 grid place-items-center px-4 py-8">
      <section className="w-full max-w-xl glass-panel-elevated rounded-2xl p-5 sm:p-8">
        <img src={fusionLabStudioBrand} alt="Fusion Lab Studio" className="h-12 w-auto mb-6" />
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={busy} aria-describedby="role-survey-hint role-survey-access">
            <legend className="text-2xl font-heading font-bold">{t('auth.roleSurveyTitle')}</legend>
            <p id="role-survey-hint" className="text-sm text-slate-300 mt-2 mb-4">{t('auth.roleSurveyHint')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PARTICIPATION_ROLES.map((id) => {
                const info = getRoleInfo(id);
                const checked = selected.includes(id);
                const label = id === 'guest' ? t('auth.roleSurveyBrowse') : lang === 'en' ? info.nameEn : info.nameUk;
                return (
                  <label key={id} className={`flex items-center gap-3 min-h-11 rounded-xl border p-3 cursor-pointer text-sm font-semibold ${
                    checked ? 'border-amber-400/70 bg-amber-500/15' : 'border-white/10 bg-slate-950/40 hover:border-white/30'
                  }`}>
                    <input
                      type="checkbox"
                      name="participation"
                      value={id}
                      checked={checked}
                      onChange={(event) => {
                        const nextChecked = event.currentTarget.checked;
                        setSelected((previous) => nextChecked ? [...previous, id] : previous.filter((role) => role !== id));
                        setError(null);
                      }}
                      className="size-4 shrink-0 accent-amber-400"
                    />
                    <span aria-hidden="true">{info.badgeEmoji}</span>
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <p id="role-survey-access" className="text-xs text-slate-400">{t('auth.roleSurveyAccess')}</p>
          {error && <p className="text-sm text-rose-300" role="alert">{error === 'required' ? t('auth.roleSurveyRequired') : t('auth.roleSurveyError')}</p>}
          <button type="submit" disabled={busy} className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm disabled:opacity-60">
            {busy ? t('auth.submitWait') : t('auth.roleSurveySave')}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" disabled={busy} onClick={() => void onLogout()} className="w-full text-center text-sm text-slate-300 hover:underline">
            {t('auth.roleSurveyLogout')}
          </button>
        </form>
      </section>
    </main>
  );
}
