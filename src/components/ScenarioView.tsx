import React, { useState } from 'react';
import { 
  Clapperboard, 
  Flame, 
  MapPin, 
  Clock, 
  Users, 
  Sparkles, 
  Plus, 
  Trash2, 
  Activity, 
  Check, 
  Edit3, 
  ChevronRight,
  TrendingUp,
  Sliders,
  HelpCircle,
  Save
} from 'lucide-react';
import { Book, Scene, CharacterInScene } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import './SceneReader.css';

interface ScenarioViewProps {
  book: Book;
  onUpdateBook: (updatedBook: Book, logAction?: string, logDetails?: string) => void;
  onNavigateToSection: (chapterId: string, sectionId: string) => void;
  onSaveBook?: () => void;
}

type SceneItem = { scene: Scene; chapterId: string; chapterTitle: string; sectionId: string };

const ROW_HEIGHT = 148;
const BUFFER = 4;

// One scroll surface, including on iOS. Only mount rows near the viewport.
const SceneList = React.memo(function SceneList({ items, selected, open }: {
  items: SceneItem[];
  selected: string | null;
  open: (id: string, list: HTMLDivElement | null) => void;
}) {
  const { t, lang } = useLanguage();
  const host = React.useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [first, setFirst] = useState(0);
  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(({ scene, chapterTitle }, i) =>
      String(i + 1) === q || scene.title.toLowerCase().includes(q) || chapterTitle.toLowerCase().includes(q));
  }, [items, query]);

  const row = Math.min(first, Math.max(0, filtered.length - 1));
  const start = Math.max(0, row - BUFFER);
  const end = Math.min(filtered.length, row + BUFFER + 10);
  const label = lang === 'en' ? 'Scene number or title' : 'Номер або назва сцени';
  function jump(index: number) {
    if (index < 0 || index >= filtered.length || !host.current) return;
    const el = host.current;
    el.scrollTop = index * ROW_HEIGHT;
    setFirst(Math.floor(el.scrollTop / ROW_HEIGHT));
    requestAnimationFrame(() => el.querySelector<HTMLButtonElement>(`[data-row="${index}"]`)?.focus({ preventScroll: true }));
  }

  return (
    <div className="space-y-3 min-w-0" data-tour="scenario__4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          {t('scenario.allScenesHeading', { n: String(items.length) })}
        </h3>
        <input type="search" data-tour="scenario__5" value={query} aria-label={label} placeholder={label}
          className="min-w-0 w-full sm:w-72 px-3 py-2 rounded-lg text-base bg-slate-950 text-slate-100 border border-slate-700"
          onChange={e => {
            setQuery(e.target.value);
            if (host.current) host.current.scrollTop = 0;
            setFirst(0);
          }} />
      </div>
      {query && <p role="status">{lang === 'en' ? 'Matches' : 'Знайдено'} · {filtered.length}</p>}
      <div ref={host} className="scene-viewport" role="list" aria-label={label} tabIndex={0}
        onScroll={e => setFirst(Math.max(0, Math.floor(e.currentTarget.scrollTop / ROW_HEIGHT)))}>
        <div style={{ position: 'relative', height: filtered.length * ROW_HEIGHT }}>
          {filtered.slice(start, end).map(({ scene, chapterTitle }, offset) => {
            const i = start + offset;
            const active = scene.id === selected;
            return (
              <div role="listitem" aria-posinset={i + 1} aria-setsize={filtered.length}
                key={scene.id} style={{ position: 'absolute', insetInline: 0, top: i * ROW_HEIGHT, height: ROW_HEIGHT - 8 }}>
                <button type="button" data-row={i} aria-haspopup="dialog" aria-current={active || undefined}
                  onClick={() => open(scene.id, host.current)}
                  onKeyDown={e => {
                    const target = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 :
                      e.key === 'Home' ? 0 : e.key === 'End' ? filtered.length - 1 : null;
                    if (target !== null) { e.preventDefault(); jump(target); }
                  }}
                  className={`scene-card border text-left ${active
                    ? 'bg-slate-950 border-cyan-500' : 'bg-slate-950/50 border-slate-800 hover:border-cyan-500'}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs truncate font-semibold text-cyan-400">
                      {t('scenario.actLabel', { n: String(scene.act), chapter: chapterTitle === scene.title ? '' : chapterTitle }).replace(/\s*•\s*$/, '')}
                    </span>
                    <span className="text-xs font-bold text-amber-400 flex items-center gap-1 shrink-0">
                      <Flame className="w-3 h-3" /> {scene.intensityScore}/10
                    </span>
                  </span>
                  <span className="scene-preview font-bold text-slate-100">{scene.title}</span>
                  <span className="scene-preview text-slate-400">{scene.summary.slice(0, 210)}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export const ScenarioView: React.FC<ScenarioViewProps> = ({
  book,
  onUpdateBook,
  onNavigateToSection,
  onSaveBook,
}) => {
  const { t, lang } = useLanguage();
  const reader = React.useRef<HTMLDialogElement>(null);
  const summaryId = React.useId();
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [isEditingSynopsis, setIsEditingSynopsis] = useState(false);
  const [isAnalyzingDrama, setIsAnalyzingDrama] = useState(false);

  const modal = React.useRef<HTMLDialogElement>(null);
  const [showDetails, setShowDetails] = useState(false);
  const allScenes = React.useMemo(() => {
    const items: SceneItem[] = [];
    for (const chapter of book.chapters) {
      for (const section of chapter.sections) {
        if (section.scene) items.push({ scene: section.scene, chapterId: chapter.id,
          chapterTitle: chapter.title, sectionId: section.id });
      }
    }
    return items;
  }, [book.chapters]);
  const selectedItem = allScenes.find(item => item.scene.id === selectedSceneId);
  const listPosition = React.useRef<{ list: HTMLDivElement; top: number } | null>(null);
  const openScene = React.useCallback((id: string, list?: HTMLDivElement | null) => {
    listPosition.current = list ? { list, top: list.scrollTop } : null;
    setSelectedSceneId(id);
    setShowDetails(true);
  }, []);
  const activeId = showDetails ? selectedItem?.scene.id : undefined;
  React.useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog || !activeId) return;
    dialog.showModal();
    return () => dialog.close();
  }, [activeId]);

  // All scores contribute to the curve. Only paint a few legible markers.
  const curve = React.useMemo(() => allScenes.map(({ scene }, i) =>
    `${3 + 94 * i / Math.max(1, allScenes.length - 1)},${90 - 8 * scene.intensityScore}`
  ).join(' '), [allScenes]);
  const markers = React.useMemo(() => {
    const count = Math.min(allScenes.length, 10);
    return Array.from({ length: count }, (_, i) =>
      Math.round(i * (allScenes.length - 1) / Math.max(1, count - 1)));
  }, [allScenes.length]);

  // Keep unrelated chapters and sections referentially stable.
  const handleUpdateScene = (updatedScene: Scene, source = book) => {
    if (!selectedItem) return;
    const chapters = source.chapters.map(chapter => chapter.id !== selectedItem.chapterId ? chapter : {
      ...chapter, sections: chapter.sections.map(section => section.id === selectedItem.sectionId
        ? { ...section, scene: updatedScene } : section),
    });
    onUpdateBook({ ...source, chapters });
  };

  // Add character to scene
  const handleAddCharacterToScene = (characterId: string) => {
    if (!selectedItem) return;
    const existing = selectedItem.scene.characters.find((c) => c.characterId === characterId);
    if (existing) return;

    const newCharInScene: CharacterInScene = {
      characterId,
      goal: 'Досягти мети у цій сцені...',
      emotionalState: 'Напружений',
      action: 'Бере участь у діалозі',
      conflict: 'Зіткнення інтересів',
    };

    const updatedScene: Scene = {
      ...selectedItem.scene,
      characters: [...selectedItem.scene.characters, newCharInScene],
    };
    handleUpdateScene(updatedScene);
  };

  // Remove character from scene
  const handleRemoveCharacterFromScene = (characterId: string) => {
    if (!selectedItem) return;
    const updatedScene: Scene = {
      ...selectedItem.scene,
      characters: selectedItem.scene.characters.filter((c) => c.characterId !== characterId),
    };
    handleUpdateScene(updatedScene);
  };

  // Closing a scene must not let a late response overwrite later edits.
  const currentBook = React.useRef(book);
  React.useLayoutEffect(() => { currentBook.current = book; }, [book]);

  // Run AI Drama Analysis
  const handleAnalyzeDramaturgy = async () => {
    if (!selectedItem) return;
    setIsAnalyzingDrama(true);
    try {
      const sec = book.chapters
        .flatMap((c) => c.sections)
        .find((s) => s.id === selectedItem.sectionId);

      const res = await fetch('/api/ai/analyze-scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneTitle: selectedItem.scene.title,
          sceneContent: sec?.content || '',
          characters: selectedItem.scene.characters,
          location: selectedItem.scene.location,
          conflict: selectedItem.scene.conflict,
        }),
      });

      const data = await res.json();
      const latest = currentBook.current;
      if (data.dramaturgyAnalysis && latest.id === book.id) {
        const chapter = latest.chapters.find(c => c.id === selectedItem.chapterId);
        const scene = chapter?.sections.find(s => s.id === selectedItem.sectionId)?.scene;
        if (!scene || scene.id !== selectedItem.scene.id) return;
        handleUpdateScene({
          ...scene,
          intensityScore: data.intensityScore || scene.intensityScore,
          aiDramaturgyNotes: data.dramaturgyAnalysis + `\n\n${t('scenario.aiTipsPrefix')}\n` + (data.keyRecommendations || []).map((r: string) => `• ${r}`).join('\n'),
        }, latest);
      }
    } catch (err) {
      console.error('Error analyzing drama:', err);
    } finally {
      setIsAnalyzingDrama(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 px-2 py-4 sm:px-4 lg:p-6 overflow-y-auto bg-slate-900 text-slate-100 space-y-6">
      
      {/* Header Bento Box */}
      <div className="nova-glass-dark rounded-2xl p-6 border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {t('scenario.headerBadge')}
            </span>
            <span className="text-xs text-slate-400">
              {t('scenario.headerSubBadge')}
            </span>
          </div>
          <h1 className="text-xl font-bold text-white font-heading">
            {t('scenario.headerTitle', { title: book.title })}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSaveBook && (
            <button
              onClick={onSaveBook}
              data-tour="scenario__1"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shadow-md transition-all active:scale-95"
              title={t('scenario.saveTooltip')}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('scenario.saveBtn')}</span>
            </button>
          )}

          <button
            onClick={() => setIsEditingSynopsis(!isEditingSynopsis)}
            data-tour="scenario__2"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{isEditingSynopsis ? t('scenario.collapseSynopsisBtn') : t('scenario.editSynopsisBtn')}</span>
          </button>
        </div>
      </div>

      {/* Synopsis & Logline Panel */}
      {isEditingSynopsis ? (
        <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-4">
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">{t('scenario.loglineLabel')}</label>
            <input
              type="text"
              value={book.logline}
              onChange={(e) => onUpdateBook({ ...book, logline: e.target.value })}
              className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:border-cyan-400 focus:outline-hidden"
            />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">{t('scenario.synopsisLabel')}</label>
            <textarea
              rows={4}
              value={book.synopsis}
              onChange={(e) => onUpdateBook({ ...book, synopsis: e.target.value })}
              className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:border-cyan-400 focus:outline-hidden"
            />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">{t('scenario.themeLabel')}</label>
            <input
              type="text"
              value={book.theme}
              onChange={(e) => onUpdateBook({ ...book, theme: e.target.value })}
              className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:border-cyan-400 focus:outline-hidden"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1">
            <span className="text-[11px] font-bold text-cyan-400 uppercase">{t('scenario.loglineLabel')}</span>
            <p className="text-xs text-slate-300 italic">{book.logline}</p>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1">
            <span className="text-[11px] font-bold text-indigo-400 uppercase">{t('mastery.targetBtnTheme')}</span>
            <p className="text-xs text-slate-300">{book.theme}</p>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1">
            <span className="text-[11px] font-bold text-purple-400 uppercase">{t('scenario.genreAudienceLabel')}</span>
            <p className="text-xs text-slate-300">{book.genre} • {book.targetAudience}</p>
          </div>
          {book.synopsis?.trim() && (
            <div className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/60 p-4 md:col-span-3">
              <span className="text-[11px] font-bold uppercase text-cyan-400">{t('scenario.synopsisLabel')}</span>
              <p className="whitespace-pre-wrap text-xs text-slate-300">{book.synopsis}</p>
            </div>
          )}
        </div>
      )}

      {/* EMOTIONAL ARC & PLOT TENSION VISUALIZER */}
      <div className="p-6 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-4" data-tour="scenario__3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white uppercase tracking-wider font-heading">
              {t('scenario.emotionalArcHeading')}
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            {t('scenario.clickPointHint')}
          </span>
        </div>

        {/* Interactive SVG Emotional Curve */}
        <div className="w-full h-48 bg-slate-900/60 rounded-xl p-4 relative flex items-end border border-slate-800/80">
          <svg className="w-full h-full overflow-visible" onClick={e => {
            if (!allScenes.length) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = ((e.clientX - rect.left) / rect.width - 0.03) / 0.94;
            openScene(allScenes[Math.round(Math.max(0, Math.min(1, x)) * (allScenes.length - 1))].scene.id);
          }}>
            {/* Grid Lines */}
            <line x1="0" y1="20%" x2="100%" y2="20%" stroke="#334155" strokeDasharray="4" strokeWidth="1" />
            <line x1="0" y1="50%" x2="100%" y2="50%" stroke="#334155" strokeDasharray="4" strokeWidth="1" />
            <line x1="0" y1="80%" x2="100%" y2="80%" stroke="#334155" strokeDasharray="4" strokeWidth="1" />

            {/* Tension Path */}
            {allScenes.length > 1 && (
              <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                <polyline fill="none" stroke="url(#tensionGradient)" strokeWidth="3"
                  vectorEffect="non-scaling-stroke" points={curve} />
              </svg>
            )}

            {/* Gradient definition */}
            <defs>
              <linearGradient id="tensionGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#06b6d4" />
                <stop offset="50%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#f43f5e" />
              </linearGradient>
            </defs>

            {/* Nodes on curve */}
            {markers.map(index => {
              const item = allScenes[index];
              const xPercent = (index / Math.max(1, allScenes.length - 1)) * 94 + 3;
              const yPercent = 100 - (item.scene.intensityScore / 10) * 80 - 10;
              const isSelected = item.scene.id === selectedItem?.scene.id;

              return (
                <g
                  key={item.scene.id}
                  onClick={e => { e.stopPropagation(); openScene(item.scene.id); }}
                  className="cursor-pointer group"
                >
                  <circle
                    cx={`${xPercent}%`}
                    cy={`${yPercent}%`}
                    r={isSelected ? '8' : '5'}
                    fill={isSelected ? '#f43f5e' : '#06b6d4'}
                    stroke="#ffffff"
                    strokeWidth={isSelected ? '3' : '1.5'}
                    className="transition-all hover:scale-125"
                  />
                  <text
                    x={`${xPercent}%`}
                    y={`${yPercent - 12}%`}
                    textAnchor="middle"
                    fill={isSelected ? '#38bdf8' : '#94a3b8'}
                    fontSize="10"
                    fontWeight="bold"
                  >
                    {item.scene.intensityScore}/10
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <SceneList items={allScenes} selected={selectedSceneId} open={openScene} />

      {showDetails && selectedItem && (
        <dialog ref={modal} aria-labelledby={summaryId + '-scene'} className="scene-dialog bg-slate-950 text-slate-100"
          onClose={e => {
            if (e.target !== e.currentTarget || e.currentTarget.open) return;
            setShowDetails(false);
            // Native focus restoration on close may scroll the list by a few pixels.
            const saved = listPosition.current;
            listPosition.current = null;
            if (saved?.list.isConnected) saved.list.scrollTop = saved.top;
          }}>
          <header className="flex items-center justify-between gap-2 border-b border-slate-700 px-3 py-2">
            <h3 id={summaryId + '-scene'} className="min-w-0 line-clamp-2 text-base font-bold [overflow-wrap:anywhere]">
              {selectedItem.scene.title || t('scenario.summaryLabel')}
            </h3>
            <button type="button" onClick={() => modal.current?.close()}
              className="min-h-11 shrink-0 rounded-xl bg-slate-800 px-3 text-sm font-semibold text-slate-100">
              {lang === 'en' ? 'Close' : 'Закрити'}
            </button>
          </header>
          <div className="scene-details space-y-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 mb-1">
                  <label htmlFor={summaryId} className="text-sm font-medium text-slate-200">{t('scenario.summaryLabel')}</label>
                  <button type="button" aria-haspopup="dialog"
                    className="min-h-11 rounded-xl px-3 text-sm font-semibold bg-slate-800 text-slate-100 hover:bg-slate-700"
                    onClick={() => {
                      reader.current?.showModal();
                      reader.current?.querySelector('.scene-reader-text')?.scrollTo(0, 0);
                    }}>
                    {lang === 'en' ? 'Full screen' : 'На весь екран'}
                  </button>
                </div>
                <textarea
                  key={selectedItem.scene.id}
                  id={summaryId}
                  rows={10}
                  value={selectedItem.scene.summary}
                  onChange={(e) => handleUpdateScene({ ...selectedItem.scene, summary: e.target.value })}
                  className="scene-summary-input rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                />
                <dialog ref={reader} key={selectedItem.scene.id + '-reader'}
                  aria-labelledby={summaryId + '-title'} className="scene-reader bg-slate-900 text-slate-100">
                  <header className="flex items-center justify-between gap-2 border-b border-slate-700 px-4 py-2">
                    <h3 id={summaryId + '-title'} className="min-w-0 line-clamp-2 text-base font-semibold">
                      {selectedItem.scene.title || t('scenario.summaryLabel')}
                    </h3>
                    <button type="button" onClick={() => reader.current?.close()}
                      className="min-h-11 shrink-0 rounded-xl bg-slate-800 px-3 text-sm font-semibold text-slate-100 hover:bg-slate-700">
                      {lang === 'en' ? 'Close' : 'Закрити'}
                    </button>
                  </header>
                  <div className="scene-reader-text" tabIndex={0}>{selectedItem.scene.summary}</div>
                </dialog>
              </div>

              <button type="button"
                onClick={() => {
                  modal.current?.close();
                  onNavigateToSection(selectedItem.chapterId, selectedItem.sectionId);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold text-xs shadow-xs">
                <span>{t('scenario.openInEditorBtn')}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {/* Form parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">{t('scenario.sceneTitleLabel')}</label>
                  <input
                    type="text"
                    value={selectedItem.scene.title}
                    onChange={(e) => handleUpdateScene({ ...selectedItem.scene, title: e.target.value })}
                    className="w-full p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-200"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">{t('scenario.locationLabel')}</label>
                  <input
                    type="text"
                    value={selectedItem.scene.location}
                    onChange={(e) => handleUpdateScene({ ...selectedItem.scene, location: e.target.value })}
                    className="w-full p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-200"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">{t('scenario.intensityLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={selectedItem.scene.intensityScore}
                    onChange={(e) => handleUpdateScene({ ...selectedItem.scene, intensityScore: Number(e.target.value) })}
                    className="w-full p-2 rounded-lg bg-slate-900 border border-slate-800 text-amber-300 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">{t('scenario.conflictLabel')}</label>
                <textarea
                  rows={2}
                  value={selectedItem.scene.conflict}
                  onChange={(e) => handleUpdateScene({ ...selectedItem.scene, conflict: e.target.value })}
                  className="w-full p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200"
                />
              </div>

              {/* Characters inside this Scene */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-cyan-400" />
                    {t('scenario.sceneCharactersLabel', { n: String(selectedItem.scene.characters.length) })}
                  </span>

                  {/* Add Character Dropdown */}
                  <select
                    onChange={(e) => {
                      if (e.target.value) {
                        handleAddCharacterToScene(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="max-w-full text-xs bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1"
                    defaultValue=""
                  >
                    <option value="" disabled>{t('scenario.addCharacterOption')}</option>
                    {book.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.surname || ''} ({c.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {selectedItem.scene.characters.map((scChar) => {
                    const char = book.characters.find((c) => c.id === scChar.characterId);
                    return (
                      <div
                        key={scChar.characterId}
                        className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-200">
                            {char?.name} {char?.surname || ''}
                          </span>
                          <button
                            onClick={() => handleRemoveCharacterFromScene(scChar.characterId)}
                            className="text-slate-500 hover:text-rose-400"
                            title={t('scenario.removeFromSceneTooltip')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500">{t('scenario.characterGoalLabel')}</span>
                          <input
                            type="text"
                            value={scChar.goal}
                            onChange={(e) => {
                              const updatedChars = selectedItem.scene.characters.map((c) =>
                                c.characterId === scChar.characterId ? { ...c, goal: e.target.value } : c
                              );
                              handleUpdateScene({ ...selectedItem.scene, characters: updatedChars });
                            }}
                            className="w-full p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300"
                          />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500">{t('scenario.emotionalStateLabel')}</span>
                          <input
                            type="text"
                            value={scChar.emotionalState}
                            onChange={(e) => {
                              const updatedChars = selectedItem.scene.characters.map((c) =>
                                c.characterId === scChar.characterId ? { ...c, emotionalState: e.target.value } : c
                              );
                              handleUpdateScene({ ...selectedItem.scene, characters: updatedChars });
                            }}
                            className="w-full p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* AI Dramaturgy Notes Box */}
              <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-500/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    {t('scenario.aiAnalysisHeading')}
                  </span>
                  <button
                    onClick={handleAnalyzeDramaturgy}
                    disabled={isAnalyzingDrama}
                    data-tour="scenario-analysis"
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-xs"
                  >
                    {isAnalyzingDrama ? t('scenario.analyzing') : t('scenario.runAnalysisBtn')}
                  </button>
                </div>
                <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {selectedItem.scene.aiDramaturgyNotes ||
                    t('scenario.aiNotesPlaceholder')}
                </p>
              </div>

          </div>
        </dialog>
      )}
    </div>
  );
};
