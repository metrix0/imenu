# iMenu — concise panel design reference for AI changes

This is a **navigation aid, not a new design system**. It summarizes `/design-system.html`, `/app/globals.css`, and actual components under `/components/ui/` on `preview`. Follow the affected page's established patterns first. Open the full `/design-system.html` when this guide is insufficient or when making a significant/new visual change; it remains authoritative.

## Default panel styling

| Token or pattern | Existing value / behavior |
| --- | --- |
| Brand | `#f14400` (`--color-brand`, `--im-brand`) |
| Primary panel action | `#d93d00` (`--im-action`); hover `#c43700` |
| Page/canvas | `#f5f5f5` for card contrast in the main panel; contextual backgrounds remain unchanged |
| Surface/card | White `#ffffff`; nested neutral cards use light neutral gray `#f5f5f5`; standard cards have a single subtle outline and no shadow |
| Soft surface | `#f1f3f5` |
| Borders/dividers | `#e2e5e9` |
| Text | `#1d1d1d` |
| Secondary text | `#626973` |
| Active navigation tint | `#fff1ea`, with accent text `#c43700` in the design study |
| Radius | Cards `10px`, most controls `8px` |
| Control heights | Standard buttons `40px` (mobile `44px`), fields and full-width date pickers `44px`. Use `Button size="field"` for buttons sharing a row with a field. Preserve specialized sizing. |
| Base spacing | Study tokens: `16px` gap, `18px` section padding; **follow the existing component's spacing when it differs** |
| Typography | App-wide `iFoodRCTextos` from `app/globals.css`. Preserve sizes/weights of neighboring controls and existing heading usage; use the primary/secondary text roles consistently |

The design study contains an optional `warm` direction, but the standard neutral canvas / white cards / orange scheme above is the default; do not switch to the alternate spacing, radius or typography direction unless requested. Some colors have dark-mode equivalents in `design-system.html`; preserve any dark-mode behavior already present.

## Existing UI primitives — reuse before writing custom UI

- `components/ui/Button.tsx`: `primary` and `secondary` variants, built-in disabled/loading behavior; the panel primary action is `#d93d00`.
- `components/ui/Input.tsx`, `Textarea.tsx`, `Dropdown.tsx`: established field sizes, labels, outlines, and icon handling.
- Panel icons: use `PanelIcon` for Lucide glyphs (stroke 1.75). Use the existing `Button.leftIcon/rightIcon` and `Input.icon` slots rather than embedding icons in control children; the panel slots default to 16px. Panel Button icon slots use Lucide glyphs at 16 × 16px and stroke 1.75, including `iconOnly` buttons (40 × 40px, with an accessible name). Use `iconVariants` to preserve legacy public glyphs for shared controls. Use `WhatsAppButtonIcon` for WhatsApp button actions in the panel: an optical 18 × 18px exception with stroke 1.75; leave the floating support button unchanged. Explicit `iconSize` remains available for other surfaces; preserve custom artwork.
- `components/ui/Card.tsx`: `10px` radius, flat white surface, context-specific padding. Keep a single subtle border on standard cards and tables, preserve semantic borders and floating dialog shadows. Order cards keep the same outer outline; contrasting sections replace internal dividers. Do not add a competing card shell.
- `components/ui/Loader.tsx`: use `PageLoader` for initial page loading (one spinner, accessible label only). Use `ListLoader.tsx` for section loading, without visible loading text. Keep initial loading separate from saving; use `SaveStatus.tsx` for persistence feedback.
- `components/ui/ConfigurationCard.tsx`: use the shared Modo Vitrine typography for feature cards, optional switch, disclosure, configuration status and Plus badge. The switch always precedes the chevron; compact is reserved for inner option rows. Reuse the existing collapse primitives.
- `PageHeader` in `components/ui/SaveStatus.tsx`: use for panel page headings, descriptions, actions and the single aggregated save indicator.
- `components/ui/DataTable.tsx`: standard bordered table with `13px` text, soft header, consistent padding, loading/empty states. Keep one outer border even when wrapped in a Card; no decorative shadow.
- `components/restaurant-owner/OrderCard.tsx`: order ID 16/24 bold; customer 13/20 medium; items 14/20 normal with medium quantities/prices; delivery details 13/20 normal; totals 18/26 bold; badges 11px medium. Preserve current hierarchy. Keep a colored status stripe and single neutral outer outline, pale `#f7f8fa` header (same as table headers), white items and footer, and a single 1px `#e2e5e9` divider below the header only. Preserve the original flex layout.
- `components/ui/Modal.tsx`, `HybridModal.tsx`, `ConfirmModal.tsx`: reuse modal conventions; as documented in `components/ui/README.md`, `Modal` requires an explicit height and `HybridModal` uses a viewport fraction.
- `components/ui/Tabs.tsx`, `Badge.tsx`, `Switch.tsx`, `Tooltip.tsx`, `Toast.tsx`, `Pagination.tsx`: use the existing interactions and feedback patterns.
- Existing restaurant-owner screens live under `app/painel/` and `components/restaurant-owner/`. Inspect the matching page and its siblings before editing.

