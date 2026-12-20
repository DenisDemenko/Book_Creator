import React, { useEffect, useRef, useState } from "react";
import { splitScore, type Sheet } from "../utils/scoreParts";
import { notation, picture } from "../utils/scoreBook";
import { printSheet } from "../utils/scorePrint";
import type { Book } from "../types";

const cls =
  "rounded-lg border border-current px-3 py-2 text-sm disabled:opacity-50";
function Row({ abc, change }: { abc: string; change: (s: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const svg = notation(abc);
      svg.style.width = "100%";
      svg.style.height = "auto";
      el.current?.replaceChildren(svg);
    } catch {
      if (el.current) el.current.textContent = "Перевірте ноти ABC.";
    }
  }, [abc]);
  return (
    <>
      <div ref={el} className="bg-white text-black overflow-auto" />
      <label>
        Нотний рядок ABC · C D E F G A B — до ре мі фа соль ля сі, z — пауза
        <textarea
          className="block w-full font-mono p-2 bg-white text-black"
          rows={5}
          value={abc}
          onChange={(e) => change(e.target.value)}
        />
      </label>
    </>
  );
}
export function EditScore({
  book,
  section,
  update,
}: {
  book: Book;
  section: string;
  update: (b: Book) => void;
}) {
  const rows =
    book.illustrations?.filter(
      (i) => i.sectionId === section && i.style === "fusion-score-abc",
    ) || [];
  const [idx, setIdx] = useState(0),
    [abc, set] = useState<string>(),
    [err, error] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const row = rows[idx];
  if (!row) return null;
  return (
    <>
      <button
        className="fixed left-3 bottom-20 z-40 rounded-lg bg-amber-500 text-black p-2"
        onClick={() => dialog.current?.showModal()}
      >
        ♫ Редагувати ноти
      </button>
      <dialog
        ref={dialog}
        className="m-auto rounded-xl p-4 w-[min(94vw,840px)]"
      >
        <select
          aria-label="Нотний рядок"
          value={idx}
          onChange={(e) => {
            setIdx(+e.target.value);
            set(undefined);
          }}
        >
          {rows.map((r, i) => (
            <option key={r.id} value={i}>
              Рядок {i + 1}
            </option>
          ))}
        </select>
        <Row abc={abc ?? row.promptUsed ?? ""} change={set} />
        <button
          className={cls}
          onClick={async () => {
            try {
              if (abc === undefined) return;
              const url = await picture(abc);
              update({
                ...book,
                illustrations: book.illustrations?.map((i) =>
                  i.id === row.id ? { ...i, url, promptUsed: abc } : i,
                ),
              });
              dialog.current?.close();
            } catch {
              error("Перевірте запис нот.");
            }
          }}
        >
          Застосувати
        </button>
        <button
          className={cls}
          onClick={() => {
            set(undefined);
            dialog.current?.close();
          }}
        >
          Закрити
        </button>
        {err}
      </dialog>
    </>
  );
}
export default function ScorePanel({
  open,
  bridge = false,
}: {
  open: (sheet: Sheet) => Promise<boolean>;
  bridge?: boolean;
}) {
  const [sheet, set] = useState<Sheet>(),
    [idx, index] = useState(0),
    [line, select] = useState(0),
    [msg, status] = useState(""),
    [busy, lock] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    photo = useRef<HTMLInputElement>(null),
    abort = useRef<AbortController | null>(null);
  const [url, link] = useState("");
  useEffect(
    () => () => {
      URL.revokeObjectURL(url);
    },
    [url],
  );
  function load(buffer: ArrayBuffer, title: string) {
    const parts = splitScore(buffer);
    set({ title, parts });
    index(0);
    select(0);
    link(URL.createObjectURL(new Blob([buffer], { type: "audio/midi" })));
    status("");
  }
  useEffect(() => {
    if (bridge)
      try {
        const item = JSON.parse(
          sessionStorage.getItem("fusion-score-v1") || "null",
        );
        if (!item || Date.now() - item.at > 900000) throw Error();
        load(
          Uint8Array.from(atob(item.data), (c) => c.charCodeAt(0)).buffer,
          item.title,
        );
      } catch {
        status("Передача недоступна. Відкрийте збережений MIDI.");
      }
    return () => abort.current?.abort();
  }, [bridge]);
  async function read(f?: File, recognition = false) {
    if (!f || busy) return;
    if (f.size > 8388608) return status("Оберіть файл до 8 МБ.");
    const controller = new AbortController();
    abort.current = controller;
    const timer = setTimeout(() => controller.abort(), 960000);
    lock(true);
    status("Обробка…");
    set(undefined);
    link("");
    try {
      const data = recognition
        ? await (
            await import("../utils/scoreRecognition")
          ).recognize(f, controller.signal, status)
        : await f.arrayBuffer();
      load(data, f.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      status(
        controller.signal.aborted
          ? "Розпізнавання зупинено."
          : e instanceof Error
            ? e.message
            : "Перевірте файл.",
      );
    } finally {
      clearTimeout(timer);
      lock(false);
      abort.current = null;
    }
  }
  const part = sheet?.parts[idx];
  function refresh() {
    if (sheet) set({ ...sheet });
  }
  const printing =
    bridge && new URLSearchParams(location.search).get("midiParts") === "print";
  const ready = sheet?.parts.some((p) => p.selected) && !busy;
  return (
    <section className="grid min-w-0 gap-2 my-3">
      {bridge && (
        <h2 className="text-xl font-bold">
          {printing ? "Друк партій · PDF" : "Ноти та текст"}
        </h2>
      )}
      {printing && sheet && (
        <button
          disabled={!ready}
          className={cls}
          onClick={() => {
            try {
              printSheet(sheet);
            } catch {
              status("Перевірте ноти ABC.");
            }
          }}
        >
          Друкувати вибрані партії · PDF
        </button>
      )}
      <input
        hidden
        ref={file}
        type="file"
        accept=".mid,.midi,audio/midi"
        onChange={(e) => {
          void read(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        ref={photo}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp"
        onChange={(e) => {
          void read(e.target.files?.[0], true);
          e.target.value = "";
        }}
      />
      <button
        className={cls}
        disabled={busy}
        onClick={() => photo.current?.click()}
      >
        ♫ Розпізнати ноти · фото або PDF
      </button>
      <button
        className={cls}
        disabled={busy}
        onClick={() => file.current?.click()}
      >
        Відкрити MIDI → Ноти та текст
      </button>
      {busy && abort.current && (
        <button onClick={() => abort.current?.abort()}>Скасувати</button>
      )}
      <div role="status">{msg}</div>
      {sheet && part && (
        <>
          <a download={sheet.title + ".mid"} href={url}>
            Завантажити MIDI
          </a>
          <input
            className={cls}
            aria-label="Назва книги"
            value={sheet.title}
            onChange={(e) => set({ ...sheet, title: e.target.value })}
          />
          <p>
            Кожна вибрана партія стане окремою главою. Тривалості округлено до
            1/16. Перевірте ритм і знаки альтерації.
          </p>
          <button
            className={cls}
            onClick={() => {
              const all = sheet.parts.every((p) => p.selected);
              sheet.parts.forEach((p) => (p.selected = !all));
              refresh();
            }}
          >
            Вибрати всі / зняти вибір
          </button>
          {sheet.parts.map((p, i) => (
            <div key={i} className="flex gap-2">
              <input
                type="checkbox"
                aria-label={p.name}
                checked={p.selected}
                onChange={() => {
                  p.selected = !p.selected;
                  refresh();
                }}
              />
              <button
                className={idx === i ? "font-bold underline" : ""}
                onClick={() => {
                  index(i);
                  select(0);
                }}
              >
                {p.name} · {p.count} нот
              </button>
            </div>
          ))}
          <input
            aria-label="Назва партії"
            className={cls}
            value={part.name}
            onChange={(e) => {
              part.name = e.target.value;
              refresh();
            }}
          />
          <textarea
            aria-label="Текст партії"
            placeholder="Текст пісні або вказівки виконавцеві"
            className={cls}
            value={part.text}
            onChange={(e) => {
              part.text = e.target.value;
              refresh();
            }}
          />
          <select
            className={cls}
            aria-label="Такт"
            value={line}
            onChange={(e) => select(+e.target.value)}
          >
            {part.lines.map((_, i) => (
              <option key={i} value={i}>
                Від такту {i * 4 + 1}
              </option>
            ))}
          </select>
          <Row
            abc={part.lines[line]}
            change={(v) => {
              part.lines[line] = v;
              refresh();
            }}
          />
          <button
            disabled={!ready}
            className={cls}
            onClick={() => {
              try {
                printSheet(sheet);
              } catch {
                status("Перевірте ноти ABC.");
              }
            }}
          >
            Друк партій / Зберегти PDF
          </button>
          <button
            disabled={!ready || !sheet.title.trim()}
            className={cls}
            onClick={async () => {
              lock(true);
              status("Створюємо книгу…");
              try {
                if (!(await open(structuredClone(sheet))))
                  status("Перевірте доступ до імпорту та збереження.");
              } catch (e) {
                status(String(e));
              } finally {
                lock(false);
              }
            }}
          >
            Створити книгу та відкрити для редагування
          </button>
        </>
      )}
    </section>
  );
}
