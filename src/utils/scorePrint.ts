import { notation } from "./scoreBook";
import type { Sheet } from "./scoreParts";
export function pages(sheet: Sheet) {
  const root = document.createElement("div");
  root.id = "fusion-score-print";
  const style = document.createElement("style");
  style.textContent = `
 #fusion-score-print {background:white;color:#201e1a;font:14px Arial,sans-serif}
 #fusion-score-print article {break-before:page;padding:1px 0}
 #fusion-score-print article:first-of-type {break-before:auto}
 #fusion-score-print header {font-size:11px;letter-spacing:2px;color:#915329;border-bottom:1px solid #b58157;padding-bottom:10px}
 #fusion-score-print h1{font: bold 26px Georgia,serif;margin:12px 0 6px}
 #fusion-score-print h2{font: bold 17px Arial,sans-serif;margin:0 0 14px;color:#814421}
 #fusion-score-print figure{break-inside:avoid;margin:10px 0;display:flex;align-items:center}
 #fusion-score-print small{flex:0 0 4%;font:11px Arial;color:#855531}
 #fusion-score-print svg{width:96%;height:auto}
 @page{size:A4;margin:14mm 14mm 15mm}
 @media print{body:has(>#fusion-score-print)>*:not(#fusion-score-print){display:none!important}body:has(>#fusion-score-print){margin:0!important;overflow:visible!important;height:auto!important}}
 `;
  root.append(style);
  for (const part of sheet.parts.filter((p) => p.selected)) {
    for (let i = 0; i < part.lines.length; i += 6) {
      const article = document.createElement("article");
      const label = (tag: string, txt: string) => {
        const el = document.createElement(tag);
        el.textContent = txt;
        article.append(el);
      };
      label(
        "header",
        "FUSION LAB    /    КНИГА STUDIO     •     " +
          (1 + i / 6) +
          "  /  " +
          Math.ceil(part.lines.length / 6),
      );
      label("h1", sheet.title);
      label("h2", part.name);
      if (i === 0 && part.text) label("p", part.text);
      part.lines.slice(i, i + 6).forEach((abc, j) => {
        const fig = document.createElement("figure"),
          num = document.createElement("small");
        num.textContent = String((i + j) * 4 + 1);
        fig.append(num, notation(abc));
        article.append(fig);
      });
      root.append(article);
    }
  }
  return root;
}
export function printSheet(sheet: Sheet) {
  document.getElementById("fusion-score-print")?.remove();
  const root = pages(sheet);
  document.body.append(root);
  window.addEventListener("afterprint", () => root.remove(), { once: true });
  window.print();
}