## Interaction and composition rules

### Composition and aesthetic quality

- **Hierarchy and focal point:** Make the most important content or action immediately apparent. Give supporting information less visual weight; avoid competing headlines, oversized icons, redundant branding and equally emphatic elements.
- **Balance and proportion:** Size elements in relation to their purpose and surrounding content. Align related elements on consistent axes; avoid awkward empty areas, cramped groups, disproportionate headers and accidental wrapping. Preserve readable, intentional composition across screen sizes.
- **Intentional whitespace:** Use spacing to communicate grouping and hierarchy. Keep related elements close and distinct groups separated; avoid both arbitrary gaps and excessive compression.
- **Cohesive typography:** Use a restrained hierarchy of sizes, weights and colors with readable line lengths and natural line breaks. Emphasis should clarify meaning, not decorate every element.
- **Visual restraint:** Remove redundant labels, ornamental icons, unnecessary card layers, borders, badges, gradients and other decoration that competes with content. Keep purposeful semantic indicators, accessible contrast and existing brand treatments. Prefer a simple, refined composition over a collection of independently styled components.

Apply these principles to the whole affected composition, not just individual components. A functionally correct layout that looks cluttered, unbalanced, generic or awkward is not a successful design. Use existing iMenu conventions and strong comparable interfaces as the quality benchmark; improve the requested area without redesigning unrelated UI.


- Settings save automatically by default; use `components/ui/SaveStatus.tsx` for “Salvando...”, “Tudo salvo”, and “Não salvo”. Follow the autosave interactions in `/app/painel/loja/page.tsx` and `/app/painel/disponibilidade/page.tsx`, not older screens with manual save buttons. Add a manual save button only when explicitly requested. Debounce text edits, serialize writes, and verify persistence without a save click; initial loading must not trigger a write.
- Preserve the page's existing navigation, sidebar, responsive widths, spacing, loading states, and semantics. The design study's shell is a visual reference, **not** a mandate to replace real page structure.
- Use the existing orange focus and selection treatments; keep disabled, hover, focus, error, and selected states consistent with the relevant primitive.
- In tables, cards, filters, and dialogs, prefer existing primitives over lookalike one-offs.
- For icon choices, use the icon library/pattern already employed by the affected page.
- Change only the requested area. When an existing page intentionally differs from the study, preserve that behavior unless the user asks to change it.

## Where to check details

- `/design-system.html` — authoritative full interactive design study (large HTML; open only when needed).
- `/app/globals.css` — current app-wide font and theme variables.
- `/components/ui/README.md` — component showcase at `/dev/ui` and modal sizing requirements.
- `/components/ui/*.tsx` — source of truth for actual UI component props and styles.

- Autosave feedback: one indicator at the top right of the page, inline with the page heading/text using PageSaveHeader, hidden on initial load. Never create a separate row above the page heading. Never place save indicators in cards, forms, or beside toggles. Panel SaveStatus instances report to PageSaveStatusProvider; aggregate pending/error states across the page. Show Tudo salvo only after an actual change finishes saving; keep unresolved failures visible.
