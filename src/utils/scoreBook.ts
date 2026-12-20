import { renderAbc } from "abcjs";
import type { Book, BookIllustration } from "../types";
import type { Sheet } from "./scoreParts";

export function notation(abc: string) {
  if (abc.length > 4096 || /[<>%]|^w:|^T:/im.test(abc))
    throw Error("Перевірте запис ABC.");
  const div = document.createElement("div");
  const result = renderAbc(div, abc, {
    staffwidth: 1000,
    paddingleft: 10,
    paddingright: 10,
    paddingtop: 12,
    paddingbottom: 12,
    add_classes: true,
  });
  const svg = div.querySelector("svg");
  if (result.length !== 1 || !svg || !svg.querySelector("path"))
    throw Error("Не вдалося побудувати нотний рядок.");
  svg.setAttribute(
    "viewBox",
    "0 0 " + svg.getAttribute("width") + " " + svg.getAttribute("height"),
  );
  svg.style.color = "black";
  return svg;
}
export async function picture(abc: string) {
  const svg = notation(abc);
  const img = new Image();
  img.src =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * 1.35);
  canvas.height = Math.round(img.height * 1.35);
  if (!canvas.width || !canvas.height || canvas.height > 3000)
    throw Error("Скоротіть рядок нот.");
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
export async function scoreBook(base: Book, sheet: Sheet) {
  const illustrations: BookIllustration[] = [];
  const chapters: Book["chapters"] = [];
  for (const part of sheet.parts.filter((p) => p.selected)) {
    const id = crypto.randomUUID(),
      sectionId = crypto.randomUUID();
    const content = [part.text.trim()];
    for (const abc of part.lines) {
      const image = crypto.randomUUID();
      illustrations.push({
        id: image,
        chapterId: id,
        sectionId,
        url: await picture(abc),
        source: "upload",
        style: "fusion-score-abc",
        promptUsed: abc,
        aspectRatio: "auto",
        caption: "",
      });
      content.push("[IMG: " + image + ' "" wrap=none]');
    }
    chapters.push({
      id,
      bookId: base.id,
      title: part.name,
      order: chapters.length + 1,
      sections: [
        {
          id: sectionId,
          chapterId: id,
          order: 1,
          title: "Ноти",
          content: content.filter(Boolean).join("\n\n"),
          wordCount: part.text.trim().split(/\s+/).filter(Boolean).length,
          lastModified: new Date().toISOString(),
        },
      ],
    });
  }
  if (!chapters.length) throw Error("Оберіть інструмент.");
  return { ...base, chapters, illustrations, versionHistory: [] };
}
