import React, { useState } from 'react';
import type { Book, Section } from '../types';
import { ScenePicker } from './ScenePicker';
import { useLanguage } from '../i18n/LanguageContext';
import { appendSceneTexts, readSceneTextFile, readSceneTexts, setSceneText, type SceneText } from '../utils/sceneImport';

interface Props {
  book: Book;
  section?: Section;
  editable: boolean;
  canImport: boolean;
  canManageCharacters: boolean;
  onUpdateBook: (book: Book, action?: string, details?: string) => void;
  onSelectSection: (chapterId: string, sectionId: string) => void;
}

type Preview = { kind: 'zip'; entries: SceneText[] } | { kind: 'text'; text: string; original: string };

export function SceneTextPanel({ book, section, editable, canImport, canManageCharacters, onUpdateBook, onSelectSection }: Props) {
  const { lang } = useLanguage();
  const en = lang === 'en';
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const summary = section?.scene?.summary ?? '';
  const allowed = editable && canImport;
  const label = en ? 'Scene description' : 'Опис сцени';
  const button = 'rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold hover:bg-slate-800 disabled:opacity-50';

  async function load(file: File) {
    if (!allowed || busy) return;
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      if (/\.zip$/i.test(file.name)) {
        const { readBookBackupZip } = await import('../utils/bookBackup');
        const entries = readSceneTexts((await readBookBackupZip(file)).book);
        if (!canManageCharacters && entries.some(entry => entry.cast.length)) {
          setError(en ? 'You do not have permission to import characters.' : 'Ви не маєте права імпортувати персонажів.');
          return;
        }
        setPreview({ kind: 'zip', entries });
      } else if (section && /\.(txt|md)$/i.test(file.name)) {
        setPreview({ kind: 'text', text: readSceneTextFile(await file.arrayBuffer()), original: summary });
      } else {
        setError(en ? 'Choose a Studio ZIP, or select a section for TXT or MD.' : 'Виберіть ZIP Студії. Для TXT або MD спершу оберіть розділ.');
      }
    } catch {
      setError(en ? 'Check the UTF-8 text or the scene descriptions and character links in your Studio ZIP.'
        : 'Перевірте текст UTF-8 або описи сцен і зв’язки з персонажами в ZIP Студії.');
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!allowed || !preview) return;
    setError('');
    if (preview.kind === 'text') {
      if (!section || summary !== preview.original) {
        setError(en ? 'This scene changed. Choose the file again.' : 'Сцена змінилася. Виберіть файл ще раз.');
        return;
      }
      onUpdateBook(setSceneText(book, section.chapterId, section.id, preview.text), label);
    } else {
      if (!canManageCharacters && preview.entries.some(entry => entry.cast.length)) return;
      let result: ReturnType<typeof appendSceneTexts>;
      try {
        result = appendSceneTexts(book, preview.entries);
      } catch {
        setError(en ? 'Several characters have the same name. Check the cast.' : 'Кілька персонажів мають однакове ім’я. Перевірте склад.');
        return;
      }
      const first = result.chapters[0];
      if (!first) {
        setError(en ? 'All scenes are already in this book.' : 'Усі сцени вже є в книзі.');
        return;
      }
      onUpdateBook(result.book, en ? 'Scene import' : 'Імпорт сцен', String(result.chapters.length));
      onSelectSection(first.id, first.sections[0].id);
    }
    setPreview(null);
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 space-y-3 text-slate-100 text-xs" aria-label={label}>
      <ScenePicker chapters={book.chapters} section={section} en={en} onSelectSection={onSelectSection} />
      {section && (
        <label className="block font-bold">{label}
          <textarea value={summary} rows={9} readOnly={!editable} spellCheck={false}
            className="mt-2 block w-full resize-y rounded-xl border border-slate-700 p-2.5 bg-slate-950 text-sm font-normal leading-relaxed text-slate-100"
            onChange={e => {
              if (editable) onUpdateBook(setSceneText(book, section.chapterId, section.id, e.target.value));
            }} />
        </label>
      )}
      {allowed && <>
        <label className="block space-y-2">
          <span className="font-semibold">{en ? 'Import scenes' : 'Імпортувати сцени'}</span>
          <span className="block text-slate-300">{en
            ? 'Studio ZIP adds chapters with scene descriptions and cast names. TXT or MD fills the selected description. Manuscript text stays intact.'
            : 'ZIP Студії додає глави з описами сцен та іменами героїв. TXT або MD заповнює вибраний опис. Текст рукопису зберігається.'}</span>
          <input type="file" disabled={busy} accept={section ? '.txt,.md,.zip' : '.zip'}
            className="w-full file:rounded-lg file:px-3 file:py-2 file:bg-slate-700 file:text-white"
            onChange={e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void load(file);
            }} />
        </label>
        {busy && <p role="status">{en ? 'Reading…' : 'Читаємо…'}</p>}
        {error && <p role="alert" className="text-amber-300">{error}</p>}
        {preview && <div className="space-y-2">
          <div className="max-h-72 space-y-3 overflow-y-auto break-words rounded-lg bg-slate-950 p-3">
            {preview.kind === 'text' ? <p className="whitespace-pre-wrap">{preview.text}</p> :
              preview.entries.map((entry, i) => <details key={i} open={i === 0}>
                <summary className="cursor-pointer font-semibold">{entry.title}</summary>
                <p className="my-2 text-sky-200">{entry.cast.map(p => [p.name, p.surname].filter(Boolean).join(' ')).join(', ')}</p>
                <p className="whitespace-pre-wrap">{entry.summary}</p>
              </details>)}
          </div>
          {preview.kind === 'zip' && <p>{en
            ? 'Matching names reuse existing cards. Identical titles and descriptions are skipped.'
            : 'Для однакових імен використовуємо наявні картки. Сцени з однаковими назвою й описом пропускаємо.'}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={apply}>
              {preview.kind === 'zip' ? (en ? 'Add new scenes' : 'Додати нові сцени') :
                summary ? (en ? 'Replace current description' : 'Замінити поточний опис') : (en ? 'Add description' : 'Додати опис')}
            </button>
            <button type="button" className={button} onClick={() => { setPreview(null); setError(''); }}>
              {en ? 'Cancel' : 'Скасувати'}
            </button>
          </div>
        </div>}
      </>}
    </section>
  );
}
