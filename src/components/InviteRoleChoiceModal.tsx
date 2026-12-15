import React from 'react';
import { X, BookOpen, Check, ArrowRight } from 'lucide-react';
import { UserRole } from '../types';
import { getRoleInfo } from '../utils/rbac';
import { useLanguage } from '../i18n/LanguageContext';

interface InviteRoleChoiceModalProps {
  bookTitle: string;
  invitedRole: UserRole;
  onConfirm: (role: UserRole) => void;
  onCancel: () => void;
}

export const InviteRoleChoiceModal: React.FC<InviteRoleChoiceModalProps> = ({
  bookTitle,
  invitedRole,
  onConfirm,
  onCancel,
}) => {
  const { t, lang } = useLanguage();
  const role = getRoleInfo(invitedRole);

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700 shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white">{t('inviteAccept.roleChoiceHeading')}</h3>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                {t('inviteAccept.roleChoiceSubheading', { title: bookTitle })}
              </p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            title={t('inviteAccept.roleChoiceCancel')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Книга, в яку входить користувач */}
        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs text-slate-200 font-semibold truncate">{bookTitle}</span>
        </div>

        <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5">
          <span aria-hidden="true">{role.badgeEmoji}</span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-amber-200">{lang === 'en' ? role.nameEn : role.nameUk}</div>
            <div className="text-[10px] text-slate-400">{t('inviteAccept.roleChoiceInvitedBadge')}</div>
          </div>
          <Check className="ml-auto w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-all border border-slate-700"
          >
            {t('inviteAccept.roleChoiceCancel')}
          </button>
          <button
            onClick={() => onConfirm(invitedRole)}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-all"
          >
            <ArrowRight className="w-4 h-4" />
            <span>{t('inviteAccept.roleChoiceConfirm')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
