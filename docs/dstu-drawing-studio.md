# DSTU Drawing Studio — ТЗ та передача сесії

Marketplace: DenisDemenko/Fusion-Lab-Marketplaes; Studio: DenisDemenko/Book_Creator. Both branches feature/dstu-drawing-studio, base master. Marketplace initial specification commit 71c82f73c5d927a656a9c821c57d03008b34ac42.

## Scope
- New localized /constructors/dstu-drawing page, STEP/STP upload, exact BREP/HLR projections, sections, dimensions and editable annotations.
- All constructors expose «Експорт в PDF в стандартах ДСТУ України» via common adapters, including tables, cabinets, wardrobes, beds, GeoHome, relief and room; inventory additional routes.
- A0–A4, ISO scales, first-angle projection, line types, title blocks, BOM, Ukrainian text. Verify current full texts of DSTU EN ISO 5457, 5455, 129-1 and amendments; separate building profile 9243.4. Do not claim conformity until verified.
- Reuse Nova PDF engine and fixed-layout editable PDF renderer; do not reflow drawing geometry. Inspect server/pdf/engines/novaEngine.ts, shared/wardrobeDocument.mjs, server/wardrobeDocumentRoutes.ts, src/components/pdf/WardrobeDocumentEditor.tsx, PdfEditorView.tsx. Marketplace counterpart apps/web/wardrobe-runtime/editable-document.mjs.
- Versioned drawing manifest: source revision, mm geometry, sheet, scale, views, dimensions, notes, title fields, review status. Separate user edits from generated geometry. Preserve private owner ACL, optimistic revisions, size limits and authenticated bridge. Add Books and Text editing with round trip; never overwrite stale revisions.

## Acceptance
Use user fixture 2_5233717043756301566.stp (conversation upload; not yet committed). Verify exact geometry via CAD kernel, no guessed dimensions. Test physical PDF page sizes and scale, vector output, Cyrillic, title blocks, clipping, hidden lines, section, source revision invalidation, annotation persistence, unauthorized access, all constructor adapters, Books/Text round trip, build/typecheck/browser tests. Keep production unchanged until verified.

## Resume
1. Read both branches and existing renderer contracts. 2. Implement shared sheet geometry and tests. 3. Implement CAD import and projections. 4. Add UI and adapters. 5. Extend Studio schema and editor. 6. Run integration tests and open PRs. 7. Deploy only after approval/checks. Record actual commits and test evidence here; do not mark unrun tests passed.

Status at handoff: branches created, initial audit and specification only; no production deployment.
