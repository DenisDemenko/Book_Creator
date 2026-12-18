import { useLayoutEffect, useRef } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Slice } from '@tiptap/pm/model';
import { markerSnippetToNodes } from '../utils/manuscriptDoc';

/** TipTap keeps its own selection when a sidebar input receives focus.
 * Insert at the moving end without replacing any selected manuscript text. */
export function insertPanelText(editor: Editor, source: string, marked = false): boolean {
  if (editor.isDestroyed || !editor.isEditable || !source.trim()) return false;
  const { selection, schema, tr } = editor.state;
  if (!(selection instanceof TextSelection) || !selection.$head.parent.inlineContent) return false;
  const head = selection.head;
  const marks = tr.storedMarks || selection.$head.marks();
  closeHistory(tr).setSelection(TextSelection.create(tr.doc, head));
  const text = source.replace(/\r\n?/g, '\n');
  if (marked) {
    const blocks = markerSnippetToNodes(text).map(node => schema.nodeFromJSON(node));
    tr.replaceSelection(new Slice(Fragment.fromArray(blocks), 0, 0));
  } else if (!text.includes('\n')) {
    tr.replaceSelectionWith(schema.text(text, marks), false);
  } else {
    // Open the outer paragraphs so both sides of the cursor stay inline.
    const blocks = text.split(/\n\n/).map(paragraph => {
      const nodes = paragraph.split('\n').flatMap((line, i) => [
        ...(i ? [schema.nodes.hardBreak.create()] : []),
        ...(line ? [schema.text(line, marks)] : []),
      ]);
      return schema.nodes.paragraph.create(null, nodes);
    });
    tr.replaceSelection(new Slice(Fragment.fromArray(blocks), 1, 1));
  }
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}

export function usePanelCursor(ua: Editor | null, en: Editor | null, scope: string,
  mode: 'ua' | 'en' | 'parallel', editable: boolean) {
  const last = useRef<Editor | null>(null);
  useLayoutEffect(() => {
    last.current = null;
    if (!editable) return;
    const remember = ({ editor }: { editor: Editor }) => { last.current = editor; };
    const editors = [ua, en].filter((e): e is Editor => !!e);
    for (const editor of editors) {
      editor.on('focus', remember);
      editor.on('selectionUpdate', track);
    }
    function track({ editor }: { editor: Editor }) {
      if (editor.isFocused) last.current = editor;
    }
    return () => {
      for (const editor of editors) {
        editor.off('focus', remember);
        editor.off('selectionUpdate', track);
      }
    };
  }, [ua, en, scope, editable]);
  return (text: string, marked = false) => {
    const editor = last.current;
    if (!editable || !editor || (mode !== 'parallel' && editor !== (mode === 'en' ? en : ua))) return false;
    return insertPanelText(editor, text, marked);
  };
}
