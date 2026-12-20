import { useEffect, useRef } from 'react';
import type { Book } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

export const frontPages = [
  { id: 'fm-title', flag: 'showTitlePage', uk: 'Титульний аркуш', en: 'Title page' },
  { id: 'fm-copyright', flag: 'showCopyright', uk: 'Правова інформація та копірайт', en: 'Copyright and legal information' },
  { id: 'fm-dedication', flag: 'showDedication', uk: 'Посвята', en: 'Dedication' },
  { id: 'fm-epigraph', flag: 'showEpigraph', uk: 'Епіграф', en: 'Epigraph' },
] as const;

type Page = typeof frontPages[number];
export type TocTarget =
  | { type: 'frontmatter'; page: Page }
  | { type: 'chapter'; chapterId: string }
  | { type: 'section'; chapterId: string; sectionId: string };

export function TocPageEditor({ book, target, onApply, onDismiss }: {
  book: Book;
  target: TocTarget;
  onApply: (book: Book) => void;
  onDismiss: () => void;
}) {
  const { lang, t } = useLanguage();
  const say = (uk: string, en: string) => lang === 'en' ? en : uk;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const front = book.layoutConfig.frontMatter;
  const page = target.type === 'frontmatter' ? target.page : null;
  const chapter = target.type === 'frontmatter' ? null : book.chapters.find(c => c.id === target.chapterId);
  const section = target.type === 'section' ? chapter?.sections.find(s => s.id === target.sectionId) : null;
  const heading = page ? page[lang] : section ? say('Назва розділу', 'Section title') : say('Заголовок глави', 'Chapter heading');
  const field = (name: string, label: string, value = '', multiline = false, required = false) => {
    const props = { name, defaultValue: value, required,
      className: 'mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-base text-white' };
    return <label className="block text-sm">{label}
      {multiline ? <textarea {...props} rows={5} /> : <input {...props} pattern={required ? '.*\\S.*' : undefined} />}
    </label>;
  };
  return (
    <dialog ref={dialog} aria-labelledby="toc-edit-heading" onCancel={onDismiss}
      className="m-auto w-[min(94vw,32rem)] max-h-[88dvh] overflow-auto rounded-2xl border border-slate-600 bg-slate-900 p-5 text-slate-100 backdrop:bg-black/70">
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const read = (key: string) => String(values.get(key) ?? '').trim();
        if (target.type === 'frontmatter') {
          const next = { ...front, [target.page.flag]: values.has('enabled') };
          const updated = { ...book, layoutConfig: { ...book.layoutConfig, frontMatter: next } };
          switch (target.page.id) {
            case 'fm-title':
              updated.title = read('title');
              updated.subtitle = read('subtitle');
              updated.author = read('author');
              break;
            case 'fm-copyright': next.copyrightText = read('copyrightText'); break;
            case 'fm-dedication': next.dedicationText = read('dedicationText'); break;
            case 'fm-epigraph':
              next.epigraphText = read('epigraphText');
              next.epigraphAuthor = read('epigraphAuthor');
              break;
          }
          onApply(updated);
        } else {
          const title = read('title');
          if (!title) return;
          onApply({ ...book, chapters: book.chapters.map(c => {
            if (c.id !== target.chapterId) return c;
            if (target.type === 'chapter') return { ...c, title, description: read('description') };
            return { ...c, sections: c.sections.map(s => s.id === target.sectionId ? { ...s, title } : s) };
          }) });
        }
        onDismiss();
      }}>
        <h3 id="toc-edit-heading" className="font-bold text-lg">{heading}</h3>
        {page?.id === 'fm-title' && <>
          {field('title', say('Назва книги', 'Book title'), book.title, false, true)}
          {field('subtitle', say('Підзаголовок', 'Subtitle'), book.subtitle)}
          {field('author', say('Автор', 'Author'), book.author)}
        </>}
        {page?.id === 'fm-copyright' && field('copyrightText', heading, front.copyrightText, true)}
        {page?.id === 'fm-dedication' && field('dedicationText', heading, front.dedicationText, true)}
        {page?.id === 'fm-epigraph' && <>
          {field('epigraphText', heading, front.epigraphText, true)}
          {field('epigraphAuthor', say('Автор епіграфа', 'Attribution'), front.epigraphAuthor)}
        </>}
        {page && <label className="flex items-center gap-2 text-sm">
          <input name="enabled" type="checkbox" defaultChecked={front[page.flag]} />
          {say('Показувати сторінку в книзі', 'Include page in book')}
        </label>}
        {!page && field('title', say('Назва', 'Title'), section?.title ?? chapter?.title, false, true)}
        {target.type === 'chapter' && field('description', say('Опис глави', 'Chapter description'), chapter?.description, true)}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onDismiss} className="min-h-11 px-3">{say('Скасувати', 'Cancel')}</button>
          <button type="submit" className="min-h-11 rounded-lg bg-cyan-400 px-3 font-bold text-slate-950">{t('tableOfContents.saveChangesBtn')}</button>
        </div>
      </form>
    </dialog>
  );
}
