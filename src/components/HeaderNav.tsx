import React, { useState, useRef, useEffect } from 'react';
import {
  Eye,
  Save,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Lock,
  Check,
  Sliders,
  GitCommit,
  Copy,
  Fingerprint,
  MessageSquare,
  Radio,
  Loader2,
  CloudOff,
  Cloud,
  LogOut,
  LogIn,
  UserCircle2,
  Sun,
  Moon,
  CreditCard,
  Languages,
  Blocks,
  History,
  Mic,
  Menu,
  MoreHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../hooks/useIsMobile';
import { NavigationTab, Book, UserRole, CollaboratorPresence, RealtimeSyncStatus, AuthUser } from '../types';
import { ALL_ROLES, getRoleInfo } from '../utils/rbac';
import { useLanguage } from '../i18n/LanguageContext';
import { useSunLighting } from '../context/SunLightingContext';
import fusionLabLogo from '../assets/fusion-lab-studio-logo.png';

/** Затемнює hex-колір: factor 0..1 (0 = без змін, 1 = чорний). */
function darkenHex(hex: string, factor: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return hex;
  const scale = (v: number) => Math.max(0, Math.round(v * (1 - factor)));
  const [r, g, b] = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  return `#${[r, g, b].map((v) => scale(v).toString(16).padStart(2, '0')).join('')}`;
}

interface HeaderNavProps {
  onStartSiteTour?: () => void;
  currentTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  book: Book;
  totalWords: number;
  totalPages: number;
  isSaving: boolean;
  hasUnsavedChanges?: boolean;
  currentRole: UserRole;
  onSelectRole: (role: UserRole) => void;
  onOpenRoleModal: () => void;
  onOpenVersionModal?: () => void;
  /** Плагін «Імпорт нотаток iPhone» (запис #191) — новий пункт розкривного меню «Плагіни». */
  onOpenNotesImport?: () => void;
  onOpenImportBook?: () => void;
  onSave: () => void;
  onOpenSettings: () => void;
  collaborators?: CollaboratorPresence[];
  syncStatus?: RealtimeSyncStatus;
  onOpenCollab?: () => void;
  unreadChatCount?: number;
  /** Стан персистентності книги у сховищі браузера. */
  saveState?: 'idle' | 'saving' | 'saved' | 'error';
  /** ISO-час останнього успішного запису. */
  lastSavedAt?: string | null;
  /** Поточний користувач сесії (або гість). */
  authUser?: AuthUser | null;
  onLogout?: () => void;
  onShowLogin?: () => void;
  /** Поточна тема інтерфейсу та перемикач (useTheme). */
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  /** Роль зафіксована прийнятим cowork-запрошенням для цієї книги — перемикач ролей вимкнено. */
  roleLocked?: boolean;
  /** Телефон: відкрити бічне меню студії як висувну шухляду (SidebarNav). */
  onOpenMobileNav?: () => void;
}

export const HeaderNav: React.FC<HeaderNavProps> = ({
  onStartSiteTour,
  currentTab,
  onSelectTab,
  book,
  totalWords,
  totalPages,
  isSaving,
  hasUnsavedChanges = false,
  currentRole,
  onSelectRole,
  onOpenRoleModal,
  onOpenVersionModal,
  onOpenNotesImport,
  onOpenImportBook,
  onSave,
  onOpenSettings,
  collaborators = [],
  syncStatus = 'connected',
  onOpenCollab,
  unreadChatCount = 0,
  saveState = 'idle',
  lastSavedAt = null,
  authUser = null,
  onLogout,
  onShowLogin,
  theme = 'dark',
  onToggleTheme,
  roleLocked = false,
  onOpenMobileNav,
}) => {
  const { lang, toggleLang, t } = useLanguage();
  const { selectedColor } = useSunLighting();
  // Акцент тулбара = колір «Сонечка», обраний у палітрі на канві (12 кольорів).
  // У світлій темі світлі відтінки палітри погано читаються на білому, тому
  // там уживаються ТЕМНІ тони: primary та ще темніший для м'яких надписів.
  const isLightTheme = theme === 'light';
  const sunBase = isLightTheme ? selectedColor.primary : selectedColor.secondary;
  const sunSoft = isLightTheme ? darkenHex(selectedColor.primary, 0.35) : selectedColor.highlight;
  const sunVars = {
    '--sun-acc': sunBase,
    '--sun-soft': sunSoft,
    '--sun-acc-10': `${sunBase}1A`,
    '--sun-acc-15': `${sunBase}26`,
    '--sun-acc-20': `${sunBase}33`,
    '--sun-acc-25': `${sunBase}40`,
    '--sun-acc-30': `${sunBase}4D`,
    '--sun-acc-40': `${sunBase}66`,
    '--sun-acc-70': `${sunBase}B3`,
    '--sun-acc-80': `${sunBase}CC`,
  } as React.CSSProperties;
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState<boolean>(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState<boolean>(false);
  const [isPluginsOpen, setIsPluginsOpen] = useState<boolean>(false);
  /**
   * Згорнута верхня панель — на прохання власника («потрібна вся висота
   * екрану»). Стан живе в localStorage, тож згортання зберігається між
   * розділами й перезавантаженнями, а не скидається на кожному екрані.
   * Сама висота шапки для решти студії (сайдбар, канва) задається змінною
   * `--app-header-h`, яку перемикає атрибут `data-header-collapsed` на
   * `<html>` (правило в index.css).
   */
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nova.header.collapsed') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.documentElement.dataset.headerCollapsed = collapsed ? 'true' : 'false';
    try {
      localStorage.setItem('nova.header.collapsed', collapsed ? '1' : '0');
    } catch {
      /* приватний режим браузера — стан просто не переживе перезавантаження */
    }
  }, [collapsed]);
  /**
   * Телефон: шапка — ОДИН рядок 56 px (меню, емблема, книга, «Зберегти»,
   * «Ще»). Усі інші кнопки — у панелі «Ще», що випадає з-під шапки.
   * Раніше на телефоні шапка переносилась у три-чотири рядки (~240 px —
   * третина екрана), а `--app-header-h` лишалась 86 px, тож липке меню й
   * канва рахували висоту неправильно й заходили під шапку.
   */
  const isMobile = useIsMobile();
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isMobile) setMobileMoreOpen(false);
  }, [isMobile]);
  useEffect(() => {
    if (!mobileMoreOpen) return;
    const close = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (mobileMoreRef.current?.contains(target)) return;
      if ((target as Element).closest?.('#header-mobile-more-btn')) return;
      setMobileMoreOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
    };
  }, [mobileMoreOpen]);
  /** На телефоні згортання шапки не діє: вона й так згорнута в один рядок. */
  const showControls = isMobile ? mobileMoreOpen : !collapsed;
  const userMenuRef = useRef<HTMLDivElement>(null);
  const pluginsRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const locale = lang === 'en' ? 'en-US' : 'uk-UA';

  const activeRoleInfo = getRoleInfo(currentRole);
  const roleName = (info: ReturnType<typeof getRoleInfo>) => (lang === 'en' ? info.nameEn : info.nameUk);

  const handleCopyId = () => {
    navigator.clipboard.writeText(book.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  // Close role dropdown when clicked outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsRoleDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Те саме для меню користувача
  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Те саме для меню плагінів
  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (pluginsRef.current && !pluginsRef.current.contains(event.target as Node)) {
        setIsPluginsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Постійний індикатор стану збереження замість зникомого тоста.
  const savedTimeLabel = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : null;

  const saveIndicator = (() => {
    if (saveState === 'saving') {
      return {
        icon: <Loader2 className="w-3 h-3 animate-spin" />,
        text: t('header.indicatorSaving'),
        cls: '[color:var(--sun-acc)]',
        title: t('header.indicatorSavingTitle'),
      };
    }
    if (saveState === 'error') {
      return {
        icon: <CloudOff className="w-3 h-3" />,
        text: t('header.indicatorError'),
        cls: 'text-rose-300',
        title: t('header.indicatorErrorTitle'),
      };
    }
    if (hasUnsavedChanges) {
      return {
        icon: <span className="w-1.5 h-1.5 rounded-full [background-color:var(--sun-acc)]" />,
        text: t('header.indicatorUnsaved'),
        cls: '[color:var(--sun-acc)]',
        title: t('header.indicatorUnsavedTitle'),
      };
    }
    if (savedTimeLabel) {
      return {
        icon: <Cloud className="w-3 h-3" />,
        text: t('header.indicatorSaved', { time: savedTimeLabel }),
        cls: '[color:var(--sun-acc)]',
        title: t('header.indicatorSavedTitle'),
      };
    }
    return null;
  })();

  /**
   * Кнопки шапки. На комп’ютері — у рядку шапки (`contents`); на телефоні —
   * випадна панель «Ще» в `document.body`: шапка має прозорість
   * BlocksOpacityProvider, і панель усередині неї просвічувала б текст.
   */
  const controlsPanel = showControls ? (
        <div
          ref={mobileMoreRef}
          className={
            isMobile
              ? 'fixed left-2 right-2 top-[calc(var(--app-header-h)+6px)] z-[215] p-3 rounded-2xl bg-slate-950/[0.97] border border-white/10 backdrop-blur-xl shadow-2xl shadow-black/60 flex flex-col gap-3 animate-in fade-in slide-in-from-top-2'
              : 'contents'
          }
          data-mobile-more-panel={isMobile ? 'open' : undefined}
          style={isMobile ? sunVars : undefined}
        >
          {isMobile && (
            <button
              type="button"
              onClick={() => { setMobileMoreOpen(false); onStartSiteTour?.(); }}
              className="w-full rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-2.5 text-xs font-bold [color:var(--sun-soft)] hover:bg-cyan-400/20"
            >
              {t('onboardingTour.startBtn')}
            </button>
          )}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Primary Save Button */}
            {isMobile ? null : currentRole !== 'reader' ? (
              <button
                id="save-book-btn"
                onClick={onSave}
                disabled={isSaving}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                  hasUnsavedChanges
                    ? '[background-color:var(--sun-acc-15)] hover:[background-color:var(--sun-acc-25)] border [border-color:var(--sun-acc-40)] [color:var(--sun-acc)]'
                    : 'badge-glass [color:var(--sun-soft)]'
                }`}
                title={t('header.saveTitle')}
              >
                <Save className={`w-3.5 h-3.5 ${hasUnsavedChanges ? '[color:var(--sun-acc)]' : '[color:var(--sun-acc-70)]'}`} />
                <span>{isSaving ? t('header.saving') : hasUnsavedChanges ? t('header.saveWithChanges') : t('header.save')}</span>
              </button>
            ) : (
              <div className="px-2.5 py-1 rounded-lg [background-color:var(--sun-acc-10)] border [border-color:var(--sun-acc-30)] [color:var(--sun-acc)] text-xs flex items-center justify-center gap-1.5 font-medium">
                <Eye className="w-3.5 h-3.5" />
                <span>{t('header.readOnly')}</span>
              </div>
            )}

            {/* Плагіни — розкривний список функцій із емблемами */}
            <div className="relative" ref={pluginsRef}>
              <button
                id="plugins-btn"
                onClick={() => setIsPluginsOpen(!isPluginsOpen)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl badge-glass hover:[border-color:var(--sun-acc-40)] [color:var(--sun-acc)] text-xs font-bold transition-all"
                title={t('header.pluginsTitle')}
              >
                <Blocks className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
                <span>{t('header.pluginsBtn')}</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${isPluginsOpen ? 'rotate-180' : ''}`} />
              </button>

              {isPluginsOpen && (
                <div className="absolute left-0 mt-2 w-80 rounded-2xl glass-panel-elevated shadow-2xl z-50 p-2 text-xs animate-in fade-in zoom-in-95">
                  <div className="px-3 py-2 border-b border-white/[0.06] mb-1.5">
                    <span className="text-[10px] font-bold [color:var(--sun-acc)] uppercase tracking-wider">
                      {t('header.pluginsTitle')}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <button
                      onClick={() => { setIsPluginsOpen(false); onOpenVersionModal?.(); }}
                      className="w-full p-2 rounded-xl text-left transition-all flex items-center gap-2.5 hover:bg-white/[0.06]"
                    >
                      <GitCommit className="w-4 h-4 [color:var(--sun-acc)] shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold [color:var(--sun-soft)] leading-tight">
                          {t('header.pluginVersionCtrl')}
                        </span>
                        <span className="block text-[10px] [color:var(--sun-acc-70)] font-mono">
                          {book.version || 'v1.0.0'} · rev #{book.revisionNumber || 1}
                        </span>
                      </span>
                    </button>

                    {onOpenCollab && (
                      <button
                        onClick={() => { setIsPluginsOpen(false); onOpenCollab(); }}
                        className="w-full p-2 rounded-xl text-left transition-all flex items-center gap-2.5 hover:bg-white/[0.06]"
                      >
                        <Radio className="w-4 h-4 [color:var(--sun-acc)] shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold [color:var(--sun-soft)] leading-tight">
                            {t('header.pluginCollab')}
                          </span>
                          <span className="block text-[10px] [color:var(--sun-acc-70)] font-mono">
                            {t('header.online', { n: collaborators.length })}
                          </span>
                        </span>
                      </button>
                    )}

                    <button
                      onClick={() => { setIsPluginsOpen(false); onSelectTab('changelog'); }}
                      className="w-full p-2 rounded-xl text-left transition-all flex items-center gap-2.5 hover:bg-white/[0.06]"
                    >
                      <History className="w-4 h-4 [color:var(--sun-acc)] shrink-0" />
                      <span className="block font-semibold [color:var(--sun-soft)] leading-tight">
                        {t('header.pluginChangelog')}
                      </span>
                    </button>

                    {onOpenNotesImport && (
                      <button
                        onClick={() => { setIsPluginsOpen(false); onOpenNotesImport(); }}
                        className="w-full p-2 rounded-xl text-left transition-all flex items-center gap-2.5 hover:bg-white/[0.06]"
                      >
                        <Mic className="w-4 h-4 [color:var(--sun-acc)] shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold [color:var(--sun-soft)] leading-tight">
                            {t('header.pluginNotesImport')}
                          </span>
                          <span className="block text-[10px] [color:var(--sun-acc-70)]">
                            {t('header.pluginNotesImportHint')}
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Live Collaboration Button */}
            {onOpenCollab && (
              <button
                id="collab-team-drawer-btn"
                onClick={onOpenCollab}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all active:scale-95 ${
                  syncStatus === 'connected'
                    ? 'badge-glass hover:[border-color:var(--sun-acc-40)] [color:var(--sun-soft)]'
                    : '[background-color:var(--sun-acc-10)] hover:[background-color:var(--sun-acc-20)] [border-color:var(--sun-acc-30)] [color:var(--sun-acc)]'
                }`}
                title={t('header.collabTitle')}
              >
                <div className="relative flex items-center">
                  <Radio className={`w-3.5 h-3.5 ${syncStatus === 'connected' ? '[color:var(--sun-acc)] animate-pulse' : '[color:var(--sun-acc)]'}`} />
                  <span className={`absolute -top-1 -right-1 w-2 h-2 rounded-full ${
                    syncStatus === 'connected' ? '[background-color:var(--sun-acc)] animate-ping' : '[background-color:var(--sun-acc)]'
                  }`} />
                </div>

                {collaborators.length > 0 ? (
                  <div className="flex items-center -space-x-1.5 overflow-hidden">
                    {collaborators.slice(0, 3).map((collab, i) => (
                      <div
                        key={collab.clientId || i}
                        className="w-5 h-5 rounded-full border border-slate-900 text-[9px] font-bold flex items-center justify-center text-white"
                        style={{ backgroundColor: collab.color || '#3b82f6' }}
                        title={`${collab.userName} (${roleName(getRoleInfo(collab.role))})`}
                      >
                        {collab.userName ? collab.userName.substring(0, 1).toUpperCase() : 'U'}
                      </div>
                    ))}
                    {collaborators.length > 3 && (
                      <div className="w-5 h-5 rounded-full border border-slate-900 bg-slate-800 text-slate-300 text-[9px] font-bold flex items-center justify-center">
                        +{collaborators.length - 3}
                      </div>
                    )}
                  </div>
                ) : (
                  <span className="hidden xl:inline text-[11px] [color:var(--sun-acc-80)]">{t('header.live')}</span>
                )}

                <span className="hidden md:inline text-[11px] font-bold [color:var(--sun-acc)] font-mono">
                  {collaborators.length > 0 ? t('header.online', { n: collaborators.length }) : t('header.live')}
                </span>

                <MessageSquare className="w-3.5 h-3.5 [color:var(--sun-acc-70)]" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
            {/* Перемикач мови інтерфейсу: UA / EN */}
            <button
              id="language-toggle-btn"
              onClick={toggleLang}
              className="flex items-center justify-center gap-1 px-2 h-8 rounded-xl badge-glass hover:[border-color:var(--sun-acc-40)] [color:var(--sun-acc)] hover:[color:var(--sun-soft)] transition-all shrink-0 text-[11px] font-bold font-mono"
              title={t('header.languageSwitchTitle')}
              aria-label={t('header.languageSwitchTitle')}
            >
              <Languages className="w-4 h-4" />
              <span>{lang === 'uk' ? 'EN' : 'UA'}</span>
            </button>

            {/* Перемикач теми: темна / світла (Nova Glass) */}
            {onToggleTheme && (
              <button
                id="theme-toggle-btn"
                onClick={onToggleTheme}
                className="flex items-center justify-center w-8 h-8 rounded-xl badge-glass hover:[border-color:var(--sun-acc-40)] [color:var(--sun-acc)] hover:[color:var(--sun-soft)] transition-all shrink-0"
                title={theme === 'light' ? t('header.themeToDark') : t('header.themeToLight')}
                aria-label={t('header.toggleTheme')}
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            )}

            {/* Меню користувача */}
            <div className="relative" ref={userMenuRef}>
              <button
                id="user-menu-btn"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl badge-glass hover:[border-color:var(--sun-acc-40)] text-xs font-semibold [color:var(--sun-soft)] transition-all"
                title={authUser?.isGuest ? t('header.guestModeTitle') : authUser?.email || ''}
              >
                {authUser?.avatarUrl ? (
                  <img src={authUser.avatarUrl} alt="" className="w-5 h-5 rounded-full" />
                ) : (
                  <UserCircle2 className={`w-4 h-4 ${authUser?.isGuest ? 'text-slate-400' : '[color:var(--sun-acc)]'}`} />
                )}
                <span className="hidden lg:inline max-w-[110px] truncate">
                  {authUser?.name || t('header.guest')}
                </span>
                <ChevronDown className={`w-3 h-3 transition-transform ${isUserMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {isUserMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl glass-panel-elevated shadow-2xl z-50 p-3 text-xs animate-in fade-in zoom-in-95">
                  <div className="pb-3 border-b border-white/[0.06]">
                    <div className="font-bold text-slate-100 truncate">{authUser?.name || t('header.guest')}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {authUser?.isGuest ? t('header.guestNoAccount') : authUser?.email}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${activeRoleInfo.badgeColor}`}>
                        {activeRoleInfo.badgeEmoji} {roleName(activeRoleInfo)}
                      </span>
                    </div>
                  </div>

                  {authUser?.isGuest ? (
                    <>
                      <p className="py-2.5 text-[11px] text-slate-400 leading-relaxed">
                        {t('header.guestNote')}
                      </p>
                      <button
                        id="header-login-btn"
                        onClick={() => { setIsUserMenuOpen(false); onShowLogin?.(); }}
                        className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        {t('header.loginOrRegister')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        id="header-subscription-btn"
                        onClick={() => { setIsUserMenuOpen(false); onSelectTab('subscription'); }}
                        className="w-full mt-2.5 py-2 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        {t('header.subscriptionMenuItem')}
                      </button>
                      <button
                        id="header-logout-btn"
                        onClick={() => { setIsUserMenuOpen(false); onLogout?.(); }}
                        className="w-full mt-2 py-2 px-3 rounded-xl badge-glass hover:border-rose-400/40 text-slate-200 font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        {t('header.logout')}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Роль облікового запису — лише показ (запит власника 10.11.2026). Перемикати «на льоту» не можна: роль
                задає обліковий запис (для звичайного користувача — галочки при реєстрації, далі лише адмін), а кнопка
                адміністратора в списку була небезпечною. Адмін лишається адміном завжди; йому значок відкриває матрицю прав. */}
            <div className="relative" ref={dropdownRef}>
              {currentRole === 'admin' && !roleLocked ? (
                <button
                  id="role-switcher-btn"
                  onClick={onOpenRoleModal}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 shadow-sm ${activeRoleInfo.badgeColor}`}
                  title={t('header.rolesMatrixBtn')}
                >
                  <span className="text-sm">{activeRoleInfo.badgeEmoji}</span>
                  <span className="hidden md:inline">{roleName(activeRoleInfo)}</span>
                </button>
              ) : (
                <div
                  id="role-badge"
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border shadow-sm ${activeRoleInfo.badgeColor}`}
                  title={roleLocked ? t('header.roleLockedTitle') : roleName(activeRoleInfo)}
                >
                  {roleLocked ? <Lock className="w-3.5 h-3.5" /> : <span className="text-sm">{activeRoleInfo.badgeEmoji}</span>}
                  <span className="hidden md:inline">{roleName(activeRoleInfo)}</span>
                </div>
              )}
            </div>

            {/* Settings Modal Toggle */}
            <button
              id="book-settings-btn"
              onClick={onOpenSettings}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium [color:var(--sun-acc)] badge-glass hover:[border-color:var(--sun-acc-40)] rounded-lg transition-all"
              title={t('header.settingsTitle')}
            >
              <Sliders className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
            </button>
          </div>
        </div>
  ) : null;

  return (
    <header
      data-app-header="1"
      className={`sticky top-0 z-40 w-full bg-slate-950/75 border-b border-white/[0.06] backdrop-blur-2xl ${
        isMobile ? 'h-[var(--app-header-h)] pt-[env(safe-area-inset-top)]' : 'min-h-[var(--app-header-h)]'
      }`}
      style={sunVars}
      data-mobile-header={isMobile ? 'on' : undefined}
    >
      {/* pr-20 праворуч: у тому кутку висить плаваюча кнопка чату підтримки
          з підписом (SupportChatWidget.tsx, fixed top-1.5 right-4). Без
          цього відступу вона лягала б поверх чипа «Формат: A4 …» на
          екранах, де шапка заповнена. */}
      <div
        className={
          isMobile
            ? 'h-full px-2 flex flex-nowrap items-center gap-1.5'
            : `max-w-[1780px] mx-auto px-4 sm:px-6 pr-20 sm:pr-24 ${collapsed ? 'py-1' : 'py-2'} flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5`
        }
      >
        {isMobile && onOpenMobileNav && (
          <button
            type="button"
            id="header-mobile-nav-btn"
            onClick={onOpenMobileNav}
            className="shrink-0 w-10 h-10 flex items-center justify-center rounded-xl [color:var(--sun-acc)] hover:bg-white/[0.06] active:scale-95 transition-all"
            aria-label={t('header.mobileMenu')}
            title={t('header.mobileMenu')}
          >
            <Menu className="w-5 h-5" />
          </button>
        )}
        {/* Ряд 1 — інформаційні блоки (неклікабельні).
            `contents` на обгортці рядка: рядок більше НЕ окремий рядок, його
            вміст стає безпосередніми елементами шапки. Так шапка з двох
            рядків (інформація + кнопки) стала одним, і канва введення тексту
            виграла понад 40 пікселів висоти — за прямим проханням власника:
            «канва має бути максимально високою». */}
        <div className="contents">
          {/* Brand & Book Title */}
          <div className={`flex items-center ${isMobile ? 'gap-2 flex-1 min-w-0' : 'gap-3'}`}>
            {/* Емблема — 80% висоти шапки (--app-header-h, 86px → ~69px),
                за прямим проханням власника. Розмір рахується від тієї
                самої змінної, що задає висоту шапки, тому лишиться
                пропорційним, якщо висоту колись змінять. Кнопка на
                shrink-0: інакше у вузькому вікні flex-рядок стиснув би
                саме її, а не довгий заголовок книги поруч. */}
            <button
              onClick={() => onSelectTab('start')}
              className="flex items-center justify-center shrink-0 rounded-xl hover:bg-white/[0.06] transition-all focus:outline-hidden"
              style={{
                width: isMobile ? 36 : 'calc(var(--app-header-h) * 0.8)',
                height: isMobile ? 36 : 'calc(var(--app-header-h) * 0.8)',
              }}
              title={t('header.goToStart')}
            >
              <img src={fusionLabLogo} alt="" className="w-full h-full object-contain p-0.5" />
            </button>

            <div className="min-w-0 flex-1">
              <div className={`${isMobile ? 'hidden' : 'flex'} items-center gap-2`}>
                <span className="text-[10px] font-bold tracking-widest [color:var(--sun-acc)] uppercase font-mono">
                  FUSION LAB STUDIO
                </span>
                <span className="hidden sm:inline-block w-1 h-1 rounded-full bg-slate-700" />
                <span className="hidden sm:inline text-[11px] font-medium [color:var(--sun-acc-70)]">
                  {t('header.brandSubtitle')}
                </span>
              </div>
              {isMobile ? (
                <div className="min-w-0 leading-tight">
                  <h1 className="text-[13px] font-bold [color:var(--sun-soft)] truncate">
                    {book.title || t('header.untitledBook')}
                  </h1>
                  <span className="block text-[11px] [color:var(--sun-acc-80)] truncate">
                    {book.author}
                  </span>
                </div>
              ) : (
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold [color:var(--sun-soft)] truncate max-w-[140px] sm:max-w-[200px] xl:max-w-[240px]">
                  {book.title || t('header.untitledBook')}
                </h1>
                <span className="text-xs text-slate-600">/</span>
                <span className="text-xs [color:var(--sun-acc-80)] truncate max-w-[120px]">
                  {book.author}
                </span>
              </div>
              )}
            </div>
          </div>

          {!isMobile && (
          <button type="button" onClick={onStartSiteTour} className="shrink-0 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs font-bold [color:var(--sun-soft)] hover:bg-cyan-400/20">
            {t('onboardingTour.startBtn')}
          </button>
          )}

          {onOpenImportBook && <button type="button" id="header-import-book-btn" onClick={onOpenImportBook}
            aria-label={lang==='en'?'Import book or drawing':'Імпортувати книгу або креслення'}
            title={lang==='en'?'Import book or drawing':'Імпортувати книгу або креслення'}
            className="shrink-0 flex h-10 items-center justify-center gap-1.5 rounded-xl badge-glass px-2 [color:var(--sun-soft)] hover:bg-white/[0.06]">
            <Upload className="w-5 h-5"/>
            {!isMobile&&<span className="text-xs font-bold">{lang==='en'?'Import':'Імпорт'}</span>}
          </button>}

          {/* Телефон: «Зберегти» іконкою та «Ще» — завжди в рядку шапки. */}
          {isMobile && (
            <>
              {currentRole !== 'reader' && (
                <button
                  type="button"
                  id="save-book-btn-mobile"
                  onClick={onSave}
                  disabled={isSaving}
                  className={`relative shrink-0 w-10 h-10 flex items-center justify-center rounded-xl transition-all active:scale-95 ${
                    hasUnsavedChanges ? '[background-color:var(--sun-acc-15)] [color:var(--sun-acc)]' : '[color:var(--sun-acc-70)] hover:bg-white/[0.06]'
                  }`}
                  aria-label={t('header.saveTitle')}
                  title={t('header.saveTitle')}
                >
                  {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
                  {hasUnsavedChanges && !isSaving && (
                    <span className="absolute top-2 right-2 w-2 h-2 rounded-full [background-color:var(--sun-acc)]" />
                  )}
                </button>
              )}
              <button
                type="button"
                id="header-mobile-more-btn"
                onClick={() => setMobileMoreOpen((v) => !v)}
                aria-expanded={mobileMoreOpen}
                className={`shrink-0 w-10 h-10 flex items-center justify-center rounded-xl transition-all active:scale-95 ${
                  mobileMoreOpen ? 'badge-glass [color:var(--sun-soft)]' : '[color:var(--sun-acc)] hover:bg-white/[0.06]'
                }`}
                aria-label={t('header.mobileMore')}
                title={t('header.mobileMore')}
              >
                {mobileMoreOpen ? <X className="w-5 h-5" /> : <MoreHorizontal className="w-5 h-5" />}
              </button>
            </>
          )}

          {/* Info chips: збереження, ID, слова, формат/сторінки.
              `2xl` — не випадково: чіпи показуються лише тоді, коли шапка
              справді влазить в ОДИН рядок. На 1280–1536 вони переносили
              другий рядок, і канва втрачала 40 пікселів висоти тексту —
              саме те, чого власник просив не робити. */}
          {!collapsed && !isMobile && (
          <div className="hidden 2xl:flex items-center gap-2">
            {saveIndicator && (
              <div
                id="save-state-indicator"
                className={`px-2.5 py-1 rounded-lg badge-glass text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${saveIndicator.cls}`}
                title={saveIndicator.title}
                aria-live="polite"
              >
                {saveIndicator.icon}
                <span>{saveIndicator.text}</span>
              </div>
            )}

            {/* Book ID Pill */}
            <div className="px-2 py-1 rounded-lg badge-glass text-xs flex items-center gap-1.5 font-mono">
              <Fingerprint className="w-3 h-3 [color:var(--sun-acc)]" />
              <span className="[color:var(--sun-acc)] font-bold">{book.id || 'BK-2084-CYBER'}</span>
              <button
                onClick={handleCopyId}
                className="p-0.5 rounded hover:bg-white/10 [color:var(--sun-acc-70)] hover:[color:var(--sun-soft)] transition-colors"
                title={t('header.copyBookId')}
              >
                {copiedId ? <Check className="w-3 h-3 [color:var(--sun-acc)]" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>

            <div className="px-2.5 py-1 rounded-lg badge-glass text-xs flex items-center gap-1.5">
              <span className="[color:var(--sun-acc-80)]">{t('header.wordsLabel')}</span>
              <span className="font-semibold [color:var(--sun-soft)] font-mono">{totalWords.toLocaleString(locale)}</span>
            </div>

            <div className="px-2.5 py-1 rounded-lg badge-glass text-xs flex items-center gap-1.5">
              <span className="[color:var(--sun-acc-80)]">{t('header.formatLabel')}</span>
              <span className="font-semibold [color:var(--sun-acc)]">{book.layoutConfig.formatPreset}</span>
              <span className="[color:var(--sun-acc-70)]">{t('header.pagesShort', { n: totalPages })}</span>
            </div>
          </div>
          )}
        </div>

        {/* Ряд 2 — клікабельні кнопки. Той самий прийом: `contents` вкладає
            їх у спільний рядок шапки, а не в окремий. У згорнутому стані
            ряд ховається повністю — лишається тільки блок бренду й книга. */}
        {controlsPanel && (isMobile && typeof document !== 'undefined' ? createPortal(controlsPanel, document.body) : controlsPanel)}

        {/* Згортання/розгортання верхньої панелі по вертикалі (на прохання
            власника: «потрібна вся висота екрану»). Кнопка лишається
            видимою і в згорнутому стані — інакше не було б як розгорнути. */}
        {!isMobile && (
        <button
          id="header-collapse-btn"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          className="shrink-0 ml-auto flex items-center gap-1 px-2.5 py-1.5 rounded-lg badge-glass [color:var(--sun-acc)] hover:[border-color:var(--sun-acc-40)] transition-all"
          title={collapsed ? t('header.expandPanelTitle') : t('header.collapsePanelTitle')}
        >
          {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          <span className="hidden sm:inline text-[11px] font-medium">
            {collapsed ? t('header.expandPanel') : t('header.collapsePanel')}
          </span>
        </button>
        )}
      </div>
    </header>
  );
};
