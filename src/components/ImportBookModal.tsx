import React, { useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  X,
  UploadCloud,
  FileArchive,
  AlertTriangle,
  CheckCircle2,
  BookOpenCheck,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { Book, UserRole } from '../types';
import { canAccessTab, hasPermission } from '../utils/rbac';
import { readBookBackupZip, BookBackupManifest } from '../utils/bookBackup';
import {importEngineeringDocument} from '../utils/importEngineeringDocument';
import {readStagedEngineering,clearStagedEngineering,isNativeDrawingProject,type NativeConstructor} from '../utils/engineeringHandoff';
import { useLanguage } from '../i18n/LanguageContext';

interface ImportBookModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentRole: UserRole;
  expectedConstructor?: NativeConstructor;
  onImportBook: (book: Book, manifest: BookBackupManifest | null, target?: 'pdf-editor') => void;
}

type Stage = 'pick' | 'loading' | 'preview' | 'error';

export const ImportBookModal: React.FC<ImportBookModalProps> = ({
  isOpen,
  onClose,
  currentRole,
  expectedConstructor,
  onImportBook,
}) => {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>('pick');
  const [fileName, setFileName] = useState<string>('');
  const [pendingBook, setPendingBook] = useState<Book | null>(null);
  const [manifest, setManifest] = useState<BookBackupManifest | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const allowed = hasPermission(currentRole, 'canImportBook') && (!expectedConstructor || canAccessTab(currentRole, 'editor'));
  const isDrawingImport=Boolean(pendingBook?.engineeringDocument);
  const [engineeringTarget, setEngineeringTarget] = useState<'pdf-editor' | undefined>();

  const stagedId=useRef<string|null>(null);
  useEffect(()=>{
    if(!isOpen||!allowed||expectedConstructor)return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get('engineering');
    if(!id)return;
    stagedId.current=id;
    const target = params.get('engineeringTarget') === 'pdf-editor' ? 'pdf-editor' : undefined;
    setEngineeringTarget(undefined);
    setFileName('FusionLab-document.flengineering');setStage('loading');
    let cancelled=false;
    void readStagedEngineering(id).then(json=>importEngineeringDocument(new Blob([json]),currentRole)).then(book=>{if(!cancelled){setPendingBook(book);setManifest(null);setEngineeringTarget(target);setStage('preview');}}).catch(error=>{if(!cancelled){setErrorMessage(error instanceof Error?error.message:String(error));setStage('error');}});
    return ()=>{cancelled=true;};
  },[isOpen,allowed,currentRole,expectedConstructor]);
  if (!isOpen) return null;

  const reset = () => {
    setStage('pick');
    setEngineeringTarget(undefined);
    setFileName('');
    setPendingBook(null);
    setManifest(null);
    setErrorMessage('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFileSelected = async (file: File) => {
    if(!allowed)return;
    setFileName(file.name);
    setEngineeringTarget(undefined);
    setStage('loading');
    try {
      if(expectedConstructor && !/\.flengineering$/i.test(file.name))throw Error('Оберіть інженерний комплект ліжка (.flengineering), а не PDF або ZIP.');
      const { book, manifest: m } = /\.flengineering$/i.test(file.name) ? {book:await importEngineeringDocument(file,currentRole),manifest:null} : await readBookBackupZip(file);
      if(expectedConstructor){
        const source=book.engineeringDocument && JSON.parse(book.engineeringDocument.project);
        if(!isNativeDrawingProject(source)||source.constructor!==expectedConstructor)throw Error('Цей комплект не є кресленням ліжка. Оберіть файл із конструктора ліжок.');
      }
      setPendingBook(book);
      setManifest(m);
      setStage('preview');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('importBookModal.unknownError');
      setErrorMessage(message);
      setStage('error');
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelected(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileSelected(file);
  };

  const handleConfirm = () => {
    if (!pendingBook || !allowed) return;
    if(stagedId.current){void clearStagedEngineering(stagedId.current).catch(()=>{});const url=new URL(window.location.href);url.searchParams.delete('engineering');url.searchParams.delete('engineeringTarget');window.history.replaceState({},'',url.toString());stagedId.current=null;}
    onImportBook(pendingBook, manifest, engineeringTarget);
    reset();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
      <div
        className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-100 font-sans"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="p-6 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              <FolderOpen className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">{expectedConstructor==='bed'?'Імпортувати креслення ліжка':isDrawingImport?'Імпорт креслення з Fusion Lab':t('importBookModal.heading')}</h2>
              <p className="text-xs text-slate-400 mt-0.5">{expectedConstructor==='bed'||isDrawingImport?'PDF та пояснювальний текст буде відкрито в окремому проєкті.':t('importBookModal.desc')}</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 text-xs overflow-y-auto max-h-[70vh]">
          {!allowed && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-rose-300">{t('importBookModal.accessDeniedHeading')}</p>
                <p className="text-rose-200/80 mt-1">{t('importBookModal.accessDeniedDesc')}</p>
              </div>
            </div>
          )}

          {allowed && stage === 'pick' && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-700 hover:border-cyan-400/60 rounded-2xl p-8 flex flex-col items-center justify-center gap-3 cursor-pointer transition-colors bg-slate-950/50"
            >
              <UploadCloud className="w-9 h-9 text-cyan-400" />
              <p className="text-slate-200 font-semibold text-center">{expectedConstructor==='bed'?'Оберіть файл креслення ліжка (.flengineering)':t('importBookModal.dropHint')}</p>
              <p className="text-slate-500 text-center">{expectedConstructor==='bed'?'Fusion Lab · повний комплект креслень, до 20 МіБ':t('importBookModal.dropSubHint')}</p>
              <input
                ref={fileInputRef}
                type="file"
                accept={expectedConstructor ? ".flengineering,application/json,application/octet-stream" : ".zip,application/zip,.flengineering,application/json,application/octet-stream"}
                className="hidden"
                onChange={handleInputChange}
              />
            </div>
          )}

          {allowed && stage === 'loading' && (
            <div className="p-8 flex flex-col items-center justify-center gap-3 text-slate-300">
              <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
              <p className="font-mono">{fileName}</p>
              <p>{t('importBookModal.loading')}</p>
            </div>
          )}

          {allowed && stage === 'error' && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-amber-300 font-mono">{fileName}</p>
                  <p className="text-amber-100/90 mt-1 leading-relaxed">{errorMessage}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={reset}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
              >
                {t('importBookModal.tryAnother')}
              </button>
            </div>
          )}

          {allowed && stage === 'preview' && pendingBook && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-emerald-300">{isDrawingImport?'Креслення отримано':t('importBookModal.readyHeading')}</p>
                  <p className="text-emerald-100/80 mt-1 font-mono">{fileName}</p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-slate-100 font-bold">
                  <BookOpenCheck className="w-4 h-4 text-cyan-400" />
                  <span className="truncate">{pendingBook.title}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-slate-400">
                  <div>
                    <span className="text-slate-500">{t('importBookModal.authorLabel')}: </span>
                    <span className="text-slate-200">{pendingBook.author}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">{t('importBookModal.chaptersLabel')}: </span>
                    <span className="text-slate-200">{pendingBook.chapters.length}</span>
                  </div>
                  {manifest?.wordCount != null && (
                    <div>
                      <span className="text-slate-500">{t('importBookModal.wordsLabel')}: </span>
                      <span className="text-slate-200">{manifest.wordCount.toLocaleString('uk-UA')}</span>
                    </div>
                  )}
                  {manifest?.exportedAt && (
                    <div>
                      <span className="text-slate-500">{t('importBookModal.exportedAtLabel')}: </span>
                      <span className="text-slate-200">
                        {new Date(manifest.exportedAt).toLocaleString('uk-UA')}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pendingBook.engineeringDocument
                  ? engineeringTarget === 'pdf-editor'
                    ? canAccessTab(currentRole, 'pdf-editor')
                      ? 'Буде створено окремий проєкт, який відкриється в PDF-редакторі Nova Studio. Геометрія креслення не зміниться.'
                      : 'Ця роль не має доступу до PDF-редактора. Новий проєкт відкриється в доступному розділі Nova Studio.'
                    : 'Буде відкрито новий проєкт із кресленням.'
                  : t('importBookModal.overwriteWarning')}</span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={reset}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold transition-colors"
                >
                  {t('importBookModal.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="px-6 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold transition-colors flex items-center gap-2 shadow-md"
                >
                  <FileArchive className="w-4 h-4 stroke-[2.5]" />
                  <span>{isDrawingImport?'Відкрити креслення':t('importBookModal.confirmSubmit')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
