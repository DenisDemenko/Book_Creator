import { PanelInsertContext, PanelInsert, HeroInsert } from './PanelInsert';
import { aiDraftText } from '../../shared/aiTextOrigin';
import { VoiceDictationButton } from './VoiceDictationButton';
import { BookAtlas } from './BookAtlas';
import { usePanelCursor } from '../hooks/usePanelCursor';
import { WorldSettingPanel } from './WorldSettingPanel';
import { ManuscriptTagPanel } from './ManuscriptTagPanel';
import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { useEditor, useEditorState, EditorContent, type Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView as PMView } from '@tiptap/pm/view';
import { collectInsertablePatterns, collectDialogueTemplates, buildDialogueInsertText, matchCharacterBySlashCandidate } from '../utils/slashTrigger';
import { buildManuscriptExtensions } from './manuscriptEditor/extensions';
import { PaginationPlugin, paginationRescanKey } from './manuscriptEditor/PaginationPlugin';
import { paginationSnapshotsEqual, type PaginationSnapshot } from '../utils/pageBreaker';
import { characterMentionKey } from './manuscriptEditor/CharacterMentionPlugin';
import { readabilityKey } from './manuscriptEditor/ReadabilityHighlightPlugin';
import { entityTagKey } from './manuscriptEditor/EntityTagPlugin';
import { useRegistryRevision } from '../utils/ontologyClient';
import { CoreEntityPanel } from './CoreEntityPanel';
import { AiSuggestionsPanel } from './AiSuggestionsPanel';
import { TagSearchPanel } from './TagSearchPanel';
import { TagCarrierPanel } from './TagCarrierPanel';
import { createOtherNumbersIndex } from '../utils/paragraphNumbers';
import type { ChatBatch } from '../utils/chatBatch';
import { EntitySlashMenu } from './EntitySlashMenu';
import { CharacterDialogueModal } from './CharacterDialogueModal';
import {
  CORE_ENTITIES,
  MAX_ENTITIES_PER_PARAGRAPH,
  buildEntityTag,
  parseAnyEntityTags,
  wrapPlainEntityTags,
  type CoreEntity,
} from '../utils/coreEntities';
import { PAGE_FORMAT_QUICK_OPTIONS } from '../utils/pageFormats';
import { collectBookTags, type BookTag } from '../utils/bookTags';
import { useSunAccentVars } from '../utils/sunAccent';
import { PageColumn, VERTICAL_RULER_WIDTH_PX } from './manuscriptEditor/PageColumn';
import { PageRuler } from './manuscriptEditor/PageRuler';
import type { PageScaleMode } from './manuscriptEditor/usePageScale';
import { useRealBookPages } from '../utils/useRealBookPages';
import { resolvePageGeometry, type PageGeometry } from '../utils/pageGeometry';
import { bodyFontStack, paragraphCssVars, resolveParagraphGeometry } from '../utils/typography';
import { computeContourPolygon } from '../utils/imageContour';
import {
  markerStringToTiptapDoc,
  tiptapDocToMarkerString,
  markerSnippetToNodes,
  markerOffsetToDocPos,
  findBlockRangeWithText,
  JSONContent,
} from '../utils/manuscriptDoc';
import { reconcileParagraphIds, markerStringToTiptapDocWithIds, paragraphStateFromDoc, sameStrings, type ParagraphIdState } from '../utils/paragraphIds';
import { 
  Plus, 
  Trash2, 
  Copy, 
  ChevronDown, 
  ChevronUp,
  ChevronRight, 
  ChevronLeft, 
  Sparkles, 
  Check, 
  X, 
  RotateCcw,
  Wand2,
  CheckCheck,
  Smile,
  AlertCircle, 
  Film, 
  User, 
  MapPin, 
  Clock, 
  Flame, 
  ArrowUp, 
  ArrowDown, 
  SlidersHorizontal,
  Bold,
  Italic,
  SpellCheck2,
  ImagePlus,
  Minus,
  TextQuote,
  MoreHorizontal,
  Minimize2,
  Maximize2,
  GripVertical,
  Heading1,
  Heading2,
  Quote,
  List,
  ListOrdered,
  FileCode,
  Image as ImageIcon,
  BookMarked,
  BookOpen,
  History,
  FileText,
  HelpCircle,
  QrCode,
  PanelLeft,
  ExternalLink,
  MessageSquare,
  MessagesSquare,
  Save,
  Languages,
  Globe,
  Edit3,
  Users,
  UserPlus,
  SplitSquareVertical,
  Columns,
  Eye,
  EyeOff,
  CornerDownRight,
  CheckCircle2,
  GraduationCap,
  Tag,
  Pin,
  PinOff,
  MousePointerClick,
  Volume2,
  AlignLeft,
  AlignRight,
  AlignCenter,
  Spline,
  Timer,
  ZoomIn,
  ZoomOut,
  Focus,
  Gauge,
  Search,
  BarChart3,
  Palette,
  Highlighter,
  Ban,
  Link2,
  SeparatorHorizontal,
  Heading3,
  Ruler,
  Table2,
  ArrowLeftToLine,
  ArrowRightToLine,
  Rows3,
  Columns2,
  MessageSquareQuote,
  Boxes
} from 'lucide-react';
import { 
  Book, 
  Chapter, 
  Section, 
  Character, 
  CharacterInScene, 
  AIProposal, 
  SpellCheckIssue, 
  Footnote,
  QRTag,
  BookIllustration,
  UserRole,
  CourseTag,
  CustomFont,
  AuthUser,
  TextCompetenceAnalysis
} from '../types';
import { 
  calculateWordCount, 
  estimateReadingTimeMinutes, 
  computeWordDiff, 
  DiffPart, 
  generateQrDataUrl 
} from '../utils/helpers';
import { getRoleInfo } from '../utils/rbac';
import { usePersistentState } from '../hooks/usePersistentState';
import { useIsMobile } from '../hooks/useIsMobile';
import { usePlanAccess } from '../hooks/usePlanAccess';
import { synthesizeNarration, NarrationClientError, type NarrationLang } from '../utils/narrationClient';
import { analyzeSection, aggregateScores } from '../utils/competenceAnalysis';
import { SKILL_MARKER_BY_ID } from '../data/skillMarkers';
import { CharacterEditModal } from './CharacterEditModal';
import { AddParticipantsModal } from './AddParticipantsModal';
import { GenerateCharacterModal } from './GenerateCharacterModal';
import { GrabfusionConnectModal } from './GrabfusionConnectModal';
import { HeroJourneyModal } from './HeroJourneyModal';
import { CoachModal, type CoachSeed } from './CoachModal';
import { GenerateIllustrationModal } from './GenerateIllustrationModal';
import { DraggablePanel } from './DraggablePanel';
import { DockedEditorPanel } from './DockedEditorPanel';
import { FloatingToolDock } from './FloatingToolDock';
import { AiReadabilityPanel } from './AiReadabilityPanel';
import { FontInstallModal } from './FontInstallModal';
import { ProofingLanguageModal } from './ProofingLanguageModal';
import { BookSearchModal } from './BookSearchModal';
import { InsertImageModal } from './InsertImageModal';
import { HeroArcPanel } from './HeroArcPanel';
import { SceneVisualsPanel } from './SceneVisualsPanel';
import { SceneTextPanel } from './SceneTextPanel';
import type { HeroArcState } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

/**
 * Шрифти, доступні для основного тексту книги. Список навмисно збігається
 * зі списком у «Верстка & Поля» (LayoutView) — це одне й те саме поле
 * layoutConfig.typography.bodyFont, тож і переклади назв спільні.
 */
/** Службове значення останньої позиції списку шрифтів — не гарнітура,
 *  а команда відкрити вікно підключення нового шрифту. */
const ADD_FONT_OPTION = '__nova_add_font__';

const BODY_FONT_OPTIONS: { value: string; labelKey: string }[] = [
  { value: 'Literata', labelKey: 'layoutView.fontLiterataOpt' },
  { value: 'Cormorant Garamond', labelKey: 'layoutView.fontCormorantOpt' },
  { value: 'Outfit', labelKey: 'layoutView.fontOutfitOpt' },
  { value: 'Plus Jakarta Sans', labelKey: 'layoutView.fontPlusJakartaOpt' },
];

/** Палітра «Colors» — колір символів виділеного фрагмента (панель у
 *  renderFormatToolbar, TextColorMark.ts). 12 кольорів, як у мокапі
 *  "FusionWrite - Liquid Glass Document Editor". */
const TEXT_COLOR_SWATCHES = [
  '#0f172a', '#334155', '#64748b', '#dc2626',
  '#ea580c', '#d97706', '#65a30d', '#16a34a',
  '#0891b2', '#0284c7', '#4f46e5', '#9333ea',
];

/** Палітра «Highlight» — колір підсвітки фону фрагмента (HighlightMark.ts).
 *  М'якші, пастельні тони — фон під текстом, а не сам текст. */
const HIGHLIGHT_SWATCHES = [
  '#fef08a', '#fde68a', '#fed7aa', '#fecaca',
  '#fbcfe8', '#e9d5ff', '#c7d2fe', '#bae6fd',
  '#99f6e4', '#bbf7d0', '#d9f99d', '#e5e7eb',
];

interface EditorViewProps {
  book: Book;
  grabfusionCharacterId?: string;
  onUpdateBook: (updatedBook: Book, logAction?: string, logDetails?: string) => void;
  activeChapterId: string;
  activeSectionId: string;
  onSelectSection: (chapterId: string, sectionId: string) => void;
  backupActions?: React.ReactNode;
  onSaveBook?: () => void;
  currentRole?: UserRole;
  authUserId?: string | null;
  /**
   * Діапазон символів для виділення й прокрутки після зовнішньої вставки
   * тексту в секцію (напр. «Передати текст у книгу» з AI-чату,
   * QuickAiModal.tsx). Застосовується один раз, коли activeSectionId
   * збігається з pendingHighlight.sectionId, потім знімається через
   * onHighlightApplied.
   */
  /**
   * Діапазон для підсвічування щойно вставленого тексту.
   *
   * `text` — сам вставлений фрагмент (перші рядки). Коли він є, шукаємо блок
   * У ДОКУМЕНТІ (`findBlockRangeWithText`) — це надійно й не залежить від
   * арифметики маркерів (див. коментар у manuscriptDoc.ts про ваду, знайдену
   * живим прогоном #224). `start`/`end` лишаються запасним шляхом для старих
   * викликів і для випадків, коли текст у документі не знайшовся.
   */
  pendingHighlight?: { sectionId: string; start: number; end: number; text?: string; pid?: string } | null;
  onHighlightApplied?: () => void;
  /**
   * «Редагувати промт →» з меню правого кліку по фото: відкриває
   * «Конструктор промтів» в AI-асистенті вже з потрібною кількістю
   * абзаців і живим контекстом саме цього зображення.
   */
  onOpenPromptConstructor?: (request: PromptConstructorRequest) => void;
  /**
   * «Обговорити фрагмент у чаті»: передає виділений текст у AI-чат разом
   * із підписом, звідки він узятий. Редактор не відкриває чат сам —
   * власником обох (чату й книги) є App.tsx.
   */
  onDiscussInChat?: (text: string, where: string) => void;
  /**
   * «У чат ШІ» з пошуку за тегом: усі знайдені абзаци разом із номерами, місцем
   * у книзі й тегами. Як і `onDiscussInChat`, редактор чат сам не відкриває —
   * власником чату й книги є App.tsx.
   */
  onDiscussBatchInChat?: (batch: ChatBatch) => void;
  /**
   * Лічильник, який App збільшує після «Зберегти й згенерувати» в
   * конструкторі. Редактор пам'ятає, за яким фото його викликали, і
   * запускає генерацію одразу — інакше автор мусив би закрити вікно й
   * повторити правий клік, загубивши контекст на півдорозі.
   */
  promptGenerateTick?: number;
  /**
   * Повний обліковий запис (роль + тариф) — потрібен «Озвучити фрагмент»,
   * щоб перевірити доступ Pro/Ultra ще ДО запиту на сервер, а не після
   * 403. authUserId вище цього не дає — це лише id, без ролі й плану.
   */
  authUser?: AuthUser | null;
  /** Перехід на сторінку «Підписка» — для тосту «озвучення доступне з Pro». */
  onGoToSubscription?: () => void;
}

/** Контекст фото, з яким відкривається конструктор промтів. */
export interface PromptConstructorRequest {
  paragraphCount: 1 | 2 | 3;
  bookTitle?: string;
  genre?: string;
  chapterTitle?: string;
  imageCaption?: string;
  contextBefore?: string;
  contextAfter?: string;
}

/** Масштаби аркуша у вкладці — ті самі значення, що й у панелі «Верстка» (LayoutView). */
const PAGE_ZOOM_PRESETS = [20, 50, 70, 80, 90, 100, 110, 120, 150];

/**
 * Висота поверхні редактора.
 *
 * Було магічне `calc(100vh - 105px)`: 86px шапки плюс 19px зазору сторінки.
 * Число працювало лише поки висота шапки справді дорівнювала 86px — а коли
 * шапка розрослася до двох рядків (128px), поверхня перестала вміщатися в
 * екран, і сторінка починала прокручуватись на зайві 23px. Тепер висота
 * виводиться з тієї самої змінної, що й шапка, тож розходження неможливе.
 */
const EDITOR_SURFACE_HEIGHT = 'calc(100vh - var(--app-header-h) - 19px)';
/**
 * Телефон: `100vh` у Safari рахує висоту БЕЗ адресного рядка, тож низ канви
 * ховався під ним. `dvh` — видима висота; 19 px запасу там не потрібні.
 */
const EDITOR_SURFACE_HEIGHT_MOBILE = 'calc(100dvh - var(--app-header-h))';

/**
 * Кнопка тулбара, у якій видно ЛИШЕ іконку, а зміст підписано в підказці.
 *
 * Навіщо. У блоці швидкої типографіки підписи займали більше місця, ніж самі
 * дії, і рядок зʼїдав ширину, потрібну для правки книги (скарга власника).
 * Тому видимий текст знято, іконку збільшено, а підпис лишився у ДВОХ місцях:
 * `title` (нативна підказка при наведенні) і `aria-label` — щоб кнопка не
 * стала беззмістовною для скрін-рідера й щоб ключі словника не стали мертвими.
 */
const ACCENT_CLASS: Record<'plain' | 'soft' | 'solid', string> = {
  plain: 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800',
  soft: '[background-color:var(--sun-acc-10)] hover:[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] [border-color:var(--sun-acc-30)]',
  solid:
    '[background-color:var(--sun-acc-20)] hover:[background-color:var(--sun-acc-30)] [color:var(--sun-soft)] [border-color:var(--sun-acc-40)] font-bold shadow-xs',
};

const IconToolBtn: React.FC<{
  /** Готова іконка: колір і розмір задає виклик, бо вони різні за змістом. */
  icon: React.ReactNode;
  /** Підказка при наведенні — локалізований ключ `editor.*Title`. */
  title: string;
  /** Той самий підпис для скрін-рідера: ключ `editor.*Btn`. */
  label: string;
  onClick: () => void;
  accent?: 'plain' | 'soft' | 'solid';
  /** Активний стан (наприклад, «теги сховані») — підсвічує кнопку. */
  active?: boolean;
  /** Потрібен кнопці «Перейти до тегу»: за нею позиціонується поповер. */
  btnRef?: React.Ref<HTMLButtonElement>;
}> = ({ icon, title, label, onClick, accent = 'plain', active, btnRef }) => (
  <button
    ref={btnRef}
    type="button"
    onClick={onClick}
    title={title}
    aria-label={label}
    aria-pressed={active}
    className={`flex items-center justify-center p-1.5 rounded-md border transition-colors ${ACCENT_CLASS[accent]} ${
      active ? '[border-color:var(--sun-acc)] [background-color:var(--sun-acc-20)]' : ''
    }`}
  >
    {icon}
  </button>
);

export const EditorView: React.FC<EditorViewProps> = ({
  book,
  grabfusionCharacterId,
  onUpdateBook,
  activeChapterId,
  activeSectionId,
  onSelectSection,
  backupActions,
  onSaveBook,
  currentRole = 'admin',
  authUserId = null,
  authUser = null,
  onGoToSubscription,
  pendingHighlight,
  onHighlightApplied,
  onOpenPromptConstructor,
  onDiscussInChat,
  onDiscussBatchInChat,
  promptGenerateTick = 0,
}) => {
  const { t, lang: uiLang } = useLanguage();
  const aiReviewerRef = useRef(authUserId); aiReviewerRef.current = authUserId;
  // Акцент «Сонечка»: кольоровий текст тулбарів і панелей слідує за
  // вибраним кольором сонця (той самий механізм, що й у HeaderNav).
  const sunVars = useSunAccentVars();
  const roleInfo = getRoleInfo(currentRole);
  // Режим лише читання: бета-рідер, гість, а також ролі без canEditContent
  // (дизайнер, перекладач, видавець) — текст видно, редагування вимкнено.
  const isReader = currentRole === 'reader' || !roleInfo.permissions.canEditContent;
  const isTranslator = currentRole === 'translator';

  const activeChapter = book.chapters.find((c) => c.id === activeChapterId) || book.chapters[0];
  const activeSection = activeChapter?.sections.find((s) => s.id === activeSectionId) || activeChapter?.sections[0];

  // Panel toggles for responsive / landscape layout
  const [showLeftTree, setShowLeftTree] = usePersistentState<boolean>('nova_editor_showLeftTree', false);
  // Права панель на старті ЗГОРНУТА (постановка власника 04.11.2026) — щоразу, коли відкривають
  // розділ «Книга і текст», а не лише вперше: тому стан не зберігається між відкриттями. Розгортає її
  // стрілка на правому краї (`data-right-panel-expand`), згортає зворотна стрілка в шапці панелі
  // (`data-right-panel-collapse`); кнопка «Персонажі» на панелі інструментів робить те саме.
  // Дії, чий результат показує ця панель (покращити/перевірити текст тощо), розгортають її самі.
  const [showRightPanel, setShowRightPanel] = useState<boolean>(false);

  // Вільні панелі: учасники сцени та англійський переклад можуть бути
  // відкріплені від правої колонки і перетягуватися по полю (DraggablePanel).
  // Усі ці стани «змінних блоків» зберігаються в localStorage, тож перехід
  // між розділами або перезавантаження сторінки не скидає позиції/режими.
  const [participantsUnpinned, setParticipantsUnpinned] = usePersistentState<boolean>('nova_editor_participantsUnpinned', false);
  const [translationDetached, setTranslationDetached] = usePersistentState<boolean>('nova_editor_translationDetached', false);
  const [rightPanelWidth, setRightPanelWidth] = usePersistentState<number>('nova_editor_rightPanelWidth', 420);
  // Earlier builds persisted 420 even when the handle was never dragged.
  const [autoPanelWidth, setAutoPanelWidth] = useState(() => !rightPanelWidth || rightPanelWidth === 420);

  // Додаткові AI-поля, які викликаються правим кліком по задньому полю
  // редактора (дублюють функції розділу «AI Редактор»).
  const [showReadabilityWidget, setShowReadabilityWidget] = usePersistentState<boolean>('nova_editor_showReadabilityWidget', false);
  const [showAiIssuesWidget, setShowAiIssuesWidget] = usePersistentState<boolean>('nova_editor_showAiIssuesWidget', false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  /** Скоригована позиція контекстного меню — щоб воно завжди вміщувалося у вікно. */
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  // Інлайновий редактор перекладу в правій панелі (можна закрити хрестиком).
  const [translationPanelCollapsed, setTranslationPanelCollapsed] = usePersistentState<boolean>('nova_editor_translationPanelCollapsed', false);

  // Закриваємо контекстне меню по кліку поза ним або по Escape.
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => {
      setContextMenu(null);
      cancelBehaviorPopoverClose();
      setBehaviorPopover(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  // 1.3: якщо автор увімкнув «Автоматично використовувати стиль» у модулі
  // стилю (StyleView, вкладка «Майстерність»), підвантажуємо ім'я_автора.md
  // разово при вході в редактор і додаємо його вміст до кожного виклику
  // AI Continue / Write with AI нижче. Якщо стиль не сформовано або
  // чекбокс вимкнено — activeStyleGuide лишається null, і сервер сам
  // фолбекає на нейтральний тон (styleGuide просто не надсилається).
  const [activeStyleGuide, setActiveStyleGuide] = useState<string | null>(null);
  useEffect(() => {
    if (!authUserId) {
      setActiveStyleGuide(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/style/${authUserId}`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        setActiveStyleGuide(data?.autoUseStyle && data?.contentMd ? data.contentMd : null);
      })
      .catch(() => {
        if (!cancelled) setActiveStyleGuide(null);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  // Кореневі вкладки правої панелі: «Персонажі і сцена», «Робота над текстом», «Робота з AI», «Сутності».
  const panelScrollRef = React.useRef<HTMLDivElement>(null);
  const [rightPanelTab, setRightPanelTab] = usePersistentState<'scene' | 'atlas' | 'workText' | 'workAi' | 'entities'>(
    'nova_editor_rightPanelTab',
    isTranslator ? 'workText' : 'scene'
  );
  // Підвкладки всередині «Робота над текстом» / «Робота з AI».
  const [rightPanelSubTab, setRightPanelSubTab] = usePersistentState<'translation' | 'footnotes_qr' | 'course_tags' | 'ai' | 'spellcheck' | 'diff' | 'reader' | 'metrics'>(
    'nova_editor_rightPanelSubTab',
    'translation'
  );

  // Text editor view mode: Ukrainian only, English only, or Parallel bilingual (UA | EN)
  const [editorLanguageMode, setEditorLanguageMode] = usePersistentState<'ua' | 'en' | 'parallel'>(
    'nova_editor_editorLanguageMode',
    isTranslator ? 'parallel' : 'ua'
  );

  // Selection & AI state
  const [selectedText, setSelectedText] = useState<string>('');
  const [customAiPrompt, setCustomAiPrompt] = useState<string>('');
  const [isGeneratingAi, setIsGeneratingAi] = useState<boolean>(false);
  const [isCheckingGrammar, setIsCheckingGrammar] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [translationSuccessToast, setTranslationSuccessToast] = useState<string | null>(null);
  const [fontSelectHintText, setFontSelectHintText] = useState<string | null>(null);
  const setFontSelectHint = (msg: string) => {
    setFontSelectHintText(msg);
    setTimeout(() => setFontSelectHintText(null), 2500);
  };
  /** Яка з двох панелей (UA/EN) зараз відкрита — жоден з попапів не спільний
      між ними, бо в режимі "UA | EN" обидва renderFormatToolbar() рендеряться
      одночасно. 'ua' | 'en' | null (закрито). */
  const [colorPickerOpenFor, setColorPickerOpenFor] = useState<'ua' | 'en' | null>(null);
  const [highlightPickerOpenFor, setHighlightPickerOpenFor] = useState<'ua' | 'en' | null>(null);
  /** Попап посилання — поле вводу URL, той самий ua|en|null підхід, що й вище. */
  const [linkPickerOpenFor, setLinkPickerOpenFor] = useState<'ua' | 'en' | null>(null);
  const [linkInputValue, setLinkInputValue] = useState('');
  /**
   * Вкладки тулбару «Текст» / «AI Асистент» (мокап «FusionWrite») — лише
   * КОСМЕТИЧНЕ перегрупування вже наявних елементів панелі форматування
   * (узгоджено з автором: нових функцій під цими вкладками не додаємо).
   * 'ua'/'en' окремо — той самий підхід, що й у colorPickerOpenFor вище,
   * бо в режимі «UA | EN» обидва renderFormatToolbar() рендеряться разом.
   */
  const [formatTabFor, setFormatTabFor] = useState<{ ua: 'text' | 'ai'; en: 'text' | 'ai' }>({ ua: 'text', en: 'text' });
  /** «Літературний аналіз сцени» (мокап «Вставка» → Advanced) — кнопка тут
      нова, але сервер /api/ai/analyze-scene і поле scene.aiDramaturgyNotes
      уже існують і використовуються ScenarioView.tsx (handleAnalyzeDramaturgy).
      Тут — той самий виклик, лише доступний прямо з «Книга & Текст», без
      переходу на вкладку «Сценарій & Сюжет». */
  const [isAnalyzingScene, setIsAnalyzingScene] = useState(false);

  // Character editing, generation & participant adding modals
  const [editingCharacter, setEditingCharacter] = useState<Character | null>(null);
  const [showPrototypeTransfer, setShowPrototypeTransfer] = useState(false);
  const openedGrabfusionCharacter = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!grabfusionCharacterId || openedGrabfusionCharacter.current === grabfusionCharacterId) return;
    const character = book.characters.find((entry) => entry.id === grabfusionCharacterId);
    if (character) {
      openedGrabfusionCharacter.current = character.id;
      setEditingCharacter(character);
    }
  }, [book.characters, grabfusionCharacterId]);
  const [showAddParticipantsModal, setShowAddParticipantsModal] = useState<boolean>(false);
  const [showGenerateHeroModal, setShowGenerateHeroModal] = useState<boolean>(false);
  const [heroToEnhance, setHeroToEnhance] = useState<Character | null>(null);
  const [showHeroJourney, setShowHeroJourney] = useState<boolean>(false);

  // AI-коуч: попап-тренажер, що з'являється після виділення тексту
  // (кнопка в тулбарі «AI Асистент» + значок ✦ біля виділення нижче).
  // coachSourceRef НЕ реактивний навмисно — потрібен лише в момент
  // «Вставити в книгу», перерендер компонента через нього не потрібен.
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachSeed, setCoachSeed] = useState<CoachSeed | null>(null);
  const [coachPill, setCoachPill] = useState<{ x: number; y: number; kind: 'ua' | 'en' } | null>(null);
  const coachSourceRef = useRef<{ editor: Editor; to: number } | null>(null);

  // Quick Footnote / QR dialog state
  const [showFootnoteModal, setShowFootnoteModal] = useState<boolean>(false);
  /**
   * Модал «Налаштувати діалоги героя» (п. 2 постановки 23.09.2026).
   * `dialogueModalCharId` — герой, з якого модал відкрився; якщо в сцені
   * учасників немає, береться перший герой книги, щоб кнопка не відкривала
   * порожнє вікно.
   */
  const [showDialogueModal, setShowDialogueModal] = useState<boolean>(false);
  const [dialogueModalCharId, setDialogueModalCharId] = useState<string>('');
  /** Тост після збереження діалогів — автор мусить бачити, що запис стався. */
  const [dialogueToast, setDialogueToast] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  const [showFontModal, setShowFontModal] = useState<boolean>(false);
  /** Модальне вікно пошуку й заміни ПО ВСІЙ КНИЗІ (BookSearchModal.tsx) — на відміну від решти модалок тут, шукає в усіх розділах, а не лише в поточному відкритому. */
  const [showBookSearch, setShowBookSearch] = useState<boolean>(false);
  const [showProofingModal, setShowProofingModal] = useState<boolean>(false);
  const [showInsertImageModal, setShowInsertImageModal] = useState<boolean>(false);
  /** Герой, чию репліку щойно вставили: його панель горить яскравіше,
   *  решта — під маскою затемнення (див. renderSceneParticipants). */
  const [highlightedCharacterId, setHighlightedCharacterId] = useState<string | null>(null);
  /** Компактний режим карток героїв: лише фото та ім'я. */
  const [participantsCompact, setParticipantsCompact] = usePersistentState<boolean>('nova_editor_participantsCompact', false);
  /** Індекс картки, яку зараз перетягують у компактному режимі. */
  const [draggedParticipantIdx, setDraggedParticipantIdx] = useState<number | null>(null);
  /** Підменю «Вставити репліку героя» у контекстному меню. */
  const [showReplicaSubmenu, setShowReplicaSubmenu] = useState<boolean>(false);
  /**
   * Поповер з поведінковими шаблонами героя. `source` розрізняє два шляхи
   * відкриття: 'hover' — наведення на картку учасника сцени/згадування в
   * тексті (як і раніше, вставка звичайним текстом у uaEditor), 'slash' —
   * письменник набрав «/Ім'я» і натиснув Enter (нижче, handleSlashTrigger*)
   * — тоді вставка курсивом точно в позицію курсора того редактора
   * (`editorKind`), де відбувся тригер, а не завжди в uaEditor.
   */
  const [behaviorPopover, setBehaviorPopover] = useState<{
    charId: string;
    x: number;
    y: number;
  } | null>(null);
  /** Таймер відкладеного закриття поповера — щоб курсор встиг перейти з картки героя на сам поповер. */
  const behaviorPopoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Відкладає закриття поповера (викликається при виході курсора з тригера). */
  const scheduleBehaviorPopoverClose = () => {
    if (behaviorPopoverCloseTimer.current) clearTimeout(behaviorPopoverCloseTimer.current);
    behaviorPopoverCloseTimer.current = setTimeout(() => {
      behaviorPopoverCloseTimer.current = null;
      setBehaviorPopover(null);
    }, 160);
  };

  /** Скасовує відкладене закриття (курсор увійшов на сам поповер). */
  const cancelBehaviorPopoverClose = () => {
    if (behaviorPopoverCloseTimer.current) {
      clearTimeout(behaviorPopoverCloseTimer.current);
      behaviorPopoverCloseTimer.current = null;
    }
  };

  // Поповер закривається, коли курсор іде з нього (mouseleave) або з картки
  // героя; окремого закриття по Escape більше не потрібно — його вимагав
  // лише варіант, відкритий через «/Ім'я»+Enter, а того жесту вже немає.

  // Розташування контекстного меню. За замовчуванням воно відкривається вниз
  // від курсора, але якщо знизу недостатньо місця (курсор біля нижнього краю
  // вікна, а список героїв розгорнуто) — меню перевертається ВГОРУ від
  // курсора, щоб завжди вміщуватися в діалогове вікно вводу тексту.
  useLayoutEffect(() => {
    if (!contextMenu) {
      setContextMenuPos(null);
      return;
    }
    const el = contextMenuRef.current;
    if (!el) return;
    const menuW = el.offsetWidth;
    const menuH = el.offsetHeight;
    const margin = 8;
    let left = contextMenu.x;
    let top = contextMenu.y;

    // Не виходимо за праву межу вікна
    if (left + menuW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - menuW - margin);
    }
    if (left < margin) left = margin;

    // Якщо знизу від курсора немає місця — відкриваємо ВГОРУ від курсора
    if (top + menuH > window.innerHeight - margin) {
      top = Math.max(margin, contextMenu.y - menuH);
    }
    if (top < margin) top = margin;

    setContextMenuPos((prev) =>
      prev && prev.x === left && prev.y === top ? prev : { x: left, y: top }
    );
  }, [contextMenu, showReplicaSubmenu]);

  // Мова перевірки орфографії та вмикач — налаштування робочого місця,
  // тому живуть у localStorage, а не в книзі.
  const [proofingLanguage, setProofingLanguage] = usePersistentState<string>('nova_editor_proofingLanguage', 'uk');
  const [spellcheckEnabled, setSpellcheckEnabled] = usePersistentState<boolean>('nova_editor_spellcheckEnabled', true);
  const [modalFnText, setModalFnText] = useState<string>('');
  const [modalFnTerm, setModalFnTerm] = useState<string>('');
  const [modalQrTitle, setModalQrTitle] = useState<string>('');
  const [modalQrPayload, setModalQrPayload] = useState<string>('');
  const [modalQrType, setModalQrType] = useState<QRTag['actionType']>('url');

  // Course tag creation modal (tag a selected text excerpt for the "Courses" page)
  const [showCourseTagModal, setShowCourseTagModal] = useState<boolean>(false);
  const [modalCourseTagLabel, setModalCourseTagLabel] = useState<string>('');

  // AI Proposals & Spellcheck state
  const [currentProposal, setCurrentProposal] = useState<AIProposal | null>(null);
  const [proposalHistory, setProposalHistory] = useState<AIProposal[]>([]);
  const [spellIssues, setSpellIssues] = useState<SpellCheckIssue[]>([]);
  const [ignoredIssueIds, setIgnoredIssueIds] = useState<Set<string>>(new Set());
  const [userDictionary, setUserDictionary] = useState<string[]>([
    'Нео-Київ', 'Печерськ', 'Сварог', 'синаптичний', 'нейролінк', 'Прометій', 'квантовий'
  ]);
  const [showIllustrationModal, setShowIllustrationModal] = useState<boolean>(false);

  // «Емоційний відгук читача» — форма відповіді сервера (server/readerResponsePrompt.ts), продубльована тут: клієнт не імпортує типи з server/.
  const [readerResponseResult, setReaderResponseResult] = useState<{
    impression: string;
    beats: { emotion: string; intensity: 'low' | 'medium' | 'high'; location: string; quote: string; note: string }[];
    dropOffRisk: string;
  } | null>(null);
  const [isSimulatingReader, setIsSimulatingReader] = useState<boolean>(false);
  const [readerResponseError, setReaderResponseError] = useState<string | null>(null);

  // «Показники глави» (пошук поліпшень навичок, хвиля 2, задача 6) —
  // зведення оцінок за 20 показниками з src/data/skillMarkers.ts по всіх
  // розділах активної глави (aggregateScores з competenceAnalysis.ts).
  const [chapterMetrics, setChapterMetrics] = useState<Record<string, number> | null>(null);
  const [chapterMetricsAnalyzedAt, setChapterMetricsAnalyzedAt] = useState<string | null>(null);
  const [isAnalyzingChapterMetrics, setIsAnalyzingChapterMetrics] = useState<boolean>(false);
  const [chapterMetricsError, setChapterMetricsError] = useState<string | null>(null);

  // «Сила початку» (хвиля 2, задача 8) — форма відповіді сервера
  // (server/openingStrengthPrompt.ts), продубльована тут: клієнт не
  // імпортує типи з server/, той самий принцип, що й у readerResponseResult.
  const [openingStrengthResult, setOpeningStrengthResult] = useState<{
    score: number;
    summary: string;
    checklist: { id: string; labelUk: string; labelEn: string; present: boolean; note: string; quote?: string }[];
  } | null>(null);
  const [isAnalyzingOpeningStrength, setIsAnalyzingOpeningStrength] = useState<boolean>(false);
  const [openingStrengthError, setOpeningStrengthError] = useState<string | null>(null);

  // Завжди свіжі версії книги/колбеків усередині довгоживучих TipTap-колбеків
  // (useEditor створює редактор один раз — без цих ref'ів onUpdate/картинки
  // бачили б значення book/activeSection з першого рендеру назавжди).
  const bookRef = useRef(book);
  bookRef.current = book;
  /**
   * Індекс номерів абзаців в ІНШИХ розділах для плагіна нумерації. Поточний
   * розділ (`activeSectionIdRef`, оголошений нижче) у підрахунок не входить:
   * його номери плагін читає з ЖИВОГО документа, а збережена в `book` копія
   * відстає на кожне натискання клавіші.
   */
  const otherParagraphNumbers = useRef(createOtherNumbersIndex()).current;
  const handleContentChangeRef = useRef<(v: string, pids?: ParagraphIdState) => void>(() => {});
  const handleContentEnChangeRef = useRef<(v: string) => void>(() => {});

  const resolveImageUrl = useCallback((id: string): string | undefined => {
    const b = bookRef.current;
    if (id === 'cover-front') return b.coverConfig?.frontArtUrl;
    if (id.startsWith('char-')) return b.characters.find((c) => c.id === id.slice('char-'.length))?.avatarUrl;
    return (b.illustrations || []).find((i) => i.id === id)?.url;
  }, []);

  /**
   * Геометрія аркуша — з єдиного джерела (`utils/pageGeometry.ts`).
   * Викликається через `bookRef`, як і решта опцій ProseMirror: сам
   * компонент не має перемонтовувати розширення на кожну правку книги, тож
   * замикання мусить читати АКТУАЛЬНУ книгу на момент виклику, а не ту, що
   * була при створенні колбека.
   */
  const getPageGeometry = useCallback((): PageGeometry => {
    return resolvePageGeometry(bookRef.current.layoutConfig);
  }, []);

  /**
   * Та сама геометрія, але для РЕНДЕРА (лінійка, колонка тексту): тут `book`
   * — це вже той проп, з яким компонент рендериться, тож ref читати не
   * треба. Раніше в цих пʼяти місцях поля брались інлайном
   * (`book.layoutConfig.margins?.insideMm || 0`) — тобто четверта копія того
   * самого, зі своїм `|| 0` замість `marginOr` з pageGeometry.
   */
  const pageGeometry = resolvePageGeometry(book.layoutConfig);

  /**
   * Відрендерні межі сторінок — від PaginationPlugin (по одному знімку на
   * кожен редактор). Потрібні вертикальній лінійці: без них вона не знає,
   * де починається й закінчується сторінка, і показати їй нічого.
   *
   * Порівняння в setState — не мікрооптимізація: вимір пагінації біжить
   * раз на 200 мс після кожної правки, а редактор тут величезний. Поки
   * автор пише всередині абзацу, межі сторінок не рухаються, і без цієї
   * перевірки кожна правка давала б зайвий повний перерендер.
   */
  const [uaPagination, setUaPagination] = useState<PaginationSnapshot | null>(null);
  const [enPagination, setEnPagination] = useState<PaginationSnapshot | null>(null);
  const applyPaginationSnapshot = useCallback(
    (setter: React.Dispatch<React.SetStateAction<PaginationSnapshot | null>>) =>
      (next: PaginationSnapshot) =>
        setter((prev) => (paginationSnapshotsEqual(prev, next) ? prev : next)),
    []
  );
  const onUaMeasured = useMemo(() => applyPaginationSnapshot(setUaPagination), [applyPaginationSnapshot]);
  const onEnMeasured = useMemo(() => applyPaginationSnapshot(setEnPagination), [applyPaginationSnapshot]);

  /** Ширина текстового блоку сторінки (мм) — формат мінус внутрішнє/зовнішнє поле. Основа для дефолтної половини ширини картинки та межі її масштабування. */
  const getPageContentWidthMm = useCallback((): number => {
    return getPageGeometry().contentWidthMm;
  }, [getPageGeometry]);

  /** Висота текстового блоку сторінки (мм) — формат мінус верхнє/нижнє поле. Бюджет висоти для живих розривів сторінок (PaginationPlugin). */
  const getPageContentHeightMm = useCallback((): number => {
    return getPageGeometry().contentHeightMm;
  }, [getPageGeometry]);

  /**
   * Підпис, що повторюється зверху кожного аркуша: номер глави та її назва.
   * Номер — порядковий у книзі, а не `order` глави: `order` може мати
   * діри після видалень, і тоді в колонтитулі стояло б «Розділ 7» там, де
   * глава насправді четверта.
   */
  const getRunningHeaderText = useCallback((): string => {
    const b = bookRef.current;
    const idx = b.chapters.findIndex((c) => c.id === activeChapterIdRef.current);
    const chapter = idx === -1 ? undefined : b.chapters[idx];
    if (!chapter) return '';
    return `Розділ ${idx + 1}: ${chapter.title}`;
  }, []);

  const getVerticalMarginsMm = useCallback(() => {
    const { topMm, bottomMm } = getPageGeometry().margins;
    return { topMm, bottomMm };
  }, [getPageGeometry]);

  // --- «Проаналізувати фото і згенерувати AI текст книги» (правий клік на зображенні) ---
  /** Меню вибору кількості абзаців (1/2/3), відкрите правим кліком по фото. `getPos` — жива функція позиції вузла зображення (WrappedImageNode.tsx). */
  const [aiImageMenu, setAiImageMenu] = useState<{
    imageId: string; x: number; y: number; editorKind: 'ua' | 'en'; getPos: () => number;
  } | null>(null);
  /** Список моделей AI-ядра книги (для вибору робочого модуля, якщо модель книги не аналізує фото) — вантажиться лениво, лише коли справді знадобиться. `vision` приходить із сервера: зір — властивість моделі, не рушія. */
  const [aiCoreModels, setAiCoreModels] = useState<
    { id: string; label: string; engine: string; available: boolean; vision: boolean }[]
  >([]);
  /** Запит на вибір робочого модуля (рушій книги не вміє аналізувати фото) — той самий контекст, що й aiImageMenu, лишається до завершення вибору. */
  const [aiEnginePicker, setAiEnginePicker] = useState<{
    imageId: string; x: number; y: number; editorKind: 'ua' | 'en'; getPos: () => number; paragraphCount: 1 | 2 | 3;
  } | null>(null);
  const [generatingImageId, setGeneratingImageId] = useState<string | null>(null);
  const generatingImageIdRef = useRef<string | null>(null);
  generatingImageIdRef.current = generatingImageId;
  const [aiEngineToast, setAiEngineToast] = useState<string | null>(null);
  /** Коротке повідомлення про режим обтікання (наприклад, коли контур силуету не вдалося розпізнати). */
  const [wrapToast, setWrapToast] = useState<string | null>(null);

  const isGeneratingAiText = useCallback((imageId: string) => generatingImageIdRef.current === imageId, []);
  const onRequestAiTextUa = useCallback((imageId: string, x: number, y: number, getPos: () => number) => {
    setAiImageMenu({ imageId, x, y, editorKind: 'ua', getPos });
  }, []);
  const onRequestAiTextEn = useCallback((imageId: string, x: number, y: number, getPos: () => number) => {
    setAiImageMenu({ imageId, x, y, editorKind: 'en', getPos });
  }, []);

  // Реальна (виміряна) пагінація всієї книги — та сама, що й «Розворот
  // книги» (utils/useRealBookPages.ts) — потрібна лише для того, щоб
  // редактор знав, з якої РЕАЛЬНОЇ сторінки книги починається розділ, що
  // зараз редагується (а не показував умовну нумерацію «сторінка 1» від
  // початку розділу).
  const realBookPages = useRealBookPages(book);
  const realBookPagesRef = useRef(realBookPages);
  realBookPagesRef.current = realBookPages;
  const activeSectionIdRef = useRef(activeSection?.id);
  activeSectionIdRef.current = activeSection?.id;
  const activeChapterIdRef = useRef(activeChapter?.id);
  activeChapterIdRef.current = activeChapter?.id;

  const getStartPageNumber = useCallback((): number => {
    const idx = realBookPagesRef.current.findIndex((p) => p.sectionId === activeSectionIdRef.current);
    return idx === -1 ? 1 : idx + 1;
  }, []);

  /**
   * «Курсор-фокус на абзаці» — приглушує решту тексту розділу, лишаючи
   * чітким лише абзац із курсором (FocusParagraphPlugin.ts). Ref поруч
   * зі станом — той самий підхід, що й bookRef/activeSectionIdRef вище:
   * масив розширень редактора збирається ОДИН РАЗ (useRef([...]).current
   * нижче), тож сам плагін читає перемикач через `.current` рефа, а не
   * замкнене значення `boolean`, інакше пізніша зміна тогла ніколи не
   * дійшла б до вже створеного плагіна.
   */
  const [focusParagraphMode, setFocusParagraphMode] = usePersistentState<boolean>('nova_editor_focusParagraphMode', false);
  const focusParagraphModeRef = useRef(focusParagraphMode);
  useEffect(() => {
    focusParagraphModeRef.current = focusParagraphMode;
    // Тогл сам по собі — не транзакція ProseMirror (курсор і документ не
    // змінились), тож без примусового no-op dispatch плагін не
    // перерахував би декорації, поки автор реально не поворухне курсор.
    uaEditor?.view.dispatch(uaEditor.state.tr);
    enEditor?.view.dispatch(enEditor.state.tr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusParagraphMode]);

  /**
   * «Підсвітка читабельності» — м'яко підсвічує задовгі речення
   * (ReadabilityHighlightPlugin.ts). Той самий ref-підхід, що й
   * focusParagraphMode вище: масив розширень редактора заморожений
   * при монтуванні, тож плагін читає перемикач через `.current` рефа.
   * На відміну від фокус-режиму, тут dispatch несе мету
   * `setMeta(readabilityKey, true)`, а не порожню транзакцію — плагін
   * перераховує декорації лише коли або документ змінився, або ця
   * мета явно виставлена (див. коментар у самому плагіні).
   */
  const [readabilityHighlightMode, setReadabilityHighlightMode] = usePersistentState<boolean>('nova_editor_readabilityHighlightMode', false);
  const readabilityHighlightModeRef = useRef(readabilityHighlightMode);
  useEffect(() => {
    readabilityHighlightModeRef.current = readabilityHighlightMode;
    uaEditor?.view.dispatch(uaEditor.state.tr.setMeta(readabilityKey, true));
    enEditor?.view.dispatch(enEditor.state.tr.setMeta(readabilityKey, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readabilityHighlightMode]);

  /**
   * Кнопка приховування сутностей (постановка, п. 5). Стан той самий за
   * формою, що й readabilityHighlightMode вище, і з тієї ж причини: сам тогл
   * — не транзакція ProseMirror, тож декорації треба попросити перерахувати
   * явно через setMeta. Без цього кнопка міняла б стан React, а канва
   * лишалася б пофарбованою до першого натискання клавіші.
   */
  const [entityTagsVisible, setEntityTagsVisible] = usePersistentState<boolean>('nova_editor_entityTagsVisible', true);
  const entityTagsVisibleRef = useRef(entityTagsVisible);
  /**
   * Мова підказок про сутності (п. 4 постановки: «підказка мовою набору»).
   *
   * Мова набору — це режим редактора, а не мова інтерфейсу: автор може
   * тримати інтерфейс українською й набирати англійський рукопис. У режимі
   * «паралельно» видно обидві канви, тож єдиного правильною вибору там немає і
   * береться мова інтерфейсу — мовчазний і передбачуваний компроміс.
   *
   * Замиканням, а не значенням: розширення збираються один раз на сесію.
   * Перемалювання після зміни мови вимагає окремого ефекту — підказка живе
   * в декорації, а декорація не залежить від замикання.
   */
  const entityTooltipEnglish =
    editorLanguageMode === 'en' ? true : editorLanguageMode === 'ua' ? false : uiLang === 'en';
  const langRef = useRef(entityTooltipEnglish);
  useEffect(() => {
    if (langRef.current === entityTooltipEnglish) return;
    langRef.current = entityTooltipEnglish;
    uaEditor?.view.dispatch(uaEditor.state.tr.setMeta(entityTagKey, true));
    enEditor?.view.dispatch(enEditor.state.tr.setMeta(entityTagKey, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityTooltipEnglish]);
  // Нова версія онтології (реєстр схем, Т5.1): кольори й підказки тегів —
  // з неї, тож декорації перемальовуються, щойно версію застосовано.
  const registryRev = useRegistryRevision();
  useEffect(() => {
    if (!registryRev) return;
    uaEditor?.view.dispatch(uaEditor.state.tr.setMeta(entityTagKey, true));
    enEditor?.view.dispatch(enEditor.state.tr.setMeta(entityTagKey, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registryRev]);
  useEffect(() => {
    entityTagsVisibleRef.current = entityTagsVisible;
    uaEditor?.view.dispatch(uaEditor.state.tr.setMeta(entityTagKey, true));
    enEditor?.view.dispatch(enEditor.state.tr.setMeta(entityTagKey, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityTagsVisible]);

  /**
   * Текст абзацу під курсором — для лічильника “N із 12” у панелі сутностей.
   * Тримається в стані, бо панель малюється React'ом і не має доступу до
   * ProseMirror-документа; оновлюється на кожен рух курсора й на кожну
   * правку (курсор рухається і під час набору).
   */
  const [entityParagraphText, setEntityParagraphText] = useState('');

  const uaManuscriptExtensions = useRef([
    ...buildManuscriptExtensions(
      resolveImageUrl,
      getPageContentWidthMm,
      t('editor.writePlaceholder'),
      {
        onRequestAiText: onRequestAiTextUa,
        isGeneratingAiText,
        reviewer: () => aiReviewerRef.current || 'local-author',
        acceptedLabel: uiLang === 'en' ? 'AI generated · accepted by author' : 'Згенеровано ШІ · прийнято автором',
        aiDraftLabel: t('editor.aiDraftLabel'),
        aiDraftReviewLabel: t('editor.aiDraftReviewLabel'),
        aiDraftRejectLabel: t('editor.aiDraftRejectLabel'),
        aiDraftButtonTexts: {
          accept: t('editor.aiDraftBtnAccept'),
          part: t('editor.aiDraftBtnPart'),
          reject: t('editor.aiDraftBtnReject'),
        },
      },
      () => focusParagraphModeRef.current,
      () => bookRef.current.characters,
      () => readabilityHighlightModeRef.current,
      () => CORE_ENTITIES,
      () => entityTagsVisibleRef.current,
      () => langRef.current,
      {
        // Нумерація абзаців — налаштування книги, типово вимкнене.
        isEnabled: () => bookRef.current.layoutConfig?.autoParagraphNumbers === true,
        getOtherNumbers: () => otherParagraphNumbers(bookRef.current, activeSectionIdRef.current),
      }
    ),
    PaginationPlugin.configure({
      getPageContentHeightMm,
      getVerticalMarginsMm,
      getStartPageNumber,
      getRunningHeaderText,
      onMeasured: onUaMeasured,
    }),
  ]).current;
  const enManuscriptExtensions = useRef([
    ...buildManuscriptExtensions(
      resolveImageUrl,
      getPageContentWidthMm,
      'Write or edit the English manuscript text for this section...',
      {
        onRequestAiText: onRequestAiTextEn,
        isGeneratingAiText,
        reviewer: () => aiReviewerRef.current || 'local-author',
        acceptedLabel: 'AI generated · accepted by author',
        aiDraftLabel: 'AI draft',
        aiDraftReviewLabel: '✓ Mark as reviewed',
        aiDraftRejectLabel: 'Reject AI addition',
        aiDraftButtonTexts: { accept: 'Accept', part: 'Selection', reject: 'Reject' },
      },
      () => focusParagraphModeRef.current,
      () => bookRef.current.characters,
      () => readabilityHighlightModeRef.current,
      () => CORE_ENTITIES,
      () => entityTagsVisibleRef.current,
      () => langRef.current
    ),
    PaginationPlugin.configure({ getPageContentHeightMm, getVerticalMarginsMm, onMeasured: onEnMeasured }),
  ]).current;

  /*
   * ТУТ БУВ ОБРОБНИК «/Ім'я героя» + ENTER (createSlashTriggerHandler).
   *
   * Прибрано на пряме рішення власника (23.09.2026, п. 5 відповідей): жест
   * замінено на повний тег сутності `/character:Ім'я:діалог`, який відкриває
   * той самий список діалогів героя, але ще й лишає в тексті теги — тобто
   * робить репліку видимою для канви, панелі сутностей і майбутніх правил
   * обробки. Два різні жести для однієї дії збивали б з пантелику, а старий
   * до того ж вставляв текст БЕЗ розмітки.
   */

  /**
   * Обчислює позицію значка ✦ AI-коуч біля кінця виділення (той самий
   * `coordsAtPos`, що й наведення на згадку персонажа нижче) — окремо для
   * UA/EN колонки, бо виділення в них незалежні. Порожнє виділення ховає
   * значок ЛИШЕ якщо він належав цій самій колонці — інакше клік по
   * значку EN міг би зникнути через порожнє selection-подія в UA.
   */
  const updateCoachPill = (editor: Editor, from: number, to: number, empty: boolean, kind: 'ua' | 'en') => {
    if (empty || to <= from) {
      setCoachPill((prev) => (prev?.kind === kind ? null : prev));
      return;
    }
    try {
      const coords = editor.view.coordsAtPos(to);
      setCoachPill({ x: coords.right, y: coords.bottom, kind });
    } catch {
      /* coordsAtPos може кинути виняток, якщо позиція поза відрендереним в'юпортом — просто не показуємо значок */
    }
  };

  /**
   * Документ української колонки з постійними номерами абзаців (Т0.5,
   * журнал #246): збережені номери звіряються з поточним текстом розділу —
   * якщо текст змінився поза редактором, номери незмінених і відредагованих
   * на місці абзаців зберігаються, нові обчислюються.
   */
  const uaDocForSection = (section?: { id: string; content?: string; paragraphIds?: string[]; paragraphHashes?: string[] } | null) => {
    if (!section) return markerStringToTiptapDoc('');
    const { ids } = reconcileParagraphIds({
      sectionId: section.id,
      content: section.content || '',
      prevIds: section.paragraphIds,
      prevHashes: section.paragraphHashes,
    });
    return markerStringToTiptapDocWithIds(section.content || '', ids);
  };

  const uaEditor = useEditor(
    {
      extensions: uaManuscriptExtensions,
      content: uaDocForSection(activeSection),
      editorProps: {
        attributes: { class: 'nova-manuscript-editor nova-manuscript-blocks', spellcheck: String(spellcheckEnabled), lang: proofingLanguage },
      },
      onUpdate: ({ editor }) => {
        // Текст розділу й номери його абзаців — з одного проходу по документу.
        const state = paragraphStateFromDoc(editor.getJSON() as JSONContent);
        handleContentChangeRef.current(state.content, state);
      },
      onBlur: ({ editor }) => normalizeEntityTagsOnBlur(editor),
      onSelectionUpdate: ({ editor }) => {
        const { from, to, empty } = editor.state.selection;
        setSelectedText(empty ? '' : editor.state.doc.textBetween(from, to, '\n'));
        updateCoachPill(editor, from, to, empty, 'ua');
        setEntityParagraphText(editor.state.selection.$from.parent.isTextblock ? editor.state.selection.$from.parent.textContent : '');
      },
    },
    []
  );
  const enEditor = useEditor(
    {
      extensions: enManuscriptExtensions,
      content: markerStringToTiptapDoc(activeSection?.contentEn || ''),
      editorProps: {
        attributes: { class: 'nova-manuscript-editor nova-manuscript-blocks', spellcheck: String(spellcheckEnabled), lang: 'en' },
      },
      onUpdate: ({ editor }) => {
        handleContentEnChangeRef.current(tiptapDocToMarkerString(editor.getJSON() as JSONContent));
      },
      onBlur: ({ editor }) => normalizeEntityTagsOnBlur(editor),
      onSelectionUpdate: ({ editor }) => {
        const { from, to, empty } = editor.state.selection;
        updateCoachPill(editor, from, to, empty, 'en');
        setEntityParagraphText(editor.state.selection.$from.parent.isTextblock ? editor.state.selection.$from.parent.textContent : '');
      },
    },
    []
  );

  /**
   * Зміна формату аркуша, полів чи типографіки міняє бюджет висоти
   * сторінки — а пагінація досі перераховувалась лише на правку ТЕКСТУ.
   * Через це після вибору іншого формату розриви (а з ними й шкала
   * вертикальної лінійки) лишались старими аж до першої натиснутої клавіші.
   * Тепер обидва редактори дістають явний сигнал «переміряй» — той самий
   * прийом, що й в ефекті згадувань персонажів нижче, лише з метою, яку
   * плагін справді розуміє (paginationRescanKey).
   *
   * Підпис навмисно містить і ШИРИНУ тексту (поля inside/outside входять у
   * неї): від ширини залежить перенос рядків, а отже й висота кожного блоку.
   */
  const paginationMeasureKey = [
    pageGeometry.pageWidthMm,
    pageGeometry.pageHeightMm,
    pageGeometry.margins.insideMm,
    pageGeometry.margins.outsideMm,
    pageGeometry.margins.topMm,
    pageGeometry.margins.bottomMm,
    book.layoutConfig.typography.fontSizePt,
    book.layoutConfig.typography.lineHeight,
  ].join('|');
  useEffect(() => {
    const rescan = (editor: Editor | null) => {
      if (!editor) return;
      editor.view.dispatch(editor.state.tr.setMeta(paginationRescanKey, true));
    };
    rescan(uaEditor);
    rescan(enEditor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginationMeasureKey]);

  // Освіжаємо декорації згадувань персонажів, коли ЗМІНИВСЯ САМ СПИСОК
  // персонажів (перейменування у вкладці «Персонажі» тощо) — плагін сам
  // перераховує їх лише на docChanged, а зміна імені персонажа НЕ чіпає
  // жодного символу поточного розділу.
  useEffect(() => {
    uaEditor?.view.dispatch(uaEditor.state.tr.setMeta(characterMentionKey, true));
    enEditor?.view.dispatch(enEditor.state.tr.setMeta(characterMentionKey, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.characters]);

  /**
   * Наведення на згадування персонажа прямо в тексті — третій спосіб
   * відкрити вже наявний поповер поведінкових шаблонів (`behaviorPopover`,
   * той самий, що й для «учасників сцени» та підменю «Вставити репліку
   * героя» нижче в цьому файлі). Слухач нативний (не через editorProps
   * TipTap), бо editorProps після монтування можна оновлювати лише через
   * `setOptions()` (див. useEffect на spellcheckEnabled вище) — для
   * простого слухача це зайва складність, тоді як нативний addEventListener
   * на `editor.view.dom` живе рівно стільки, скільки сам редактор.
   */
  useEffect(() => {
    const doms = [uaEditor?.view.dom, enEditor?.view.dom].filter((d): d is HTMLElement => Boolean(d));
    if (doms.length === 0) return;

    const onMouseOver = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.('.nova-character-mention') as HTMLElement | null;
      if (!target) return;
      const charId = target.getAttribute('data-character-id');
      if (!charId) return;
      cancelBehaviorPopoverClose();
      setBehaviorPopover({ charId, x: e.clientX, y: e.clientY });
    };
    const onMouseOut = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('.nova-character-mention')) {
        scheduleBehaviorPopoverClose();
      }
    };

    doms.forEach((dom) => {
      dom.addEventListener('mouseover', onMouseOver);
      dom.addEventListener('mouseout', onMouseOut);
    });
    return () => {
      doms.forEach((dom) => {
        dom.removeEventListener('mouseover', onMouseOver);
        dom.removeEventListener('mouseout', onMouseOut);
      });
    };
  }, [uaEditor, enEditor]);

  /** Режим обтікання вибраного зображення (null, якщо виділено не картинку) — керує кнопками обтікання в renderFormatToolbar. */
  const uaSelectedImageWrap = useEditorState({
    editor: uaEditor,
    selector: ({ editor }) => {
      const sel = editor?.state.selection as any;
      return sel?.node?.type?.name === 'wrappedImage' ? (sel.node.attrs.wrap as string) : null;
    },
  });
  const enSelectedImageWrap = useEditorState({
    editor: enEditor,
    selector: ({ editor }) => {
      const sel = editor?.state.selection as any;
      return sel?.node?.type?.name === 'wrappedImage' ? (sel.node.attrs.wrap as string) : null;
    },
  });

  /** Гарнітура ВИДІЛЕНОГО фрагмента — позначка fontSpan під курсором
   *  (null, якщо фрагмент без власного шрифту й малюється шрифтом книги).
   *
   *  Потрібна саме як стан редактора, а не як `typography.bodyFont`:
   *  список шрифтів у панелі керує лише виділеним фрагментом
   *  (applyFontToSelection → setMark('fontSpan')), а `bodyFont` — шрифт
   *  усієї книги, який цей список ніколи не змінює. Поки `value` списку
   *  було прив'язане до `bodyFont`, вибір шрифту нікуди не записувався:
   *  React після onChange перемальовував <select> назад на стару назву,
   *  а вибрати ту гарнітуру, що вже показана в полі, було неможливо в
   *  принципі — DOM-значення не мінялось, тож onChange навіть не
   *  спрацьовував. Саме це власник і бачив як «шрифт не перемикається». */
  const uaSelectedFontFamily = useEditorState({
    editor: uaEditor,
    selector: ({ editor }) => (editor?.getAttributes('fontSpan')?.family as string | undefined) ?? null,
  });
  const enSelectedFontFamily = useEditorState({
    editor: enEditor,
    selector: ({ editor }) => (editor?.getAttributes('fontSpan')?.family as string | undefined) ?? null,
  });

  // Синхронізуємо редактор із activeSection ЛИШЕ коли контент змінився ЗЗОВНІ
  // (перемкнули розділ, AI переписав текст, відновили версію) — а не як
  // відлуння власного onUpdate редактора (порівнюємо серіалізовану строку,
  // щоб не ловити фантомний диф і не смикати курсор під час набору).
  useEffect(() => {
    if (!uaEditor || !activeSection) return;
    const current = tiptapDocToMarkerString(uaEditor.getJSON() as JSONContent);
    if (current === (activeSection.content || '')) return;
    uaEditor.commands.setContent(uaDocForSection(activeSection), { emitUpdate: false });
  }, [uaEditor, activeSection?.id, activeSection?.content]);

  useEffect(() => {
    if (!enEditor || !activeSection) return;
    const current = tiptapDocToMarkerString(enEditor.getJSON() as JSONContent);
    if (current === (activeSection.contentEn || '')) return;
    enEditor.commands.setContent(markerStringToTiptapDoc(activeSection.contentEn || ''), { emitUpdate: false });
  }, [enEditor, activeSection?.id, activeSection?.contentEn]);

  // Редагованість і атрибути spellcheck/мови теж не в deps useEditor — оновлюємо їх окремо.
  useEffect(() => {
    uaEditor?.setEditable(!isReader);
    enEditor?.setEditable(!isReader);
  }, [uaEditor, enEditor, isReader]);

  useEffect(() => {
    uaEditor?.setOptions({
      editorProps: {
        // Класів ДВА, і обидва тут обовʼязкові: `nova-manuscript-editor` —
        // стиль самого редактора, `nova-manuscript-blocks` — абзацна
        // геометрія з layoutConfig (`index.css` + utils/typography.ts). Без
        // другого перемикання орфографії чи мови тихо повертало б абзаци до
        // дефолтів браузера, бо setOptions ПЕРЕЗАПИСУЄ attributes цілком.
        attributes: { class: 'nova-manuscript-editor nova-manuscript-blocks', spellcheck: String(spellcheckEnabled), lang: proofingLanguage },
      },
    });
  }, [uaEditor, spellcheckEnabled, proofingLanguage]);

  useEffect(() => {
    enEditor?.setOptions({
      editorProps: {
        attributes: { class: 'nova-manuscript-editor nova-manuscript-blocks', spellcheck: String(spellcheckEnabled), lang: 'en' },
      },
    });
  }, [enEditor, spellcheckEnabled]);

  // Виділяє й прокручує до щойно вставленого з AI-чату тексту (App.tsx →
  // handleSendChatTextToChapter уже перемкнув сюди activeChapterId/activeSectionId
  // разом із pendingHighlight) або до опису, переданого з медіатеки (#224,
  // App.tsx → handleRevealChapterText). Обидва шляхи ходять саме через цей
  // ефект — і це навмисно: два способи підсвітити «щойно додане» розійшлися б
  // поведінкою за першої ж правки редактора.
  //
  // Навмисно БЕЗ requestAnimationFrame: rAF не спрацьовує (або сильно
  // затримується) на неактивній/невидимій вкладці.
  //
  // ВАДА, ЗНАЙДЕНА ЖИВИМ ПРОГОНОМ #224 (записано, щоб не повернути). Раніше
  // тут було так: якщо редактор ще не готовий, ставився setTimeout(50) на
  // повтор — і ТІЄЇ Ж МИТІ викликався `onHighlightApplied()`. Той знімав
  // pendingHighlight в App, ефект перезапускався, і cleanup скасовував ще не
  // виконаний повтор. Тобто підсвічування губилось щоразу, коли редактор не
  // встигав змонтуватись у першому проході — а саме так і буває при переході
  // «медіатека → Книга та текст». Тепер прапорець знімається ЛИШЕ після
  // успішного застосування (або після вичерпання спроб, щоб не крутитись
  // вічно).
  useEffect(() => {
    if (!pendingHighlight || !activeSection || pendingHighlight.sectionId !== activeSection.id) return;
    const { start, end, text: needle, pid } = pendingHighlight;
    const MAX_ATTEMPTS = 20; // ~1 секунда: далі вважаємо, що збіг не знайдеться
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const applyHighlight = () => {
      if (!uaEditor) return false;
      const doc = uaEditor.state.doc;
      // Перехід зі сторінки «Пошук» (Т1.3): абзац за постійним номером —
      // увесь абзац, а не уривок з видачі (той без тегів і міг бути обрізаний).
      if (pid) {
        const block = findBlockByPid(pid);
        if (!block) return false;
        uaEditor.chain().focus().setTextSelection({ from: block.pos, to: block.pos + block.text.length }).scrollIntoView().run();
        return true;
      }
      // Спершу — за самим текстом у документі; арифметика маркерів лише як
      // запасний шлях (див. опис `findBlockRangeWithText`).
      const byText = needle ? findBlockRangeWithText(doc, needle) : null;
      const from = byText ? byText.from : markerOffsetToDocPos(doc, start);
      const to = byText ? byText.to : markerOffsetToDocPos(doc, end);
      if (from === null || to === null) return false;
      uaEditor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
      return true;
    };

    const attempt = () => {
      attempts += 1;
      if (applyHighlight()) {
        onHighlightApplied?.();
        return;
      }
      if (attempts >= MAX_ATTEMPTS) {
        // Мовчазна відмова тут коштувала б цілої сесії пошуку: автор бачить
        // текст у книзі, але без підсвічування й прокрутки — і причини ніде
        // не видно. Тому в консоль, а не «нічого».
        console.warn(
          '[editor] не вдалося підсвітити вставлений фрагмент ' +
            JSON.stringify({
              sectionId: activeSection?.id,
              start,
              end,
              needle: needle ? needle.slice(0, 40) : null,
              editorReady: !!uaEditor,
              docSize: uaEditor ? uaEditor.state.doc.content.size : null,
            })
        );
        onHighlightApplied?.();
        return;
      }
      timer = setTimeout(attempt, 50);
    };
    attempt();
    return () => {
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHighlight, activeSection?.id, uaEditor]);

  /**
   * Виділення й прокрутка до конкретного збігу з BookSearchModal.tsx —
   * той самий принцип, що й `pendingHighlight` вище (App.tsx → чат), але
   * стан лишається ЛОКАЛЬНИМ у EditorView.tsx, а не піднятий в App.tsx:
   * пошук по книзі — суто дія редактора книги, тож немає потреби ділитись
   * цим станом з іншими вкладками застосунку. На відміну від чатового
   * виділення (завжди українською), тут `field` визначає РЕДАКТОР
   * (uaEditor/enEditor) — клік по англійському збігу підсвічує саме
   * англійський текст, навіть якщо мовний режим був "лише UA".
   */
  const [pendingSearchHighlight, setPendingSearchHighlight] = useState<
    { sectionId: string; field: 'content' | 'contentEn'; start: number; end: number } | null
  >(null);

  const handleNavigateToSearchMatch = useCallback(
    (chapterId: string, sectionId: string, field: 'content' | 'contentEn', start: number, end: number) => {
      onSelectSection(chapterId, sectionId);
      // Якщо знайдений фрагмент — англійський, а поточний режим показує
      // лише українську (і навпаки), перемикаємось на паралельний режим,
      // інакше редактор із підсвіткою просто не буде видимий на екрані.
      setEditorLanguageMode((mode) => {
        if (field === 'contentEn' && mode === 'ua') return 'parallel';
        if (field === 'content' && mode === 'en') return 'parallel';
        return mode;
      });
      setPendingSearchHighlight({ sectionId, field, start, end });
    },
    [onSelectSection, setEditorLanguageMode]
  );

  useEffect(() => {
    if (!pendingSearchHighlight || !activeSection || pendingSearchHighlight.sectionId !== activeSection.id) return;
    const { field, start, end } = pendingSearchHighlight;
    const applySearchHighlight = () => {
      const targetEditor = field === 'content' ? uaEditor : enEditor;
      if (!targetEditor) return false;
      const doc = targetEditor.state.doc;
      const from = markerOffsetToDocPos(doc, start);
      const to = markerOffsetToDocPos(doc, end);
      if (from === null || to === null) return false;
      targetEditor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
      return true;
    };
    if (!applySearchHighlight()) {
      const timeout = setTimeout(applySearchHighlight, 50);
      setPendingSearchHighlight(null);
      return () => clearTimeout(timeout);
    }
    setPendingSearchHighlight(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSearchHighlight, activeSection?.id, uaEditor, enEditor]);

  // Ukrainian Content change handler
  const handleContentChange = (newContent: string, pids?: ParagraphIdState) => {
    if (!activeChapter || !activeSection) return;
    const words = calculateWordCount(newContent);
    const updatedChapters = book.chapters.map((chap) => {
      if (chap.id !== activeChapter.id) return chap;
      return {
        ...chap,
        sections: chap.sections.map((sec) => {
          if (sec.id !== activeSection.id) return sec;
          const next = {
            ...sec,
            content: newContent,
            wordCount: words,
            lastModified: new Date().toISOString(),
          };
          // Номери абзаців (Т0.5) — лише коли прийшли з редактора; той самий
          // вміст лишає старий масив, щоб патч WebSocket не ніс його щоразу.
          if (pids) {
            if (!sameStrings(sec.paragraphIds, pids.ids)) next.paragraphIds = pids.ids;
            if (!sameStrings(sec.paragraphHashes, pids.hashes)) next.paragraphHashes = pids.hashes;
          }
          return next;
        }),
      };
    });

    onUpdateBook({
      ...book,
      chapters: updatedChapters,
      updatedAt: new Date().toISOString(),
    });
  };
  handleContentChangeRef.current = handleContentChange;

  /**
   * «Сирий» тег, набраний руками, стає канонічним при виході з редактора —
   * і саме ТУТ, а не на кожне натискання клавіші.
   *
   * ЧОМУ НЕ НА КОЖНЕ НАТИСКАННЯ (це найдорожчий висновок цієї задачі).
   * Нормалізація на кожен `onUpdate` робила рядок книги відмінним від рядка
   * редактора — і ефект синхронізації вище (він навмисно перезавантажує
   * канву, коли вміст розділу прийшов ЗЗОВНІ) спрацьовував на власній же
   * правці. Автор бачив, як посеред набору `/character:Сер` текст
   * перетворюється на канонічний маркер із першим-ліпшим словом поруч, а
   * слеш-підбір другого кроку закривався: тригер живе в «сирому» тексті, а
   * він щойно зник. Це знайшов живий прогін, і виглядало це як «меню не
   * пропонує характеристик».
   *
   * На виході з редактора ціна інша: курсора в тексті немає, перестановка
   * нікого не смикає, а автор навпаки бачить результат — тег стає чипом.
   * `emitUpdate: true` навмисний: книга мусить отримати ту саму форму, яку
   * вже показує канва, інакше ефект синхронізації перезавантажить її наново.
   */
  const normalizeEntityTagsOnBlur = (editor: Editor) => {
    const currentDoc = editor.getJSON() as JSONContent;
    const current = tiptapDocToMarkerString(currentDoc);
    const normalized = wrapPlainEntityTags(current);
    if (normalized === current) return;
    // Загортання тегів не змінює кількості абзаців — номери (Т0.5) переносимо
    // як є, інакше кожен вихід із редактора роздавав би абзацам нові.
    const ids = (currentDoc.content || []).map((node) => String(node.attrs?.pid || ''));
    const nextDoc = markerStringToTiptapDoc(normalized);
    if ((nextDoc.content || []).length === ids.length) {
      (nextDoc.content || []).forEach((node, i) => {
        if (ids[i]) node.attrs = { ...(node.attrs || {}), pid: ids[i] };
      });
    }
    editor.commands.setContent(nextDoc, { emitUpdate: true });
  };

  /**
   * Редактор, у якому зараз працює автор. Панель сутностей ставить тег у
   * ТЕКСТ, а не в розмітку, тож їй треба саме той редактор, де стоїть курсор:
   * писати в UA-колонку замість EN, у якій автор набирає, означало б, що
   * кнопка «додати сутність» мовчки не робить нічого видимого.
   */
  const entityTargetEditor = (): Editor | null => {
    if (enEditor?.isFocused) return enEditor;
    if (uaEditor?.isFocused) return uaEditor;
    return uaEditor || enEditor || null;
  };

  /**
   * Абзац під курсором: де він починається в документі й що в ньому вже є.
   * `before(depth) + 1` — перша позиція ВСЕРЕДИНІ блоку: позиція самого блоку
   * на один крок лівіше за його вміст (той самий принцип, що й у
   * manuscriptDoc.ts і в плагіні сутностей).
   */
  const entityParagraphTarget = (editor: Editor) => {
    const { $from } = editor.state.selection;
    let depth = $from.depth;
    while (depth > 0 && !$from.node(depth).isTextblock) depth -= 1;
    if (depth === 0) return null;
    const text = $from.node(depth).textContent;
    return { start: $from.before(depth) + 1, text, slugs: parseAnyEntityTags(text).map((tag) => tag.slug) };
  };

  /**
   * «Додати до поточного абзацу» (постановка, п. 4). Тег лягає на ПОЧАТОК
   * абзацу — після тих, що вже стоять там: так мітки не розривають речення,
   * а сам абзац лишається одним блоком, як його й бачить автор.
   */
  const handleAddEntityToParagraph = (entity: CoreEntity) => {
    const editor = entityTargetEditor();
    if (!editor) return;
    const target = entityParagraphTarget(editor);
    if (!target) return;
    if (target.slugs.length >= MAX_ENTITIES_PER_PARAGRAPH) return;
    if (target.slugs.includes(entity.slug)) return;

    // Скільки символів на початку абзацу вже займають теги — щоб новий став
    // у чергу, а не перед ними (порядок і визначає колір: фон береться від
    // першої сутності, і «перша» мусить лишатися тією, яку автор поставив
    // першою).
    const leadingTags = /^(?:\s*\[[^\]]*\])*/.exec(target.text)?.[0].length ?? 0;
    const insertAt = target.start + leadingTags;
    const needsSpace = leadingTags > 0 && !/\s$/.test(target.text.slice(0, leadingTags));
    editor
      .chain()
      .focus()
      .insertContentAt(insertAt, `${needsSpace ? ' ' : ''}${buildEntityTag(entity.slug, '')} `)
      .run();
  };

  /**
   * Пропозиції AI-1 (Т1.1, рішення П3): підтверджений тег стає на початок
   * абзацу, на який вказує доказ, — за постійним номером блоку (Т0.5), а не за
   * курсором. Лише український текст: переклад має власні теги (П5).
   */
  const findBlockByPid = (pid: string): { pos: number; text: string } | null => {
    if (!uaEditor || !pid) return null;
    let found: { pos: number; text: string } | null = null;
    uaEditor.state.doc.forEach((node, offset) => {
      if (found || node.attrs?.pid !== pid) return;
      // До першого текстового блоку всередині (цитата, чернетка AI).
      let n = node;
      let pos = offset;
      while (!n.isTextblock && n.firstChild) {
        n = n.firstChild;
        pos += 1;
      }
      if (n.isTextblock) found = { pos: pos + 1, text: n.textContent };
    });
    return found;
  };

  /**
   * Перехід із пошуку за тегом (постановка власника 03.11.2026) до самого
   * абзаца.
   *
   * Якщо розділ уже відкритий — стаємо на абзац одразу. Якщо ні, спершу
   * перемикаємо розділ і лише потім шукаємо блок: канва нового розділу
   * будується не в тому ж такті, і `findBlockByPid` на старому документі
   * повернув би або нічого, або чужий абзац. Той самий прийом уже діє для
   * міток глав (`pendingTagFocus`).
   */
  const [pendingParagraphFocus, setPendingParagraphFocus] = useState<string | null>(null);

  const focusParagraphByPid = (pid: string): boolean => {
    const block = findBlockByPid(pid);
    if (!uaEditor || !block) return false;
    uaEditor
      .chain()
      .focus()
      .setTextSelection({ from: block.pos, to: block.pos + block.text.length })
      .scrollIntoView()
      .run();
    return true;
  };

  const handleOpenTaggedParagraph = (chapterId: string | null, sectionId: string, editorPid: string) => {
    if (sectionId === activeSection?.id) {
      focusParagraphByPid(editorPid);
      return;
    }
    setPendingParagraphFocus(editorPid);
    if (chapterId) onSelectSection(chapterId, sectionId);
  };

  useEffect(() => {
    if (!pendingParagraphFocus) return;
    const pid = pendingParagraphFocus;
    const timer = window.setTimeout(() => {
      focusParagraphByPid(pid);
      setPendingParagraphFocus(null);
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingParagraphFocus, activeSection?.id]);

  const handleCanInsertSuggestionTag = (pid: string, tag: string): true | string => {
    if (!uaEditor) return 'Редактор ще не відкрито.';
    const block = findBlockByPid(pid);
    if (!block) return 'Абзацу з цієї пропозиції немає в поточному розділі — відкрийте його розділ.';
    if (parseAnyEntityTags(block.text).length >= MAX_ENTITIES_PER_PARAGRAPH) {
      return `У цьому абзаці вже ${MAX_ENTITIES_PER_PARAGRAPH} тегів — більше не можна.`;
    }
    if (tag && block.text.includes(tag)) return 'Такий тег уже стоїть у цьому абзаці.';
    return true;
  };

  const handleInsertSuggestionTag = (pid: string, tag: string): boolean => {
    const block = findBlockByPid(pid);
    if (!uaEditor || !block || !tag) return false;
    const leadingTags = /^(?:\s*\[[^\]]*\])*/.exec(block.text)?.[0].length ?? 0;
    const needsSpace = leadingTags > 0 && !/\s$/.test(block.text.slice(0, leadingTags));
    uaEditor.chain().insertContentAt(block.pos + leadingTags, `${needsSpace ? ' ' : ''}${tag} `).run();
    return true;
  };

  /** Вставити тег у позицію курсора — для випадку «мітка саме тут, усередині абзацу». */
  const handleInsertEntityAtCursor = (entity: CoreEntity) => {
    const editor = entityTargetEditor();
    if (!editor) return;
    editor.chain().focus().insertContent(`${buildEntityTag(entity.slug, '')} `).run();
  };

  // English Content change handler
  const handleContentEnChange = (newContentEn: string) => {
    if (!activeChapter || !activeSection) return;
    const updatedChapters = book.chapters.map((chap) => {
      if (chap.id !== activeChapter.id) return chap;
      return {
        ...chap,
        sections: chap.sections.map((sec) => {
          if (sec.id !== activeSection.id) return sec;
          return {
            ...sec,
            contentEn: newContentEn,
            lastModified: new Date().toISOString(),
          };
        }),
      };
    });

    onUpdateBook({
      ...book,
      chapters: updatedChapters,
      updatedAt: new Date().toISOString(),
    });
  };
  handleContentEnChangeRef.current = handleContentEnChange;

  /**
   * Вставляє фрагмент-маркер (наприклад `[^5]`, `[QR: ... "..."]`, репліку
   * героя) у позицію курсора активного редактора. Фрагмент проходить через
   * той самий парсер, що й повний документ (markerSnippetToNodes), тож
   * вставлені елементи читаються так само, як і збережений текст.
   */
  const insertTextAtCursor = (inserted: string, isEn = false) => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor || !activeSection) return;
    editor.chain().focus().insertContent(markerSnippetToNodes(inserted)).run();
  };

  /**
   * Перемикає жирність/курсив виділеного фрагмента — тепер напряму через
   * вбудовані команди TipTap (bold/italic marks StarterKit'у), тож
   * форматування видно одразу під час набору, а не лише в експорті.
   */
  const wrapSelection = (marker: '**' | '*', _placeholder: string, isEn = false) => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor) return;
    if (marker === '**') editor.chain().focus().toggleBold().run();
    else editor.chain().focus().toggleItalic().run();
  };

  /**
   * Застосовує гарнітуру лише до виділеного мишкою фрагмента тексту,
   * обгортаючи його маркером `[FONT="Назва"]…[/FONT]` (renderFontMarkers у
   * utils/helpers.ts розгортає його в `<span>` при експорті). На відміну
   * від `typography.bodyFont`, яка задає шрифт усієї книги, тут міняється
   * гарнітура лише позначеного фрагмента — решта тексту лишається як є.
   * Якщо нічого не виділено — робити нічого, бо застосовувати нема до чого.
   */
  const applyFontToSelection = (family: string, isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor || editor.state.selection.empty) return false;
    editor.chain().focus().setMark('fontSpan', { family }).run();
    return true;
  };

  /**
   * Застосовує кегль (розмір шрифту, пт) лише до виділеного мишкою
   * фрагмента тексту — точна копія applyFontToSelection, лише замість
   * гарнітури керує позначкою fontSize (маркер `[SIZE=N]…[/SIZE]`).
   */
  const applyFontSizeToSelection = (size: number, isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor || editor.state.selection.empty) return false;
    editor.chain().focus().setMark('fontSize', { size }).run();
    return true;
  };

  /**
   * Колір тексту виділеного фрагмента — обгортає маркером
   * `[COLOR="#rrggbb"]…[/COLOR]` (TextColorMark.ts, utils/manuscriptDoc.ts).
   * `color: null` знімає позначку (кнопка «Без кольору» в палітрі).
   */
  const applyTextColorToSelection = (color: string | null, isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor || editor.state.selection.empty) return false;
    if (color) editor.chain().focus().setMark('textColor', { color }).run();
    else editor.chain().focus().unsetMark('textColor').run();
    return true;
  };

  /**
   * Виділення (highlight) фону тексту — точна копія
   * applyTextColorToSelection, лише керує маркером `[HL="…"]…[/HL]`
   * (HighlightMark.ts).
   */
  const applyHighlightToSelection = (color: string | null, isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor || editor.state.selection.empty) return false;
    if (color) editor.chain().focus().setMark('highlight', { color }).run();
    else editor.chain().focus().unsetMark('highlight').run();
    return true;
  };

  /**
   * Посилання на виділеному фрагменті — обгортає маркером
   * `[LINK="url"]…[/LINK]` (LinkMark.ts, utils/manuscriptDoc.ts). Порожній
   * або пробіловий `url` знімає позначку (те саме, що «Без кольору» у
   * палітрах вище) — так само, як і скасування в діалозі браузера.
   */
  const applyLinkToSelection = (url: string | null, isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor || editor.state.selection.empty) return false;
    const trimmed = (url || '').trim();
    if (trimmed) editor.chain().focus().setMark('nlink', { href: trimmed }).run();
    else editor.chain().focus().unsetMark('nlink').run();
    return true;
  };

  /**
   * Вставляє блоковий розділювач сцени (`[DIVIDER]`, DividerNode.ts) у
   * позицію курсора — атомарний блок, курсор не обов'язково має виділяти
   * текст (на відміну від Color/Highlight/Link, які застосовуються ДО
   * виділення).
   */
  const insertDivider = (isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor) return false;
    editor.chain().focus().insertContent({ type: 'sceneDivider' }).run();
    return true;
  };

  /**
   * Заголовок H1-H3 (`# Текст`, HEADING_RE в manuscriptDoc.ts) на поточному
   * абзаці — вмикається/вимикається курсором усередині блока, без
   * обов'язкового виділення (на відміну від Colors/Highlight/Link, і так
   * само, як toggleBold/toggleItalic вище). Повторний клік на тому самому
   * рівні знімає заголовок назад у звичайний абзац.
   */
  const toggleHeadingLevel = (level: 1 | 2 | 3, isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor) return false;
    editor.chain().focus().toggleHeading({ level }).run();
    return true;
  };

  /**
   * Вставляє порожню таблицю 2x2 в позицію курсора (запис #193) —
   * `[TABLE]…[/TABLE]` (utils/tableMarkers.ts). Без рядка-заголовка:
   * серіалізатор (utils/manuscriptDoc.ts) трактує tableHeader так само, як
   * tableCell, тож звичайні клітинки скрізь простіші й достатні для того,
   * про що просив автор — вставляти й редагувати рядки/стовпці й
   * вирівнювання тексту в них.
   */
  const insertBlankTable = (isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor) return false;
    editor.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run();
    return true;
  };

  /** Додати/прибрати рядок чи стовпець, прибрати всю таблицю — курсор має стояти всередині таблиці (контекстна панель renderFormatToolbar рендериться лише тоді). */
  const runTableCommand = (
    action: 'addRowBefore' | 'addRowAfter' | 'deleteRow' | 'addColumnBefore' | 'addColumnAfter' | 'deleteColumn' | 'deleteTable',
    isEn = false
  ): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor) return false;
    const chain = editor.chain().focus() as unknown as Record<string, () => typeof chain>;
    if (typeof chain[action] !== 'function') return false;
    (chain[action]() as any).run();
    return true;
  };

  /** Вирівнювання тексту в поточній клітинці (курсор чи виділення всередині неї) — `align=null` записується для 'left' (дефолт, у маркері не пишеться взагалі, див. tableMarkers.ts). */
  const setTableCellAlign = (align: 'left' | 'right' | 'center', isEn = false): boolean => {
    const editor = isEn ? enEditor : uaEditor;
    if (!editor) return false;
    const value = align === 'left' ? null : align;
    editor.chain().focus().updateAttributes('tableCell', { align: value }).updateAttributes('tableHeader', { align: value }).run();
    return true;
  };

  /**
   * «Літературний аналіз сцени» — той самий запит, що й
   * ScenarioView.tsx#handleAnalyzeDramaturgy, викликаний прямо з панелі
   * «Персонажі і сцена» редактора «Книга & Текст» (кнопка в мокапі —
   * ЛІТЕРАТУРНИЙ АНАЛІЗ СЦЕНИ), щоб не перемикатись на іншу вкладку заради
   * того самого аналізу поточної сцени.
   */
  const analyzeActiveScene = async () => {
    if (!activeSection?.scene || !activeChapter) return;
    setIsAnalyzingScene(true);
    try {
      const res = await fetch('/api/ai/analyze-scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneTitle: activeSection.scene.title,
          sceneContent: activeSection.content || '',
          characters: activeSection.scene.characters,
          location: activeSection.scene.location,
          conflict: activeSection.scene.conflict,
        }),
      });
      const data = await res.json();
      if (data.dramaturgyAnalysis) {
        const notes =
          data.dramaturgyAnalysis +
          `\n\n${t('scenario.aiTipsPrefix')}\n` +
          (data.keyRecommendations || []).map((r: string) => `• ${r}`).join('\n');
        const updatedChapters = book.chapters.map((c) => {
          if (c.id !== activeChapter.id) return c;
          return {
            ...c,
            sections: c.sections.map((s) =>
              s.id === activeSection.id && s.scene
                ? { ...s, scene: { ...s.scene, intensityScore: data.intensityScore ?? s.scene.intensityScore, aiDramaturgyNotes: notes } }
                : s
            ),
          };
        });
        onUpdateBook({ ...book, chapters: updatedChapters });
      } else if (data.error) {
        setFontSelectHint(data.error);
      }
    } catch (err) {
      console.error('[editor] analyzeActiveScene:', err);
      setFontSelectHint(t('editor.sceneAiAnalysisError'));
    } finally {
      setIsAnalyzingScene(false);
    }
  };

  /**
   * Вставляє в текст маркер зображення з галереї.
   *
   * У текст іде саме маркер `[IMG: id "підпис"]`, а не сам URL: зображення
   * часто зберігаються як `data:`-URI на сотні кілобайт, і вставляння їх у
   * рукопис роздуло б і текст, і лічильник слів. Конвенція та сама, що вже
   * діє для QR-тегів (`[QR: код "назва"]`) і виносок (`[^1]`), а розгортає
   * маркер в експорті `renderImageMarkers` в utils/helpers.ts.
   */
  const handleInsertGalleryImage = (imageId: string, caption: string) => {
    if (!uaEditor) return;
    const widthMm = getPageContentWidthMm() / 2;
    uaEditor.chain().focus().insertWrappedImage({ imageId, caption, wrap: 'left', widthMm }).run();
  };

  /**
   * Кнопка «По контуру»: рахує силует фото й записує його в атрибут `shape`
   * вузла (звідти він потрапляє в маркер книги й далі в експорт).
   *
   * Рахуємо ЛІНИВО — саме тут, на натискання кнопки, а не при відкритті
   * розділу: інакше глава з трьома десятками фотографій гризла б канвас на
   * кожному завантаженні. Якщо силует уже порахований, нічого не робимо.
   *
   * `null` від computeContourPolygon означає одне з трьох: у файлі вже є
   * справжня прозорість (тоді контур зробить сам браузер із альфа-каналу),
   * тло не розпізналось, або картинку не вдалось прочитати. Перший випадок
   * штатний і мовчазний, решта — чесне повідомлення авторові, бо візуально
   * він отримає звичайне пряме обтікання замість обіцяного контуру.
   */
  const ensureContourShape = async (editor: Editor, imageId: string) => {
    const url = resolveImageUrl(imageId);
    if (!url) return;

    const result = await computeContourPolygon(url);
    if (!result) {
      setWrapToast(t('editor.imgContourNotDetected'));
      setTimeout(() => setWrapToast(null), 4000);
      return;
    }

    // Пишемо за ID картинки, а НЕ за поточним виділенням: між натисканням
    // кнопки й кінцем обчислення силуету автор міг клацнути деінде, і
    // updateAttributes пішов би не в той вузол (або нікуди). Позицію
    // шукаємо заново — документ за цей час теж міг змінитись.
    editor.commands.command(({ tr, state, dispatch }) => {
      let found = false;
      state.doc.descendants((node, pos) => {
        if (found) return false;
        if (node.type.name === 'wrappedImage' && node.attrs.imageId === imageId && !node.attrs.shape) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, shape: result.polygon });
          found = true;
          return false;
        }
        return true;
      });
      if (found && dispatch) dispatch(tr);
      return found;
    });
  };

  /**
   * Шаблони промтів автора («Конструктор промтів»), завантажені з сервера.
   * Клієнт шле шаблон разом із запитом на генерацію — сервер підставляє в
   * нього те, чого клієнт не бачить (файл стилю з user_styles).
   *
   * Вантажимо ліниво й один раз на відкритий редактор: більшості сеансів
   * генерація за фото взагалі не знадобиться.
   */
  const promptTemplatesRef = useRef<Record<'1' | '2' | '3', { system: string; user: string }> | null>(null);
  const ensurePromptTemplates = async () => {
    if (promptTemplatesRef.current) return promptTemplatesRef.current;
    try {
      const res = await fetch('/api/ai/prompt-templates', { credentials: 'same-origin' });
      if (!res.ok) return null;
      const data = await res.json();
      promptTemplatesRef.current = data?.effective || null;
      return promptTemplatesRef.current;
    } catch {
      // Сервер недоступний — генерація все одно спрацює на серверному
      // дефолті, просто без авторського шаблону.
      return null;
    }
  };

  /**
   * Ліниво вантажить список моделей AI-ядра (раз на відкритий редактор) —
   * потрібен для перевірки, чи модель книги вміє аналізувати фото, і для
   * списку в пікері робочого модуля.
   *
   * `vision` — з сервера (`server/chatProviders.ts::CHAT_MODELS`), бо зір є
   * властивістю МОДЕЛІ: у Groq текстова Llama 3.3 70B і мультимодальна
   * Llama 4 Scout стоять поряд, і перевірка по рушію помилялась би в обидва
   * боки — і забороняла б Scout, і пропускала текстовий `deepseek-v4-pro`.
   */
  const ensureAiCoreModels = async (): Promise<
    { id: string; label: string; engine: string; available: boolean; vision: boolean }[]
  > => {
    if (aiCoreModels.length) return aiCoreModels;
    try {
      const res = await fetch('/api/chat/models', { credentials: 'same-origin' });
      if (!res.ok) return [];
      const data = await res.json();
      const list = (data.models || []) as { id: string; label: string; engine: string; available: boolean; vision: boolean }[];
      setAiCoreModels(list);
      return list;
    } catch {
      return [];
    }
  };

  /**
   * Викликає бекенд аналізу фото й вставляє результат у позначений блок
   * «AI-чернетка» одразу ЗА зображенням (getPos() — жива позиція вузла;
   * зображення — атомарний вузол, тож +1 — це вже позиція одразу за ним).
   */
  /**
   * Абзаци-сусіди зображення в документі (перший текстовий вузол ПЕРЕД і
   * ПІСЛЯ) — щоб AI продовжував саме те, що вже написано навколо картинки,
   * а не вигадував відірвану вставку. `node.textContent` — це вже чистий
   * текст без bold/italic/font-маркерів (ProseMirror сам їх не серіалізує
   * туди), тож додаткового очищення не треба. Найближчий сусід, що не сам
   * [IMG]/AI-чернетка — якщо сусід теж не текстовий вузол, повертає ''.
   */
  const getSurroundingParagraphs = (editor: Editor, imagePos: number): { before: string; after: string } => {
    const nodes: { node: PMNode; offset: number }[] = [];
    editor.state.doc.forEach((node, offset) => nodes.push({ node, offset }));
    const index = nodes.findIndex((n) => n.offset === imagePos);
    if (index === -1) return { before: '', after: '' };
    const extractText = (n: { node: PMNode; offset: number } | undefined): string => {
      if (!n || n.node.type.name === 'wrappedImage') return '';
      return (n.node.textContent || '').trim();
    };
    return { before: extractText(nodes[index - 1]), after: extractText(nodes[index + 1]) };
  };

  const runAiParagraphsRequest = async (
    imageId: string,
    modelId: string,
    paragraphCount: 1 | 2 | 3,
    editorKind: 'ua' | 'en',
    getPos: () => number
  ): Promise<'ok' | 'vision_unsupported' | 'error'> => {
    const imageUrl = resolveImageUrl(imageId);
    if (!imageUrl) return 'error';
    const editor = editorKind === 'en' ? enEditor : uaEditor;
    if (!editor) return 'error';
    const { before: contextBefore, after: contextAfter } = getSurroundingParagraphs(editor, getPos());
    const imageCaption = getImageCaption(editor, getPos());
    const templates = await ensurePromptTemplates();
    const promptTemplate = templates?.[String(paragraphCount) as '1' | '2' | '3'];
    setGeneratingImageId(imageId);
    try {
      const res = await fetch('/api/ai/generate-manuscript-paragraphs-from-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          imageUrl,
          modelId,
          paragraphCount,
          language: editorKind === 'en' ? 'en' : 'uk',
          bookTitle: book.title,
          genre: book.genre,
          chapterTitle: activeChapter?.title,
          bookId: book.id,
          contextBefore,
          contextAfter,
          imageCaption,
          promptTemplate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return data?.kind === 'vision_unsupported' ? 'vision_unsupported' : 'error';
      }
      const editor = editorKind === 'en' ? enEditor : uaEditor;
      if (!editor) return 'error';
      const text = String(data.text || '').trim();
      if (!text) return 'error';
      const snippet = aiDraftText(text);
      editor.chain().focus().insertContentAt(getPos() + 1, markerSnippetToNodes(snippet)).run();
      return 'ok';
    } catch {
      return 'error';
    } finally {
      setGeneratingImageId(null);
    }
  };

  /** Підпис, який автор написав під цим фото — окремий плейсхолдер {ПІДПИС_ФОТО} у шаблоні промту. */
  const getImageCaption = (editor: Editor, imagePos: number): string => {
    const node = editor.state.doc.nodeAt(imagePos);
    return node?.type.name === 'wrappedImage' ? String(node.attrs.caption || '').trim() : '';
  };

  /**
   * Запит, з яким відкрили конструктор промтів, — щоб після «Зберегти й
   * згенерувати» повернутись рівно до того фото, а не просити автора
   * повторити правий клік.
   */
  const promptEditRequestRef = useRef<{
    imageId: string; editorKind: 'ua' | 'en'; getPos: () => number; paragraphCount: 1 | 2 | 3;
  } | null>(null);

  /** «Редагувати промт → N абзаци» в меню фото. */
  const handleEditPromptForCount = (paragraphCount: 1 | 2 | 3) => {
    if (!aiImageMenu) return;
    const { imageId, editorKind, getPos } = aiImageMenu;
    setAiImageMenu(null);

    const editor = editorKind === 'en' ? enEditor : uaEditor;
    if (!editor) return;
    const { before, after } = getSurroundingParagraphs(editor, getPos());

    promptEditRequestRef.current = { imageId, editorKind, getPos, paragraphCount };
    onOpenPromptConstructor?.({
      paragraphCount,
      bookTitle: book.title,
      genre: book.genre,
      chapterTitle: activeChapter?.title,
      imageCaption: getImageCaption(editor, getPos()),
      contextBefore: before,
      contextAfter: after,
    });
  };

  // «Зберегти й згенерувати» в конструкторі — App збільшує лічильник, і
  // редактор доганяє генерацію для того самого фото.
  const lastPromptTickRef = useRef(promptGenerateTick);
  useEffect(() => {
    if (promptGenerateTick === lastPromptTickRef.current) return;
    lastPromptTickRef.current = promptGenerateTick;
    // Автор щойно зберіг шаблон у конструкторі — кеш редактора застарів.
    promptTemplatesRef.current = null;
    const request = promptEditRequestRef.current;
    if (!request) return;
    promptEditRequestRef.current = null;
    void handleChooseParagraphCountFor(request.imageId, request.editorKind, request.getPos, request.paragraphCount);
  }, [promptGenerateTick]);

  /** Клік на «1/2/3 абзаци» в меню фото — якщо рушій книги не вміє аналізувати фото, спершу пропонує обрати робочий модуль (Q8/Q14 grilling-сесії). */
  const handleChooseParagraphCount = async (paragraphCount: 1 | 2 | 3) => {
    if (!aiImageMenu) return;
    const { imageId, x, y, editorKind, getPos } = aiImageMenu;
    setAiImageMenu(null);
    await handleChooseParagraphCountFor(imageId, editorKind, getPos, paragraphCount, x, y);
  };

  /**
   * Спільне тіло генерації за фото: викликається і з меню правого кліку, і
   * після «Зберегти й згенерувати» в конструкторі промтів (там координат
   * меню вже немає, тому пікер робочого модуля стає по центру).
   */
  const handleChooseParagraphCountFor = async (
    imageId: string,
    editorKind: 'ua' | 'en',
    getPos: () => number,
    paragraphCount: 1 | 2 | 3,
    x = window.innerWidth / 2,
    y = window.innerHeight / 3
  ) => {
    const models = await ensureAiCoreModels();
    let modelId = book.preferredAiModelId || '';
    if (!modelId) {
      modelId = models.find((m) => m.engine === 'gemini')?.id || 'gemini-3.7-flash';
    }

    // Не бачить фото — одразу пікер, без марного запиту до моделі. Модель,
    // якої немає в списку (нова версія того ж провайдера), пропускаємо: хай
    // вирішує сервер, а він на відмову відповість `vision_unsupported` — і
    // пікер відкриється другим шляхом, після відповіді.
    const chosen = models.find((m) => m.id === modelId);
    if (chosen && !chosen.vision) {
      setAiEnginePicker({ imageId, x, y, editorKind, getPos, paragraphCount });
      return;
    }

    const result = await runAiParagraphsRequest(imageId, modelId, paragraphCount, editorKind, getPos);
    if (result === 'vision_unsupported') {
      setAiEnginePicker({ imageId, x, y, editorKind, getPos, paragraphCount });
    }
  };

  /** Вибір робочого модуля в піксері (рушій книги не вмів аналізувати фото) — одразу стає новим рушієм книги + повідомлення про зміну (Q14). */
  const handlePickWorkingAiEngine = async (modelId: string, label: string) => {
    if (!aiEnginePicker) return;
    const { imageId, editorKind, getPos, paragraphCount } = aiEnginePicker;
    setAiEnginePicker(null);
    onUpdateBook(
      { ...book, preferredAiModelId: modelId },
      'Рушій AI книги',
      `Рушій AI для книги змінено на «${label}» (потрібна підтримка аналізу фото).`
    );
    setAiEngineToast(t('editor.aiEngineChangedToast', { label }));
    setTimeout(() => setAiEngineToast(null), 4000);
    await runAiParagraphsRequest(imageId, modelId, paragraphCount, editorKind, getPos);
  };

  // -------------------------------------------------------------------------
  // «Вставити абзац згенерованого ШІ тексту на основі виділеного фрагмента»
  // (завдання 3б). Дзеркало генерації за фото, але джерело — виділення
  // письменника, а не картинка.
  // -------------------------------------------------------------------------

  /**
   * Редактор, у якому зараз лежить непорожнє виділення. Редакторів два (UA і
   * EN), а контекстне меню одне на всю робочу область — тож перед запитом
   * треба з'ясувати, ЗВІДКИ брати текст. Сфокусований має пріоритет: якщо
   * автор перемикався між колонками, виділення могло лишитись у кожній, і
   * правильна відповідь — та, де курсор.
   */
  const getSelectionSource = (): { editor: Editor; kind: 'ua' | 'en'; text: string; to: number } | null => {
    const candidates: { editor: Editor | null; kind: 'ua' | 'en' }[] = [
      { editor: uaEditor, kind: 'ua' },
      { editor: enEditor, kind: 'en' },
    ];
    const ordered = [...candidates].sort(
      (a, b) => Number(Boolean(b.editor?.isFocused)) - Number(Boolean(a.editor?.isFocused))
    );
    for (const candidate of ordered) {
      const editor = candidate.editor;
      if (!editor) continue;
      const { from, to } = editor.state.selection;
      if (to <= from) continue;
      // Роздільник '\n\n' між блоками — щоб модель бачила межі абзаців так
      // само, як їх бачить читач, а не суцільним рядком.
      const text = editor.state.doc.textBetween(from, to, '\n\n', ' ').trim();
      if (text) return { editor, kind: candidate.kind, text, to };
    }
    return null;
  };

  /** Чи є що передавати моделі — вмикає/вимикає пункт меню без запиту на сервер. */
  const hasUsableSelection = (): boolean => {
    const source = getSelectionSource();
    return Boolean(source && source.text.length >= 40);
  };

  /**
   * Для обговорення межа інша, ніж для генерації.
   *
   * Дописати абзац за трьома словами не можна — моделі нема від чого
   * відштовхнутись, тому там мінімум 40 знаків. А от спитати «чи не надто
   * різкий цей перехід?» можна й про півречення: у розмові автор сам
   * пояснює, що його турбує. Спільна межа зробила б одну з двох функцій
   * гіршою без причини.
   */
  const hasFragmentToDiscuss = (): boolean => {
    const source = getSelectionSource();
    return Boolean(source && source.text.length > 0);
  };

  /**
   * Передає виділене в чат. Підпис «звідки» збирається тут, а не в чаті:
   * саме редактор знає, яка глава й розділ зараз відкриті, і саме цього
   * контексту бракує в розмові, коли автор через десять реплік уже не
   * пам'ятає, про який шматок ішлося.
   */
  const discussSelectionInChat = () => {
    const source = getSelectionSource();
    if (!source || !onDiscussInChat) return;
    const chapter = book.chapters.find((c) => c.id === activeChapterId);
    const section = chapter?.sections.find((sc) => sc.id === activeSectionId);
    const where = [chapter?.title, section?.title].filter(Boolean).join(' → ');
    onDiscussInChat(source.text, where);
  };

  const [selectionAiBusy, setSelectionAiBusy] = useState<1 | 2 | 3 | null>(null);
  const [showSelectionSubmenu, setShowSelectionSubmenu] = useState(false);

  // «Озвучити фрагмент» — Pro/Ultra (server/subscriptions.ts requirePlanAtLeast),
  // адмін завжди проходить (usePlanAccess сама це враховує).
  const narrationAccess = usePlanAccess(authUser, ['pro', 'ultra', 'team']);
  const [showNarrationSubmenu, setShowNarrationSubmenu] = useState(false);
  const [narrationBusy, setNarrationBusy] = useState<NarrationLang | null>(null);
  const [narrationPlayer, setNarrationPlayer] = useState<{ audioUrl: string; label: string } | null>(null);

  /**
   * Окреме вікно набору й редагування тексту — F12 або значок у шапці
   * панелі тексту.
   *
   * БУЛО ПОВНОЕКРАННИМ РЕЖИМОМ, СТАЛО ВІКНОМ. Оверлей на весь viewport
   * розкривався криво: та сама поверхня редактора отримувала
   * `fixed inset-0 w-screen h-screen`, маючи всередині власну висоту
   * `calc(100vh - 105px)`, розраховану на місце у вкладці. Замість
   * підпирання цих двох правил одне одним поверхня тепер просто заповнює
   * плаваючу панель (`DraggablePanel`), яку автор пересуває й розтягує сам.
   *
   * Вміст вікна — ВСЯ поверхня редактора, а не її частина: текст, права
   * панель «Персонажі і сцена» з додаванням і правкою персонажів, вставка
   * зображень із бібліотеки книги. Другий екран набору не заводиться
   * навмисно — копія розійшлася б з оригіналом на першій же правці.
   *
   * Про саму клавішу: у Chrome/Firefox F12 системно зарезервований під
   * DevTools, і сторінка НЕ може заблокувати це на рівні браузера —
   * preventDefault() нижче лише ловить випадки, коли браузер таки віддає
   * подію сторінці. Кнопка в шапці — надійний шлях у будь-якому разі.
   *
   * Це й далі НЕ Fullscreen API (`document.requestFullscreen`): той вимагає
   * жесту користувача під кожен виклик і виходить по Escape, що суперечило б
   * «вихід теж за F12».
   */
  // usePersistentState, а не useState: письменник, який щоразу відкриває
  // книгу у вікні набору, не повинен щоразу тиснути F12 наново — той самий
  // принцип, що вже діє для showLeftTree/showRightPanel вище.
  //
  // Ключі сховища лишились зі старою назвою (`…fullscreenMode`,
  // `…focusZoom`) свідомо: їх уже містять браузери авторів, і
  // перейменування мовчки скинуло б збережений стан у всіх.
  const [isFocusWindow, setIsFocusWindow] = usePersistentState<boolean>('nova_editor_fullscreenMode', false);
  const focusRootRef = useRef<HTMLDivElement>(null);

  /**
   * Масштаб сторінки у фулскріні (1.0–1.6, крок 0.1). Це НЕ зміна фізичної
   * ширини сторінки (`widthMm`, від якої залежить друкарськи точна
   * пагінація/експорт) — суто верхня межа CSS-масштабу в usePageScale.ts,
   * який і так уже стискає сторінку на вузьких екранах; тут лише
   * дозволено те саме масштабування піти вище 1.0, коли розтягнуте вікно
   * набору на широкому моніторі лишає порожнє тло навколо друкарськи
   * вузької сторінки. Поза вікном PageColumn/PageRuler завжди отримують 1 —
   * значення звідси не впливає на звичайний режим редагування.
   */
  const [focusZoom, setFocusZoom] = usePersistentState<number>('nova_editor_fullscreenZoom', 1);
  // Масштаб аркуша у вкладці: той самий механізм, що й focusZoom у вікні F12 —
  // піднімає/опускає стелю scale() у usePageScale. Значення — PAGE_ZOOM_PRESETS,
  // «Свій %» — довільне число 20–200.
  const [editorZoom, setEditorZoom] = usePersistentState<number>('nova_editor_pageZoom', 100);
  /**
   * «Авто» — вміщати аркуш у панель (стара поведінка, де показаний відсоток
   * був лише стелею). Вимкнено = чесний зум: `100 %` це рівно 100 %, а якщо
   * аркуш ширший за панель — панель прокручується, а не стискає аркуш.
   * Докладніше — usePageScale.ts.
   */
  const [zoomToFit, setZoomToFit] = usePersistentState<boolean>('nova_editor_pageZoomFit', false);
  /** Той самий режим для обох компонентів аркуша (колонка й лінійка) — вони МУСЯТЬ мати однаковий масштаб. */
  /**
   * Телефон: аркуш A5 у «чесних» 100 % — це ~560 px при екрані 390 px, тож
   * текст обрізався зліва/справа й прокручувався вбік. На телефоні аркуш
   * завжди вміщається в ширину (вибраний відсоток лишається стелею), а
   * лінійки (мм) не показуються: на такій ширині вони лише крадуть місце.
   */
  const isMobile = useIsMobile();
  const pageScaleMode: PageScaleMode = (zoomToFit || isMobile) && !isFocusWindow ? 'fit' : 'zoom';
  const pageZoomFactor = isFocusWindow ? focusZoom : editorZoom / 100;
  const [customEditorZoom, setCustomEditorZoom] = useState<string>('');
  // Показ лінійки (горизонтальної й вертикальної) над/збоку від аркуша —
  // перемикач на панелі поруч, як просив власник; за замовчуванням увімкнено,
  // бо лінійка й раніше завжди була видима без окремого перемикача.
  const [rulerVisible, setRulerVisible] = usePersistentState<boolean>('nova_editor_rulerVisible', true);
  const showRulers = rulerVisible && !isMobile;

  // --- Теги-вставки (з Бази знань): вставити / сховати / перейти ---
  const [tagsHidden, setTagsHidden] = usePersistentState<boolean>('nova_editor_hideTags', false);
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [tagMenuAnchor, setTagMenuAnchor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pendingTagFocus, setPendingTagFocus] = useState<string | null>(null);
  const tagMenuBtnRef = useRef<HTMLButtonElement>(null);

  const bookTags: BookTag[] = collectBookTags(book);

  /** «+ Тега»: вставляє власний абзац «тега: назва» і виділяє «назва» для набору. */
  const handleInsertTag = () => {
    const editor = editorLanguageMode === 'en' ? enEditor : uaEditor;
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent([{ type: 'paragraph', content: [{ type: 'text', text: 'тега: назва' }] }])
      .run();
    const to = editor.state.selection.to;
    const from = to - 'назва'.length;
    if (from >= 0) editor.commands.setTextSelection({ from, to });
  };

  /** Скролує до тегу в поточному документі й підсвічує його на півтори секунди. */
  const focusTagInEditor = (name: string) => {
    const root = focusRootRef.current;
    if (!root) return;
    const wanted = `тега: ${name}`;
    const el = Array.from(root.querySelectorAll<HTMLElement>('.nova-chapter-tag')).find(
      (node) => (node.textContent || '').trim() === wanted
    );
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.style.outline = '2px solid #34d399';
    el.style.borderRadius = '2px';
    window.setTimeout(() => {
      el.style.outline = '';
      el.style.borderRadius = '';
    }, 1800);
  };

  const openTagMenu = () => {
    const rect = tagMenuBtnRef.current?.getBoundingClientRect();
    // Кнопка живе в плаваючому блоці (запис #235), і блок може стояти внизу
    // екрана: тоді меню відкривається вгору, а не за край вікна.
    const below = (rect?.bottom ?? 120) + 6;
    const y =
      rect && window.innerHeight - below < 260
        ? Math.max(8, rect.top - Math.min(window.innerHeight * 0.6, 420) - 6)
        : below;
    setTagMenuAnchor({ x: Math.max(8, Math.min(rect?.left ?? 80, window.innerWidth - 340)), y });
    setTagMenuOpen(true);
  };

  const handleGoToTag = (tag: BookTag) => {
    setTagMenuOpen(false);
    if (tag.sectionId === activeSection?.id) {
      window.setTimeout(() => focusTagInEditor(tag.name), 30);
    } else {
      setPendingTagFocus(tag.name);
      onSelectSection(tag.chapterId, tag.sectionId);
    }
  };

  useEffect(() => {
    if (!pendingTagFocus) return;
    const name = pendingTagFocus;
    const timer = window.setTimeout(() => {
      focusTagInEditor(name);
      setPendingTagFocus(null);
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTagFocus, activeSection?.id]);
  const adjustFocusZoom = (delta: number) => {
    setFocusZoom((v) => Math.round(Math.min(1.6, Math.max(1, v + delta)) * 10) / 10);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F12') {
        e.preventDefault();
        setIsFocusWindow((v) => !v);
        return;
      }
      // Escape — ДОДАТКОВИЙ вихід, лише вихід (не тогл і не вхід). F12 у
      // Chrome/Firefox зарезервований під DevTools і не завжди доходить до
      // сторінки (застереження із запису #39) — Escape лишається робочим
      // запасним шляхом навіть тоді, коли браузер забрав F12 собі.
      if (e.key === 'Escape' && isFocusWindow) {
        setIsFocusWindow(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFocusWindow]);

  /**
   * Перехід між «розривами сторінок» (PaginationPlugin.ts малює їх як
   * `[data-nova-pagebreak]` прямо в тексті) — маленькі стрілочки збоку в
   * повноекранному режимі. getBoundingClientRect().top — навмисно
   * відносно viewport, а не якогось конкретного контейнера прокрутки:
   * scrollIntoView() сам знайде правильний скрол-контекст, навіть
   * вкладений, тож не треба здогадуватись, який саме елемент прокручується.
   */
  const jumpToPageBreak = (direction: 1 | -1) => {
    const root = focusRootRef.current;
    if (!root) return;
    const breaks = Array.from(root.querySelectorAll<HTMLElement>('[data-nova-pagebreak]'));
    if (breaks.length === 0) return;
    const threshold = 60; // px — щоб клік не «застрягав» на розриві, який уже майже у видимій зоні
    const target =
      direction === 1
        ? breaks.find((el) => el.getBoundingClientRect().top > threshold)
        : [...breaks].reverse().find((el) => el.getBoundingClientRect().top < -threshold);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /**
   * Індикатор прогресу сторінки в повноекранному режимі: «Сторінка N з M»
   * — та сама техніка, що й jumpToPageBreak (getBoundingClientRect().top
   * відносно viewport), тільки тепер рахуємо, скільки розривів вже
   * «проскрольовано» повз верх екрана. Слухач на document у
   * capture-фазі, бо не важливо, який саме вкладений контейнер насправді скролиться.
   */
  const [pageProgress, setPageProgress] = useState<{ current: number; total: number }>({ current: 1, total: 1 });

  useEffect(() => {
    if (!isFocusWindow) return;
    const root = focusRootRef.current;
    if (!root) return;

    const recomputePageProgress = () => {
      const breaks = Array.from(root.querySelectorAll<HTMLElement>('[data-nova-pagebreak]'));
      const total = breaks.length + 1;
      const passed = breaks.filter((el) => el.getBoundingClientRect().top < 120).length;
      setPageProgress({ current: Math.min(passed + 1, total), total });
    };

    recomputePageProgress();
    window.addEventListener('scroll', recomputePageProgress, true);
    window.addEventListener('resize', recomputePageProgress);
    return () => {
      window.removeEventListener('scroll', recomputePageProgress, true);
      window.removeEventListener('resize', recomputePageProgress);
    };
  }, [isFocusWindow]);

  /**
   * Таймер спринту письма — не блокує редагування, лише рахує час і
   * скільки слів написано за сесію (activeSection.wordCount на старті
   * проти зараз — той самий лічильник, що вже показаний у статус-барі
   * редактора, тож не потрібен окремий підрахунок символів).
   */
  const [sprintDurationMin, setSprintDurationMin] = useState(25);
  const [sprintEndAt, setSprintEndAt] = useState<number | null>(null);
  const [sprintStartWords, setSprintStartWords] = useState(0);
  const [sprintNow, setSprintNow] = useState(() => Date.now());
  const [showSprintMenu, setShowSprintMenu] = useState(false);
  const [sprintToast, setSprintToast] = useState<string | null>(null);

  useEffect(() => {
    if (!sprintEndAt) return;
    const interval = window.setInterval(() => setSprintNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [sprintEndAt]);

  useEffect(() => {
    if (!sprintEndAt || sprintNow < sprintEndAt) return;
    const wordsWritten = Math.max(0, (activeSection?.wordCount || 0) - sprintStartWords);
    setSprintToast(t('editor.sprintDoneToast', { n: wordsWritten }));
    setTimeout(() => setSprintToast(null), 6000);
    setSprintEndAt(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprintNow, sprintEndAt]);

  const formatSprintTime = (totalSeconds: number) => {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const sprintRemainingSec = sprintEndAt ? Math.max(0, Math.round((sprintEndAt - sprintNow) / 1000)) : 0;
  const sprintWordsWritten = sprintEndAt ? Math.max(0, (activeSection?.wordCount || 0) - sprintStartWords) : 0;

  const startSprint = (minutes: number) => {
    setSprintDurationMin(minutes);
    setSprintStartWords(activeSection?.wordCount || 0);
    setSprintEndAt(Date.now() + minutes * 60 * 1000);
    setSprintNow(Date.now());
    setShowSprintMenu(false);
  };

  const stopSprint = () => {
    setSprintEndAt(null);
    setShowSprintMenu(false);
  };

  // Кнопка озвучення прямо на панелі — та сама функція, що раніше жила
  // лише в контекстному меню (правий клік → «Озвучити»). Live-редагування
  // не мало жодного способу почути виділений фрагмент одним кліком, не
  // відриваючись від клавіатури під праву кнопку миші.
  const [showNarrationToolbarMenu, setShowNarrationToolbarMenu] = useState(false);

  /**
   * Автосховання панелі інструментів у фулскріні — «режим без
   * відволікань» ховає тулбар після паузи в активності (рух миші/клавіші)
   * і одразу показує його назад при першому ж русі чи натисканні. Свідома
   * обережність: НЕ ховаємо, поки відкритий будь-який попап цієї самої
   * панелі (вибір тривалості спринту, вибір мови озвучення) чи поки фокус
   * стоїть на елементі керування (select/input/textarea/button) — інакше
   * тулбар зник би просто під час використання власного випадаючого
   * списку. Поза фулскріном стан завжди false: ця сама функція
   * рендериться і в звичайному режимі, де автосховання не потрібне.
   */
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const toolbarHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Плаваючий блок інструментів (запис #235). `mainAreaRef` — поле тексту:
   * до його країв блок прилипає. `toolReserve` — скільки місця поле
   * звільняє під прилиплим блоком, щоб той не накривав текст.
   * `formatTarget` — до якої колонки розвороту UA | EN застосовується
   * форматування з блока; сам стежить за курсором (фокусом редактора).
   */
  const mainAreaRef = useRef<HTMLElement>(null);
  const [toolReserve, setToolReserve] = useState({ top: 0, bottom: 0, left: 0, right: 0 });
  const [formatTarget, setFormatTarget] = useState<'ua' | 'en'>('ua');
  useEffect(() => {
    if (!uaEditor || !enEditor) return;
    const onUa = () => setFormatTarget('ua');
    const onEn = () => setFormatTarget('en');
    uaEditor.on('focus', onUa);
    enEditor.on('focus', onEn);
    return () => {
      uaEditor.off('focus', onUa);
      enEditor.off('focus', onEn);
    };
  }, [uaEditor, enEditor]);

  const insertFromPanel = usePanelCursor(uaEditor, enEditor,
    JSON.stringify([book.id, activeChapter?.id, activeSection?.id]), editorLanguageMode,
    !isReader && !!activeSection);
  const panelTarget = isReader || !activeSection ? null : {
    en: uiLang === 'en',
    insert(text: string, marked = false) {
      if (!insertFromPanel(text, marked)) return false;
      if (window.matchMedia('(max-width: 1023px)').matches) setShowRightPanel(false);
      return true;
    },
  };

  useEffect(() => {
    if (!isFocusWindow) {
      setToolbarHidden(false);
      return;
    }
    const HIDE_DELAY_MS = 3000;

    const clearHideTimer = () => {
      if (toolbarHideTimerRef.current) {
        clearTimeout(toolbarHideTimerRef.current);
        toolbarHideTimerRef.current = null;
      }
    };

    const scheduleHide = () => {
      clearHideTimer();
      toolbarHideTimerRef.current = setTimeout(() => {
        const active = document.activeElement;
        const isFormControl =
          active instanceof HTMLElement && ['SELECT', 'INPUT', 'TEXTAREA', 'BUTTON'].includes(active.tagName);
        if (showSprintMenu || showNarrationToolbarMenu || isFormControl) return;
        setToolbarHidden(true);
      }, HIDE_DELAY_MS);
    };

    const showAndReschedule = () => {
      setToolbarHidden(false);
      scheduleHide();
    };

    showAndReschedule();
    window.addEventListener('mousemove', showAndReschedule);
    window.addEventListener('keydown', showAndReschedule);
    return () => {
      clearHideTimer();
      window.removeEventListener('mousemove', showAndReschedule);
      window.removeEventListener('keydown', showAndReschedule);
    };
  }, [isFocusWindow, showSprintMenu, showNarrationToolbarMenu]);

  /**
   * Озвучує виділений фрагмент (абзац або навіть одне слово — та сама межа
   * «будь-яке непорожнє виділення», що й для обговорення в чаті, а не 40
   * символів генерації абзаців: людина хоче почути слово так само, як
   * спитати про нього).
   */
  const narrateSelection = async (lang: NarrationLang) => {
    const source = getSelectionSource();
    if (!source) {
      // Раніше — тихий no-op: у контекстному меню кнопка й так недоступна
      // без виділення. Тепер ця сама функція викликається і з кнопки на
      // панелі інструментів, де такого запобіжника нема, тож людині
      // потрібно бачити, чому нічого не відбулось.
      setAiEngineToast(t('editor.narrationNoSelection'));
      setTimeout(() => setAiEngineToast(null), 4000);
      return;
    }
    if (!narrationAccess.hasAccess) {
      setAiEngineToast(t('editor.narrationPlanRequired'));
      setTimeout(() => setAiEngineToast(null), 5000);
      return;
    }
    const chapter = book.chapters.find((c) => c.id === activeChapterId);
    const section = chapter?.sections.find((sc) => sc.id === activeSectionId);
    const where = [chapter?.title, section?.title].filter(Boolean).join(' → ');

    setNarrationBusy(lang);
    try {
      const result = await synthesizeNarration({
        text: source.text,
        lang,
        scope: 'selection',
        bookId: book.id,
        chapterId: chapter?.id,
        sectionId: section?.id,
      });
      setNarrationPlayer({ audioUrl: result.audioUrl, label: where || t('editor.narrationFragmentLabel') });
    } catch (err) {
      const message = err instanceof NarrationClientError ? err.message : t('editor.narrationFailed');
      setAiEngineToast(message);
      setTimeout(() => setAiEngineToast(null), 6000);
    } finally {
      setNarrationBusy(null);
    }
  };

  // Список моделей потрібен уже на першому рендері панелі (випадаючий вибір
  // LLM), а не лише в мить генерації — тож тягнемо його одразу при відкритті
  // розділу. ensureAiCoreModels сам кешує: другий виклик мережу не чіпає.
  useEffect(() => {
    void ensureAiCoreModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Порожнє значення — це не «нічого не обрано», а окремий робочий стан:
   * «хай вирішує адміністратор». Саме його сервер трактує як дозвіл узяти
   * модель із прив'язки модуля (server/coreModuleModels.ts), тож підставляти
   * сюди першу-ліпшу доступну модель не можна — це мовчки відібрало б у
   * адміна керування.
   */
  const effectiveAiModelId = book.preferredAiModelId || '';

  /**
   * Текст, що йде ОДРАЗУ ПІСЛЯ виділення, — той самий контекст, який промпт
   * за фото бере з абзацу-сусіда: без нього вставка ризикує суперечити
   * наступному абзацу або дослівно його повторити.
   */
  const getTextAfterSelection = (editor: Editor, to: number): string => {
    const $to = editor.state.doc.resolve(to);
    const blockEnd = $to.depth > 0 ? $to.after(1) : to;
    const tail = editor.state.doc.textBetween(blockEnd, Math.min(blockEnd + 900, editor.state.doc.content.size), '\n\n', ' ');
    return tail.trim();
  };

  const runSelectionParagraphs = async (paragraphCount: 1 | 2 | 3) => {
    const source = getSelectionSource();
    if (!source) {
      setAiEngineToast(t('editor.selectionAiNoSelection'));
      setTimeout(() => setAiEngineToast(null), 4000);
      return;
    }

    const models = await ensureAiCoreModels();
    const modelId =
      book.preferredAiModelId || models.find((m) => m.engine === 'gemini')?.id || 'gemini-3.7-flash';

    setSelectionAiBusy(paragraphCount);
    try {
      const res = await fetch('/api/ai/generate-paragraphs-from-selection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          selection: source.text,
          modelId,
          paragraphCount,
          language: source.kind === 'en' ? 'en' : 'uk',
          bookTitle: book.title,
          genre: book.genre,
          chapterTitle: activeChapter?.title,
          bookId: book.id,
          contextAfter: getTextAfterSelection(source.editor, source.to),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAiEngineToast(String(data?.error || t('editor.selectionAiFailed')));
        setTimeout(() => setAiEngineToast(null), 6000);
        return;
      }
      const text = String(data.text || '').trim();
      if (!text) {
        setAiEngineToast(t('editor.selectionAiFailed'));
        setTimeout(() => setAiEngineToast(null), 4000);
        return;
      }

      // Вставляємо ПІСЛЯ блоку, у якому закінчується виділення: «AI-чернетка»
      // — вузол рівня документа, і вставка всередину абзацу розірвала б його
      // навпіл замість того, щоб лягти окремим блоком під виділеним місцем.
      const $to = source.editor.state.doc.resolve(source.to);
      const insertAt = $to.depth > 0 ? $to.after(1) : source.to;
      const snippet = aiDraftText(text);
      source.editor.chain().focus().insertContentAt(insertAt, markerSnippetToNodes(snippet)).run();
    } catch {
      setAiEngineToast(t('editor.selectionAiFailed'));
      setTimeout(() => setAiEngineToast(null), 4000);
    } finally {
      setSelectionAiBusy(null);
    }
  };

  /**
   * Відкриває AI-коуча (CoachModal.tsx) — з кнопки тулбару «AI Асистент»
   * АБО зі значка ✦, що з'являється біля виділення (coachPill вище).
   * Якщо нічого не виділено, кнопка тулбару працює на всю поточну сцену
   * (activeSection.content) — так само, як «Аналізувати сцену» в панелі
   * «Персонажі і сцена», а не блокується мовчки.
   */
  const openCoachWithSelection = (isEn = false) => {
    const source = getSelectionSource();
    const editor = source?.editor || (isEn ? enEditor : uaEditor);
    if (!editor) return;
    const fallbackText = isEn ? activeSection?.contentEn || '' : activeSection?.content || '';
    const text = source?.text || fallbackText.replace(/\[[^\]]*\]/g, ' ').trim();
    if (!text) return;
    coachSourceRef.current = { editor, to: source ? source.to : editor.state.doc.content.size };
    setCoachSeed({
      text,
      kind: source ? source.kind : isEn ? 'en' : 'ua',
      sceneText: fallbackText.replace(/\[[^\]]*\]/g, ' '),
      sceneTitle: activeSection?.title,
      chapterTitle: activeChapter?.title,
    });
    setCoachPill(null);
    setCoachOpen(true);
  };

  /**
   * Вставляє (можливо, відредагований автором) текст із CoachModal назад у
   * розділ — дослівно той самий шлях, що й runSelectionParagraphs вище:
   * маркер [AI-DRAFT]…[/AI-DRAFT] одразу після блоку, де було виділення чи
   * курсор у момент відкриття коуча. Блок інтерактивний (прийняти/
   * відхилити) — nova-ai-draft, AiDraftBlockNode.tsx.
   */
  const insertCoachTextToBook = (text: string) => {
    const src = coachSourceRef.current;
    const editor = src?.editor || uaEditor;
    if (!editor) return;
    const pos = Math.min(src?.to ?? editor.state.doc.content.size, editor.state.doc.content.size);
    const $to = editor.state.doc.resolve(pos);
    const insertAt = $to.depth > 0 ? $to.after(1) : pos;
    const snippet = aiDraftText(text);
    editor.chain().focus().insertContentAt(insertAt, markerSnippetToNodes(snippet)).run();
  };

  // Закриває меню/пікер AI-тексту за фото при кліку/Esc поза ним.
  useEffect(() => {
    if (!aiImageMenu && !aiEnginePicker) return;
    const close = () => {
      setAiImageMenu(null);
      setAiEnginePicker(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [aiImageMenu, aiEnginePicker]);

  /** Пише зміну поля (від перетягування лінійки PageRuler.tsx) напряму в те саме поле, що редагує «Верстка & Поля». */
  const handleChangeMargins = (patch: { insideMm?: number; outsideMm?: number }) => {
    onUpdateBook({
      ...book,
      layoutConfig: {
        ...book.layoutConfig,
        margins: { ...book.layoutConfig.margins, ...patch },
      },
    });
  };

  /**
   * Змінює формат аркуша просто з редактора — те саме поле, що редагує
   * «Верстка & Поля», тож обидва місця лишаються синхронними без окремого
   * стану (той самий підхід, що й у handleChangeMargins вище).
   */
  const handleChangePageFormat = (presetId: string) => {
    const preset = PAGE_FORMAT_QUICK_OPTIONS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdateBook(
      {
        ...book,
        layoutConfig: {
          ...book.layoutConfig,
          formatPreset: preset.id,
          pageWidthMm: preset.widthMm,
          pageHeightMm: preset.heightMm,
        },
      },
      'Зміна формату верстки',
      `Формат аркуша змінено на ${t(preset.labelKey)} (з редактора)`
    );
  };

  /**
   * Крива головного героя (HeroArcPanel) — правки прилітають на кожен
   * штрих повзунка чи символ у textarea, тож без логу, як і решта
   * дрібних правок сцени вище (title/location/conflict): один запис в
   * журнал змін на слово геть засмітив би його.
   */
  const handleUpdateHeroArc = (next: HeroArcState) => {
    onUpdateBook({ ...book, heroArc: next });
  };

  /** Шрифти, які користувач довантажив з Google Fonts (живуть у книзі). */
  const customFonts = book.layoutConfig.customFonts ?? [];

  /**
   * Підключаємо таблиці стилів довантажених шрифтів при кожному відкритті
   * книги — інакше після перезавантаження сторінки збережений вибір шрифту
   * вказував би на гарнітуру, якої в документі немає.
   */
  useEffect(() => {
    customFonts.forEach((f) => {
      if (document.querySelector(`link[data-nova-font="${f.family}"]`)) return;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = f.href;
      link.dataset.novaFont = f.family;
      document.head.appendChild(link);
    });
  }, [customFonts]);

  /**
   * Геометрія абзацу для ЕКРАНА — з тих самих полів `layoutConfig.typography`,
   * які читають друкарські рушії (utils/typography.ts). Доти кегль тут був
   * `fontSizePt * 1.3` px замість `* 96/72`, а абзацний відступ і відбивка
   * брались із `index.css` жорстко — тобто налаштування «Верстка & Поля» в
   * канві не діяли взагалі, і рядки лягали не так, як у книзі.
   */
  const paragraphGeometry = resolveParagraphGeometry(book.layoutConfig);

  /** Поточний CSS-стек шрифту основного тексту — спільний для UA та EN,
   *  тому англійське вікно завжди повторює вибір, зроблений в українському. */
  const manuscriptFontStack = bodyFontStack(
    book.layoutConfig.typography.bodyFont,
    customFonts.some((f) => f.family === book.layoutConfig.typography.bodyFont)
  );

  /**
   * Спільний стиль тексту рукопису для всіх п'яти місць, де він рендериться
   * (UA/EN, одне вікно й паралельний режим): кегль, інтерліньяж і абзацна
   * геометрія. `as React.CSSProperties` — бо CSS-змінні (`--para-indent`
   * тощо) у типах React не описані, хоч браузер їх приймає й успадковує
   * всередину `.ProseMirror`.
   */
  const manuscriptTextStyle = {
    fontFamily: manuscriptFontStack,
    fontSize: `${paragraphGeometry.fontSizePx}px`,
    lineHeight: paragraphGeometry.lineHeight,
    ...paragraphCssVars(paragraphGeometry),
  } as React.CSSProperties;

  const handleInstallFont = (font: CustomFont) => {
    onUpdateBook(
      {
        ...book,
        layoutConfig: {
          ...book.layoutConfig,
          customFonts: [...customFonts, font],
          typography: { ...book.layoutConfig.typography, bodyFont: font.family },
        },
      },
      'Підключено новий шрифт',
      `${font.family} (Google Fonts)`
    );
  };

  const handleRemoveFont = (family: string) => {
    const rest = customFonts.filter((f) => f.family !== family);
    onUpdateBook({
      ...book,
      layoutConfig: {
        ...book.layoutConfig,
        customFonts: rest,
        // Якщо видаляють саме той шрифт, яким набрано книгу — повертаємось
        // до вбудованого, щоб текст не лишився без гарнітури.
        typography: {
          ...book.layoutConfig.typography,
          bodyFont:
            book.layoutConfig.typography.bodyFont === family
              ? 'Literata'
              : book.layoutConfig.typography.bodyFont,
        },
      },
    });
  };

  /**
   * Панель форматування всередині вікна тексту.
   *
   * Вибір шрифту в списку застосовується лише до виділеного мишкою
   * фрагмента тексту (обгортає його маркером `[FONT="…"]`, який
   * renderFontMarkers у utils/helpers.ts розгортає при експорті) — а не
   * до всієї глави чи книги. Базовий шрифт книги (`typography.bodyFont`)
   * і надалі можна поміняти в LayoutView («Верстка & Поля»).
   *
   * Жирність і нахил діють на виділений фрагмент і кладуть у текст
   * markdown-маркери, бо контент розділу зберігається як простий рядок.
   */
  /**
   * Перемикач лінійки (мм) — одна й та сама кнопка в кожному режимі
   * перегляду (UA-соло, Паралельно UA/EN, EN-соло, відкріплений переклад):
   * `rulerVisible` — один спільний стан, тож перемикання з будь-якого
   * місця вмикає/вимикає обидві лінійки (горизонтальну й вертикальну)
   * скрізь одразу.
   */
  const renderRulerToggle = () => isMobile ? null : (
    <button
      type="button"
      onClick={() => setRulerVisible((v) => !v)}
      className={`p-1.5 rounded-lg border transition-colors shrink-0 ${
        rulerVisible
          ? 'bg-slate-900 border-slate-700 [color:var(--sun-acc)]'
          : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
      }`}
      title={rulerVisible ? t('editor.rulerToggleHide') : t('editor.rulerToggleShow')}
    >
      <Ruler className="w-3.5 h-3.5" />
    </button>
  );

  const renderFormatToolbar = (isEn: boolean, inline = false) => (
    <div
      style={sunVars}
      // `inline` — у горизонтальному блоці інструментів кнопки течуть одним
      // потоком із рештою блока (display: contents), а не окремим рядком.
      className={inline ? 'contents' : `flex items-center gap-1.5 min-w-0 max-w-full flex-wrap transition-opacity duration-300 ${
        isFocusWindow && toolbarHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Вкладки «Текст»/«AI Асистент» — див. коментар біля formatTabFor:
          лише перегрупування наявних елементів, обидві групи лишаються
          повністю функціональними, тогл керує тільки видимістю (`contents`
          не ламає flex-розкладку сусідів, `hidden` прибирає з потоку). */}
      <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-950 border border-slate-800 mr-1">
        {(['text', 'ai'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setFormatTabFor((cur) => ({ ...cur, [isEn ? 'en' : 'ua']: tab }))}
            className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              formatTabFor[isEn ? 'en' : 'ua'] === tab
                ? '[background-color:var(--sun-acc)] text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tab === 'text' ? t('editor.formatTabText') : t('editor.formatTabAi')}
          </button>
        ))}
      </div>

      <div className={formatTabFor[isEn ? 'en' : 'ua'] === 'text' ? 'contents' : 'hidden'}>
      {/* `value` — гарнітура ВИДІЛЕНОГО фрагмента, а не шрифт книги: цей
          список керує саме фрагментом (див. коментар до
          uaSelectedFontFamily вище). Коли у фрагмента власного шрифту
          немає, показуємо порожню службову позицію, а не назву шрифту
          книги — інакше та гарнітура ставала невибірною (DOM-значення не
          мінялось → onChange не спрацьовував). */}
      <select
        value={(isEn ? enSelectedFontFamily : uaSelectedFontFamily) ?? ''}
        onChange={(e) => {
          const value = e.target.value;
          if (!value) return;
          // Остання позиція списку — не шрифт, а команда «додати шрифт».
          if (value === ADD_FONT_OPTION) {
            setShowFontModal(true);
            return;
          }
          // Гарнітура застосовується лише до виділеного мишкою фрагмента,
          // а не до всієї глави. Якщо нічого не виділено — підказуємо чому
          // нічого не відбулось замість мовчазного застосування до всього.
          const applied = applyFontToSelection(value, isEn);
          if (!applied) setFontSelectHint(t('editor.bodyFontNoSelection'));
        }}
        disabled={isReader}
        className="px-2.5 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-sm text-slate-200 outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-[160px] max-w-[200px]"
        style={{
          fontFamily: (isEn ? enSelectedFontFamily : uaSelectedFontFamily)
            ? `"${isEn ? enSelectedFontFamily : uaSelectedFontFamily}", Georgia, serif`
            : manuscriptFontStack,
        }}
        title={t('editor.bodyFontTitle')}
        aria-label={t('editor.bodyFontTitle')}
      >
        <option value="" disabled className="bg-slate-900 text-slate-400 text-base">
          {t('editor.bodyFontPlaceholder')}
        </option>
        {BODY_FONT_OPTIONS.map((f) => (
          <option
            key={f.value}
            value={f.value}
            className="bg-slate-900 text-slate-100 text-base"
            style={{ fontFamily: bodyFontStack(f.value) }}
          >
            {t(f.labelKey)}
          </option>
        ))}
        {customFonts.length > 0 && (
          <optgroup label={t('editor.fontGroupCustom')}>
            {customFonts.map((f) => (
              <option
                key={f.family}
                value={f.family}
                className="bg-slate-900 text-slate-100 text-base"
                style={{ fontFamily: `"${f.family}", Georgia, serif` }}
              >
                {f.family}
              </option>
            ))}
          </optgroup>
        )}
        <option value={ADD_FONT_OPTION} className="bg-slate-900 [color:var(--sun-soft)] text-base">
          ⬇ {t('editor.fontAddOption')}
        </option>
      </select>

      <input
        type="number"
        list="nova-font-size-presets"
        placeholder={t('editor.fontSizePlaceholder')}
        disabled={isReader}
        onChange={(e) => {
          const value = Number(e.target.value);
          if (!value) return;
          const applied = applyFontSizeToSelection(value, isEn);
          if (!applied) setFontSelectHint(t('editor.fontSizeNoSelection'));
        }}
        className="w-16 px-1.5 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-sm text-slate-200 outline-none disabled:opacity-50 disabled:cursor-not-allowed"
        title={t('editor.fontSizeTitle')}
        aria-label={t('editor.fontSizeTitle')}
      />
      <datalist id="nova-font-size-presets">
        {[8, 9, 10, 12, 14, 16, 18, 20, 22, 26, 28, 32, 40, 48, 52, 64].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => wrapSelection('**', t('editor.boldPlaceholder'), isEn)}
        disabled={isReader}
        className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        title={t('editor.boldTitle')}
        aria-label={t('editor.boldTitle')}
      >
        <Bold className="w-3.5 h-3.5" />
      </button>
      <button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => wrapSelection('*', t('editor.italicPlaceholder'), isEn)}
        disabled={isReader}
        className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        title={t('editor.italicTitle')}
        aria-label={t('editor.italicTitle')}
      >
        <Italic className="w-3.5 h-3.5" />
      </button>

      {/* Colors — колір символів виділеного фрагмента, [COLOR="…"]…[/COLOR]. */}
      <div className="relative">
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const key = isEn ? 'en' : 'ua';
            setHighlightPickerOpenFor(null);
            setColorPickerOpenFor((cur) => (cur === key ? null : key));
          }}
          disabled={isReader}
          className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          title={t('editor.textColorTitle')}
          aria-label={t('editor.textColorTitle')}
        >
          <Palette className="w-3.5 h-3.5" />
        </button>
        {colorPickerOpenFor === (isEn ? 'en' : 'ua') && (
          <div
            style={sunVars}
            className="glass-panel absolute z-50 top-full left-0 mt-1 p-2 rounded-xl bg-slate-900 border border-slate-800 shadow-2xl grid grid-cols-6 gap-1.5 w-[164px]"
          >
            {TEXT_COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const applied = applyTextColorToSelection(c, isEn);
                  if (!applied) setFontSelectHint(t('editor.textColorNoSelection'));
                  setColorPickerOpenFor(null);
                }}
                title={c}
                aria-label={c}
                className="w-5 h-5 rounded-full border border-white/20 hover:scale-110 transition-transform"
                style={{ backgroundColor: c }}
              />
            ))}
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                applyTextColorToSelection(null, isEn);
                setColorPickerOpenFor(null);
              }}
              title={t('editor.textColorNone')}
              aria-label={t('editor.textColorNone')}
              className="col-span-6 mt-1 flex items-center justify-center gap-1 py-1 rounded-md text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Ban className="w-3 h-3" /> {t('editor.textColorNone')}
            </button>
          </div>
        )}
      </div>

      {/* Highlight — колір підсвітки фону виділеного фрагмента, [HL="…"]…[/HL]. */}
      <div className="relative">
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const key = isEn ? 'en' : 'ua';
            setColorPickerOpenFor(null);
            setHighlightPickerOpenFor((cur) => (cur === key ? null : key));
          }}
          disabled={isReader}
          className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          title={t('editor.highlightTitle')}
          aria-label={t('editor.highlightTitle')}
        >
          <Highlighter className="w-3.5 h-3.5" />
        </button>
        {highlightPickerOpenFor === (isEn ? 'en' : 'ua') && (
          <div
            style={sunVars}
            className="glass-panel absolute z-50 top-full left-0 mt-1 p-2 rounded-xl bg-slate-900 border border-slate-800 shadow-2xl grid grid-cols-6 gap-1.5 w-[164px]"
          >
            {HIGHLIGHT_SWATCHES.map((c) => (
              <button
                key={c}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const applied = applyHighlightToSelection(c, isEn);
                  if (!applied) setFontSelectHint(t('editor.highlightNoSelection'));
                  setHighlightPickerOpenFor(null);
                }}
                title={c}
                aria-label={c}
                className="w-5 h-5 rounded-full border border-black/10 hover:scale-110 transition-transform"
                style={{ backgroundColor: c }}
              />
            ))}
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                applyHighlightToSelection(null, isEn);
                setHighlightPickerOpenFor(null);
              }}
              title={t('editor.highlightNone')}
              aria-label={t('editor.highlightNone')}
              className="col-span-6 mt-1 flex items-center justify-center gap-1 py-1 rounded-md text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Ban className="w-3 h-3" /> {t('editor.highlightNone')}
            </button>
          </div>
        )}
      </div>

      {/* Link — посилання на виділеному фрагменті, [LINK="…"]…[/LINK]. */}
      <div className="relative">
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const key = isEn ? 'en' : 'ua';
            setColorPickerOpenFor(null);
            setHighlightPickerOpenFor(null);
            setLinkInputValue('');
            setLinkPickerOpenFor((cur) => (cur === key ? null : key));
          }}
          disabled={isReader}
          className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          title={t('editor.linkTitle')}
          aria-label={t('editor.linkTitle')}
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>
        {linkPickerOpenFor === (isEn ? 'en' : 'ua') && (
          <div
            style={sunVars}
            className="glass-panel absolute z-50 top-full left-0 mt-1 p-2 rounded-xl bg-slate-900 border border-slate-800 shadow-2xl w-[220px] flex flex-col gap-1.5"
          >
            <input
              type="text"
              value={linkInputValue}
              onChange={(e) => setLinkInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const applied = applyLinkToSelection(linkInputValue, isEn);
                  if (!applied) setFontSelectHint(t('editor.linkNoSelection'));
                  setLinkPickerOpenFor(null);
                }
                if (e.key === 'Escape') setLinkPickerOpenFor(null);
              }}
              placeholder="https://…"
              autoFocus
              className="w-full px-2 py-1 rounded-md bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
            <div className="flex gap-1.5">
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const applied = applyLinkToSelection(linkInputValue, isEn);
                  if (!applied) setFontSelectHint(t('editor.linkNoSelection'));
                  setLinkPickerOpenFor(null);
                }}
                className="flex-1 py-1 rounded-md text-[10px] font-medium text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 transition-colors"
              >
                {t('editor.linkApply')}
              </button>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  applyLinkToSelection(null, isEn);
                  setLinkPickerOpenFor(null);
                }}
                title={t('editor.linkNone')}
                aria-label={t('editor.linkNone')}
                className="flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <Ban className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Divider — блоковий розділювач сцени, [DIVIDER] окремим абзацом. */}
      <button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => insertDivider(isEn)}
        disabled={isReader}
        className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        title={t('editor.dividerTitle')}
        aria-label={t('editor.dividerTitle')}
      >
        <SeparatorHorizontal className="w-3.5 h-3.5" />
      </button>

      {/* Заголовки H1-H3 — тогл на поточному абзаці, `# Текст`/`## Текст`/`### Текст`. */}
      {(() => {
        const editor = isEn ? enEditor : uaEditor;
        const headingBtnClass = (level: 1 | 2 | 3) =>
          `p-1 rounded-md transition-colors ${
            editor?.isActive('heading', { level })
              ? '[background-color:var(--sun-acc)] text-slate-950'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`;
        return (
          <div className="flex items-center gap-0.5 pl-1.5 ml-0.5 border-l border-slate-800">
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleHeadingLevel(1, isEn)}
              disabled={isReader}
              className={`${headingBtnClass(1)} disabled:opacity-50 disabled:cursor-not-allowed`}
              title={t('editor.heading1Title')}
              aria-label={t('editor.heading1Title')}
            >
              <Heading1 className="w-3.5 h-3.5" />
            </button>
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleHeadingLevel(2, isEn)}
              disabled={isReader}
              className={`${headingBtnClass(2)} disabled:opacity-50 disabled:cursor-not-allowed`}
              title={t('editor.heading2Title')}
              aria-label={t('editor.heading2Title')}
            >
              <Heading2 className="w-3.5 h-3.5" />
            </button>
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleHeadingLevel(3, isEn)}
              disabled={isReader}
              className={`${headingBtnClass(3)} disabled:opacity-50 disabled:cursor-not-allowed`}
              title={t('editor.heading3Title')}
              aria-label={t('editor.heading3Title')}
            >
              <Heading3 className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })()}

      {/* Таблиці (запис #193): кнопка вставки завжди видима, контекстна
          панель рядків/стовпців/вирівнювання зʼявляється лише коли курсор
          стоїть усередині таблиці (editor.isActive('table')) — той самий
          принцип, що й кнопки обтікання картинки нижче (зʼявляються лише
          при виділеній картинці). */}
      {(() => {
        const editor = isEn ? enEditor : uaEditor;
        const inTable = !!editor?.isActive('table');
        const activeAlign = (editor?.getAttributes('tableCell').align || editor?.getAttributes('tableHeader').align || 'left') as
          | 'left'
          | 'right'
          | 'center';
        const alignBtnClass = (mode: 'left' | 'right' | 'center') =>
          `p-1 rounded-md transition-colors ${
            inTable && activeAlign === mode
              ? '[background-color:var(--sun-acc)] text-slate-950'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`;
        return (
          <div className="flex items-center gap-0.5 pl-1.5 ml-0.5 border-l border-slate-800">
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlankTable(isEn)}
              disabled={isReader}
              className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title={t('editor.tableInsertTitle')}
              aria-label={t('editor.tableInsertTitle')}
            >
              <Table2 className="w-3.5 h-3.5" />
            </button>
            {inTable && (
              <>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('addRowBefore', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableAddRowBefore')} aria-label={t('editor.tableAddRowBefore')}>
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('addRowAfter', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableAddRowAfter')} aria-label={t('editor.tableAddRowAfter')}>
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('deleteRow', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-rose-500/20 hover:text-rose-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableDeleteRow')} aria-label={t('editor.tableDeleteRow')}>
                  <Rows3 className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('addColumnBefore', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableAddColumnBefore')} aria-label={t('editor.tableAddColumnBefore')}>
                  <ArrowLeftToLine className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('addColumnAfter', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableAddColumnAfter')} aria-label={t('editor.tableAddColumnAfter')}>
                  <ArrowRightToLine className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('deleteColumn', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-rose-500/20 hover:text-rose-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableDeleteColumn')} aria-label={t('editor.tableDeleteColumn')}>
                  <Columns2 className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-4 bg-slate-800 mx-0.5" aria-hidden="true" />
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => setTableCellAlign('left', isEn)} disabled={isReader} className={`${alignBtnClass('left')} disabled:opacity-50 disabled:cursor-not-allowed`} title={t('editor.tableAlignLeft')} aria-label={t('editor.tableAlignLeft')}>
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => setTableCellAlign('center', isEn)} disabled={isReader} className={`${alignBtnClass('center')} disabled:opacity-50 disabled:cursor-not-allowed`} title={t('editor.tableAlignCenter')} aria-label={t('editor.tableAlignCenter')}>
                  <AlignCenter className="w-3.5 h-3.5" />
                </button>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => setTableCellAlign('right', isEn)} disabled={isReader} className={`${alignBtnClass('right')} disabled:opacity-50 disabled:cursor-not-allowed`} title={t('editor.tableAlignRight')} aria-label={t('editor.tableAlignRight')}>
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-4 bg-slate-800 mx-0.5" aria-hidden="true" />
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => runTableCommand('deleteTable', isEn)} disabled={isReader} className="p-1 rounded-md text-slate-300 hover:bg-rose-500/20 hover:text-rose-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title={t('editor.tableDeleteTable')} aria-label={t('editor.tableDeleteTable')}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        );
      })()}
      </div>

      {/* Повноекранний режим: примусовий перенос рядка в flex-wrap
          контейнері (flex-basis: 100% розтягує невидимий елемент на
          всю ширину і зіштовхує наступні елементи на новий рядок) —
          шрифт, розмір, жирний/курсив лишаються окремим верхнім рядком
          панелі, решта (рушій AI, обтікання картинки, сам перемикач
          фулскріну) переходить нижче. У звичайному режимі елемент не
          рендериться — панель лишається як була, одним рядком. */}
      {isFocusWindow && <div className="basis-full h-0" aria-hidden="true" />}

      {/* Вибір LLM для генерації тексту книги (завдання 3). Значення живе в
          самій книзі (`preferredAiModelId`) — те саме поле, яким уже
          користується генерація за фото, тож вибір діє на всі ШІ-дії
          розділу «Книга і текст», а не лише на одну кнопку. Моделі без
          ключа показані, але недоступні: письменник має бачити, ЩО саме
          можна підключити, а не порожній список. Єдиний елемент цього
          тулбару, що стосується AI, тож саме він живе під вкладкою «AI
          Асистент» (formatTabFor) — решта кнопок AI (Покращити AI тощо)
          рендериться в окремій панелі виділення, не тут. */}
      <div className={formatTabFor[isEn ? 'en' : 'ua'] === 'ai' ? 'flex flex-col gap-1' : 'hidden'}>
        <span className="text-[10px] text-slate-400 font-medium leading-tight">
          {t('editor.aiModelSelectedLabel')}:{' '}
          <span className="text-slate-200 font-semibold">
            {effectiveAiModelId
              ? aiCoreModels.find((m) => m.id === effectiveAiModelId)?.label || effectiveAiModelId
              : t('editor.aiModelSelectAuto')}
          </span>
        </span>
        <select
          value={effectiveAiModelId}
          onChange={(e) => {
            const value = e.target.value;
            const label = aiCoreModels.find((m) => m.id === value)?.label || value;
            onUpdateBook(
              { ...book, preferredAiModelId: value },
              'Рушій AI книги',
              `Рушій AI для книги змінено на «${label}».`
            );
          }}
          disabled={isReader || aiCoreModels.length === 0}
          className="px-2.5 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-sm text-slate-200 outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-[150px]"
          title={t('editor.aiModelSelectTitle')}
          aria-label={t('editor.aiModelSelectTitle')}
        >
          <option value="" className="bg-slate-900 text-slate-100">
            {aiCoreModels.length === 0 ? t('editor.aiModelSelectEmpty') : t('editor.aiModelSelectAuto')}
          </option>
          {aiCoreModels.map((m) => (
            <option
              key={m.id}
              value={m.id}
              disabled={!m.available}
              className="bg-slate-900 text-slate-100"
            >
              {m.available ? m.label : `${m.label} — ${t('editor.aiModelNoKey')}`}
            </option>
          ))}
        </select>

        {/* AI-коуч — попап-тренажер за виділеним фрагментом (або всією
            сценою, якщо нічого не виділено). Видиме місце у вкладці «AI
            Асистент», окремо від значка ✦, що з'являється біля самого
            виділення (coachPill, рендериться поза тулбаром). */}
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openCoachWithSelection(isEn)}
          disabled={isReader}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          title={t('editor.coachButtonTitle')}
          aria-label={t('editor.coachButtonTitle')}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          {t('editor.coachButton')}
        </button>
      </div>

      {(() => {
        const selectedWrap = isEn ? enSelectedImageWrap : uaSelectedImageWrap;
        const editor = isEn ? enEditor : uaEditor;
        if (!selectedWrap) return null;
        const setWrap = (wrap: 'left' | 'right' | 'none' | 'contour') => {
          // Вузол читаємо ДО команди: setImageWrap перебудовує вузол, і
          // виділення після нього вже не обов'язково лишається на картинці.
          const selectedNode = (editor?.state.selection as any)?.node;
          editor?.chain().focus().setImageWrap(wrap).run();
          if (wrap === 'contour' && editor && selectedNode?.type?.name === 'wrappedImage' && !selectedNode.attrs.shape) {
            void ensureContourShape(editor, selectedNode.attrs.imageId as string);
          }
        };
        const wrapBtnClass = (mode: string) =>
          `p-1 rounded-md transition-colors ${
            selectedWrap === mode
              ? '[background-color:var(--sun-acc)] text-slate-950'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`;
        return (
          <div className="flex items-center gap-1 pl-1.5 ml-1 border-l border-slate-800">
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => setWrap('left')} className={wrapBtnClass('left')} title={t('editor.imgWrapLeft')} aria-label={t('editor.imgWrapLeft')}>
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => setWrap('right')} className={wrapBtnClass('right')} title={t('editor.imgWrapRight')} aria-label={t('editor.imgWrapRight')}>
              <AlignRight className="w-3.5 h-3.5" />
            </button>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => setWrap('none')} className={wrapBtnClass('none')} title={t('editor.imgWrapNone')} aria-label={t('editor.imgWrapNone')}>
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => setWrap('contour')} className={wrapBtnClass('contour')} title={t('editor.imgWrapContour')} aria-label={t('editor.imgWrapContour')}>
              <Spline className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })()}

      {/* «Курсор-фокус на абзаці» — приглушує решту тексту розділу, лишаючи
          чітким лише абзац із курсором (FocusParagraphPlugin.ts). Простий
          тогл, а не попап: тут нема параметрів для вибору, лише
          увімкнено/вимкнено. */}
      <button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setFocusParagraphMode((v) => !v)}
        className={`p-1 rounded-md ml-1 transition-colors ${
          focusParagraphMode ? '[background-color:var(--sun-acc)] text-slate-950' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        }`}
        title={t('editor.focusParagraphTitle')}
        aria-label={t('editor.focusParagraphTitle')}
      >
        <Focus className="w-3.5 h-3.5" />
      </button>

      {/* «Підсвітка читабельності» — м'яко підсвічує задовгі речення
          (ReadabilityHighlightPlugin.ts). Так само простий тогл, без
          попапу — лише увімкнено/вимкнено. */}
      <button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setReadabilityHighlightMode((v) => !v)}
        className={`p-1 rounded-md ml-1 transition-colors ${
          readabilityHighlightMode ? '[background-color:var(--sun-acc)] text-slate-950' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        }`}
        title={t('editor.readabilityHighlightTitle')}
        aria-label={t('editor.readabilityHighlightTitle')}
      >
        <Gauge className="w-3.5 h-3.5" />
      </button>

      {/* Озвучення виділеного фрагмента прямо з панелі — раніше та сама
          дія жила лише в контекстному меню (правий клік). */}
      <div className="relative">
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShowNarrationToolbarMenu((v) => !v)}
          disabled={narrationBusy !== null}
          className="p-1 rounded-md ml-1 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50"
          title={t('editor.narrateToolbarTitle')}
          aria-label={t('editor.narrateToolbarTitle')}
        >
          {narrationBusy ? <RotateCcw className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>

        {showNarrationToolbarMenu && (
          <div className="absolute top-full right-0 mt-1 z-50 p-1.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col gap-0.5 min-w-[110px]">
            {(['uk', 'en'] as const).map((lang) => (
              <button
                key={lang}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setShowNarrationToolbarMenu(false);
                  void narrateSelection(lang);
                }}
                disabled={narrationBusy !== null}
                className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                <Volume2 className="w-3 h-3 [color:var(--sun-acc-70)]" />
                {lang === 'uk' ? t('editor.narrationLangUk') : t('editor.narrationLangEn')}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Таймер спринту письма — довільна тривалість, лічить слова,
          написані за сесію (activeSection.wordCount на старті проти
          зараз), не блокує редагування. Той самий перемикач у кожному
          вигляді панелі, бо ця функція рендериться в усіх розкладках. */}
      <div className="relative">
        {sprintEndAt ? (
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={stopSprint}
            className="flex items-center gap-1 px-2 py-1 rounded-md ml-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 font-mono text-[11px] transition-colors"
            title={t('editor.sprintStopTitle', { n: sprintDurationMin })}
          >
            <Timer className="w-3.5 h-3.5" />
            <span>{formatSprintTime(sprintRemainingSec)}</span>
            {sprintWordsWritten > 0 && <span className="text-rose-400">+{sprintWordsWritten}</span>}
          </button>
        ) : (
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowSprintMenu((v) => !v)}
            className="p-1 rounded-md ml-1 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            title={t('editor.sprintStartTitle')}
            aria-label={t('editor.sprintStartTitle')}
          >
            <Timer className="w-3.5 h-3.5" />
          </button>
        )}

        {showSprintMenu && !sprintEndAt && (
          <div className="absolute top-full right-0 mt-1 z-50 p-2 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col gap-1 min-w-[140px]">
            <p className="text-[10px] text-slate-500 px-1 pb-1">{t('editor.sprintPickHint')}</p>
            {[10, 15, 25, 45].map((min) => (
              <button
                key={min}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => startSprint(min)}
                className="text-left px-2 py-1 rounded-md text-xs text-slate-200 hover:bg-slate-800"
              >
                {t('editor.sprintMinutes', { n: min })}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Повноекранний режим — лише значок, без підпису (так попросили),
          і той самий перемикач у кожному вигляді панелі, бо ця функція
          рендериться в усіх розкладках (одна мова / розворот укр|англ). */}
      <button
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setIsFocusWindow((v) => !v)}
        className={`p-1 rounded-md ml-1 transition-colors ${
          isFocusWindow ? '[background-color:var(--sun-acc)] text-slate-950' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        }`}
        title={isFocusWindow ? t('editor.fullscreenExitTitle') : t('editor.fullscreenEnterTitle')}
        aria-label={isFocusWindow ? t('editor.fullscreenExitTitle') : t('editor.fullscreenEnterTitle')}
      >
        {isFocusWindow ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
      </button>
    </div>
  );

  // Add Chapter
  const handleAddChapter = () => {
    const nextOrder = book.chapters.length + 1;
    const newChapterId = `chap-${Date.now()}`;
    const newSectionId = `sec-${Date.now()}`;
    const newChapter: Chapter = {
      id: newChapterId,
      bookId: book.id,
      title: `Глава ${nextOrder}: Нова глава`,
      titleEn: `Chapter ${nextOrder}: New Chapter`,
      order: nextOrder,
      sections: [
        {
          id: newSectionId,
          chapterId: newChapterId,
          title: `Розділ 1: Початок`,
          titleEn: `Section 1: The Beginning`,
          order: 1,
          content: '',
          contentEn: '',
          wordCount: 0,
          lastModified: new Date().toISOString(),
          scene: {
            id: `scene-${Date.now()}`,
            sectionId: newSectionId,
            title: 'Нова сцена',
            act: 1,
            summary: '',
            location: '',
            timeOfDay: 'День',
            timelineOrder: 1,
            intensityScore: 5,
            conflict: '',
            resolution: '',
            characters: [],
          },
        },
      ],
    };

    onUpdateBook(
      {
        ...book,
        chapters: [...book.chapters, newChapter],
        updatedAt: new Date().toISOString(),
      },
      'Створення глави',
      `Створено нову главу «${newChapter.title}» з початковим розділом`
    );
    onSelectSection(newChapterId, newSectionId);
  };

  // Add Section to Chapter
  const handleAddSection = (chapterId: string) => {
    const chap = book.chapters.find((c) => c.id === chapterId);
    if (!chap) return;
    const nextOrder = chap.sections.length + 1;
    const newSectionId = `sec-${Date.now()}`;
    const newSection: Section = {
      id: newSectionId,
      chapterId: chapterId,
      title: `Розділ ${nextOrder}: Новий розділ`,
      titleEn: `Section ${nextOrder}: New Section`,
      order: nextOrder,
      content: '',
      contentEn: '',
      wordCount: 0,
      lastModified: new Date().toISOString(),
      scene: {
        id: `scene-${Date.now()}`,
        sectionId: newSectionId,
        title: `Сцена розділу ${nextOrder}`,
        act: 1,
        summary: '',
        location: '',
        timeOfDay: 'День',
        timelineOrder: nextOrder,
        intensityScore: 5,
        conflict: '',
        resolution: '',
        characters: [],
      },
    };

    const updatedChapters = book.chapters.map((c) => {
      if (c.id !== chapterId) return c;
      return {
        ...c,
        sections: [...c.sections, newSection],
      };
    });

    onUpdateBook(
      {
        ...book,
        chapters: updatedChapters,
        updatedAt: new Date().toISOString(),
      },
      'Створення розділу',
      `Додано розділ «${newSection.title}» до глави «${chap.title}»`
    );
    onSelectSection(chapterId, newSectionId);
  };

  // Update Character dossier
  const handleSaveCharacterDossier = (updatedChar: Character) => {
    const updatedChars = book.characters.map((c) => (c.id === updatedChar.id ? updatedChar : c));
    onUpdateBook(
      { ...book, characters: updatedChars },
      'Редагування персонажа',
      `Оновлено досьє персонажа «${updatedChar.name} ${updatedChar.surname || ''}» (${updatedChar.role})`
    );
  };

  // Add / update participants in current scene with Audit Log recording
  const handleConfirmParticipants = (
    updatedParticipants: CharacterInScene[],
    logInfo: { chapterTitle: string; sectionTitle: string; addedCharacterNames: string[] }
  ) => {
    if (!activeChapter || !activeSection) return;

    const currentScene = activeSection.scene || {
      id: `scene-${Date.now()}`,
      sectionId: activeSection.id,
      title: `Сцена ${activeSection.title}`,
      act: 1,
      summary: '',
      location: '',
      timeOfDay: 'День',
      timelineOrder: 1,
      intensityScore: 5,
      conflict: '',
      resolution: '',
      characters: [],
    };

    const updatedScene = {
      ...currentScene,
      characters: updatedParticipants,
    };

    const updatedChapters = book.chapters.map((c) => {
      if (c.id !== activeChapter.id) return c;
      return {
        ...c,
        sections: c.sections.map((s) => (s.id === activeSection.id ? { ...s, scene: updatedScene } : s)),
      };
    });

    // Write exact audit log as requested:
    // "щоб в лого файл було записано: розділ, назва глави книги та персонажі, які добавлені в сцену"
    const logDetails = `Розділ: «${logInfo.sectionTitle}», Глава: «${logInfo.chapterTitle}», Персонажі: [${
      logInfo.addedCharacterNames.length > 0 ? logInfo.addedCharacterNames.join(', ') : 'Немає'
    }]`;

    // Правило узгодження зі складом глави: усі, кого додали в сцену,
    // мають бути й у `Chapter.cast` — інакше склад глави відстає від сцен.
    const withCast = updatedChapters.map((c) => {
      if (c.id !== activeChapter.id) return c;
      const cast = c.cast ?? [];
      const missing = updatedParticipants
        .map((p) => p.characterId)
        .filter((id) => !cast.includes(id));
      return missing.length > 0 ? { ...c, cast: [...cast, ...missing] } : c;
    });

    onUpdateBook(
      { ...book, chapters: withCast },
      'Додано учасників до сцени',
      logDetails
    );

    setTranslationSuccessToast(`Учасників сцени оновлено та записано в аудит-лог!`);
    setTimeout(() => setTranslationSuccessToast(null), 3000);
  };

  /**
   * Змінює порядок учасників сцени (перетягування карток у компактному
   * режимі). Порядок — це дані книги, тож зберігаємо його в сцені.
   */
  const handleReorderParticipants = (fromIdx: number, toIdx: number) => {
    if (!activeChapter || !activeSection?.scene || fromIdx === toIdx) return;
    const list = [...activeSection.scene.characters];
    const [moved] = list.splice(fromIdx, 1);
    if (!moved) return;
    list.splice(toIdx, 0, moved);

    const updatedChapters = book.chapters.map((c) => {
      if (c.id !== activeChapter.id) return c;
      return {
        ...c,
        sections: c.sections.map((s) =>
          s.id === activeSection.id && s.scene ? { ...s, scene: { ...s.scene, characters: list } } : s
        ),
      };
    });
    onUpdateBook({ ...book, chapters: updatedChapters });
  };

  /**
   * Вставляє в текст заготовку репліки обраного героя і підсвічує його
   * панель праворуч (решта героїв притемнюються — див. renderSceneParticipants).
   * Виділеним лишається саме текст репліки, щоб одразу друкувати поверх.
   */
  const handleInsertCharacterLine = (characterId: string) => {
    const char = book.characters.find((c) => c.id === characterId);
    if (!char || !activeSection || !uaEditor) return;

    const name = `${char.name}${char.surname ? ` ${char.surname}` : ''}`;
    const placeholder = t('editor.replicaPlaceholder');
    const template = `\n— ${placeholder}, — ${name}.\n`;

    // Вставляємо як звичайний текстовий шаблон (лише \n, без маркерів) — тож
    // зміщення символу в template 1:1 збігається з позицією ProseMirror.
    const insertStart = uaEditor.state.selection.from;
    uaEditor.chain().focus().insertContent(markerSnippetToNodes(template)).run();

    setHighlightedCharacterId(characterId);
    cancelBehaviorPopoverClose();
    setBehaviorPopover(null);
    setContextMenu(null);

    // Виділяємо саме підказковий текст усередині вставленого шаблону.
    const from = insertStart + template.indexOf(placeholder);
    const to = from + placeholder.length;
    uaEditor.chain().focus().setTextSelection({ from, to }).run();
  };

  /**
   * Збереження діалогів героя з модала: пише в `Character.dialogueTemplates`
   * тим самим шляхом, що й решта правок персонажа (`onUpdateBook`), — тож
   * зміна потрапляє в історію версій і в автозбереження книги, а не губиться
   * в локальному стані модала.
   */
  const handleSaveCharacterDialogues = (characterId: string, dialogues: string[]) => {
    const target = book.characters.find((c) => c.id === characterId);
    if (!target) return;
    const updatedCharacters = book.characters.map((c) =>
      c.id === characterId ? { ...c, dialogueTemplates: dialogues } : c
    );
    onUpdateBook(
      { ...book, characters: updatedCharacters },
      'Діалоги героя',
      `Герой: «${target.name}${target.surname ? ' ' + target.surname : ''}», діалогів: ${dialogues.length}`
    );
    setDialogueToast(
      t('editor.dialogueModalSaved', { name: `${target.name}${target.surname ? ' ' + target.surname : ''}`.trim() })
    );
    setTimeout(() => setDialogueToast(null), 3500);
  };

  /**
   * Вставляє в текст сцени вибраний поведінковий шаблон героя (опис дії /
   * поведінки в діалозі) у позицію курсора — для швидкого вводу в сюжет.
   */
  const handleInsertBehaviorPattern = (pattern: string) => {
    if (!activeSection || !pattern.trim() || !uaEditor) return;
    const template = `\n${pattern.trim()}\n`;
    uaEditor.chain().focus().insertContent(markerSnippetToNodes(template)).run();

    cancelBehaviorPopoverClose();
    setBehaviorPopover(null);
    setContextMenu(null);
  };

  /**
   * Вставка готового діалогу героя з поповера (наведення на картку героя).
   *
   * Той самий текст, що й зі слеш-меню: два теги плюс сама репліка. Один
   * спільний будівник (`buildDialogueInsertText`) навмисно — інакше два входи
   * в ту саму дію розійшлися б у розмітці вже за першої правки.
   */
  const handleInsertDialogue = (speakerName: string, dialogue: string) => {
    if (!activeSection || !dialogue.trim() || !uaEditor) return;
    uaEditor
      .chain()
      .focus()
      .insertContent(markerSnippetToNodes(`\n${buildDialogueInsertText(speakerName, dialogue)}\n`))
      .run();

    cancelBehaviorPopoverClose();
    setBehaviorPopover(null);
    setContextMenu(null);
  };

  // Remove individual participant from scene
  const handleRemoveParticipant = (characterId: string) => {
    if (!activeChapter || !activeSection || !activeSection.scene) return;
    const char = book.characters.find((c) => c.id === characterId);
    const updatedChars = activeSection.scene.characters.filter((c) => c.characterId !== characterId);
    
    const updatedChapters = book.chapters.map((c) => {
      if (c.id !== activeChapter.id) return c;
      return {
        ...c,
        sections: c.sections.map((s) =>
          s.id === activeSection.id && s.scene
            ? { ...s, scene: { ...s.scene, characters: updatedChars } }
            : s
        ),
      };
    });

    onUpdateBook(
      { ...book, chapters: updatedChapters },
      'Видалення учасника зі сцени',
      `Розділ: «${activeSection.title}», Глава: «${activeChapter.title}», Вилучено персонажа: «${char?.name || 'Герой'}»`
    );
  };

  // Apply AI Generated Avatar Art to Character
  const handleApplyAvatarToCharacter = (characterId: string, avatarUrl: string, modelName: string) => {
    const targetChar = book.characters.find((c) => c.id === characterId);
    const updatedChars = book.characters.map((c) =>
      c.id === characterId ? { ...c, avatarUrl } : c
    );

    const logDetails = `Герой: «${targetChar?.name || 'Персонаж'} ${targetChar?.surname || ''}», Модель: ${modelName}, Розділ: «${activeSection?.title || ''}», Глава: «${activeChapter?.title || ''}»`;

    onUpdateBook(
      { ...book, characters: updatedChars },
      'Згенеровано арт персонажа',
      logDetails
    );

    setTranslationSuccessToast(`Портрет героя «${targetChar?.name}» оновлено (${modelName})!`);
    setTimeout(() => setTranslationSuccessToast(null), 3500);
  };

  // Add new Character created by AI (Dossier + Art)
  const handleAddNewCharacterWithArt = (newChar: Character, addToCurrentScene = true) => {
    const updatedCharacters = [...book.characters, newChar];
    let updatedChapters = book.chapters;

    if (addToCurrentScene && activeChapter && activeSection && activeSection.scene) {
      const newParticipant: CharacterInScene = {
        characterId: newChar.id,
        goal: newChar.personality?.goals?.[0] || 'Участь у розвитку подій сцени',
        emotionalState: 'Зосереджений',
        action: 'Активна дія у сцені',
        conflict: newChar.personality?.internalConflict || 'Локальна напруга',
      };

      const updatedScene = {
        ...activeSection.scene,
        characters: [...activeSection.scene.characters, newParticipant],
      };

      updatedChapters = book.chapters.map((c) => {
        if (c.id !== activeChapter.id) return c;
        return {
          ...c,
          sections: c.sections.map((s) => (s.id === activeSection.id ? { ...s, scene: updatedScene } : s)),
        };
      });
    }

    const logDetails = `Розділ: «${activeSection?.title || ''}», Глава: «${activeChapter?.title || ''}», Новий герой: «${newChar.name} ${newChar.surname || ''}» (${newChar.role}), додано до сцени: ${addToCurrentScene ? 'Так' : 'Ні'}`;

    onUpdateBook(
      { ...book, characters: updatedCharacters, chapters: updatedChapters },
      'Створено нового героя з AI артом',
      logDetails
    );

    setTranslationSuccessToast(`Нового героя «${newChar.name}» створено та збережено в книгу!`);
    setTimeout(() => setTranslationSuccessToast(null), 3500);
  };

  // Translate Ukrainian section content, titles & scene into English for publication
  const handleTranslateToEnglish = async () => {
    if (!activeSection) return;
    setIsTranslating(true);

    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // modelId/bookId — раніше переклад завжди йшов у Gemini напряму,
        // ігноруючи модель, обрану автором в AI Асистенті (той самий
        // effectiveAiModelId, яким уже користується «Покращити AI»,
        // запис #187). Тепер сервер резолвить обраний рушій так само, як
        // для /api/ai/edit-text.
        body: JSON.stringify({
          text: activeSection.content,
          title: activeSection.title,
          chapterTitle: activeChapter?.title,
          scene: activeSection.scene ? {
            title: activeSection.scene.title,
            conflict: activeSection.scene.conflict,
            resolution: activeSection.scene.resolution,
            summary: activeSection.scene.summary,
          } : undefined,
          genre: book.genre,
          bookTitle: book.title,
          modelId: effectiveAiModelId || undefined,
          bookId: book.id,
        }),
      });

      const data = await res.json();
      if (data.translatedText || data.translatedTitle) {
        const updatedChapters = book.chapters.map((chap) => {
          if (chap.id !== activeChapter?.id) return chap;
          return {
            ...chap,
            titleEn: data.translatedChapterTitle || chap.titleEn || chap.title,
            sections: chap.sections.map((sec) => {
              if (sec.id !== activeSection.id) return sec;
              return {
                ...sec,
                titleEn: data.translatedTitle || sec.titleEn || sec.title,
                contentEn: data.translatedText || sec.contentEn || '',
                lastModified: new Date().toISOString(),
                scene: sec.scene && data.translatedScene ? {
                  ...sec.scene,
                  title: sec.scene.title, // keep UA, can store notes if needed
                } : sec.scene,
              };
            }),
          };
        });

        // Switch to parallel view to immediately review translation
        setEditorLanguageMode('parallel');

        onUpdateBook(
          {
            ...book,
            titleEn: book.titleEn || 'Shadows of Neo-Kyiv 2084',
            chapters: updatedChapters,
          },
          'Літературний переклад на англійську',
          `Розділ: «${activeSection.title}» -> «${data.translatedTitle || 'English Section'}» (Слів перекладу: ${
            data.translatedText ? data.translatedText.split(/\s+/).length : 0
          })`
        );

        setTranslationSuccessToast('Переклад успішно згенеровано та збережено в англійську версію книги!');
        setTimeout(() => setTranslationSuccessToast(null), 4000);
      }
    } catch (err) {
      console.error('Error during translation:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  // Trigger AI Text transformation
  const handleTriggerAiEdit = async (actionCategory: string) => {
    if (!activeSection) return;
    const textToProcess = selectedText || activeSection.content;
    if (!textToProcess.trim()) return;

    setIsGeneratingAi(true);
    setShowRightPanel(true);
    setRightPanelTab('workAi');
    setRightPanelSubTab('diff');

    try {
      const response = await fetch('/api/ai/edit-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // modelId/bookId — раніше цей запит завжди йшов у Gemini напряму,
        // ігноруючи модель, обрану автором в AI Асистенті (effectiveAiModelId,
        // те саме поле book.preferredAiModelId, яким уже користується
        // AI-коуч). Тепер сервер резолвить обраний рушій замість того, щоб
        // мовчки підміняти його на Gemini.
        body: JSON.stringify({
          text: textToProcess,
          instruction: customAiPrompt || `Застосуй художній режим: ${actionCategory}`,
          category: actionCategory,
          bookContext: `${book.title}, жанр: ${book.genre}`,
          sceneContext: activeSection.scene ? `${activeSection.scene.title}: ${activeSection.scene.conflict}` : '',
          styleGuide: activeStyleGuide || undefined,
          modelId: effectiveAiModelId || undefined,
          bookId: book.id,
        }),
      });

      const data = await response.json();
      if (data.proposedText) {
        const diffs = computeWordDiff(textToProcess, data.proposedText);
        const newProp: AIProposal = {
          id: `prop-${Date.now()}`,
          sectionId: activeSection.id,
          originalText: textToProcess,
          proposedText: data.proposedText,
          instruction: customAiPrompt || actionCategory,
          category: actionCategory as any,
          status: 'pending',
          diffSegments: diffs,
          createdAt: new Date().toISOString(),
        };
        setCurrentProposal(newProp);
      }
    } catch (err) {
      console.error('Error in AI editing:', err);
    } finally {
      setIsGeneratingAi(false);
      setCustomAiPrompt('');
    }
  };

  // Accept Proposal
  const handleAcceptProposal = () => {
    if (!currentProposal || !activeSection) return;

    let updatedContent = activeSection.content;
    if (selectedText) {
      updatedContent = updatedContent.replace(currentProposal.originalText, currentProposal.proposedText);
    } else {
      updatedContent = currentProposal.proposedText;
    }

    handleContentChange(updatedContent);
    setProposalHistory([{ ...currentProposal, status: 'accepted' }, ...proposalHistory]);
    setCurrentProposal(null);
    setSelectedText('');
  };

  // Reject Proposal
  const handleRejectProposal = () => {
    if (!currentProposal) return;
    setProposalHistory([{ ...currentProposal, status: 'rejected' }, ...proposalHistory]);
    setCurrentProposal(null);
  };

  // Run Ukrainian Spellcheck
  const handleRunSpellcheck = async () => {
    if (!activeSection?.content) return;
    setIsCheckingGrammar(true);
    setShowRightPanel(true);
    setRightPanelTab('workAi');
    setRightPanelSubTab('spellcheck');
    try {
      const res = await fetch('/api/ai/check-grammar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: activeSection.content,
          language: proofingLanguage,
        }),
      });
      const data = await res.json();
      if (data.issues) {
        // Слова з власного словника книги (вигадані імена, терміни)
        // не мають потрапляти в зауваження.
        const dict = new Set((book.customDictionary ?? []).map((w) => w.toLowerCase()));
        setSpellIssues(
          data.issues.filter(
            (iss: SpellCheckIssue) =>
              !ignoredIssueIds.has(iss.id) && !dict.has((iss.word || '').toLowerCase())
          )
        );
      }
    } catch (err) {
      console.error('Error running spellcheck:', err);
    } finally {
      setIsCheckingGrammar(false);
    }
  };

  // Симуляція живої емоційної реакції читача-бета-рідера на активну сцену.
  // Фрагмент береться відповідно до мовного режиму редактора — той самий
  // принцип вибору поля, що вже застосовується для інших мовно-залежних дій.
  const handleRunReaderResponse = async () => {
    const fragment = editorLanguageMode === 'en' ? activeSection?.contentEn : activeSection?.content;
    if (!fragment) return;
    setIsSimulatingReader(true);
    setReaderResponseError(null);
    setShowRightPanel(true);
    setRightPanelTab('workAi');
    setRightPanelSubTab('reader');
    try {
      const res = await fetch('/api/ai/reader-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          chapterTitle: activeChapter?.title,
          genre: book.genre,
          fragment,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReaderResponseError(data?.error || t('editor.readerResponseError'));
        return;
      }
      setReaderResponseResult(data.result);
    } catch (err) {
      console.error('Error simulating reader response:', err);
      setReaderResponseError(t('editor.readerResponseError'));
    } finally {
      setIsSimulatingReader(false);
    }
  };

  // «Показники глави» (хвиля 2, задача 6) — аналізує КОЖЕН розділ активної
  // глави через analyzeSection (кеш за хешем тексту, той самий механізм,
  // що вже живить майбутню підсвітку компетентностей) і зводить оцінки
  // aggregateScores. Розділи без тексту пропускаються — краще відсутність
  // числа, ніж вигаданий нуль.
  const handleAnalyzeChapterMetrics = async () => {
    if (!activeChapter) return;
    setIsAnalyzingChapterMetrics(true);
    setChapterMetricsError(null);
    setShowRightPanel(true);
    setRightPanelTab('workAi');
    setRightPanelSubTab('metrics');
    try {
      const sections = [...activeChapter.sections].sort((a, b) => a.order - b.order);
      const bookContext = { genre: book.genre, logline: book.logline, theme: book.theme };
      const analyses = await Promise.all(
        sections.map((sec) => {
          const text = (editorLanguageMode === 'en' && sec.contentEn ? sec.contentEn : sec.content) || '';
          if (!text.trim()) return null;
          return analyzeSection(sec.id, text, bookContext);
        })
      );
      const valid = analyses.filter((a): a is TextCompetenceAnalysis => !!a);
      if (valid.length === 0) {
        setChapterMetricsError(t('editor.chapterMetricsEmptyError'));
        setChapterMetrics(null);
        return;
      }
      setChapterMetrics(aggregateScores(valid));
      setChapterMetricsAnalyzedAt(new Date().toISOString());
    } catch (err) {
      console.error('Error analyzing chapter metrics:', err);
      setChapterMetricsError(t('editor.chapterMetricsError'));
    } finally {
      setIsAnalyzingChapterMetrics(false);
    }
  };

  // «Сила початку» (хвиля 2, задача 8) — окрема перевірка ПЕРШОЇ сцени
  // книги (перший розділ першої глави за order), не активного розділу:
  // чек-лист має сенс лише для вступу книги, а не для довільного місця.
  const handleAnalyzeOpeningStrength = async () => {
    const sortedChapters = [...book.chapters].sort((a, b) => a.order - b.order);
    const firstChapter = sortedChapters[0];
    const firstSection = firstChapter ? [...firstChapter.sections].sort((a, b) => a.order - b.order)[0] : null;
    const text = (editorLanguageMode === 'en' && firstSection?.contentEn ? firstSection.contentEn : firstSection?.content) || '';
    if (!text.trim()) return;

    setIsAnalyzingOpeningStrength(true);
    setOpeningStrengthError(null);
    setShowRightPanel(true);
    setRightPanelTab('workAi');
    setRightPanelSubTab('metrics');
    try {
      const res = await fetch('/api/ai/analyze-opening-strength', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          genre: book.genre,
          logline: book.logline,
          text,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOpeningStrengthError(data?.error || t('editor.openingStrengthError'));
        return;
      }
      setOpeningStrengthResult(data.result);
    } catch (err) {
      console.error('Error analyzing opening strength:', err);
      setOpeningStrengthError(t('editor.openingStrengthError'));
    } finally {
      setIsAnalyzingOpeningStrength(false);
    }
  };

  const handleReplaceSpellIssue = (issue: SpellCheckIssue, suggestion: string) => {
    if (!activeSection) return;
    const newContent = activeSection.content.replace(issue.word, suggestion);
    handleContentChange(newContent);
    setSpellIssues(spellIssues.filter((i) => i.id !== issue.id));
  };

  const handleIgnoreIssue = (issueId: string) => {
    setIgnoredIssueIds(new Set([...ignoredIssueIds, issueId]));
    setSpellIssues(spellIssues.filter((i) => i.id !== issueId));
  };

  // Quick Footnote insertion
  const handleInsertFootnote = () => {
    if (!modalFnText.trim() || !activeSection) return;
    const nextNum = (book.footnotes || []).length + 1;
    const newFootnote: Footnote = {
      id: `fn-${Date.now()}`,
      number: nextNum,
      marker: `${nextNum}`,
      term: modalFnTerm.trim() || undefined,
      text: modalFnText.trim(),
      sectionId: activeSection.id,
      chapterId: activeChapter?.id,
    };

    onUpdateBook({
      ...book,
      footnotes: [...(book.footnotes || []), newFootnote],
    });

    insertTextAtCursor(`[^${nextNum}]`);
    setModalFnText('');
    setModalFnTerm('');
    setShowFootnoteModal(false);
  };

  // Quick QR creation & in-text insertion
  const handleInsertQR = async () => {
    if (!modalQrTitle.trim() || !modalQrPayload.trim() || !activeSection) return;
    const nextNum = ((book.qrTags || []).length + 1).toString().padStart(2, '0');
    const qrCodeTag = `QR-${nextNum}`;
    const qrDataUrl = await generateQrDataUrl(modalQrPayload.trim());

    const newTag: QRTag = {
      id: `qr-${Date.now()}`,
      code: qrCodeTag,
      title: modalQrTitle.trim(),
      actionType: modalQrType,
      payload: modalQrPayload.trim(),
      sectionId: activeSection.id,
      chapterId: activeChapter?.id,
      svgData: qrDataUrl,
      createdAt: new Date().toISOString(),
    };

    onUpdateBook({
      ...book,
      qrTags: [...(book.qrTags || []), newTag],
    });

    insertTextAtCursor(`\n\n[QR: ${qrCodeTag} "${modalQrTitle.trim()}"]\n\n`);
    setModalQrTitle('');
    setModalQrPayload('');
    setShowQrModal(false);
  };

  // Course tag creation: turns a selected text excerpt into a CourseTag,
  // used later on the "Courses" page to attach video/photo/homework/3D materials.
  const handleAddCourseTag = () => {
    if (!modalCourseTagLabel.trim() || !selectedText.trim() || !activeSection || !activeChapter) return;
    const newTag: CourseTag = {
      id: `course-tag-${Date.now()}`,
      bookId: book.id,
      chapterId: activeChapter.id,
      sectionId: activeSection.id,
      label: modalCourseTagLabel.trim(),
      textSnippet: selectedText,
      createdAt: new Date().toISOString(),
    };

    onUpdateBook({
      ...book,
      course: {
        ...(book.course || { enabled: true, title: book.title, tags: [], materials: [] }),
        tags: [...(book.course?.tags || []), newTag],
      },
    });

    setModalCourseTagLabel('');
    setShowCourseTagModal(false);
  };

  // AI Presets list
  const aiPresets = [
    { id: 'improve', label: t('editor.aiPresetImprove'), icon: Wand2 },
    { id: 'artistic', label: t('editor.aiPresetArtistic'), icon: Sparkles },
    { id: 'cinematic', label: t('editor.aiPresetCinematic'), icon: Film },
    { id: 'dialogue', label: t('editor.aiPresetDialogue'), icon: Quote },
    { id: 'rewrite', label: t('editor.aiPresetRewrite'), icon: RotateCcw },
    { id: 'shorten', label: t('editor.aiPresetShorten'), icon: SlidersHorizontal },
    { id: 'expand', label: t('editor.aiPresetExpand'), icon: Plus },
    { id: 'simple', label: t('editor.aiPresetSimple'), icon: FileText },
    { id: 'emotional', label: t('editor.aiPresetEmotional'), icon: Flame },
    { id: 'description', label: t('editor.aiPresetDescription'), icon: BookMarked },
    { id: 'grammar', label: t('editor.aiPresetGrammar'), icon: CheckCheck },
    { id: 'syntax', label: t('editor.aiPresetSyntax'), icon: SlidersHorizontal },
    { id: 'repetitions', label: t('editor.aiPresetRepetitions'), icon: History },
    { id: 'tone', label: t('editor.aiPresetTone'), icon: AlertCircle },
  ];

  // Active section footnotes & QR codes
  const sectionFootnotes = (book.footnotes || []).filter((f) => f.sectionId === activeSection?.id);
  const sectionQrTags = (book.qrTags || []).filter((q) => q.sectionId === activeSection?.id);
  const sectionCourseTags = (book.course?.tags || []).filter((tag) => tag.sectionId === activeSection?.id);

  // Role badges helper
  const roleBadges: Record<Character['role'], { label: string; color: string }> = {
    protagonist: { label: t('editor.roleProtagonist'), color: '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] [border-color:var(--sun-acc-40)]' },
    antagonist: { label: t('editor.roleAntagonist'), color: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
    deuteragonist: { label: t('editor.roleDeuteragonist'), color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
    mentor: { label: t('editor.roleMentor'), color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' },
    ally: { label: t('editor.roleAlly'), color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
    rival: { label: t('editor.roleRival'), color: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
    minor: { label: t('editor.roleMinor'), color: 'bg-slate-700/50 text-slate-300 border-slate-600' },
  };

  const sceneCharacters = activeSection?.scene?.characters || [];

  /**
   * Герої, які беруть участь у ПОТОЧНІЙ сцені. Саме їх письменник може
   * вставити в текст реплікою з контекстного меню («Вставити репліку героя»)
   * — а не всіх героїв книги. Джерело — учасники сцени сцени, а не Chapter.cast.
   */
  const sceneCharacterList = book.characters.filter((c) =>
    sceneCharacters.some((sc) => sc.characterId === c.id)
  );

  // Учасники сцени — єдиний блок. Показується або в правій колонці,
  // або у вільному вікні (після «Відкріпити»).
  // ---- Склад глави (Chapter.cast) -------------------------------------------

  /** Герої, приписані до поточної глави. Джерело — `Chapter.cast`. */
  const chapterCast = activeChapter?.cast ?? [];

  /**
   * Учасники сцен цієї глави, яких немає у складі глави. Саме вони
   * показуються з позначкою розбіжності та кнопкою «підтягнути» —
   * правило узгодження зі сценами.
   */
  const castMismatch = Array.from(
    new Set(
      (activeChapter?.sections ?? [])
        .flatMap((sec) => sec.scene?.characters.map((c) => c.characterId) ?? [])
        .filter((id) => !chapterCast.includes(id))
    )
  );

  const writeChapterCast = (nextCast: string[], action?: string, details?: string) => {
    if (!activeChapter) return;
    const updatedChapters = book.chapters.map((c) =>
      c.id === activeChapter.id ? { ...c, cast: nextCast } : c
    );
    onUpdateBook({ ...book, chapters: updatedChapters }, action, details);
  };

  const addToChapterCast = (characterId: string) => {
    if (chapterCast.includes(characterId)) return;
    const char = book.characters.find((c) => c.id === characterId);
    writeChapterCast(
      [...chapterCast, characterId],
      'Додано героя до складу глави',
      `Глава: «${activeChapter?.title}», Герой: ${char?.name || characterId}`
    );
  };

  /** Прибирає героя лише зі складу глави — сцени навмисно не чіпаємо. */
  const removeFromChapterCast = (characterId: string) => {
    const char = book.characters.find((c) => c.id === characterId);
    writeChapterCast(
      chapterCast.filter((id) => id !== characterId),
      'Прибрано героя зі складу глави',
      `Глава: «${activeChapter?.title}», Герой: ${char?.name || characterId}`
    );
  };

  /** Додає у склад глави всіх учасників її сцен, яких там бракує. */
  const syncCastFromScenes = () => {
    if (castMismatch.length === 0) return;
    writeChapterCast(
      [...chapterCast, ...castMismatch],
      'Склад глави узгоджено зі сценами',
      `Глава: «${activeChapter?.title}», додано: ${castMismatch.length}`
    );
  };

  /**
   * Панель складу глави: додавання й прибирання героїв поточної глави
   * без впливу на сцени (затверджений варіант 2).
   */
  const castInsertChoices = (ids: string[]) => ids.flatMap(id => {
    const hero = book.characters.find(c => c.id === id);
    if (!hero) return [];
    const name = [hero.name, hero.surname].filter(Boolean).join(' ');
    return [
      { id, label: name, text: name },
      { id: id + '-bio', label: name + (uiLang === 'en' ? ' · Biography' : ' · Біографія'), text: hero.biography },
    ];
  });

  const renderChapterCast = () => (
    <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5 shadow-md">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="font-bold text-slate-100 text-sm truncate">
            {t('editor.chapterCastTitle', { n: chapterCast.length })}
          </span>
        </div>
        {castMismatch.length > 0 && !isReader && (
          <button
            onClick={syncCastFromScenes}
            className="flex items-center gap-1 px-2 py-1 rounded-lg [background-color:var(--sun-acc-20)] border [border-color:var(--sun-acc-40)] [color:var(--sun-soft)] text-[10px] font-bold hover:[background-color:var(--sun-acc-30)] transition-all"
            title={t('editor.chapterCastSyncTitle')}
          >
            <AlertCircle className="w-3 h-3" />
            <span>{t('editor.chapterCastSync', { n: castMismatch.length })}</span>
          </button>
        )}
      </div>

      <p className="text-[10px] text-slate-500 leading-relaxed">{t('editor.chapterCastHint')}</p>
      <PanelInsert choices={castInsertChoices(chapterCast)} />

      {chapterCast.length === 0 ? (
        <p className="text-[11px] text-slate-500 italic">{t('editor.chapterCastEmpty')}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {chapterCast.map((id) => {
            const char = book.characters.find((c) => c.id === id);
            if (!char) return null;
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-200"
              >
                {char.avatarUrl ? (
                  <img src={char.avatarUrl} alt="" className="w-5 h-5 rounded-lg object-cover" />
                ) : (
                  <span className="w-5 h-5 rounded-lg bg-slate-800 flex items-center justify-center text-[9px] font-bold [color:var(--sun-acc)]">
                    {char.name?.charAt(0)}
                  </span>
                )}
                <span className="truncate max-w-[110px]">{char.name}</span>
                {!isReader && (
                  <button
                    onClick={() => removeFromChapterCast(id)}
                    className="text-slate-500 hover:text-rose-300 transition-colors"
                    title={t('editor.chapterCastRemoveTitle')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      {!isReader && (
        <select
          value=""
          onChange={(e) => e.target.value && addToChapterCast(e.target.value)}
          className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-200 cursor-pointer"
        >
          <option value="">{t('editor.chapterCastAdd')}</option>
          {book.characters
            .filter((c) => !chapterCast.includes(c.id))
            .map((c) => (
              <option key={c.id} value={c.id} className="bg-slate-900">
                {c.name} {c.surname || ''}
              </option>
            ))}
        </select>
      )}
    </div>
  );

  const renderSceneParticipants = () => (
    <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3 shadow-md">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 [color:var(--sun-acc)]" />
          <span className="font-bold text-slate-100 text-sm">
            {t('editor.sceneParticipants', { n: sceneCharacters.length })}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {highlightedCharacterId && (
            <button
              onClick={() => setHighlightedCharacterId(null)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-bold text-[11px] transition-all active:scale-95"
              title={t('editor.clearHighlightTitle')}
            >
              <X className="w-3 h-3" />
              <span>{t('editor.clearHighlightBtn')}</span>
            </button>
          )}

          {/* Компактний режим: коли героїв більше, ніж вміщує панель */}
          <button
            onClick={() => setParticipantsCompact(!participantsCompact)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border font-bold text-[11px] transition-all shadow-sm active:scale-95 ${
              participantsCompact
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border-cyan-500/40'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
            }`}
            title={participantsCompact ? t('editor.participantsExpandTitle') : t('editor.participantsCompactTitle')}
          >
            {participantsCompact ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
            <span>{participantsCompact ? t('editor.participantsExpandBtn') : t('editor.participantsCompactBtn')}</span>
          </button>

          <button
            onClick={() => setParticipantsUnpinned(!participantsUnpinned)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border font-bold text-[11px] transition-all shadow-sm active:scale-95 ${
              participantsUnpinned
                ? '[background-color:var(--sun-acc-20)] hover:[background-color:var(--sun-acc-30)] [color:var(--sun-soft)] [border-color:var(--sun-acc-40)]'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
            }`}
            title={participantsUnpinned ? t('editor.pinTitle') : t('editor.unpinTitle')}
          >
            {participantsUnpinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
            <span>{participantsUnpinned ? t('editor.pinBtn') : t('editor.unpinBtn')}</span>
          </button>

          <button
            onClick={() => {
              setHeroToEnhance(null);
              setShowGenerateHeroModal(true);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[var(--sun-acc)] to-[var(--sun-acc-70)] hover:from-[var(--sun-acc-80)] hover:to-[var(--sun-acc)] text-slate-950 font-bold text-[11px] transition-all shadow-sm active:scale-95"
            title={t('editor.generateHeroTitle')}
          >
            <Sparkles className="w-3 h-3 text-slate-950" />
            <span>{t('editor.generateHero')}</span>
          </button>

          {authUser && !authUser.isGuest && !book.privateStore && (
            <button
              type="button"
              onClick={() => setShowPrototypeTransfer(true)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-700 bg-slate-800 text-slate-200 text-[11px] font-bold hover:bg-slate-700"
            >
              {uiLang === 'en' ? 'Character from photo' : 'Герой з фото'}
            </button>
          )}

          <button
            onClick={() => setShowHeroJourney(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 [color:var(--sun-soft)] border border-slate-700 font-bold text-[11px] transition-all shadow-sm active:scale-95"
            title={t('editor.heroJourneyTitle')}
          >
            <Wand2 className="w-3 h-3" />
            <span>{t('editor.heroJourneyBtn')}</span>
          </button>

          <button
            onClick={() => setShowAddParticipantsModal(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 [color:var(--sun-soft)] border border-slate-700 font-bold text-[11px] transition-all shadow-sm active:scale-95"
          >
            <UserPlus className="w-3 h-3" />
            <span>{t('editor.addParticipant')}</span>
          </button>
        </div>
      </div>

      {sceneCharacters.length === 0 ? (
        <div className="p-5 text-center text-slate-500 space-y-2 border border-dashed border-slate-800 rounded-xl">
          <Users className="w-6 h-6 mx-auto text-slate-600" />
          <p>{t('editor.noHeroesInScene')}</p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              onClick={() => {
                setHeroToEnhance(null);
                setShowGenerateHeroModal(true);
              }}
              className="px-3 py-1.5 rounded-lg [background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)] text-xs font-bold hover:[background-color:var(--sun-acc-30)] transition-all flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              <span>{t('editor.generateHeroAi')}</span>
            </button>
            <button
              onClick={() => setShowAddParticipantsModal(true)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 transition-all"
            >
              {t('editor.chooseFromRegistry')}
            </button>
          </div>
        </div>
      ) : (
        <div className={participantsCompact ? 'flex flex-wrap gap-2' : 'space-y-3'}>
          {participantsCompact && <PanelInsert choices={castInsertChoices(sceneCharacters.map(part => part.characterId))} />}
          {sceneCharacters.map((charInScene, idx) => {
            const char = book.characters.find((c) => c.id === charInScene.characterId);
            const badge = char ? (roleBadges[char.role] || roleBadges.minor) : roleBadges.minor;

            // Підсвічування після вставки репліки: обраний герой горить
            // яскравіше, решта — під 50-відсотковою маскою затемнення.
            const isHighlighted = highlightedCharacterId === charInScene.characterId;
            const isDimmed = highlightedCharacterId !== null && !isHighlighted;
            const highlightCls = isHighlighted
              ? '[border-color:var(--sun-acc-70)] ring-1 ring-[color:var(--sun-acc-40)] aurora-glow-amber'
              : 'border-slate-800 hover:border-slate-700/80';
            const dimCls = isDimmed ? 'opacity-50 saturate-50' : '';

            /* Компактний режим: лише фото та ім'я. Картки перетягуються
               мишею для зміни порядку — перетягування обмежене самим
               списком, тобто межами правої панелі. */
            if (participantsCompact) {
              return (
                <div
                  key={idx}
                  draggable
                  onDragStart={() => setDraggedParticipantIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedParticipantIdx !== null) handleReorderParticipants(draggedParticipantIdx, idx);
                    setDraggedParticipantIdx(null);
                  }}
                  onDragEnd={() => setDraggedParticipantIdx(null)}
                  onClick={() => setHighlightedCharacterId(isHighlighted ? null : charInScene.characterId)}
                  onMouseEnter={(e) => {
                    cancelBehaviorPopoverClose();
                    if (char) setBehaviorPopover({ charId: char.id, x: e.clientX, y: e.clientY });
                  }}
                  onMouseLeave={scheduleBehaviorPopoverClose}
                  title={char ? `${char.name} ${char.surname || ''}` : t('editor.heroFallback')}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-xl bg-slate-950 border cursor-grab active:cursor-grabbing transition-all select-none ${highlightCls} ${dimCls} ${
                    draggedParticipantIdx === idx ? 'opacity-40' : ''
                  }`}
                >
                  <GripVertical className="w-3 h-3 text-slate-600 shrink-0" />
                  {char?.avatarUrl ? (
                    <img src={char.avatarUrl} alt="" className="w-7 h-7 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-[11px] font-bold [color:var(--sun-acc)] shrink-0">
                      {char?.name?.charAt(0) || '?'}
                    </div>
                  )}
                  <span className="text-[11px] font-semibold text-slate-200 truncate max-w-[110px]">
                    {char?.name || t('editor.heroFallback')}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={idx}
                onMouseEnter={(e) => {
                  cancelBehaviorPopoverClose();
                  if (char) setBehaviorPopover({ charId: char.id, x: e.clientX, y: e.clientY });
                }}
                onMouseLeave={scheduleBehaviorPopoverClose}
                className={`p-3 rounded-xl bg-slate-950 border space-y-2.5 shadow-sm transition-all ${highlightCls} ${dimCls}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div 
                      className="relative group/avatar cursor-pointer"
                      onClick={() => {
                        if (char) {
                          setHeroToEnhance(char);
                          setShowGenerateHeroModal(true);
                        }
                      }}
                      title={t('editor.avatarGenTitle')}
                    >
                      {char?.avatarUrl ? (
                        <img
                          src={char.avatarUrl}
                          alt={char.name}
                          className="w-11 h-11 rounded-xl object-cover border [border-color:var(--sun-acc-40)] shrink-0 shadow-sm group-hover/avatar:[border-color:var(--sun-acc)] transition-all"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center [color:var(--sun-acc)] font-bold shrink-0">
                          {char?.name?.charAt(0) || t('editor.heroFallback').charAt(0)}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/60 rounded-xl opacity-0 group-hover/avatar:opacity-100 flex items-center justify-center transition-all">
                        <Sparkles className="w-4 h-4 [color:var(--sun-acc)]" />
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-white text-xs truncate">
                          {char ? `${char.name} ${char.surname || ''}` : t('editor.heroFallback')}
                        </span>
                        {char?.alias && (
                          <span className="text-[10px] text-slate-400 italic">
                            («{char.alias}»)
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-bold border ${badge.color}`}>
                          {badge.label}
                        </span>
                        {char?.profession && (
                          <span className="text-[10px] text-slate-400 truncate max-w-[120px]">
                            • {char.profession}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {char && (
                      <>
                        <button
                          onClick={() => {
                            setHeroToEnhance(char);
                            setShowGenerateHeroModal(true);
                          }}
                          className="flex items-center gap-1 px-2 py-1 [background-color:var(--sun-acc-10)] hover:[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] hover:[color:var(--sun-soft)] border [border-color:var(--sun-acc-30)] rounded-lg text-[11px] font-semibold transition-colors"
                          title={t('editor.artBtnTitle')}
                        >
                          <Sparkles className="w-3 h-3 [color:var(--sun-acc)]" />
                          <span>{t('editor.artBtn')}</span>
                        </button>

                        <button
                          onClick={() => setEditingCharacter(char)}
                          className="flex items-center gap-1 px-2 py-1 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg text-[11px] font-semibold transition-colors"
                          title={t('editor.dossierBtnTitle')}
                        >
                          <Edit3 className="w-3 h-3 text-slate-400" />
                          <span>{t('editor.dossierBtn')}</span>
                        </button>
                      </>
                    )}

                    <button
                      onClick={() => handleRemoveParticipant(charInScene.characterId)}
                      className="p-1 text-slate-500 hover:text-rose-400 hover:bg-slate-900 rounded-lg transition-colors"
                      title={t('editor.removeParticipantTitle')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {char && <HeroInsert key={char.id} hero={char} part={charInScene} />}
                <div className="space-y-1.5 pt-1 border-t border-slate-900">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 block mb-0.5">{t('editor.charGoalLabel')}</label>
                    <input
                      type="text"
                      value={charInScene.goal}
                      placeholder={t('editor.charGoalPlaceholder')}
                      onChange={(e) => {
                        const updatedChars = [...sceneCharacters];
                        updatedChars[idx] = { ...updatedChars[idx], goal: e.target.value };
                        const updatedChapters = book.chapters.map((c) => {
                          if (c.id !== activeChapter?.id) return c;
                          return {
                            ...c,
                            sections: c.sections.map((s) =>
                              s.id === activeSection?.id && s.scene
                                ? { ...s, scene: { ...s.scene, characters: updatedChars } }
                                : s
                            ),
                          };
                        });
                        onUpdateBook({ ...book, chapters: updatedChapters });
                      }}
                      className="w-full p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-400 block mb-0.5">{t('editor.charEmotionLabel')}</label>
                    <input
                      type="text"
                      value={charInScene.emotionalState || ''}
                      placeholder={t('editor.charEmotionPlaceholder')}
                      onChange={(e) => {
                        const updatedChars = [...sceneCharacters];
                        updatedChars[idx] = { ...updatedChars[idx], emotionalState: e.target.value };
                        const updatedChapters = book.chapters.map((c) => {
                          if (c.id !== activeChapter?.id) return c;
                          return {
                            ...c,
                            sections: c.sections.map((s) =>
                              s.id === activeSection?.id && s.scene
                                ? { ...s, scene: { ...s.scene, characters: updatedChars } }
                                : s
                            ),
                          };
                        });
                        onUpdateBook({ ...book, chapters: updatedChapters });
                      }}
                      className="w-full p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  /*
    Поверхня редактора — та сама і у вбудованому режимі, і у вікні. Другого
    екрана набору не заводимо навмисно: усе, заради чого відкривають вікно
    (текст, «Персонажі і сцена», вставка з медіабібліотеки), уже живе тут, і
    копія розійшлася б з оригіналом на першій же правці.

    У режимі вікна поверхня просто заповнює панель (`w-full h-full`) замість
    того, щоб самій ставати оверлеєм на весь viewport. Саме та підміна —
    `fixed inset-0 w-screen h-screen` на елементі, який усередині ще й має
    власний `height: calc(100vh - 105px)`, — і давала криве розкриття.
  */
  // ── Плаваючий блок інструментів (запис #235) ───────────────────────────
  // Власник: «абсолютно всі кнопки та функції винести в окремий новий блок,
  // який можна перетягнути в будь-яку позицію поверх канви, змінити розмір
  // і примагнітити до верху, низу, правої панелі або лівого меню; усі інші
  // блоки над канвою прибрати». Тут зібрано ВСЕ, що раніше стояло смугами
  // над текстом: шапку з назвою розділу й діями, рядок швидких вставок,
  // шапку панелі тексту (слова, «Покращити AI», формат аркуша, перемикач
  // розділів), рядок форматування з лінійкою, підвал «мова та словник»,
  // банери ролей і мобільну смугу «Зміст / Персонажі». Функції й обробники
  // ті самі — змінилось лише місце. Оболонка — FloatingToolDock.
  const renderToolDockContent = ({ orientation }: { orientation: 'horizontal' | 'vertical'; width: number }) => {
    const vertical = orientation === 'vertical';
    // Горизонтально групи «розчиняються» (contents): кнопки течуть одним
    // потоком і заповнюють рядок до кінця, а межу групи позначає тонка риска.
    // Вертикально (колонка біля меню чи правої панелі) кожна група — свій
    // блок із лінією зверху: так її легше знайти оком у вузькій колонці.
    const groupClass = vertical
      ? 'flex flex-wrap items-center gap-1 w-full pt-1.5 border-t border-slate-800 first:pt-0 first:border-t-0'
      : 'contents';
    const groupSep = vertical ? null : <span aria-hidden="true" className="self-stretch w-px my-1 bg-slate-700/70" />;
    const dockFormatIsEn = editorLanguageMode === 'en' || (editorLanguageMode === 'parallel' && formatTarget === 'en');
    const proofingStatus = spellcheckEnabled
      ? t('editor.proofingStatusOn', { lang: proofingLanguage.toUpperCase() })
      : t('editor.proofingStatusOff');
    return (
      <>
        {/* Документ: зміст книги, назва розділу, перемикач розділів, роль */}
        <div className={groupClass}>
          {backupActions}
          <button
            onClick={() => setShowLeftTree(!showLeftTree)}
            data-tour="editor__1"
            aria-pressed={showLeftTree}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs transition-colors ${
              showLeftTree
                ? '[background-color:var(--sun-acc-20)] [border-color:var(--sun-acc)] [color:var(--sun-soft)]'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-800'
            }`}
            title={t('editor.openTocTitle')}
          >
            <PanelLeft className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
            <span className="sr-only">{t('editor.tocBtn')}</span>
          </button>
          <input
            type="text"
            value={activeSection?.title || ''}
            onChange={(e) => {
              if (!activeChapter || !activeSection) return;
              const updated = book.chapters.map((c) => {
                if (c.id !== activeChapter.id) return c;
                return {
                  ...c,
                  sections: c.sections.map((s) =>
                    s.id === activeSection.id ? { ...s, title: e.target.value } : s
                  ),
                };
              });
              onUpdateBook({ ...book, chapters: updated });
            }}
            className={`${vertical ? 'w-full' : 'w-36'} min-w-0 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-bold text-white focus:[border-color:var(--sun-acc)] focus:outline-hidden`}
            placeholder={t('editor.sectionTitlePlaceholder')}
            title={`${activeChapter?.title || ''}${activeSection?.titleEn ? ` • EN: ${activeSection.titleEn}` : ''}`}
            aria-label={t('editor.sectionTitlePlaceholder')}
          />
          {editorLanguageMode !== 'ua' && (
            <input
              type="text"
              value={activeSection?.titleEn || ''}
              onChange={(e) => {
                const updated = book.chapters.map((c) =>
                  c.id === activeChapter?.id
                    ? { ...c, sections: c.sections.map((s) => (s.id === activeSection?.id ? { ...s, titleEn: e.target.value } : s)) }
                    : c
                );
                onUpdateBook({ ...book, chapters: updated });
              }}
              placeholder="Section Title (EN)"
              aria-label="Section Title (EN)"
              className={`${vertical ? 'w-full' : 'w-36'} min-w-0 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-bold text-white focus:[border-color:var(--sun-acc)] focus:outline-hidden`}
            />
          )}
          <select
            value={`${activeChapter?.id}::${activeSection?.id}`}
            onChange={(e) => {
              const [cId, sId] = e.target.value.split('::');
              if (cId && sId) onSelectSection(cId, sId);
            }}
            className={`${vertical ? 'w-full' : 'max-w-[160px]'} bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold rounded-lg px-2 py-1 cursor-pointer focus:outline-none focus:[border-color:var(--sun-acc)]`}
            title={t('editor.sectionSwitcherTitle')}
            aria-label={t('editor.sectionSwitcherTitle')}
          >
            {book.chapters.map((c) => (
              <optgroup key={c.id} label={c.title}>
                {c.sections.map((s) => (
                  <option key={s.id} value={`${c.id}::${s.id}`}>
                    {s.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {/* Банери ролей — раніше окремими смугами над текстом */}
          {isReader && (
            <span
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold"
              title={t('editor.readerBannerText')}
            >
              <Eye className="w-3 h-3 shrink-0" /> {t('editor.readerBannerTitle')}
            </span>
          )}
          {isTranslator && (
            <span
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold"
              title={t('editor.translatorBannerText')}
            >
              <Globe className="w-3 h-3 shrink-0" /> {t('editor.translatorBannerTitle')}
            </span>
          )}
        </div>

        {groupSep}
        {/* Вигляд: мова, слова, формат аркуша, масштаб, лінійка */}
        <div className={groupClass}>
            {/* Language Mode Selector */}
            <div data-tour="editor__3" className="flex items-center whitespace-nowrap bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setEditorLanguageMode('ua')}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-all ${
                  editorLanguageMode === 'ua'
                    ? '[background-color:var(--sun-acc)] text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title={t('editor.modeUaTitle')}
              >
                🇺🇦 UA
              </button>

              <button
                onClick={() => setEditorLanguageMode('parallel')}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-all flex items-center gap-1 ${
                  editorLanguageMode === 'parallel'
                    ? '[background-color:var(--sun-acc)] text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title={t('editor.modeParallelTitle')}
              >
                <Columns className="w-3 h-3" />
                <span>UA | EN</span>
              </button>

              <button
                onClick={() => setEditorLanguageMode('en')}
                className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-all ${
                  editorLanguageMode === 'en'
                    ? '[background-color:var(--sun-acc)] text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title={t('editor.modeEnTitle')}
              >
                🇬🇧 EN
              </button>
            </div>
          <div
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 font-mono text-[10px]"
            title={`${t('editor.wordsUaLabel')} ${activeSection?.wordCount || 0} · ${t('editor.readingTime', { n: estimateReadingTimeMinutes(activeSection?.wordCount || 0) })}`}
          >
            <span className="text-slate-100 font-bold">{t('editor.wordsShort', { n: activeSection?.wordCount || 0 })}</span>
            {activeSection?.contentEn && (
              <span className="[color:var(--sun-acc)]">· EN {calculateWordCount(activeSection.contentEn)}</span>
            )}
            <span className="text-slate-500">· {t('editor.readingTimeShort', { n: estimateReadingTimeMinutes(activeSection?.wordCount || 0) })}</span>
          </div>
          <select
            value={book.layoutConfig.formatPreset}
            onChange={(e) => handleChangePageFormat(e.target.value)}
            className="bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold rounded-lg px-2 py-1 outline-none hover:border-slate-500 focus:[border-color:var(--sun-acc)] cursor-pointer"
            title={t('editor.pageFormatTitle')}
            aria-label={t('editor.pageFormatLabel')}
          >
            {PAGE_FORMAT_QUICK_OPTIONS.map((p) => (
              <option key={p.id} value={p.id} className="bg-slate-900">
                {t(p.labelKey)}
              </option>
            ))}
          </select>
            {!isFocusWindow && (
              <div className="flex items-center gap-1.5" title={t('editor.pageZoomTitle')}>
                <ZoomIn className="w-3.5 h-3.5 [color:var(--sun-acc)] shrink-0" />
                <select
                  value={zoomToFit ? 'fit' : PAGE_ZOOM_PRESETS.includes(editorZoom) ? String(editorZoom) : 'custom'}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === 'fit') {
                      setZoomToFit(true);
                    } else if (value === 'custom') {
                      setZoomToFit(false);
                      setCustomEditorZoom(String(editorZoom));
                    } else {
                      setZoomToFit(false);
                      setEditorZoom(Number(value));
                    }
                  }}
                  className="bg-slate-900 border border-slate-800 rounded-md px-1 py-0.5 text-slate-200 cursor-pointer"
                >
                  <option value="fit">{t('editor.pageZoomFit')}</option>
                  {PAGE_ZOOM_PRESETS.map((zoom) => (
                    <option key={zoom} value={zoom}>
                      {zoom}%
                    </option>
                  ))}
                  <option value="custom">{t('editor.pageZoomCustom')}</option>
                </select>
                {!zoomToFit && !PAGE_ZOOM_PRESETS.includes(editorZoom) && (
                  <input
                    type="number"
                    min={20}
                    max={200}
                    value={customEditorZoom}
                    placeholder="%"
                    onChange={(e) => setCustomEditorZoom(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const parsed = Number(customEditorZoom);
                        if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 200) {
                          setEditorZoom(Math.round(parsed));
                        }
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number(customEditorZoom);
                      if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 200) {
                        setEditorZoom(Math.round(parsed));
                      }
                    }}
                    className="w-16 bg-slate-900 border border-slate-800 rounded-md px-1 py-0.5 text-cyan-300 text-center"
                    title={t('editor.pageZoomHint')}
                  />
                )}
              </div>
            )}
          {renderRulerToggle()}
        </div>

        {groupSep}
        {/* Дії: пошук, читач, показники, переклад, збереження, панелі, перевірка */}
        <div className={groupClass}>
            {/* Пошук і заміна по всій книзі (BookSearchModal.tsx) — на
                відміну від Ctrl+F браузера, бачить усі глави/розділи, а
                не лише поточний відкритий. */}
            <button
              onClick={() => setShowBookSearch(true)}
              className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg transition-colors"
              title={t('editor.searchBookTitle')}
            >
              <Search className="w-3.5 h-3.5" />
              <span className="sr-only">{t('editor.searchBookBtn')}</span>
            </button>

            {/* Симуляція емоційної реакції читача на активну сцену */}
            <button
              onClick={handleRunReaderResponse}
              disabled={isSimulatingReader || !(editorLanguageMode === 'en' ? activeSection?.contentEn : activeSection?.content)}
              className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg transition-colors disabled:opacity-50"
              title={t('editor.readerResponseTitle')}
            >
              <Smile className="w-3.5 h-3.5" />
              <span className="sr-only">{isSimulatingReader ? t('editor.readerResponseRunning') : t('editor.readerResponseBtn')}</span>
            </button>

            {/* Показники глави (хвиля 2, задача 6) */}
            <button
              onClick={handleAnalyzeChapterMetrics}
              disabled={isAnalyzingChapterMetrics || !activeChapter}
              className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg transition-colors disabled:opacity-50"
              title={t('editor.chapterMetricsTitle')}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="sr-only">{isAnalyzingChapterMetrics ? t('editor.chapterMetricsRunning') : t('editor.chapterMetricsBtn')}</span>
            </button>

            {/* Translate Button */}
            <button
              onClick={handleTranslateToEnglish}
              disabled={isTranslating || !activeSection?.content}
              data-tour="editor__4"
              className="flex items-center gap-1.5 px-2 py-1.5 bg-gradient-to-r from-[var(--sun-acc)] to-[var(--sun-acc-70)] hover:from-[var(--sun-acc-80)] hover:to-[var(--sun-acc)] text-slate-950 font-bold rounded-lg transition-all shadow-sm active:scale-95 disabled:opacity-50"
              title={t('editor.translateTitle')}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{isTranslating ? t('editor.translating') : t('editor.translate')}</span>
            </button>

            {onSaveBook && (
              <button
                onClick={onSaveBook}
                className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-900 hover:bg-slate-800 [color:var(--sun-soft)] font-bold border [border-color:var(--sun-acc-30)] rounded-lg transition-colors whitespace-nowrap"
                title={t('editor.saveTitle')}
              >
                <Save className="w-3.5 h-3.5" />
                <span className="sr-only">{t('editor.save')}</span>
              </button>
            )}

            {/* Права панель «Персонажі і сцена» — перемикач (раніше кнопка
                зʼявлялась лише коли панель закрита, а на телефоні жила в
                окремій смузі над текстом). */}
            <button
              onClick={() => setShowRightPanel(!showRightPanel)}
              aria-pressed={showRightPanel}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border transition-colors ${
                showRightPanel
                  ? '[background-color:var(--sun-acc-20)] [border-color:var(--sun-acc)] [color:var(--sun-soft)]'
                  : 'bg-slate-900 hover:bg-slate-800 [color:var(--sun-acc)] border-slate-800'
              }`}
              title={t('editor.openCharPanelTitle')}
            >
              <Users className="w-3.5 h-3.5" />
              <span className="sr-only">{t('editor.charactersBtn')}</span>
            </button>
          <button
            onClick={() => setShowProofingModal(true)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-[10px] font-mono transition-colors"
            title={`${t('editor.proofingBtnTitle')} — ${proofingStatus}`}
            aria-label={t('editor.proofingBtn')}
          >
            <SpellCheck2 className="w-3.5 h-3.5 text-cyan-400" />
            <span className={spellcheckEnabled ? 'text-slate-400' : 'text-slate-600'}>
              {spellcheckEnabled ? proofingLanguage.toUpperCase() : '—'}
            </span>
          </button>
          {!isReader && editorLanguageMode !== 'en' && (
            <button
              onClick={() => handleTriggerAiEdit('improve')}
              className="flex items-center gap-1 px-2 py-1 rounded-lg [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] text-slate-950 text-[11px] font-bold transition-colors"
              title={t('editor.improveAi')}
            >
              <Sparkles className="w-3 h-3" />
              <span>{t('editor.improveAi')}</span>
            </button>
          )}
        </div>

        {groupSep}
        {/* Вставки й теги — той самий набір іконок, що й раніше */}
        <div className={groupClass}>
            {/* Quick Typography Insets — лише іконки, підписи в підказках.
                Раніше тут був видимий текст, і рядок зʼїдав місце для правки
                книги; текст переїхав у title + aria-label (див. IconToolBtn). */}
            <IconToolBtn
              onClick={() => insertTextAtCursor('— ')}
              title={t('editor.dashTitle')}
              label={t('editor.dashBtn')}
              icon={<Minus className="w-4 h-4" />}
            />
            <IconToolBtn
              onClick={() => insertTextAtCursor('«»')}
              title={t('editor.quotesTitle')}
              label={t('editor.quotesBtn')}
              icon={<TextQuote className="w-4 h-4" />}
            />
            <IconToolBtn
              onClick={() => insertTextAtCursor('…')}
              title={t('editor.ellipsisTitle')}
              label={t('editor.ellipsisTitle')}
              icon={<MoreHorizontal className="w-4 h-4" />}
            />

            <div className="h-4 w-px bg-slate-800 mx-1" />

            <IconToolBtn
              onClick={() => setShowFootnoteModal(true)}
              title={t('editor.insertFootnoteTitle')}
              label={t('editor.insertFootnoteBtn')}
              icon={<BookMarked className="w-4 h-4 [color:var(--sun-acc)]" />}
            />

            <IconToolBtn
              onClick={() => setShowQrModal(true)}
              title={t('editor.insertQrTitle')}
              label={t('editor.insertQrBtn')}
              icon={<QrCode className="w-4 h-4 [color:var(--sun-acc)]" />}
            />

            <IconToolBtn
              onClick={() => setShowInsertImageModal(true)}
              title={t('editor.imgFromGalleryTitle')}
              label={t('editor.imgFromGalleryBtn')}
              icon={<ImagePlus className="w-4 h-4 [color:var(--sun-acc)]" />}
            />

            {/* Акцентна кнопка: іконка більша (20px), щоб її було видно першою
                навіть у ряду самих іконок. */}
            <IconToolBtn
              onClick={() => setShowIllustrationModal(true)}
              title={t('editor.insertIllustrationTitle')}
              label={t('editor.insertIllustrationBtn')}
              accent="solid"
              icon={<Sparkles className="w-[18px] h-[18px] [color:var(--sun-acc)]" />}
            />

            <div className="h-4 w-px bg-slate-800 mx-1" />

            <IconToolBtn
              onClick={handleInsertTag}
              title={t('editor.insertTagTitle')}
              label={t('editor.insertBookTagBtn')}
              accent="soft"
              icon={<Tag className="w-4 h-4" />}
            />

            <IconToolBtn
              onClick={() => setTagsHidden((v) => !v)}
              title={tagsHidden ? t('editor.showTagsTitle') : t('editor.hideTagsTitle')}
              label={tagsHidden ? t('editor.showTagsBtn') : t('editor.hideTagsBtn')}
              accent={tagsHidden ? 'plain' : 'soft'}
              active={!tagsHidden}
              icon={
                tagsHidden ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )
              }
            />

            <IconToolBtn
              btnRef={tagMenuBtnRef}
              onClick={openTagMenu}
              title={t('editor.gotoTagTitle')}
              label={t('editor.gotoTagBtn')}
              icon={<CornerDownRight className="w-4 h-4" />}
            />

            <div className="h-4 w-px bg-slate-800 mx-1" />

            {/* Жирний/курсив — у групі «Форматування» нижче (вони там ще й
                знають, до якої мови застосовуватись); тут лишилась цитата. */}
            <button
              onClick={() => insertTextAtCursor('\n\n> Цитата...\n\n')}
              className="p-1.5 hover:bg-slate-800 hover:text-white rounded-md transition-colors"
              title={t('editor.quoteTitle')}
            >
              <Quote className="w-3.5 h-3.5" />
            </button>
        </div>

        {groupSep}
        {/* Форматування. У розвороті UA | EN — одна панель на обидві
            колонки: ціль перемикається тут і сама слідує за курсором. */}
        <div className={groupClass}>
          {editorLanguageMode === 'parallel' && (
            <div
              className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-950 border border-slate-800"
              title={t('editor.formatTargetTitle')}
            >
              {(['ua', 'en'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setFormatTarget(k)}
                  aria-pressed={formatTarget === k}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    formatTarget === k ? '[background-color:var(--sun-acc)] text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {k === 'ua' ? '🇺🇦 UA' : '🇬🇧 EN'}
                </button>
              ))}
            </div>
          )}
          {renderFormatToolbar(dockFormatIsEn, !vertical)}
        </div>
      </>
    );
  };

  const editorSurface = (
    <div
      ref={focusRootRef}
      className={`editor-shell-glass flex flex-col lg:flex-row overflow-hidden bg-slate-900 text-slate-100 relative ${
        tagsHidden ? 'nova-hide-tags ' : ''
      }${isFocusWindow ? 'nova-fullscreen-editor w-full h-full min-h-0' : 'flex-1 min-h-0'}`}
      style={isFocusWindow ? { ...sunVars } : { ...sunVars, height: isMobile ? EDITOR_SURFACE_HEIGHT_MOBILE : EDITOR_SURFACE_HEIGHT, maxHeight: isMobile ? EDITOR_SURFACE_HEIGHT_MOBILE : EDITOR_SURFACE_HEIGHT }}
    >
      {/* Тут раніше лежав фоновий canvas «світлові хвилі як від води»
          (WaterCausticsCanvas) із пультом керування «Вода і відблиски».
          Ефект прибрано цілком за прямим проханням власника (запис #142):
          фон світлої теми тепер — простий спокійний голубий градієнт у
          `.app-shell-root` (src/index.css), без canvas і без анімації. */}

      {/* Повноекранний режим: маленькі стрілочки збоку для переходу між
          розривами сторінок (не системний Fullscreen API — просто
          оверлей на весь viewport, тож ці кнопки лишаються звичайним
          fixed-елементом усередині нього). */}
      {isFocusWindow && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5">
          <button
            onClick={() => jumpToPageBreak(-1)}
            className="p-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 border border-slate-700 shadow-lg"
            title={t('editor.fullscreenPrevPage')}
            aria-label={t('editor.fullscreenPrevPage')}
          >
            <ChevronUp className="w-3 h-3" />
          </button>
          <button
            onClick={() => jumpToPageBreak(1)}
            className="p-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 border border-slate-700 shadow-lg"
            title={t('editor.fullscreenNextPage')}
            aria-label={t('editor.fullscreenNextPage')}
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          <div
            className="mt-0.5 text-[10px] leading-none text-center text-slate-400 bg-slate-800/90 border border-slate-700 rounded-full px-1.5 py-1 shadow-lg select-none tabular-nums"
            title={t('editor.fullscreenPageProgress', { current: pageProgress.current, total: pageProgress.total })}
            aria-label={t('editor.fullscreenPageProgress', { current: pageProgress.current, total: pageProgress.total })}
          >
            {pageProgress.current}/{pageProgress.total}
          </div>

          {/* Масштаб сторінки — лише CSS-збільшення понад фізичний розмір
              (усе ще scale(), не зміна widthMm), щоб на широкому моніторі
              друкарськи вузька сторінка не губилась у порожньому тлі. */}
          <div className="mt-1.5 flex flex-col items-center gap-0.5 bg-slate-800/90 border border-slate-700 rounded-xl p-1 shadow-lg">
            <button
              onClick={() => adjustFocusZoom(0.1)}
              disabled={focusZoom >= 1.6}
              className="p-1 rounded-full text-slate-300 hover:bg-slate-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
              title={t('editor.focusZoomIn')}
              aria-label={t('editor.focusZoomIn')}
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            <span className="text-[9px] font-mono text-slate-400 select-none tabular-nums">
              {Math.round(focusZoom * 100)}%
            </span>
            <button
              onClick={() => adjustFocusZoom(-0.1)}
              disabled={focusZoom <= 1}
              className="p-1 rounded-full text-slate-300 hover:bg-slate-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
              title={t('editor.focusZoomOut')}
              aria-label={t('editor.focusZoomOut')}
            >
              <ZoomOut className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {translationSuccessToast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-emerald-500/90 text-slate-950 font-bold px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2 border border-emerald-400 text-xs animate-bounce">
          <CheckCircle2 className="w-4 h-4" />
          <span>{translationSuccessToast}</span>
        </div>
      )}

      {fontSelectHintText && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 [background-color:var(--sun-acc-90)] text-slate-950 font-bold px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2 border [border-color:var(--sun-acc-40)] text-xs">
          <AlertCircle className="w-4 h-4" />
          <span>{fontSelectHintText}</span>
        </div>
      )}

      {aiEngineToast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 [background-color:var(--sun-acc-90)] text-slate-950 font-bold px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2 border [border-color:var(--sun-acc-40)] text-xs">
          <Sparkles className="w-4 h-4" />
          <span>{aiEngineToast}</span>
        </div>
      )}

      {wrapToast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 [color:var(--sun-soft)] font-semibold px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2 border [border-color:var(--sun-acc-40)] text-xs">
          <Spline className="w-4 h-4" />
          <span>{wrapToast}</span>
        </div>
      )}

      {sprintToast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-rose-500/90 text-slate-950 font-bold px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2 border border-rose-400 text-xs">
          <Timer className="w-4 h-4" />
          <span>{sprintToast}</span>
        </div>
      )}

      {/* Плеєр озвученого фрагмента — закритий хрестиком, а не таймером:
          автор може слухати довше, ніж живе звичайний тост. */}
      {narrationPlayer && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-slate-200 px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-3 border border-sky-500/40 text-xs max-w-[92vw]">
          <Volume2 className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="truncate max-w-[160px] text-slate-400">{narrationPlayer.label}</span>
          <audio src={narrationPlayer.audioUrl} controls autoPlay className="h-8" style={{ maxWidth: 260 }} />
          <button
            onClick={() => setNarrationPlayer(null)}
            className="p-1 text-slate-400 hover:text-white rounded-md shrink-0"
            title={t('editor.narrationClosePlayer')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}


      {/* LEFT DRAWER: Book Structure Tree (Can be collapsed or opened) */}
      {showLeftTree && (
        <aside style={sunVars} className="w-full lg:w-72 bg-slate-950/95 backdrop-blur-xl border-r border-slate-800 shadow-2xl shadow-black/60 flex flex-col shrink-0 absolute z-40 h-full max-h-full lg:relative lg:z-auto">
          <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookMarked className="w-4 h-4 [color:var(--sun-acc)]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                {t('editor.tocHeading')}
              </h2>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleAddChapter}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg [background-color:var(--sun-acc-10)] [color:var(--sun-soft)] hover:[background-color:var(--sun-acc-20)] border [border-color:var(--sun-acc-30)] transition-all"
                title={t('editor.addChapterTitle')}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('editor.addChapterBtn')}</span>
              </button>
              
              <button
                onClick={() => setShowLeftTree(false)}
                className="p-1 text-slate-400 hover:text-white rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Tree Item List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {book.chapters.map((chapter, chapIndex) => {
              const isChapActive = chapter.id === activeChapter?.id;
              const chapWords = chapter.sections.reduce((acc, s) => acc + s.wordCount, 0);

              return (
                <div
                  key={chapter.id}
                  className={`rounded-xl border transition-all ${
                    isChapActive
                      ? 'bg-slate-900/90 [border-color:var(--sun-acc-40)] shadow-sm'
                      : 'bg-slate-900/40 border-slate-800/70 hover:border-slate-700'
                  }`}
                >
                  {/* Chapter Header */}
                  <div className="p-2.5 flex items-center justify-between group">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="w-2 h-2 rounded-full [background-color:var(--sun-acc)] shrink-0" />
                      <input
                        type="text"
                        value={chapter.title}
                        onChange={(e) => {
                          const updated = book.chapters.map((c) =>
                            c.id === chapter.id ? { ...c, title: e.target.value } : c
                          );
                          onUpdateBook({ ...book, chapters: updated });
                        }}
                        className="text-xs font-bold text-slate-200 bg-transparent border-b border-transparent focus:[border-color:var(--sun-acc)] focus:outline-hidden truncate w-full"
                        placeholder={t('editor.chapterTitlePlaceholder')}
                      />
                    </div>

                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                      <span className="text-[10px] font-mono text-slate-400 mr-1">
                        {t('editor.wordsShort', { n: chapWords })}
                      </span>
                      <button
                        onClick={() => handleAddSection(chapter.id)}
                        className="p-1 text-slate-400 hover:[color:var(--sun-soft)] hover:bg-slate-800 rounded-md"
                        title={t('editor.addSectionTitle')}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Sections List */}
                  <div className="px-2 pb-2 space-y-1">
                    {chapter.sections.map((section) => {
                      const isSecActive = section.id === activeSection?.id;
                      return (
                        <div
                          key={section.id}
                          onClick={() => {
                            onSelectSection(chapter.id, section.id);
                            if (window.innerWidth < 1024) setShowLeftTree(false);
                          }}
                          className={`group/sec flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-all ${
                            isSecActive
                              ? '[background-color:var(--sun-acc-10)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)] font-medium'
                              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                          }`}
                        >
                          <span className="truncate flex-1">{section.title}</span>
                          <span className="text-[10px] font-mono text-slate-500 group-hover/sec:text-slate-300">
                            {t('editor.wordsShort', { n: section.wordCount })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* LEFT / CENTER: MAIN WRITING AREA ("велике поле для тексту книги зліва") */}
      <main
        ref={mainAreaRef}
        className="flex-1 min-h-0 flex flex-col h-full bg-slate-950 overflow-hidden border-r border-slate-800"
        style={{
          paddingTop: toolReserve.top,
          paddingBottom: toolReserve.bottom,
          paddingLeft: toolReserve.left,
          paddingRight: toolReserve.right,
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {/* Над полем тексту більше нічого немає (запис #235): назва розділу,
            дії, вставки, форматування, лінійка, банери ролей і «мова та
            словник» — у плаваючому блоці інструментів (кінець <main>). */}

        {/* Text Area Canvas Body */}
        <div className="flex-1 min-h-0 bg-slate-950 flex flex-col overflow-hidden">
          {/* 1. SINGLE UA MODE — заякорена панель тексту на всю доступну висоту/ширину */}
          {editorLanguageMode === 'ua' && (
            <DockedEditorPanel
              title={null}
              bodyClassName="flex flex-col overflow-hidden"
            >
              <div className="relative flex flex-col h-full min-h-0">
              <PageColumn
                widthMm={pageGeometry.contentWidthMm}
                zoomFactor={pageZoomFactor}
                scaleMode={pageScaleMode}
                className="flex-1 min-h-0"
                showVerticalRuler={showRulers}
                pagination={uaPagination}
                pageGeometry={pageGeometry}
                ruler={
                  showRulers ? (
                    <PageRuler
                      sheetWidthMm={pageGeometry.pageWidthMm}
                      textWidthMm={pageGeometry.contentWidthMm}
                      zoomFactor={pageZoomFactor}
                      scaleMode={pageScaleMode}
                      insideMm={pageGeometry.margins.insideMm}
                      outsideMm={pageGeometry.margins.outsideMm}
                      verticalRulerWidthPx={VERTICAL_RULER_WIDTH_PX}
                      onChangeMargins={handleChangeMargins}
                    />
                  ) : null
                }
              >
                {/* Колонтитул першого аркуша. Плагін пагінації малює його на
                    кожному РОЗРИВІ, тобто зверху сторінок 2, 3, … — у першої
                    розриву перед нею немає, тож він рендериться тут. */}
                <div
                  className="select-none"
                  style={{
                    fontFamily: 'Georgia, serif',
                    fontSize: 11,
                    letterSpacing: '0.04em',
                    fontWeight: 600,
                    color: '#7a1f2b',
                    padding: '10px 16px 0',
                  }}
                >
                  {getRunningHeaderText()}
                </div>
                <EditorContent
                  editor={uaEditor}
                  id="book-content-editor-ua"
                  data-tour="editor__2"
                  className={`text-slate-900 py-4 ${
                    isReader ? 'cursor-default select-text' : ''
                  }`}
                  style={manuscriptTextStyle}
                />
              </PageColumn>

              {/* In-text Footnotes & QR tags visual footer */}
              {(sectionFootnotes.length > 0 || sectionQrTags.length > 0) && (
                <div className="mt-6 pt-4 border-t border-slate-800/80 space-y-3">
                  {sectionQrTags.length > 0 && (
                    <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 space-y-2">
                      <span className="text-[10px] font-bold [color:var(--sun-acc)] uppercase tracking-wider flex items-center gap-1">
                        <QrCode className="w-3.5 h-3.5" /> {t('editor.qrTagsInScene')}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {sectionQrTags.map((q) => (
                          <div key={q.id} className="flex items-center gap-2 p-2 bg-slate-950 rounded-lg border border-slate-800 text-xs">
                            {q.svgData && <img src={q.svgData} alt={q.title} className="w-7 h-7" />}
                            <div>
                              <div className="font-bold text-white text-[11px]">{q.title}</div>
                              <div className="text-[9px] font-mono text-slate-400 truncate max-w-[140px]">{q.payload}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {sectionFootnotes.length > 0 && (
                    <div className="space-y-1 text-xs text-slate-400">
                      <span className="text-[10px] font-bold [color:var(--sun-acc)] uppercase tracking-wider block mb-1">
                        {t('editor.sectionNotes')}
                      </span>
                      {sectionFootnotes.map((fn) => (
                        <div key={fn.id} className="flex items-baseline gap-2">
                          <span className="font-bold [color:var(--sun-acc)] font-mono">[{fn.marker}]</span>
                          {fn.term && <span className="text-white font-medium">{fn.term}:</span>}
                          <span>{fn.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              </div>
            </DockedEditorPanel>
          )}

          {/* 2. PARALLEL BILINGUAL (UA | EN) — два заякорені блоки поруч, порівну ділять ширину */}
          {editorLanguageMode === 'parallel' && (
            <div className="flex-1 min-h-0 w-full flex flex-col lg:flex-row gap-4">
              <DockedEditorPanel
                  title={null}
                  className="min-w-0"
                  bodyClassName="flex flex-col overflow-hidden"
                >
                  <div className="relative flex flex-col h-full min-h-0 gap-2">
                    {/* Мітка колонки замість шапки: у розвороті треба бачити, де яка мова. */}
                    <span className="absolute top-2 left-2 z-10 px-1.5 py-0.5 rounded-md bg-slate-900/80 border border-slate-700 text-[10px] font-bold text-slate-300 pointer-events-none select-none">🇺🇦 UA</span>
                    <PageColumn
                      widthMm={pageGeometry.contentWidthMm}
                      zoomFactor={pageZoomFactor}
                      scaleMode={pageScaleMode}
                      className="flex-1 min-h-0 rounded-xl border border-slate-800/80"
                      showVerticalRuler={showRulers}
                      pagination={uaPagination}
                      pageGeometry={pageGeometry}
                      ruler={
                        showRulers ? (
                          <PageRuler
                            sheetWidthMm={pageGeometry.pageWidthMm}
                            textWidthMm={pageGeometry.contentWidthMm}
                            zoomFactor={pageZoomFactor}
                            scaleMode={pageScaleMode}
                            insideMm={pageGeometry.margins.insideMm}
                            outsideMm={pageGeometry.margins.outsideMm}
                            verticalRulerWidthPx={VERTICAL_RULER_WIDTH_PX}
                            onChangeMargins={handleChangeMargins}
                          />
                        ) : null
                      }
                    >
                      <VoiceDictationButton editor={uaEditor} language="uk-UA" />
                      <EditorContent
                        editor={uaEditor}
                        style={manuscriptTextStyle}
                        className="text-slate-900 py-3"
                      />
                    </PageColumn>
                  </div>
              </DockedEditorPanel>

              <DockedEditorPanel
                  title={null}
                  className="min-w-0"
                  bodyClassName="flex flex-col overflow-hidden"
                >
                  <div className="relative flex flex-col h-full min-h-0 gap-2">
                    {/* Мітка колонки замість шапки: у розвороті треба бачити, де яка мова. */}
                    <span className="absolute top-2 left-2 z-10 px-1.5 py-0.5 rounded-md bg-slate-900/80 border border-slate-700 text-[10px] font-bold text-slate-300 pointer-events-none select-none">🇬🇧 EN</span>
                    <PageColumn
                      widthMm={pageGeometry.contentWidthMm}
                      zoomFactor={pageZoomFactor}
                      scaleMode={pageScaleMode}
                      className="flex-1 min-h-0 rounded-xl border border-slate-800/80"
                      showVerticalRuler={showRulers}
                      pagination={enPagination}
                      pageGeometry={pageGeometry}
                      ruler={
                        showRulers ? (
                          <PageRuler
                            sheetWidthMm={pageGeometry.pageWidthMm}
                            textWidthMm={pageGeometry.contentWidthMm}
                            zoomFactor={pageZoomFactor}
                            scaleMode={pageScaleMode}
                            insideMm={pageGeometry.margins.insideMm}
                            outsideMm={pageGeometry.margins.outsideMm}
                            verticalRulerWidthPx={VERTICAL_RULER_WIDTH_PX}
                            onChangeMargins={handleChangeMargins}
                          />
                        ) : null
                      }
                    >
                      <EditorContent
                        editor={enEditor}
                        style={manuscriptTextStyle}
                        className="text-slate-900 py-3"
                      />
                    </PageColumn>
                  </div>
              </DockedEditorPanel>
            </div>
          )}

          {/* 3. SINGLE EN MODE — заякорена панель англійського тексту на всю доступну висоту/ширину */}
          {editorLanguageMode === 'en' && (
            <DockedEditorPanel
              title={null}
              bodyClassName="flex flex-col overflow-hidden"
            >
              <div className="relative flex flex-col h-full min-h-0 gap-2">
                <PageColumn
                  widthMm={pageGeometry.contentWidthMm}
                  zoomFactor={pageZoomFactor}
                  scaleMode={pageScaleMode}
                  className="flex-1 min-h-0 rounded-xl border border-slate-800"
                  showVerticalRuler={showRulers}
                  pagination={enPagination}
                  pageGeometry={pageGeometry}
                  ruler={
                    showRulers ? (
                      <PageRuler
                        sheetWidthMm={pageGeometry.pageWidthMm}
                        textWidthMm={pageGeometry.contentWidthMm}
                        zoomFactor={pageZoomFactor}
                        scaleMode={pageScaleMode}
                        insideMm={pageGeometry.margins.insideMm}
                        outsideMm={pageGeometry.margins.outsideMm}
                        verticalRulerWidthPx={VERTICAL_RULER_WIDTH_PX}
                        onChangeMargins={handleChangeMargins}
                      />
                    ) : null
                  }
                >
                  <EditorContent
                    editor={enEditor}
                    style={manuscriptTextStyle}
                    className="text-slate-900 py-3"
                  />
                </PageColumn>
              </div>
            </DockedEditorPanel>
          )}

        </div>
        {/* Усі кнопки й повідомлення, що раніше стояли смугами над текстом
            (запис #235). Портал у body — див. FloatingToolDock. */}
        <FloatingToolDock
          anchorRef={mainAreaRef}
          storageKey="nova.editor.toolDock.v1"
          zIndex={isFocusWindow ? 210 : 45}
          style={sunVars}
          hidden={isFocusWindow && toolbarHidden}
          onReserveChange={setToolReserve}
          labels={{
            title: t('editor.toolDockTitle'),
            dragHint: t('editor.toolDockDragHint'),
            magnet: t('editor.toolDockMagnet'),
            dockTop: t('editor.toolDockTop'),
            dockBottom: t('editor.toolDockBottom'),
            dockLeft: t('editor.toolDockLeft'),
            dockRight: t('editor.toolDockRight'),
            undock: t('editor.toolDockUndock'),
            minimize: t('editor.toolDockMinimize'),
            expand: t('editor.toolDockExpand'),
            resize: t('editor.toolDockResize'),
          }}
        >
          {renderToolDockContent}
        </FloatingToolDock>
      </main>

      {/* RIGHT PANEL: CHARACTERS & SCENE WORKSPACE ("персонажі з права альбомного перегляду сайту") */}
      {showRightPanel && (
        <aside
          style={{ '--panel-w': autoPanelWidth ? 'clamp(420px, 38vw, 560px)' : `${rightPanelWidth}px`, ...sunVars } as React.CSSProperties}
          className="nova-char-panel w-full bg-slate-950/95 backdrop-blur-xl border-l border-slate-800 flex flex-col shrink-0 absolute lg:relative right-0 z-30 lg:z-auto h-full max-h-full"
        >
          {/* Ручка зміни ширини панелі (тягнути вправо-вліво) */}
          <div
            onPointerDown={(e) => {
              e.preventDefault();
              const startX = e.clientX;
              const startW = e.currentTarget.closest('aside')?.offsetWidth ?? 420;
              const onMove = (ev: PointerEvent) => {
                const delta = startX - ev.clientX;
                setAutoPanelWidth(false);
                setRightPanelWidth(Math.min(760, Math.max(280, Math.round(startW + delta))));
              };
              const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
              window.addEventListener('pointercancel', onUp);
            }}
            className="absolute left-0 top-0 bottom-0 touch-none w-1.5 cursor-ew-resize hover:[background-color:var(--sun-acc-40)] z-20 hidden lg:block"
            title="Змінити ширину панелі"
          />
          
          {/* Шапка: вкладки (прокручуються) і, поза прокруткою, стрілка «Згорнути» — інакше на вузькій панелі
              вона поїхала б за правий край разом із вкладками. */}
          <div data-tour="editor__5" className="flex flex-col border-b border-slate-800 bg-slate-950/80 shrink-0">
          <div className="flex min-w-0 p-2 gap-1 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setRightPanelTab('scene')}
              data-right-tab="scene"
              aria-pressed={rightPanelTab === 'scene'}
              className={`flex-1 py-3 px-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                rightPanelTab === 'scene'
                  ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
              <span>{t('editor.rootTabScene')}</span>
            </button>

            <button
              type="button"
              onClick={() => { setRightPanelTab('atlas'); panelScrollRef.current?.scrollTo(0, 0); }}
              data-right-tab="atlas"
              aria-pressed={rightPanelTab === 'atlas'}
              className={`flex-1 py-3 px-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap ${
                rightPanelTab === 'atlas'
                  ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
              <span>{uiLang === 'en' ? 'Atlas' : 'Атлас'}</span>
            </button>

            <button
              onClick={() => {
                setRightPanelTab('workText');
                setRightPanelSubTab('translation');
              }}
              className={`flex-1 py-3 px-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                rightPanelTab === 'workText'
                  ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={t('editor.rootTabWorkTextTitle')}
              data-right-tab="workText"
              aria-pressed={rightPanelTab === 'workText'}
            >
              <FileText className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
              <span>{t('editor.rootTabWorkText')}</span>
            </button>

            <button
              onClick={() => {
                setRightPanelTab('workAi');
                setRightPanelSubTab('ai');
              }}
              className={`flex-1 py-3 px-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                rightPanelTab === 'workAi'
                  ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={t('editor.rootTabWorkAiTitle')}
              data-right-tab="workAi"
              aria-pressed={rightPanelTab === 'workAi'}
            >
              <Sparkles className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
              <span>{t('editor.rootTabWorkAi')}</span>
            </button>

            <button
              onClick={() => setRightPanelTab('entities')}
              className={`flex-1 py-3 px-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                rightPanelTab === 'entities'
                  ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={t('coreEntities.rootTabTitle')}
              data-tour="editor__entities"
              data-right-tab="entities"
              aria-pressed={rightPanelTab === 'entities'}
            >
              <Boxes className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
              <span>{t('coreEntities.rootTab')}</span>
            </button>

          </div>
            <button
              type="button"
              onClick={() => setShowRightPanel(false)}
              data-right-panel-collapse
              className="order-first flex w-full min-h-12 shrink-0 touch-manipulation items-center gap-2 px-4 text-sm font-semibold border-b border-slate-800 [color:var(--sun-acc)] [background-color:var(--sun-acc-10)] hover:[background-color:var(--sun-acc-20)]"
              title={t('editor.rightPanelCollapse')}
              aria-label={t('editor.rightPanelCollapse')}
              aria-expanded={true}
            >
              <ChevronRight className="size-6" aria-hidden="true" />
              <span>{t('editor.rightPanelCollapse')}</span>
            </button>
          </div>

          {/* Tab Content Body */}
          <PanelInsertContext.Provider value={panelTarget}>
          <div ref={panelScrollRef} data-panel-tab={rightPanelTab} className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
            {rightPanelTab === 'atlas' && (
              <BookAtlas key={book.id} book={book} en={uiLang === 'en'} current={activeSection?.id}
                onOpen={(chapterId, sectionId) => {
                  onSelectSection(chapterId, sectionId);
                  setRightPanelTab('scene');
                  panelScrollRef.current?.scrollTo(0, 0);
                }} />
            )}

            {/* Сутності ядра (задача #227) — окрема коренева вкладка: це не
                підрежим роботи з текстом і не AI-інструмент, а самостійний
                шар розмітки рукопису. */}
            {/* Пропозиції AI-1 (Т1.1) — над реєстром: їх мало, і вони про ЦЕЙ розділ. */}
            {rightPanelTab === 'entities' && (
              <AiSuggestionsPanel
                bookId={book.id}
                sectionId={activeSection?.id}
                canInsertTag={handleCanInsertSuggestionTag}
                onInsertTag={handleInsertSuggestionTag}
              />
            )}
            {rightPanelTab === 'entities' && (
              <TagSearchPanel bookId={book.id} onOpenParagraph={handleOpenTaggedParagraph} onSendToChat={onDiscussBatchInChat} />
            )}
            {rightPanelTab === 'entities' && (
              <TagCarrierPanel book={book} readOnly={isReader} onApply={onUpdateBook} />
            )}
            {rightPanelTab === 'entities' && (
              <CoreEntityPanel
                sectionContent={activeSection?.content || ''}
                paragraphText={entityParagraphText}
                visible={entityTagsVisible}
                onToggleVisible={() => setEntityTagsVisible((prev) => !prev)}
                onAddToParagraph={handleAddEntityToParagraph}
                onInsertAtCursor={handleInsertEntityAtCursor}
                disabled={!uaEditor && !enEditor}
              />
            )}

            {/* Підвкладки групи «Робота над текстом» */}
            {rightPanelTab === 'workText' && (
              <div className="flex gap-1 p-1 bg-slate-900/80 rounded-xl border border-slate-800">
                <button
                  onClick={() => setRightPanelSubTab('translation')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'translation'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Languages className="w-3 h-3" />
                  <span>{t('editor.tabTranslation')}</span>
                </button>
                <button
                  onClick={() => setRightPanelSubTab('footnotes_qr')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'footnotes_qr'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <QrCode className="w-3 h-3" />
                  <span>{t('editor.tabFootnotesQr')}</span>
                </button>
                <button
                  onClick={() => setRightPanelSubTab('course_tags')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'course_tags'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <GraduationCap className="w-3 h-3" />
                  <span>{t('editor.tabCourseTags')}</span>
                </button>
              </div>
            )}

            {/* Підвкладки групи «Робота з AI» */}
            {rightPanelTab === 'workAi' && (
              <div className="flex gap-1 p-1 bg-slate-900/80 rounded-xl border border-slate-800">
                <button
                  onClick={() => setRightPanelSubTab('ai')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'ai'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{t('editor.tabAi')}</span>
                </button>
                <button
                  onClick={() => setRightPanelSubTab('spellcheck')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'spellcheck'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <CheckCheck className="w-3 h-3" />
                  <span>{t('editor.tabSpellcheck')}</span>
                </button>
                <button
                  onClick={() => setRightPanelSubTab('diff')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'diff'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Columns className="w-3 h-3" />
                  <span>{t('editor.tabDiff')}</span>
                </button>
                <button
                  onClick={() => setRightPanelSubTab('reader')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'reader'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Smile className="w-3 h-3" />
                  <span>{t('editor.tabReader')}</span>
                </button>
                <button
                  onClick={() => setRightPanelSubTab('metrics')}
                  className={`flex-1 py-2 px-1 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                    rightPanelSubTab === 'metrics'
                      ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" />
                  <span>{t('editor.tabMetrics')}</span>
                </button>
              </div>
            )}

            {/* TAB 1: CHARACTERS & SCENE PARTICIPANTS ("Вивести фотографії невеликого розміру з зображенням персонажів...") */}
            {rightPanelTab === 'scene' && (
              <div className="space-y-4">
                <SceneTextPanel key={JSON.stringify([book.id, activeChapter?.id, activeSection?.id, currentRole])}
                  book={book} section={activeSection}
                  editable={!isReader && roleInfo.permissions.canManagePlot}
                  canImport={roleInfo.permissions.canImportBook}
                  canManageCharacters={roleInfo.permissions.canManageCharacters}
                  onUpdateBook={onUpdateBook} onSelectSection={onSelectSection} />

                {/* Хто в сцені (Т2.3 В2): герої розділу з портретами з бібліотеки
                    ілюстрацій і ілюстрації сцени — з ядра; без ядра не показується. */}
                <SceneVisualsPanel bookId={book.id} sectionId={activeSection?.id} refreshKey={rightPanelTab} />
                <WorldSettingPanel readingLayout book={book} onUpdateBook={onUpdateBook} chapterId={activeChapter?.id} sectionId={activeSection?.id}
                  actor={authUserId || undefined} readOnly={isReader}
                  onDiscuss={onDiscussInChat}
                  onInsertAtCursor={panelTarget ? text => panelTarget.insert(text, true) : undefined}/>
                <ManuscriptTagPanel book={book} onDiscuss={onDiscussInChat}
                  onNavigate={handleNavigateToSearchMatch}/>


                {/* Scene Participants Section */}
                {renderChapterCast()}
                {!participantsUnpinned && renderSceneParticipants()}

                {/* Крива головного героя — книжкова, не посценна: показана
                    тут незалежно від того, яка глава/сцена зараз активна,
                    той самий стан, що й в експрес-майстрі (heroArc). */}
                <HeroArcPanel
                  value={book.heroArc}
                  onChange={handleUpdateHeroArc}
                  heroName={
                    book.characters.find((c) => c.role === 'protagonist')
                      ? `${book.characters.find((c) => c.role === 'protagonist')!.name} ${
                          book.characters.find((c) => c.role === 'protagonist')!.surname || ''
                        }`.trim()
                      : undefined
                  }
                  compact
                />

                {/* Scene Dramaturgy & Conflict Info */}
                {activeSection?.scene ? (
                  <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3 shadow-md">
                    <span className="font-bold text-slate-100 text-sm block border-b border-slate-800 pb-2">
                      {t('editor.sceneParams')}
                    </span>

                    <PanelInsert choices={[
                      { label: t('editor.sceneTitleLabel'), text: activeSection.scene.title },
                      { label: t('editor.locationLabel'), text: activeSection.scene.location },
                      { label: uiLang === 'en' ? 'Time' : 'Час', text: activeSection.scene.timeOfDay },
                      { label: t('editor.conflictLabel'), text: activeSection.scene.conflict },
                      { label: t('editor.resolutionLabel'), text: activeSection.scene.resolution },
                    ]} />
                    {/* Scene Title */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">{t('editor.sceneTitleLabel')}</label>
                      <input
                        type="text"
                        value={activeSection.scene.title}
                        onChange={(e) => {
                          const updatedChapters = book.chapters.map((c) => {
                            if (c.id !== activeChapter?.id) return c;
                            return {
                              ...c,
                              sections: c.sections.map((s) =>
                                s.id === activeSection?.id && s.scene
                                  ? { ...s, scene: { ...s.scene, title: e.target.value } }
                                  : s
                              ),
                            };
                          });
                          onUpdateBook({ ...book, chapters: updatedChapters });
                        }}
                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                      />
                    </div>

                    {/* Location & Time */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-bold text-slate-400 block mb-1">{t('editor.locationLabel')}</label>
                        <input
                          type="text"
                          value={activeSection.scene.location || ''}
                          onChange={(e) => {
                            const updatedChapters = book.chapters.map((c) => {
                              if (c.id !== activeChapter?.id) return c;
                              return {
                                ...c,
                                sections: c.sections.map((s) =>
                                  s.id === activeSection?.id && s.scene
                                    ? { ...s, scene: { ...s.scene, location: e.target.value } }
                                    : s
                                ),
                              };
                            });
                            onUpdateBook({ ...book, chapters: updatedChapters });
                          }}
                          placeholder="Лабораторія, Поділ..."
                          className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-400 block mb-1">{t('editor.timeOfDayLabel')}</label>
                        <input
                          type="text"
                          value={activeSection.scene.timeOfDay || ''}
                          onChange={(e) => {
                            const updatedChapters = book.chapters.map((c) => {
                              if (c.id !== activeChapter?.id) return c;
                              return {
                                ...c,
                                sections: c.sections.map((s) =>
                                  s.id === activeSection?.id && s.scene
                                    ? { ...s, scene: { ...s.scene, timeOfDay: e.target.value } }
                                    : s
                                ),
                              };
                            });
                            onUpdateBook({ ...book, chapters: updatedChapters });
                          }}
                          placeholder="Світанок, 05:45..."
                          className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                        />
                      </div>
                    </div>

                    {/* Conflict & Resolution */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">{t('editor.conflictLabel')}</label>
                      <textarea
                        rows={2}
                        value={activeSection.scene.conflict}
                        onChange={(e) => {
                          const updatedChapters = book.chapters.map((c) => {
                            if (c.id !== activeChapter?.id) return c;
                            return {
                              ...c,
                              sections: c.sections.map((s) =>
                                s.id === activeSection?.id && s.scene
                                  ? { ...s, scene: { ...s.scene, conflict: e.target.value } }
                                  : s
                              ),
                            };
                          });
                          onUpdateBook({ ...book, chapters: updatedChapters });
                        }}
                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">{t('editor.resolutionLabel')}</label>
                      <textarea
                        rows={2}
                        value={activeSection.scene.resolution}
                        onChange={(e) => {
                          const updatedChapters = book.chapters.map((c) => {
                            if (c.id !== activeChapter?.id) return c;
                            return {
                              ...c,
                              sections: c.sections.map((s) =>
                                s.id === activeSection?.id && s.scene
                                  ? { ...s, scene: { ...s.scene, resolution: e.target.value } }
                                  : s
                              ),
                            };
                          });
                          onUpdateBook({ ...book, chapters: updatedChapters });
                        }}
                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:[border-color:var(--sun-acc)] focus:outline-hidden"
                      />
                    </div>

                    {/* Літературний аналіз сцени — та сама AI-функція, що й
                        ScenarioView.tsx, викликана прямо звідси (кнопка з
                        мокапу «FusionWrite», раніше доступна лише через
                        вкладку «Сценарій & Сюжет»). */}
                    {!isReader && (
                      <button
                        onClick={analyzeActiveScene}
                        disabled={isAnalyzingScene}
                        className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl [background-color:var(--sun-acc-15)] border [border-color:var(--sun-acc-40)] [color:var(--sun-soft)] text-[11px] font-bold hover:[background-color:var(--sun-acc-25)] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        title={t('editor.sceneAiAnalysis')}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {isAnalyzingScene ? t('editor.sceneAiAnalysisRunning') : t('editor.sceneAiAnalysisRun')}
                      </button>
                    )}

                    {/* AI Dramaturgy Notes */}
                    {activeSection.scene.aiDramaturgyNotes && (
                      <div className="p-3 rounded-xl bg-slate-950 border [border-color:var(--sun-acc-30)] space-y-1">
                        <span className="text-[10px] font-bold [color:var(--sun-acc)] uppercase tracking-wider flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5" /> {t('editor.sceneAiAnalysis')}
                        </span>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          {activeSection.scene.aiDramaturgyNotes}
                        </p>
                        <PanelInsert choices={[{ label: t('editor.sceneAiAnalysis'), text: aiDraftText(activeSection.scene.aiDramaturgyNotes), marked: true }]} />
                      </div>
                    )}

                  </div>
                ) : (
                  <div className="p-6 text-center text-slate-500 text-xs space-y-3">
                    <Film className="w-8 h-8 mx-auto text-slate-600" />
                    <p>{t('editor.noScenePlan')}</p>
                  </div>
                )}

                {/* Тут був пульт «Вода і відблиски» (WaterCausticsPanel) —
                    керування фоновим canvas-ефектом світлових хвиль.
                    Прибрано разом із самим ефектом за прямим проханням
                    власника (запис #142): керувати більше нічим. */}

                {/* ДІАЛОГИ ГЕРОЯ (п. 2 постановки 23.09.2026).
                    Кнопка відкриває модал, у якому автор налаштовує готові
                    репліки; у канві вони потім підбираються слеш-записом
                    `/character:Ім'я:діалог`, а самі репліки лягають у текст
                    з тегами героя та діалогу. */}
                {!isReader && (
                  <div
                    className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2 shadow-md"
                    data-scene-dialogues-panel
                  >
                    <span className="font-bold text-slate-100 text-sm block border-b border-slate-800 pb-2 flex items-center gap-1.5">
                      <Quote className="w-3.5 h-3.5 text-cyan-400" />
                      {t('editor.dialoguesTitle')}
                    </span>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{t('editor.dialogueSetupHint')}</p>
                    <button
                      onClick={() => {
                        setDialogueModalCharId(
                          sceneCharacters[0]?.characterId || book.characters[0]?.id || ''
                        );
                        setShowDialogueModal(true);
                      }}
                      disabled={book.characters.length === 0}
                      data-open-dialogue-setup
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-[11px] font-bold hover:bg-cyan-500/25 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <MessageSquareQuote className="w-3.5 h-3.5" />
                      {t('editor.dialogueSetupBtn')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: TRANSLATION & LOCALIZATION MANAGER */}
            {rightPanelTab === 'workText' && rightPanelSubTab === 'translation' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold [color:var(--sun-acc)] uppercase tracking-wider flex items-center gap-1.5">
                      <Globe className="w-4 h-4" /> {t('editor.englishEditionHeading')}
                    </span>
                  </div>

                  <p className="text-slate-300 text-xs leading-relaxed">
                    {t('editor.translationIntro')}
                  </p>

                  <button
                    onClick={handleTranslateToEnglish}
                    disabled={isTranslating || !activeSection?.content}
                    className="w-full py-2.5 rounded-xl [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md active:scale-95 disabled:opacity-50"
                  >
                    <Languages className="w-4 h-4" />
                    <span>{isTranslating ? t('editor.translatingInProgress') : t('editor.translateSectionBtn')}</span>
                  </button>
                </div>

                {/* English Edition — текст перекладу відразу у правій панелі (можна закрити хрестиком) */}
                {translationPanelCollapsed ? (
                  <button
                    onClick={() => setTranslationPanelCollapsed(false)}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border [border-color:var(--sun-acc-30)] [color:var(--sun-soft)] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>{t('editor.showEnglishEditionBtn')}</span>
                  </button>
                ) : (
                  <div className="p-4 rounded-2xl bg-slate-900 border [border-color:var(--sun-acc-30)] space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                      <span className="text-xs font-bold [color:var(--sun-acc)] uppercase tracking-wider flex items-center gap-1.5">
                        <Languages className="w-4 h-4" /> {t('editor.enInlineEditorHeading')}
                      </span>
                      <button
                        onClick={() => setTranslationPanelCollapsed(true)}
                        className="p-1 text-slate-400 hover:text-white rounded-md"
                        title="Закрити"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={activeSection?.titleEn || ''}
                      onChange={(e) => {
                        const updated = book.chapters.map((c) =>
                          c.id === activeChapter?.id
                            ? { ...c, sections: c.sections.map((s) => (s.id === activeSection?.id ? { ...s, titleEn: e.target.value } : s)) }
                            : c
                        );
                        onUpdateBook({ ...book, chapters: updated });
                      }}
                      placeholder="Section Title (EN)"
                      className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-bold"
                    />

                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono [color:var(--sun-acc-80)]">
                        {calculateWordCount(activeSection?.contentEn || '')} words
                      </span>
                      <button
                        onClick={handleTranslateToEnglish}
                        disabled={isTranslating}
                        className="px-2 py-1 [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] text-slate-950 text-[10px] font-bold rounded-md transition-colors"
                        title={t('editor.updateTranslationTitle')}
                      >
                        {isTranslating ? '...' : t('editor.update')}
                      </button>
                    </div>

                    <textarea
                      value={activeSection?.contentEn || ''}
                      onChange={(e) => handleContentEnChange(e.target.value)}
                      placeholder="English translation text for the international edition..."
                      className="w-full min-h-[260px] bg-slate-950 p-3 rounded-xl border border-slate-800/80 text-slate-200 font-serif-book text-sm leading-relaxed focus:outline-hidden resize-y"
                    />
                    <PanelInsert choices={[{ label: t('editor.enInlineEditorHeading'), text: activeSection?.contentEn }]} />
                  </div>
                )}

                {/* Chapter & Section Title Translations */}
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                  <span className="text-xs font-bold text-white block">
                    {t('editor.metadataTranslationHeading')}
                  </span>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">{t('editor.bookTitleEnLabel')}</label>
                    <input
                      type="text"
                      value={book.titleEn || ''}
                      onChange={(e) => onUpdateBook({ ...book, titleEn: e.target.value })}
                      placeholder="e.g. Shadows of Neo-Kyiv 2084"
                      className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">{t('editor.chapterTitleEnLabel')}</label>
                    <input
                      type="text"
                      value={activeChapter?.titleEn || ''}
                      onChange={(e) => {
                        const updated = book.chapters.map((c) =>
                          c.id === activeChapter?.id ? { ...c, titleEn: e.target.value } : c
                        );
                        onUpdateBook({ ...book, chapters: updated });
                      }}
                      placeholder="e.g. Chapter 1: Glass Dawn Over the Dnipro"
                      className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">{t('editor.sectionTitleEnLabel')}</label>
                    <input
                      type="text"
                      value={activeSection?.titleEn || ''}
                      onChange={(e) => {
                        const updated = book.chapters.map((c) =>
                          c.id === activeChapter?.id
                            ? { ...c, sections: c.sections.map((s) => (s.id === activeSection?.id ? { ...s, titleEn: e.target.value } : s)) }
                            : c
                        );
                        onUpdateBook({ ...book, chapters: updated });
                      }}
                      placeholder="e.g. Section 1: The Quantum Needle"
                      className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => {
                      setTranslationDetached(false);
                      setEditorLanguageMode('parallel');
                    }}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 [color:var(--sun-soft)] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    title={t('editor.freezeTranslationTitle')}
                  >
                    <Columns className="w-3.5 h-3.5" />
                    <span>{t('editor.freezeTranslationBtn')}</span>
                  </button>

                  <button
                    onClick={() => {
                      if (!translationDetached) setEditorLanguageMode('ua');
                      setTranslationDetached(!translationDetached);
                    }}
                    className={`w-full py-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition-colors ${
                      translationDetached
                        ? '[background-color:var(--sun-acc-20)] [border-color:var(--sun-acc-40)] [color:var(--sun-soft)]'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300'
                    }`}
                    title={t('editor.detachTranslationTitle')}
                  >
                    <PinOff className="w-3.5 h-3.5" />
                    <span>{t('editor.detachTranslationBtn')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: INLINE FOOTNOTES & QR MANAGER */}
            {rightPanelTab === 'workText' && rightPanelSubTab === 'footnotes_qr' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider [color:var(--sun-acc)]">
                    {t('editor.footnotesAndQrHeading')}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setShowFootnoteModal(true)}
                      className="px-2 py-1 rounded-md [background-color:var(--sun-acc-20)] [color:var(--sun-soft)] text-[10px] font-bold border [border-color:var(--sun-acc-40)]"
                    >
                      {t('editor.addFootnoteBtn')}
                    </button>
                    <button
                      onClick={() => setShowQrModal(true)}
                      className="px-2 py-1 rounded-md [background-color:var(--sun-acc-20)] [color:var(--sun-soft)] text-[10px] font-bold border [border-color:var(--sun-acc-40)]"
                    >
                      {t('editor.addQrBtn')}
                    </button>
                  </div>
                </div>

                {/* Section QR codes */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate-300 block">{t('editor.sectionQrLabel')}</span>
                  {sectionQrTags.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">{t('editor.noQrInSection')}</p>
                  ) : (
                    sectionQrTags.map((q) => (
                      <div key={q.id} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono [color:var(--sun-soft)] font-bold">{q.code}</span>
                          <button
                            onClick={() => insertTextAtCursor(`[QR: ${q.code} - "${q.title}"]`)}
                            className="text-[10px] [color:var(--sun-acc)] hover:underline"
                          >
                            {t('editor.insertTagBtn')}
                          </button>
                        </div>
                        <div className="font-bold text-white">{q.title}</div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">{q.payload}</div>
                        <PanelInsert choices={[{ label: q.title || q.code, text: q.payload }]} />
                      </div>
                    ))
                  )}
                </div>

                {/* Section Footnotes */}
                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <span className="text-[11px] font-bold text-slate-300 block">{t('editor.sectionFootnotesLabel')}</span>
                  {sectionFootnotes.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">{t('editor.noFootnotesInSection')}</p>
                  ) : (
                    sectionFootnotes.map((fn) => (
                      <div key={fn.id} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono [color:var(--sun-acc)] font-bold">[^${fn.marker}]</span>
                          <button
                            onClick={() => insertTextAtCursor(`[^${fn.marker}]`)}
                            className="text-[10px] [color:var(--sun-acc)] hover:underline"
                          >
                            {t('editor.insertMarkerBtn')}
                          </button>
                        </div>
                        {fn.term && <div className="font-bold text-white text-[11px]">{fn.term}</div>}
                        <div className="text-slate-300 text-[11px]">{fn.text}</div>
                        <PanelInsert choices={[{ label: fn.term || fn.marker.toString(), text: fn.text }]} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB: COURSE TAGS ("додав автором тег під час написання книги") */}
            {rightPanelTab === 'workText' && rightPanelSubTab === 'course_tags' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider [color:var(--sun-acc)]">
                    {t('editor.courseTagsHeading')}
                  </span>
                  <button
                    onClick={() => setShowCourseTagModal(true)}
                    disabled={!selectedText.trim()}
                    title={!selectedText.trim() ? t('editor.needSelectionForTag') : undefined}
                    className="px-2 py-1 rounded-md [background-color:var(--sun-acc-20)] [color:var(--sun-soft)] text-[10px] font-bold border [border-color:var(--sun-acc-40)] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {t('editor.addCourseTagBtn')}
                  </button>
                </div>

                {!selectedText.trim() && (
                  <p className="text-[11px] text-slate-500 italic">{t('editor.needSelectionForTag')}</p>
                )}

                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate-300 block">{t('editor.sectionCourseTagsLabel')}</span>
                  {sectionCourseTags.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">{t('editor.noCourseTagsInSection')}</p>
                  ) : (
                    sectionCourseTags.map((tag) => (
                      <div key={tag.id} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1 font-bold text-white">
                            <Tag className="w-3 h-3 [color:var(--sun-acc)] shrink-0" />
                            {tag.label}
                          </span>
                          <button
                            onClick={() => {
                              onUpdateBook({
                                ...book,
                                course: {
                                  ...(book.course || { enabled: true, title: book.title, tags: [], materials: [] }),
                                  tags: (book.course?.tags || []).filter((x) => x.id !== tag.id),
                                },
                              });
                            }}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-400 italic truncate">"{tag.textSnippet}"</div>
                        <PanelInsert choices={[{ label: tag.label, text: tag.textSnippet }]} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: AI ASSISTANT */}
            {rightPanelTab === 'workAi' && rightPanelSubTab === 'ai' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                  <span className="text-xs font-bold [color:var(--sun-acc)] uppercase tracking-wider flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" /> {t('editor.customAiRequest')}
                  </span>
                  <textarea
                    value={customAiPrompt}
                    onChange={(e) => setCustomAiPrompt(e.target.value)}
                    placeholder={t('editor.customAiPlaceholder')}
                    className="w-full h-16 p-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-hidden focus:[border-color:var(--sun-acc)] resize-none"
                  />
                  <button
                    onClick={() => handleTriggerAiEdit('custom')}
                    disabled={isGeneratingAi || !customAiPrompt.trim()}
                    className="w-full py-2 rounded-xl [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] text-slate-950 text-xs font-bold transition-all disabled:opacity-50"
                  >
                    {isGeneratingAi ? t('editor.generatingProposal') : t('editor.applyAiRequest')}
                  </button>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    {t('editor.quickEditModes')}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {aiPresets.map((preset) => {
                      const Icon = preset.icon;
                      return (
                        <button
                          key={preset.id}
                          onClick={() => handleTriggerAiEdit(preset.id)}
                          disabled={isGeneratingAi}
                          className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:[border-color:var(--sun-acc-40)] text-left text-xs text-slate-300 hover:text-white transition-all active:scale-95 disabled:opacity-40"
                        >
                          <Icon className="w-3.5 h-3.5 [color:var(--sun-acc)] shrink-0" />
                          <span className="truncate">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: SPELLCHECKER */}
            {rightPanelTab === 'workAi' && rightPanelSubTab === 'spellcheck' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <span className="text-xs font-bold text-slate-300">
                    {t('editor.problemsFound', { n: String(spellIssues.length) })}
                  </span>
                  <button
                    onClick={handleRunSpellcheck}
                    disabled={isCheckingGrammar}
                    className="text-xs [color:var(--sun-acc)] hover:[color:var(--sun-soft)] underline"
                  >
                    {t('editor.retryBtn')}
                  </button>
                </div>

                {spellIssues.length === 0 ? (
                  <div className="p-6 text-center text-slate-400 text-xs space-y-2">
                    <CheckCheck className="w-8 h-8 text-emerald-400 mx-auto" />
                    <p className="font-bold text-slate-200">{t('editor.textClean')}</p>
                    <p>{t('editor.noIssuesFound')}</p>
                  </div>
                ) : (
                  spellIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          issue.type === 'spelling' ? 'bg-rose-500/20 text-rose-300' :
                          issue.type === 'grammar' ? '[background-color:var(--sun-acc-20)] [color:var(--sun-soft)]' :
                          issue.type === 'style' ? 'bg-purple-500/20 text-purple-300' :
                          'bg-cyan-500/20 text-cyan-300'
                        }`}>
                          {issue.type}
                        </span>
                        <span className="font-mono text-rose-300 font-bold">
                          «{issue.word}»
                        </span>
                      </div>

                      <p className="text-slate-300">{issue.message}</p>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {issue.suggestions.map((sug, sIdx) => (
                          <button
                            key={sIdx}
                            onClick={() => handleReplaceSpellIssue(issue, sug)}
                            className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-medium text-[11px] border border-emerald-500/40"
                          >
                            {t('editor.replaceWith')} <b>{sug}</b>
                          </button>
                        ))}
                        <button
                          onClick={() => handleIgnoreIssue(issue.id)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 text-[11px]"
                        >
                          {t('editor.ignoreBtn')}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 6: DIFF PROPOSALS */}
            {rightPanelTab === 'workAi' && rightPanelSubTab === 'diff' && (
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    {t('editor.aiProposesHeading')}
                  </span>
                </div>

                {currentProposal ? (
                  <div className="p-4 rounded-xl bg-slate-900/90 border-2 [border-color:var(--sun-acc-40)] space-y-3 shadow-xl">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold [color:var(--sun-soft)] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        {currentProposal.instruction}
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs font-serif-book leading-relaxed max-h-60 overflow-y-auto">
                      {/* Кольори діфа — семантичними класами (nova-diff-*,
                          src/index.css), а не інлайновими text-emerald-200 /
                          text-rose-300. Ті класи задавали СВІТЛИЙ текст на
                          світлій же заливці, і в денній темі пропозиція ШІ
                          ставала нечитабельною: власник бачив порожні
                          зелені й рожеві плями замість слів. Тепер контраст
                          заданий явно для обох тем. */}
                      {currentProposal.diffSegments.map((segment, idx) => {
                        if (segment.type === 'added') {
                          return (
                            <span key={idx} className="nova-diff-ins px-0.5 rounded">
                              {segment.text}
                            </span>
                          );
                        }
                        if (segment.type === 'removed') {
                          return (
                            <span key={idx} className="nova-diff-del line-through px-0.5 rounded">
                              {segment.text}
                            </span>
                          );
                        }
                        return <span key={idx} className="nova-diff-same">{segment.text}</span>;
                      })}
                    </div>

                    <PanelInsert choices={[{ label: uiLang === 'en' ? 'Suggestion' : 'Пропозиція ШІ',
                      text: aiDraftText(currentProposal.proposedText), marked: true }]} />
                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button
                        onClick={handleAcceptProposal}
                        className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                      >
                        <Check className="w-4 h-4" />
                        <span>{t('editor.acceptChanges')}</span>
                      </button>
                      <button
                        onClick={handleRejectProposal}
                        className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-rose-600 text-white font-bold text-xs"
                      >
                        <X className="w-4 h-4" />
                        <span>{t('editor.rejectChanges')}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-slate-500 text-xs space-y-2 border border-dashed border-slate-800 rounded-xl">
                    <Sparkles className="w-6 h-6 mx-auto text-slate-600" />
                    <p>{t('editor.noActiveProposals')}</p>
                  </div>
                )}
              </div>
            )}

            {/* TAB 7: EMOTIONAL READER RESPONSE */}
            {rightPanelTab === 'workAi' && rightPanelSubTab === 'reader' && (
              <div className="space-y-3">
                <p className="text-[11px] text-slate-500 leading-relaxed">{t('editor.readerResponseIntro')}</p>

                {readerResponseError && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
                    {readerResponseError}
                  </div>
                )}

                {!readerResponseResult && !readerResponseError && !isSimulatingReader && (
                  <div className="p-6 text-center text-slate-500 text-xs space-y-2 border border-dashed border-slate-800 rounded-xl">
                    <Smile className="w-6 h-6 mx-auto text-slate-600" />
                    <p>{t('editor.readerResponseEmpty')}</p>
                  </div>
                )}

                {readerResponseResult && (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                      <h4 className="text-slate-400 font-semibold mb-1 text-xs">{t('editor.readerResponseImpressionTitle')}</h4>
                      <p className="text-slate-200 leading-relaxed text-xs">{readerResponseResult.impression}</p>
                      <PanelInsert choices={[{ label: uiLang === 'en' ? 'Impression' : 'Враження', text: aiDraftText(readerResponseResult.impression), marked: true }]} />
                    </div>

                    {readerResponseResult.dropOffRisk && (
                      <div className="p-3 rounded-xl [background-color:var(--sun-acc-10)] border [border-color:var(--sun-acc-30)] [color:var(--sun-soft)] text-xs">
                        <span className="font-semibold">{t('editor.readerResponseDropOffTitle')}:</span> {readerResponseResult.dropOffRisk}
                      </div>
                    )}

                    <div className="space-y-2">
                      {readerResponseResult.beats.map((b, idx) => (
                        <div
                          key={idx}
                          className={`p-3 rounded-xl border text-xs ${
                            b.intensity === 'high'
                              ? 'border-rose-500/40 bg-rose-500/10 text-rose-100'
                              : b.intensity === 'medium'
                                ? '[border-color:var(--sun-acc-40)] [background-color:var(--sun-acc-10)] [color:var(--sun-soft)]'
                                : 'border-slate-600 bg-slate-800/40 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-bold">{b.emotion}</span>
                            <span className="text-[10px] text-slate-500">{b.location}</span>
                          </div>
                          {b.note && <p className="mb-1">{b.note}</p>}
                          {b.quote && <p className="italic text-slate-400">«{b.quote}»</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 8: ПОКАЗНИКИ ГЛАВИ + СИЛА ПОЧАТКУ (хвиля 2 плану 18 навичок, pokraschennya-navychok.md) */}
            {rightPanelTab === 'workAi' && rightPanelSubTab === 'metrics' && (
              <div className="space-y-4">
                {(() => {
                  const sortedChapters = [...book.chapters].sort((a, b) => a.order - b.order);
                  const firstChapter = sortedChapters[0];
                  const isFirstChapter = !!firstChapter && firstChapter.id === activeChapter?.id;
                  if (!isFirstChapter) return null;
                  const firstSection = [...firstChapter.sections].sort((a, b) => a.order - b.order)[0];
                  const hasText = !!(
                    (editorLanguageMode === 'en' && firstSection?.contentEn ? firstSection.contentEn : firstSection?.content) || ''
                  ).trim();
                  return (
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-slate-300 font-semibold text-xs flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 [color:var(--sun-acc)]" />
                          {t('editor.openingStrengthTitle')}
                        </h4>
                        <button
                          onClick={handleAnalyzeOpeningStrength}
                          disabled={isAnalyzingOpeningStrength || !hasText}
                          className="px-2.5 py-1 rounded-lg [background-color:var(--sun-acc-20)] hover:[background-color:var(--sun-acc-30)] [color:var(--sun-soft)] border [border-color:var(--sun-acc-40)] text-[11px] font-semibold transition-colors disabled:opacity-40"
                        >
                          {isAnalyzingOpeningStrength ? t('editor.openingStrengthRunning') : t('editor.openingStrengthBtn')}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">{t('editor.openingStrengthIntro')}</p>

                      {openingStrengthError && (
                        <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-[11px]">
                          {openingStrengthError}
                        </div>
                      )}

                      {openingStrengthResult && (
                        <div className="space-y-2">
                          <div className="flex items-baseline gap-2">
                            <span className="text-lg font-bold [color:var(--sun-soft)]">{openingStrengthResult.score}%</span>
                            <p className="text-[11px] text-slate-400">{openingStrengthResult.summary}</p>
                          </div>
                          <PanelInsert choices={[{ label: uiLang === 'en' ? 'Summary' : 'Підсумок', text: aiDraftText(openingStrengthResult.summary), marked: true }]} />
                          <div className="space-y-1.5">
                            {openingStrengthResult.checklist.map((item) => (
                              <div
                                key={item.id}
                                className={`flex items-start gap-2 p-2 rounded-lg text-[11px] ${
                                  item.present
                                    ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-100'
                                    : '[background-color:var(--sun-acc-10)] border [border-color:var(--sun-acc-30)] [color:var(--sun-soft)]'
                                }`}
                              >
                                {item.present ? (
                                  <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                ) : (
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold">{uiLang === 'en' ? item.labelEn : item.labelUk}</p>
                                  {item.note && <p className="text-slate-400">{item.note}</p>}
                                  {item.quote && <p className="italic text-slate-500 mt-0.5">«{item.quote}»</p>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-slate-300 font-semibold text-xs flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-sky-400" />
                      {t('editor.chapterMetricsPanelTitle')}
                    </h4>
                    {chapterMetricsAnalyzedAt && (
                      <span className="text-[10px] text-slate-600">
                        {new Date(chapterMetricsAnalyzedAt).toLocaleTimeString(uiLang === 'en' ? 'en-US' : 'uk-UA', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">{t('editor.chapterMetricsIntro')}</p>

                  {chapterMetricsError && (
                    <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-[11px]">
                      {chapterMetricsError}
                    </div>
                  )}

                  {!chapterMetrics && !chapterMetricsError && !isAnalyzingChapterMetrics && (
                    <div className="p-6 text-center text-slate-500 text-xs space-y-2 border border-dashed border-slate-800 rounded-xl">
                      <BarChart3 className="w-6 h-6 mx-auto text-slate-600" />
                      <p>{t('editor.chapterMetricsEmpty')}</p>
                    </div>
                  )}

                  {chapterMetrics && (
                    <div className="space-y-2">
                      {Object.entries(chapterMetrics)
                        .sort((a, b) => b[1] - a[1])
                        .map(([id, score]) => {
                          const spec = SKILL_MARKER_BY_ID[id];
                          if (!spec) return null;
                          return (
                            <div key={id} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-300 font-medium">{uiLang === 'en' ? spec.titleEn : spec.titleUk}</span>
                                <span className="text-slate-400 font-mono">{score}%</span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                <div className="h-full bg-sky-500 rounded-full" style={{ width: `${score}%` }} />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            )}

          </div>
          </PanelInsertContext.Provider>
        </aside>
      )}

      {/* Згорнута права панель: стрілка на правому краї розгортає її (див. showRightPanel вище). */}
      {!showRightPanel && (
        <button
          type="button"
          onClick={() => setShowRightPanel(true)}
          data-right-panel-expand
          data-tour="editor__5"
          style={sunVars as React.CSSProperties}
          className="absolute right-0 top-1/2 z-30 flex h-24 w-12 touch-manipulation -translate-y-1/2 items-center justify-center rounded-l-xl border border-r-0 border-slate-800 bg-slate-950/90 backdrop-blur-xl [color:var(--sun-acc)] shadow-lg transition-colors hover:[background-color:var(--sun-acc-20)] hover:[color:var(--sun-soft)]"
          title={t('editor.rightPanelExpand')}
          aria-label={t('editor.rightPanelExpand')}
          aria-expanded={false}
        >
          <ChevronLeft className="size-7" aria-hidden="true" />
        </button>
      )}

      {showPrototypeTransfer && <GrabfusionConnectModal characterBookId={book.id} onClose={() => setShowPrototypeTransfer(false)} />}

      {/* CHARACTER EDIT MODAL */}
      {editingCharacter && (
        <CharacterEditModal
          character={editingCharacter}
          book={book}
          isOpen={!!editingCharacter}
          onClose={() => setEditingCharacter(null)}
          onSave={handleSaveCharacterDossier}
        />
      )}

      {/* ADD PARTICIPANTS MODAL */}
      {showAddParticipantsModal && (
        <AddParticipantsModal
          allCharacters={book.characters}
          currentSceneCharacters={sceneCharacters}
          chapterTitle={activeChapter?.title || t('editor.defaultChapterFallback')}
          sectionTitle={activeSection?.title || t('editor.defaultSectionFallback')}
          isOpen={showAddParticipantsModal}
          onClose={() => setShowAddParticipantsModal(false)}
          onConfirm={handleConfirmParticipants}
          onCreateNewCharacter={() => {
            const newChar: Character = {
              id: `char-${Date.now()}`,
              bookId: book.id,
              name: 'Новий персонаж',
              role: 'ally',
              appearance: {},
              personality: {
                strengths: [],
                weaknesses: [],
                fears: [],
                desires: [],
                goals: [],
                motivation: '',
                internalConflict: '',
              },
              biography: '',
              relationships: [],
              tags: [],
            };
            onUpdateBook(
              { ...book, characters: [...book.characters, newChar] },
              'Створення персонажа',
              `Створено нового персонажа «${newChar.name}»`
            );
            setEditingCharacter(newChar);
          }}
        />
      )}

      {/* Підбір сутності під час набору (постановка, п. 3). Живе на рівні
          компонента, а не в редакторі: список малюється у `position: fixed`
          за координатами курсора, і всередині прокручуваної колонки сторінки
          він обрізався б її межами. */}
      <EntitySlashMenu editor={enEditor?.isFocused ? enEditor : uaEditor} characters={book.characters || []} />

      {/* AI CHARACTER & ART GENERATION MODAL (Nano Banana, Leonardo.ai) */}
      {showGenerateHeroModal && (
        <GenerateCharacterModal
          isOpen={showGenerateHeroModal}
          onClose={() => {
            setShowGenerateHeroModal(false);
            setHeroToEnhance(null);
          }}
          characterToEnhance={heroToEnhance}
          allCharacters={book.characters}
          genre={book.genre}
          visualBible={book.visualBible}
          onApplyAvatarToCharacter={handleApplyAvatarToCharacter}
          onAddNewCharacterWithArt={handleAddNewCharacterWithArt}
          preferredAiModelId={book.preferredAiModelId || undefined}
        />
      )}

      {/* ШЛЯХ ГЕРОЯ — конструктор сюжетної дуги за мономіфом */}
      {showHeroJourney && (
        <HeroJourneyModal
          isOpen={showHeroJourney}
          onClose={() => setShowHeroJourney(false)}
          book={book}
          preferredAiModelId={book.preferredAiModelId || undefined}
          currentModelLabel={
            effectiveAiModelId
              ? aiCoreModels.find((m) => m.id === effectiveAiModelId)?.label || effectiveAiModelId
              : t('editor.aiModelSelectAuto')
          }
        />
      )}

      {/* AI-КОУЧ — значок ✦ біля виділення тексту (coachPill) і сама модалка. */}
      {coachPill && (
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openCoachWithSelection(coachPill.kind === 'en')}
          className="fixed z-[60] flex items-center gap-1 px-2 py-1 rounded-full bg-cyan-500 text-slate-950 text-[11px] font-semibold shadow-lg shadow-cyan-500/30 hover:bg-cyan-400 transition-colors"
          style={{ left: coachPill.x + 6, top: coachPill.y + 4 }}
          title={t('editor.coachButtonTitle')}
        >
          <Sparkles className="w-3 h-3" />
          {t('editor.coachPillLabel')}
        </button>
      )}
      <CoachModal
        isOpen={coachOpen}
        onClose={() => setCoachOpen(false)}
        book={book}
        seed={coachSeed}
        preferredAiModelId={book.preferredAiModelId || undefined}
        currentModelLabel={
          effectiveAiModelId
            ? aiCoreModels.find((m) => m.id === effectiveAiModelId)?.label || effectiveAiModelId
            : t('editor.aiModelSelectAuto')
        }
        onInsertToBook={insertCoachTextToBook}
      />

      {/* ВСТАВКА ЗОБРАЖЕННЯ З ГАЛЕРЕЇ */}
      {showInsertImageModal && (
        <InsertImageModal
          book={book}
          onInsert={handleInsertGalleryImage}
          onClose={() => setShowInsertImageModal(false)}
        />
      )}

      {/* МОВА ТА СЛОВНИК ПЕРЕВІРКИ */}
      {showProofingModal && (
        <ProofingLanguageModal
          language={proofingLanguage}
          spellcheckEnabled={spellcheckEnabled}
          customDictionary={book.customDictionary ?? []}
          onChangeLanguage={setProofingLanguage}
          onToggleSpellcheck={setSpellcheckEnabled}
          onChangeDictionary={(words) => onUpdateBook({ ...book, customDictionary: words })}
          onClose={() => setShowProofingModal(false)}
        />
      )}

      {/* ПІДКЛЮЧЕННЯ ШРИФТУ З GOOGLE FONTS */}
      {showFontModal && (
        <FontInstallModal
          installedFonts={customFonts}
          onInstall={handleInstallFont}
          onRemove={handleRemoveFont}
          onClose={() => setShowFontModal(false)}
        />
      )}

      {/* ПОШУК І ЗАМІНА ПО ВСІЙ КНИЗІ */}
      {showBookSearch && (
        <BookSearchModal
          book={book}
          onUpdateBook={onUpdateBook}
          onNavigateToMatch={handleNavigateToSearchMatch}
          onClose={() => setShowBookSearch(false)}
        />
      )}

      {/* МОДАЛ «ДІАЛОГИ ГЕРОЯ» (п. 2 постановки 23.09.2026) */}
      {showDialogueModal && (
        <CharacterDialogueModal
          characters={book.characters || []}
          initialCharacterId={dialogueModalCharId}
          onSave={handleSaveCharacterDialogues}
          onClose={() => setShowDialogueModal(false)}
        />
      )}

      {dialogueToast && (
        <div className="fixed bottom-6 right-6 z-[130] px-4 py-2.5 rounded-xl bg-cyan-500/90 text-slate-950 text-xs font-bold shadow-2xl">
          {dialogueToast}
        </div>
      )}

      {/* FOOTNOTE CREATION MODAL */}
      {showFootnoteModal && (
        <div
          onClick={() => setShowFootnoteModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-950 border border-slate-800 rounded-2xl max-w-md w-full p-6 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <BookMarked className="w-5 h-5 [color:var(--sun-acc)]" />
                <h3 className="text-sm font-bold">{t('editor.insertFootnoteHeading')}</h3>
              </div>
              <button onClick={() => setShowFootnoteModal(false)} className="text-slate-400 hover:text-white font-bold">✕</button>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t('editor.termLabel')}</label>
              <input
                type="text"
                placeholder="напр. Нейроінтерфейс Сварог"
                value={modalFnTerm}
                onChange={(e) => setModalFnTerm(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t('editor.footnoteTextLabel')}</label>
              <textarea
                rows={3}
                placeholder={t('editor.footnoteTextPlaceholder')}
                value={modalFnText}
                onChange={(e) => setModalFnText(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowFootnoteModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
              >
                {t('editor.cancel')}
              </button>
              <button
                onClick={handleInsertFootnote}
                disabled={!modalFnText.trim()}
                className="px-4 py-2 rounded-xl [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] disabled:opacity-40 text-slate-950 font-bold text-xs"
              >
                {t('editor.insertFootnoteBtnWithNum', { n: String((book.footnotes || []).length + 1) })}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR CREATION MODAL */}
      {showQrModal && (
        <div
          onClick={() => setShowQrModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-950 border border-slate-800 rounded-2xl max-w-md w-full p-6 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 [color:var(--sun-acc)]" />
                <h3 className="text-sm font-bold">{t('editor.insertQrHeading')}</h3>
              </div>
              <button onClick={() => setShowQrModal(false)} className="text-slate-400 hover:text-white font-bold">✕</button>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t('editor.qrActionType')}</label>
              <select
                value={modalQrType}
                onChange={(e) => setModalQrType(e.target.value as any)}
                className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
              >
                <option value="url">{t('editor.qrTypeUrl')}</option>
                <option value="secret">{t('editor.qrTypeSecret')}</option>
                <option value="audio">{t('editor.qrTypeAudio')}</option>
                <option value="social">{t('editor.qrTypeSocial')}</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t('editor.tagNameLabel')}</label>
              <input
                type="text"
                placeholder="напр. Саундтрек сцени"
                value={modalQrTitle}
                onChange={(e) => setModalQrTitle(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">
                {modalQrType === 'url' ? t('editor.urlLabel') : t('editor.textOrLinkLabel')}
              </label>
              <input
                type="text"
                placeholder="https://..."
                value={modalQrPayload}
                onChange={(e) => setModalQrPayload(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 font-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowQrModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
              >
                {t('editor.cancel')}
              </button>
              <button
                onClick={handleInsertQR}
                disabled={!modalQrTitle.trim() || !modalQrPayload.trim()}
                className="px-4 py-2 rounded-xl [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] disabled:opacity-40 text-slate-950 font-bold text-xs"
              >
                {t('editor.generateAndInsertQr')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COURSE TAG CREATION MODAL */}
      {showCourseTagModal && (
        <div
          onClick={() => setShowCourseTagModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-950 border border-slate-800 rounded-2xl max-w-md w-full p-6 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 [color:var(--sun-acc)]" />
                <h3 className="text-sm font-bold">{t('editor.insertCourseTagHeading')}</h3>
              </div>
              <button onClick={() => setShowCourseTagModal(false)} className="text-slate-400 hover:text-white font-bold">✕</button>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t('editor.courseTagSelectedTextLabel')}</label>
              <div className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-300 italic max-h-24 overflow-y-auto">
                "{selectedText}"
              </div>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t('editor.courseTagLabelInput')}</label>
              <input
                type="text"
                placeholder={t('editor.courseTagLabelPlaceholder')}
                value={modalCourseTagLabel}
                onChange={(e) => setModalCourseTagLabel(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowCourseTagModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
              >
                {t('editor.cancel')}
              </button>
              <button
                onClick={handleAddCourseTag}
                disabled={!modalCourseTagLabel.trim() || !selectedText.trim()}
                className="px-4 py-2 rounded-xl [background-color:var(--sun-acc)] hover:[background-color:var(--sun-acc-80)] disabled:opacity-40 text-slate-950 font-bold text-xs"
              >
                {t('editor.createCourseTagBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Вільне вікно учасників сцени (після «Відкріпити») */}
      {participantsUnpinned && (
        <DraggablePanel
          title={<span className="flex items-center gap-2"><Users className="w-3.5 h-3.5 [color:var(--sun-acc)]" /> {t('editor.sceneParticipants', { n: sceneCharacters.length })}</span>}
          initialWidth={420}
          initialHeight={620}
          minWidth={320}
          minHeight={300}
          storageKey="nova_editor_participantsPanelRect"
          bodyClassName="p-3 overflow-auto"
          onClose={() => setParticipantsUnpinned(false)}
        >
          <PanelInsertContext.Provider value={panelTarget}>{renderSceneParticipants()}</PanelInsertContext.Provider>
        </DraggablePanel>
      )}

      {/* Вільне вікно англійського перекладу (після «Відкріпити переклад») */}
      {translationDetached && (
        <DraggablePanel
          title={<span className="flex items-center gap-2">🇬🇧 <span className="text-slate-100">English Edition — {activeSection?.titleEn || activeSection?.title || ''}</span></span>}
          initialWidth={620}
          initialHeight={560}
          minWidth={360}
          minHeight={300}
          storageKey="nova_editor_enPanelRect"
          bodyClassName="p-4 flex flex-col overflow-hidden"
          onClose={() => setTranslationDetached(false)}
        >
          <div className="flex flex-col h-full gap-2">
            <div className="flex items-center justify-end gap-1.5 shrink-0">
              {renderFormatToolbar(true)}
              {renderRulerToggle()}
            </div>
            <input
              type="text"
              value={activeSection?.titleEn || ''}
              placeholder="Section Title (EN)"
              onChange={(e) => {
                const updated = book.chapters.map((c) =>
                  c.id === activeChapter?.id
                    ? { ...c, sections: c.sections.map((s) => (s.id === activeSection?.id ? { ...s, titleEn: e.target.value } : s)) }
                    : c
                );
                onUpdateBook({ ...book, chapters: updated });
              }}
              className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-bold shrink-0"
            />
            <PageColumn
              widthMm={pageGeometry.contentWidthMm}
              zoomFactor={pageZoomFactor}
              scaleMode={pageScaleMode}
              className="flex-1 min-h-0 rounded-xl border border-slate-800"
              showVerticalRuler={showRulers}
              pagination={enPagination}
              pageGeometry={pageGeometry}
              ruler={
                showRulers ? (
                  <PageRuler
                    sheetWidthMm={pageGeometry.pageWidthMm}
                    textWidthMm={pageGeometry.contentWidthMm}
                    zoomFactor={pageZoomFactor}
                    scaleMode={pageScaleMode}
                    insideMm={pageGeometry.margins.insideMm}
                    outsideMm={pageGeometry.margins.outsideMm}
                    verticalRulerWidthPx={VERTICAL_RULER_WIDTH_PX}
                    onChangeMargins={handleChangeMargins}
                  />
                ) : null
              }
            >
              <EditorContent
                editor={enEditor}
                style={manuscriptTextStyle}
                className="text-slate-900 py-3"
              />
            </PageColumn>
          </div>
        </DraggablePanel>
      )}

      {/* Вільне вікно AI Редактора (читабельність + зауваження) — викликається
          правим кліком по задньому полю редактора */}
      {(showReadabilityWidget || showAiIssuesWidget) && (
        <DraggablePanel
          title={<span className="flex items-center gap-2"><Sparkles className="w-3.5 h-3.5 text-cyan-400" /> {t('editor.aiAssistantPanelTitle')}</span>}
          initialWidth={460}
          initialHeight={560}
          minWidth={340}
          minHeight={300}
          storageKey="nova_editor_aiAssistantPanelRect"
          bodyClassName="p-4 overflow-auto"
          onClose={() => {
            setShowReadabilityWidget(false);
            setShowAiIssuesWidget(false);
          }}
        >
          <AiReadabilityPanel
            text={activeSection?.content || ''}
            sectionId={activeSection?.id || ''}
            showReadability={showReadabilityWidget}
            showIssues={showAiIssuesWidget}
          />
        </DraggablePanel>
      )}

      {/* Поповер поведінкових шаблонів героя (наведення на картку учасника сцени
          або на героя в підменю «Вставити репліку героя»). Клік по шаблону
          вставляє його в текст сцени в позицію курсора. */}
      {behaviorPopover &&
        (() => {
          const char = book.characters.find((c) => c.id === behaviorPopover.charId);
          if (!char) return null;
          // Плоский список behaviorPatterns + розгорнута бібліотека
          // behaviorPatternLibrary (5 тригерів) — те саме джерело, що й
          // згенероване /api/ai/generate-behavior-patterns у вкладці
          // «Персонажі» (див. CharactersView.tsx), лише письменник туди
          // раніше не бачив жодного шляху вставки, крім ручного копіювання.
          const patterns = collectInsertablePatterns(char);
          /*
           * Готові діалоги — те, що відкриває слеш-запис
           * `/character:Ім'я:діалог`. Показуємо їх і ТУТ, при наведенні:
           * інакше автор бачив би список лише тоді, коли вже знає жест, і не
           * мав би жодного способу помітити, що діалоги взагалі є.
           * `collectDialogueTemplates` падає на поведінкові шаблони, якщо
           * власних діалогів у героя ще немає — тож порожнім цей блок буває
           * рівно тоді, коли й стара секція порожня.
           */
          const dialogues = collectDialogueTemplates(char);
          const ownDialogues = (char.dialogueTemplates || []).filter((d) => d.trim()).length > 0;
          const popW = 360;
          const popH = Math.min(420, 96 + patterns.length * 30 + dialogues.length * 30 + 40);
          const left = Math.max(8, Math.min(behaviorPopover.x + 16, window.innerWidth - popW - 8));
          const top = Math.max(8, Math.min(behaviorPopover.y + 16, window.innerHeight - popH - 8));
          return (
            <div
              className="fixed z-[90] rounded-xl bg-slate-950 border border-violet-500/40 shadow-2xl shadow-black/70 p-3 text-xs"
              style={{ left, top, width: popW }}
              onMouseDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              onMouseEnter={cancelBehaviorPopoverClose}
              onMouseLeave={() => {
                cancelBehaviorPopoverClose();
                setBehaviorPopover(null);
              }}
            >
              <div className="flex items-center gap-1.5 pb-2 mb-2 border-b border-violet-500/20 min-w-0">
                {char.avatarUrl ? (
                  <img src={char.avatarUrl} alt="" className="w-7 h-7 rounded-lg object-cover shrink-0 border border-violet-500/30" />
                ) : (
                  <div className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-[10px] font-bold [color:var(--sun-acc)] shrink-0">
                    {char.name?.charAt(0) || '?'}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-slate-100 text-[11px] truncate">
                    {char.name} {char.surname || ''}
                  </div>
                  <div className="text-[10px] text-violet-300/80 flex items-center gap-1">
                    <Wand2 className="w-2.5 h-2.5" />
                    {t('editor.behaviorPatternsTitle')}
                  </div>
                </div>
                <span className="px-1.5 py-0.5 rounded-md bg-violet-500/10 border border-violet-500/30 text-violet-300 text-[10px] font-bold shrink-0">
                  {patterns.length}
                </span>
              </div>
              {patterns.length === 0 ? (
                <p className="text-[11px] text-slate-500 italic leading-relaxed">
                  {t('editor.behaviorPatternsEmpty')}
                </p>
              ) : (
                <ul className="space-y-1 max-h-52 overflow-y-auto pr-1">
                  {patterns.map((p, i) => (
                    <li key={i}>
                      <button
                        onClick={() => handleInsertBehaviorPattern(p)}
                        className="w-full text-left text-[11px] text-slate-200 leading-snug flex gap-1.5 px-1.5 py-1 rounded-lg hover:bg-violet-500/15 hover:text-white transition-colors"
                        title={t('editor.behaviorPatternInsertTitle')}
                      >
                        <span className="text-violet-400 shrink-0 mt-0.5">•</span>
                        <span className="min-w-0">{p}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {patterns.length > 0 && (
                <p className="mt-2 pt-2 border-t border-violet-500/15 text-[10px] text-violet-300/60 flex items-center gap-1">
                  <MousePointerClick className="w-3 h-3" />
                  {t('editor.behaviorPatternInsertHint')}
                </p>
              )}

              {/* ГОТОВІ ДІАЛОГИ ГЕРОЯ (п. 2 постановки 23.09.2026). Клік
                  вставляє репліку РАЗОМ із тегами героя та діалогу — тобто
                  тим самим шляхом, що й слеш-запис у канві. */}
              <div className="mt-3 pt-3 border-t border-cyan-500/20">
                <div className="flex items-center gap-1.5 pb-1.5 min-w-0">
                  <div className="text-[10px] text-cyan-300/80 flex items-center gap-1 min-w-0 flex-1">
                    <Quote className="w-2.5 h-2.5" />
                    <span className="truncate">{t('editor.dialoguesTitle')}</span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold shrink-0">
                    {dialogues.length}
                  </span>
                </div>
                {!ownDialogues && dialogues.length > 0 && (
                  <p className="text-[10px] text-slate-500 italic mb-1.5">
                    {t('editor.dialoguesEmpty')}
                  </p>
                )}
                {dialogues.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic leading-relaxed">
                    {t('editor.dialoguesEmpty')}
                  </p>
                ) : (
                  <ul className="space-y-1 max-h-40 overflow-y-auto pr-1" data-editor-dialogue-list>
                    {dialogues.map((d, i) => (
                      <li key={i}>
                        <button
                          onClick={() => handleInsertDialogue(`${char.name}${char.surname ? ` ${char.surname}` : ''}`.trim(), d)}
                          className="w-full text-left text-[11px] text-slate-200 leading-snug flex gap-1.5 px-1.5 py-1 rounded-lg hover:bg-cyan-500/15 hover:text-white transition-colors"
                          title={t('editor.dialogueInsertTitle')}
                          data-editor-dialogue-item={i}
                        >
                          <span className="text-cyan-400 shrink-0 mt-0.5">❝</span>
                          <span className="min-w-0">{d}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-[10px] text-cyan-300/60 flex items-center gap-1 leading-relaxed">
                  <MousePointerClick className="w-3 h-3 shrink-0" />
                  {t('editor.dialogueInsertHint')}
                </p>
              </div>
            </div>
          );
        })()}

      {/* Контекстне меню (правий клік по задньому полю редактора).
          Позиція скоригована в useLayoutEffect: якщо знизу від курсора мало
          місця — меню розкривається вгору від курсора. */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed z-[70] w-64 rounded-2xl bg-slate-950 border border-slate-700 shadow-2xl shadow-black/60 p-1.5 text-xs"
          style={{
            left: contextMenuPos ? contextMenuPos.x : contextMenu.x,
            top: contextMenuPos ? contextMenuPos.y : contextMenu.y,
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {t('editor.contextMenuHeading')}
          </div>

          <button
            onClick={() => {
              setShowReadabilityWidget((v) => !v);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="flex-1 text-slate-200">{t('editor.contextMenuReadability')}</span>
            {showReadabilityWidget && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
          </button>

          <button
            onClick={() => {
              setShowAiIssuesWidget((v) => !v);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors"
          >
            <AlertCircle className="w-3.5 h-3.5 [color:var(--sun-acc)] shrink-0" />
            <span className="flex-1 text-slate-200">{t('editor.contextMenuIssues')}</span>
            {showAiIssuesWidget && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
          </button>

          {/* Вставити зображення з медіатеки книги в позицію курсора */}
          <button
            onClick={() => {
              setShowInsertImageModal(true);
              setContextMenu(null);
            }}
            disabled={isReader}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ImagePlus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="flex-1 text-slate-200">{t('editor.contextMenuInsertImage')}</span>
          </button>

          {/* Обговорити фрагмент у чаті. Стоїть ПЕРЕД генерацією абзаців
              навмисно: спершу «поговорити про текст», потім «дописати
              текст» — це порядок від легшої дії до тієї, що змінює книгу. */}
          {onDiscussInChat && (
            <button
              onClick={() => {
                setContextMenu(null);
                discussSelectionInChat();
              }}
              disabled={!hasFragmentToDiscuss()}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title={hasFragmentToDiscuss() ? undefined : t('editor.discussInChatNoSelection')}
            >
              <MessagesSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="flex-1 text-slate-200">{t('editor.contextMenuDiscussInChat')}</span>
            </button>
          )}

          {/* Озвучити фрагмент (ElevenLabs) — будь-яке непорожнє виділення,
              як і «Обговорити в чаті» вище: працює і на слово, і на абзац. */}
          <div>
            <button
              onClick={() => setShowNarrationSubmenu((v) => !v)}
              disabled={!hasFragmentToDiscuss() || narrationBusy !== null}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title={hasFragmentToDiscuss() ? undefined : t('editor.discussInChatNoSelection')}
            >
              <Volume2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="flex-1 text-slate-200">{t('editor.contextMenuNarrate')}</span>
              {!narrationAccess.hasAccess && !narrationAccess.loading && (
                <span className="text-[9px] font-mono font-bold [color:var(--sun-acc)] uppercase">Pro</span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${showNarrationSubmenu ? 'rotate-180' : ''}`}
              />
            </button>

            {showNarrationSubmenu && (
              <div className="pl-6 pr-1 pb-1 flex flex-col gap-0.5">
                {(['uk', 'en'] as const).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => {
                      setContextMenu(null);
                      setShowNarrationSubmenu(false);
                      void narrateSelection(lang);
                    }}
                    disabled={narrationBusy !== null}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.06] text-left transition-colors text-[12px] text-slate-300 disabled:opacity-50"
                  >
                    {narrationBusy === lang ? (
                      <RotateCcw className="w-3 h-3 animate-spin shrink-0" />
                    ) : (
                      <Volume2 className="w-3 h-3 shrink-0 text-sky-400/70" />
                    )}
                    {lang === 'uk' ? t('editor.narrationLangUk') : t('editor.narrationLangEn')}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Абзац(и) за виділеним фрагментом — розгортається вибором кількості.
              Вимкнений, поки виділення немає: інакше пункт обіцяв би дію, яка
              одразу поверне помилку. */}
          <div>
            <button
              onClick={() => setShowSelectionSubmenu((v) => !v)}
              disabled={isReader || !hasUsableSelection() || selectionAiBusy !== null}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title={hasUsableSelection() ? undefined : t('editor.selectionAiNoSelection')}
            >
              <Sparkles className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
              <span className="flex-1 text-slate-200">{t('editor.contextMenuSelectionParagraphs')}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${showSelectionSubmenu ? 'rotate-180' : ''}`}
              />
            </button>

            {showSelectionSubmenu && (
              <div className="pl-6 pr-1 pb-1 flex flex-col gap-0.5">
                {([1, 2, 3] as const).map((count) => (
                  <button
                    key={count}
                    onClick={() => {
                      setContextMenu(null);
                      setShowSelectionSubmenu(false);
                      void runSelectionParagraphs(count);
                    }}
                    disabled={selectionAiBusy !== null}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-white/[0.06] transition-colors disabled:opacity-40"
                  >
                    {t('editor.selectionAiCount', { count: String(count) })}
                  </button>
                ))}
                <div className="px-2.5 pt-1 text-[10px] leading-snug text-slate-500">
                  {t('editor.selectionAiPromptHint')}
                </div>
              </div>
            )}
          </div>

          {/* Вставити репліку героя — розгортається переліком героїв книги */}
          <div className="pt-1 mt-1 border-t border-white/[0.06]">
            <button
              onClick={() => setShowReplicaSubmenu((v) => !v)}
              disabled={isReader}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <MessageSquare className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span className="flex-1 text-slate-200">{t('editor.contextMenuInsertReplica')}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                  showReplicaSubmenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showReplicaSubmenu && (
              <div className="mt-1 max-h-52 overflow-y-auto space-y-0.5 pr-0.5">
                {sceneCharacterList.length === 0 ? (
                  <div className="px-2.5 py-2 text-[11px] text-slate-500 italic">
                    {book.characters.length === 0
                      ? t('editor.contextMenuNoCharacters')
                      : t('editor.contextMenuNoSceneCharacters')}
                  </div>
                ) : (
                  sceneCharacterList.map((c) => {
                    const hasPatterns = (c.behaviorPatterns || []).length > 0;
                    return (
                      <button
                        key={c.id}
                        onClick={() => {
                          handleInsertCharacterLine(c.id);
                          setShowReplicaSubmenu(false);
                        }}
                        onMouseEnter={(e) => {
                          cancelBehaviorPopoverClose();
                          setBehaviorPopover({ charId: c.id, x: e.clientX, y: e.clientY });
                        }}
                        onMouseLeave={scheduleBehaviorPopoverClose}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.06] text-left transition-colors"
                        title={hasPatterns ? t('editor.behaviorPatternHoverTitle') : undefined}
                      >
                        {c.avatarUrl ? (
                          <img src={c.avatarUrl} alt="" className="w-6 h-6 rounded-md object-cover shrink-0" />
                        ) : (
                          <div className="w-6 h-6 rounded-md bg-slate-800 border border-slate-700 flex items-center justify-center text-[10px] font-bold [color:var(--sun-acc)] shrink-0">
                            {c.name?.charAt(0) || '?'}
                          </div>
                        )}
                        <span className="flex-1 min-w-0 truncate text-slate-200 text-[11px]">
                          {c.name} {c.surname || ''}
                          {c.alias && <span className="text-slate-500 italic"> «{c.alias}»</span>}
                        </span>
                        {hasPatterns && (
                          <Wand2 className="w-3 h-3 text-violet-400/80 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Меню правого кліку по фото: «Проаналізувати фото і згенерувати AI текст книги» → 1/2/3 абзаци. */}
      {aiImageMenu && (
        <div
          className="fixed z-[80] w-60 rounded-2xl bg-slate-950 border [border-color:var(--sun-acc-40)] shadow-2xl shadow-black/60 p-1.5 text-xs"
          style={{ left: aiImageMenu.x, top: aiImageMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="px-2.5 py-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider [color:var(--sun-acc)]">
            <Sparkles className="w-3 h-3 shrink-0" />
            {t('editor.aiImageMenuHeading')}
          </div>
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              onClick={() => handleChooseParagraphCount(n as 1 | 2 | 3)}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors"
            >
              <span className="flex-1 text-slate-200">{t(`editor.aiGenerateParagraphs${n}`)}</span>
            </button>
          ))}

          {/* Промпт кожної з трьох кнопок вище — окремий шаблон, який
              редагується в «Конструкторі промтів». Звідси в нього є
              прямий перехід, уже з контекстом саме цього фото. */}
          <div className="mt-1 pt-1 border-t border-slate-800">
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {t('editor.aiEditPromptHeading')}
            </div>
            {[1, 2, 3].map((n) => (
              <button
                key={`edit-${n}`}
                onClick={() => handleEditPromptForCount(n as 1 | 2 | 3)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.06] text-left transition-colors"
              >
                <SlidersHorizontal className="w-3 h-3 shrink-0 text-slate-500" />
                <span className="flex-1 text-slate-400">{t(`editor.aiEditPrompt${n}`)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Пікер робочого модуля — рушій книги не аналізує фото (Q8/Q14 grilling-сесії). */}
      {aiEnginePicker && (
        <div
          className="fixed z-[80] w-72 rounded-2xl bg-slate-950 border [border-color:var(--sun-acc-40)] shadow-2xl shadow-black/60 p-1.5 text-xs"
          style={{ left: aiEnginePicker.x, top: aiEnginePicker.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider [color:var(--sun-acc)]">
            {t('editor.aiEnginePickerHeading')}
          </div>
          {(() => {
            const options = aiCoreModels.filter((m) => m.vision && m.available);
            if (options.length === 0) {
              return <div className="px-2.5 py-2 text-[11px] text-slate-500 italic">{t('editor.aiEnginePickerEmpty')}</div>;
            }
            return options.map((m) => (
              <button
                key={m.id}
                onClick={() => handlePickWorkingAiEngine(m.id, m.label)}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.06] text-left transition-colors"
              >
                <span className="flex-1 text-slate-200">{m.label}</span>
              </button>
            ));
          })()}
        </div>
      )}

      {/* Меню «Перейти до тегу» — фіксований поповер біля кнопки в тулбарі. */}
      {tagMenuOpen && (
        <>
          <div className="fixed inset-0 z-[75]" onClick={() => setTagMenuOpen(false)} />
          <div
            className="fixed z-[80] w-80 max-h-[60vh] overflow-y-auto rounded-2xl bg-slate-950 border border-emerald-500/40 shadow-2xl shadow-black/60 p-1.5 text-xs"
            style={{ left: tagMenuAnchor.x, top: tagMenuAnchor.y }}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center justify-between">
              <span>{t('editor.gotoTagTitle')}</span>
              <button onClick={() => setTagMenuOpen(false)} className="text-slate-500 hover:text-white">
                <X className="w-3 h-3" />
              </button>
            </div>
            {bookTags.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-slate-500 italic">{t('editor.noTagsHint')}</div>
            ) : (
              bookTags.map((tg) => (
                <button
                  key={`${tg.chapterId}-${tg.sectionId}-${tg.name}`}
                  onClick={() => handleGoToTag(tg)}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/[0.06] transition-colors"
                >
                  <span className="block text-emerald-300 font-semibold truncate">тега: {tg.name}</span>
                  <span className="block text-[10px] text-slate-500 truncate">{tg.chapterTitle} → {tg.sectionTitle}</span>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );

  // Вбудований режим — поверхня і є вкладка студії.
  if (!isFocusWindow) return editorSurface;

  return (
    <>
      {/*
        Місце редактора у вкладці не лишається порожнім: за розмиттям видно,
        куди подівся текст і як його повернути. Порожня сіра пляма позаду
        читалась би як поламаний екран, а не як «вікно відкрите».
      */}
      <div style={sunVars} className="flex-1 min-h-0 flex items-center justify-center bg-slate-900 text-center p-8">
        <div className="max-w-sm space-y-3">
          <Maximize2 className="w-8 h-8 [color:var(--sun-acc)] mx-auto" />
          <p className="text-sm text-slate-300">{t('editor.focusWindowPlaceholder')}</p>
          <button
            onClick={() => setIsFocusWindow(false)}
            className="px-4 py-2 rounded-xl [background-color:var(--sun-acc-20)] border [border-color:var(--sun-acc-40)] [color:var(--sun-soft)] text-xs font-bold hover:[background-color:var(--sun-acc-30)]"
          >
            {t('editor.focusWindowReturn')}
          </button>
        </div>
      </div>

      {/*
        Розмиття студії позаду — те саме, що у вікні аналітики. Клік по фону
        не закриває: у вікні набирають текст, і закриття по промаху коштувало
        б абзацу. Вихід — F12, Escape або хрестик.

        backdrop-filter НЕ можна ставити на саму панель: він створює
        containing block для `position: fixed`, і всі модалки редактора
        (вставка зображення, шрифти, контекстні меню) поїхали б відносно
        панелі замість вікна браузера.
      */}
      <div className="fixed inset-0 z-[190] bg-black/70 backdrop-blur-md" aria-hidden="true" />

      <DraggablePanel
        title={
          <span className="flex items-center gap-2">
            <Maximize2 className="w-3.5 h-3.5 [color:var(--sun-acc)] shrink-0" />
            {activeSection?.title || activeChapter?.title || t('editor.focusWindowTitle')}
          </span>
        }
        onClose={() => setIsFocusWindow(false)}
        /*
          Ключ сховища піднято до v2 НАВМИСНО. У кожного, хто вже відкривав
          вікно набору, у localStorage лежить збережений прямокутник 1280×860,
          і без нового ключа зміна нижче не подіяла б узагалі: збережений
          розмір перемагає початковий. Старий запис лишається недоторканим,
          просто більше не читається.
        */
        storageKey="nova.editor.window.v2"
        /*
          На всю ширину екрана, а не 1280 px. Вікно набору — режим «нічого
          зайвого», але всередині нього поруч із текстом стоять зміст книги
          ліворуч і панель персонажів праворуч: фіксована ширина з'їдалась
          ними, і сам текст лишався вузькою смугою посередині, ще й з
          порожніми полями обабіч вікна на широкому моніторі.
          `DraggablePanel` сам затискає розмір до `innerWidth/innerHeight − 24`
          і центрує вікно, тож тут передається саме розмір вікна браузера, а
          не число зі стелі. Це ПОЧАТКОВИЙ розмір: перетягнути й зменшити
          вікно письменник може як і раніше, і його вибір збережеться.
        */
        initialWidth={window.innerWidth}
        initialHeight={window.innerHeight}
        minWidth={520}
        minHeight={380}
        zIndex={200}
        headerClassName="bg-slate-950/90"
        bodyClassName="flex min-h-0"
      >
        {editorSurface}
      </DraggablePanel>
    </>
  );
};
