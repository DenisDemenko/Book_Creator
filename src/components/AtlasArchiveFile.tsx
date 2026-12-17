import React from 'react';
import { Download } from 'lucide-react';
import type { KnowledgeFile } from '../types';

// The knowledge base stores extracted JSON as text. Match only Studio's
// two backup member names, optionally prefixed with the project name.
export function atlasMemberName(file: KnowledgeFile) {
  if (file.fileType !== 'txt' || !file.contentText) return undefined;
  return file.fileName.match(/(?:^|[-_ ])(book|manifest)\.json\.txt$/i)?.[1].toLowerCase();
}

export function AtlasArchiveFile({file, en, preview}: {
  file: KnowledgeFile; en: boolean; preview?: boolean;
}) {
  const member = atlasMemberName(file);
  const text = file.contentText;
  if (!member || !text) return null;
  const filename = member + '.json';
  function download() {
    const url = URL.createObjectURL(new Blob([text!], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  // Avoid rendering megabytes of unbroken JSON in the knowledge panel.
  return <div className="min-w-0 py-2">
    <button type="button" onClick={download} className="flex gap-2 items-center min-h-11 text-sm font-semibold">
      <Download size={16} aria-hidden="true" />{en ? 'Download' : 'Завантажити'} {filename}
    </button>
    <small className="[overflow-wrap:anywhere]">{file.fileName} · {file.fileSizeLabel}</small>
    {preview && <>
      {text.length > 2048 && <p className="text-sm my-2">{en ? 'Preview only. Download for the full file.' : 'Показано початок. Завантажте файл для повного перегляду.'}</p>}
      <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm max-h-80 overflow-auto">{text.slice(0,2048)}</pre>
    </>}
  </div>;
}
