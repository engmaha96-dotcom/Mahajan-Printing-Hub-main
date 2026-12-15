# Mahajan IT Printing Hub - CLAUDE.md

## Permanent Rules

### 1. Design & Font Lock
Never alter, override, or break the existing visual theme, CSS color palette, typography, fonts, or layout. The design system in `DESIGN.md` and the existing colors, fonts, and layout in `static/index.html` and `Follow CLAUDE.md and DESIGN.md strictly. আমাকে সব ব্যাখ্যা এবং চূড়ান্ত উত্তর সহজ বাংলায় দাও।

Update ONLY `static/images/og-preview.png` (1200x630 PNG) and bump the OG image cache-buster to `?v=3` in `static/index.html` so that BOTH WhatsApp's 1:1 square thumbnail crop (center 630x630 safe zone) AND Facebook/Messenger's 1200x630 wide preview show the complete printer + logo without any edge clipping—do NOT modify any layout, CSS, header, or backend logic:

1. **Create a Square-Safe Stacked Layout (`1200x630` PNG) at `static/images/og-preview.png`:**
   - Create a `1200x630` solid deep navy blue (`#020e21`) canvas.
   - Keep ALL visual elements strictly inside the central **520x520 px** square safe-zone (`x: 340..860, y: 55..575`) so WhatsApp's square thumbnail crop never cuts off the sides.
   - **Top Element (centered horizontally at x=600, y=85..285):** Draw a crisp, high-resolution (4x supersampled then downscaled with `LANCZOS`) modern printer icon matching our website header style (white paper tray & output sheet `#FFFFFF`, bright sky-blue/cyan body `#38BDF8`, golden status dot `#FACC15`, dark navy line accents `#020e21`), sized around `210x200 px`.
   - **Bottom Element (centered horizontally at x=600, y=315..520):** Load our official `static/images/mahajan_header_logo.png` unchanged and scale it cleanly (preserving aspect ratio) to fit inside `480px` width (~`480x195 px`) directly below the printer icon with a `28px` vertical gap.

2. **Bump OG Meta Cache-Buster in `static/index.html`:**
   - Update `og:image` and `twitter:image` in `static/index.html` from `?v=2` to `?v=3` (`https://printingbd.net/images/og-preview.png?v=3`).

3. **Verify:**
   - Confirm `static/images/og-preview.png` is `1200x630` PNG and that the entire stacked `[Printer above + Mahajan IT Printing Hub below]` group fits comfortably inside the central `520x520` square with generous navy margin around it.static/app.js` must be preserved exactly. Do not modify CSS color values, font families, typography scales, or page structure.

### 2. UTF-8 Encoding Lock
Always read and save all files in clean UTF-8 without BOM. Preserve all Bangla text, Taka symbols (`৳`), and icons cleanly. When editing files, ensure:
- File encoding is UTF-8 without BOM
- All Bangla text remains intact and readable
- Taka symbols (`৳`) are preserved exactly
- All icon references (lucide, custom images) remain functional

### 3. Surgical Edits Only
Only modify the exact file (`static/index.html` or `static/app.js`) and specific function requested in each prompt. Never rewrite entire files, mass-refactor, or restructure code beyond the scope of a single targeted change. Each prompt addresses one specific function or fix — apply it precisely and minimally.

## Design System Reference
- **Colors** (from DESIGN.md): navy, teal, gold, ink, paper, white
- **Typography**: Instrument Sans, Inter, system-ui, sans-serif
- **Layout**: Mobile-first, two-column above 1024px, navy workbench with paper surfaces
- **Elevation**: Structural depth, navy primary plane, white surfaces with soft shadows
- **Shapes**: 12px/18px/28px corner radii, blue-gray borders, teal focus rings
### 4. Backend, Git Safety & Business Logic Lock
- **No Unapproved Git Push:** NEVER run `git commit`, `git push`, or any remote repository commands unless explicitly instructed by the user. Keep all edits strictly local.
- **Backend & API Lock:** Never rename or break existing FastAPI routes in `main.py` (`/api/calculate`, `/api/count-pages`, `/api/order`, `/api/admin/...`) or alter the `orders.json` / `uploaded_files/` structure unless explicitly asked.
- **Cache Buster Rule:** Whenever `static/app.js` or CSS is modified, ALWAYS increment the version query string in `static/index.html` (e.g., `app.js?v=2` -> `app.js?v=3`).
- **Split Payment & Calculation Lock:** Preserve the exact split-payment logic (`Advance QR Payable = Print + Binding`, `COD = Delivery Charge only: Pickup ৳0 / Dhaka ৳69 / Outside ৳149`) and never overwrite a valid multi-page PDF count (`> 1`) with `1`.