# Vector Studio

Open **Vector Studio** beside **DTF Studio** in Smart Sheet Builder. To start independently, open `/vector-studio.html`. Projects live in IndexedDB for this browser and origin. A project saved on a Vercel preview will stay on that preview.

## Production workflow

1. Upload a PNG, JPEG or WebP. Use **Garment halftone → Trace existing dots** for screened artwork. Use **Rebuild from photo** for a new screen. Inspect the smallest details before printing.
2. Select the inks and shirt preview color, then choose **Trace image**. Text is converted to editable outlines. Changing the trace settings and tracing again replaces manual object edits. Undo restores the previous trace.
3. Use **Export → Print size · 300 DPI** for a full-canvas PNG at a specified width. Sheet Builder trims transparent margins. The other PNG option uses 2× the working grid or 4× for solid ink. SVG preserves paths. PSD shape layers are experimental.
4. **Send** opens DTF Studio or transfers a PNG to the originating sheet. Allow new tabs and keep the sheet open. A standalone editor can open a new sheet. The transfer stays in the same origin through BroadcastChannel.

Tracing is limited to 1,200 pixels on the longer side, or 2,400 for existing dots. A larger output increases the number of rendered pixels, not the source detail. The print-size PNG limit is 24 megapixels and 40 inches per side. DTF Studio accepts up to 50 MiB.

## Development

Use Node 24. Run `npm ci`, then `npm run build` and `npm test` in this folder. Commit the generated JS in `public/vector-studio` with source edits. The main Next.js build serves these static files and does not build the nested package.

For UI checks, start the production build locally. From the repository root, run `node tests/vector-studio.test.cjs`. Set `SMART_SHEET_TEST_URL` for a different localhost port and `CHROME_EXECUTABLE` for a custom Chromium binary. The test uses temporary browser storage and synthetic artwork.
