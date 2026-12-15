## V6.02 — Industrial Dual-Tone UI, Stability, Performance, and Security Hardening

- Redesigned the desktop UI with the **Industrial Dual-Tone** design system and a live Topbar **Theme Switcher** (`Dual-Tone` / `Light`) plus a **3-group Sidebar and 2-zone Settings** layout across the 4 desktop HTML files (`CNC_Costify_AI_V6.html`, `PDF_JPG_Costify.html`, `Assembly_File.html`, `Part_Library.html`) without altering pricing formulas or STEP authority.
- Hardened Python OCC backend lifecycle with clean shutdown, restart-deadlock recovery, and cold-start port `5001` resolution via `backendState` IPC and `isElectronDesktop` detection (`CNC_Costify_AI_V6.html`, `electron/main.js`).
- Added cached Hardware ID lookup with Windows 11 `MachineGuid` fallback while preserving existing WMIC IDs, on-demand 3D WebGL rendering with race-safe STEP preview loading, faster BYOK PDF/JPG analysis without per-file `webAuth` round-trips, and safe Excel file opening.
- Improved server and data reliability with rotating Python logs, static file allowlisting, SQLite `busy_timeout`, production JWT fail-closed validation, bounded website proxy timeout, Next.js 16.2.4 security upgrade, and localized TH/EN Terms pages (`/th/terms`, `/en/terms`).
- Added mutually exclusive per-row material quote checkboxes below `Copy` in **PDF/JPG** (`ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'` / `ราคาที่เสนอรวม Mat' แล้ว`, defaulting to include material), deducting material cost from unit/total/quantity-break pricing and syncing Copy clipboard text and Excel engineering notes when excluded.
- Pricing formulas, STEP geometry/quantity authority, rounding/discounts, Copy image/text separation, and Excel workbook/worksheet layouts remain unchanged.
- Verified Windows x64 installer: `CNC Costify AI V6.02 Setup.exe` (`713,407,368` bytes, SHA-256 `8629EC83EC712C6A927AC6086975A2E782E0ACA823FCFD93C124DE0E95ACF5DF`, 15 December 2026).

## V6.01 — New Excel worksheets first

- Newly created worksheets from Home, PDF/JPG and Multi-Assembly exports are placed at the leftmost tab and saved as the active worksheet.
- Existing Home quote-session appends keep their current sheet and do not reorder older worksheets. Existing worksheet IDs, relative order, hidden metadata, formulas, images, prices and quantities are preserved.
- Source labels and TH/EN guidance identify V6.01 (semver 6.1.0); earlier manuals remain archived. Build, Windows installation and Production publication require separate verification and are not performed by this metadata update.

## V6.00 — Owner-selected release name

- The owner-selected release is V6.00, represented by semver 6.0.0. Display labels, build aliases, installer metadata and TH/EN guides use the requested release name.
- Includes the compact per-part STEP images in Multi-Assembly Excel prepared in V5.101: 81.9 px image maximum / 68.25 pt image row / 13.65 image-column width, matching Home.
- This naming change does not modify pricing formulas, STEP quantity authority, AI routing, Copy behavior, Home/PDF Excel image sizes or existing user settings and licensing rules.
- V5.101 and earlier guides remain available as archives. Installer build, Windows installation and production publication require independent verification; this metadata update performs none of those release operations.

## V5.101 — Multi-Assembly Excel with compact STEP images

- Multi-Assembly Excel adds a per-row image column containing the actual selected part's STEP preview, so the exported row can be identified visually as well as by Part No.
- New Multi-Assembly Excel images use Home's compact maximum size of 81.9 px, with a 68.25 pt image row and 13.65 image-column width. Part aspect ratios are retained; unrelated drawing images are not substituted for STEP geometry.
- Export prepares all selected rows, including off-screen rows, reuses local previews and makes no extra AI request. Unmatched STEP rows retain a blank image cell; failed part previews produce an explicit save-result warning with the affected part names while preserving the existing non-image quote export workflow.
- Existing prices, discount/rounding policy, STEP-authoritative quantities, Copy formats, display hover previews, Home Excel footprint and PDF/JPG Excel sizing remain unchanged.
- Source labels and TH/EN guidance are V5.101, with V5.100 and earlier manuals retained. Installer builds, Windows installation and production publication require separate verification; this source change performs none of those release actions.

## V5.100 — Per-part STEP thumbnails and temporary hover previews

- Multi-Assembly shows a thumbnail of each part's actual STEP geometry below Type; it does not substitute the whole assembly or a matched PDF drawing for the part image.
- Multi-Assembly and PDF/JPG thumbnail hover previews target 5x the displayed image dimensions, limited to fit the viewport where necessary. Mouse leave hides the preview without leaving a large panel over the table.
- STEP thumbnail work is lazy, serial, source-bound and memory-bounded. Foreground Assembly analysis can safely supersede only a display preview; previews time out after at most 20 seconds and never cancel a real analysis.
- Home Excel retains the V5.99 image footprint (81.9 px maximum / 68.25 pt row / 13.65 image-column width for fresh sheets); PDF/JPG Excel retains 117 px / 97.5 pt / 19.5. Existing workbook preservation rules, separate image/text Copy and pricing formulas remain unchanged.
- Source labels and local TH/EN guidance are V5.100; prior manuals are retained. Tests, installer builds, Windows installation and production publication are verified separately. This metadata change does not build, install or deploy a release.

## V5.99 — Home-only Excel thumbnails 30% smaller

- Home Excel thumbnail width and height are 70% of V5.98: maximum image dimensions 117 → 81.9 px, image-row height 97.5 → 68.25 pt, and image-column width 19.5 → 13.65. Existing image aspect ratio is retained.
- PDF/JPG keeps its existing 117 px image maximum, 97.5 pt image-row height and 19.5 image-column width. Multi-Assembly sizes and behavior remain unchanged.
- The smaller Home image/row footprint applies to new saves, not retroactive workbook resizing. Existing images and rows remain unchanged. A sheet containing older large images keeps its wider image column to prevent overflow; new rows still use the reduced image size.
- Existing quote values, formulas, discounts, Copy image/text separation, STEP authority, Settings and application workspace layout are unchanged. Only the Home Excel image footprint is reduced.
- Current source labels and local TH/EN guidance are V5.99. Prior manuals are retained. Build, Windows installation and production publication require separate authorization and verification.

## V5.98 — Distinguish AI read failure from unspecified material grade

- Multi-Assembly separates AI request/read errors from material-resolution results so a failed AI read is not presented as proof that the drawing's material cannot match.
- A drawing that states only a generic material such as Aluminium does not authorize choosing A5083 or A6061. The user must select the actual grade; explicit same-grade aliases remain supported.
- STEP geometry and quantity remain authoritative. Existing pricing, Copy image/text separation, Excel thumbnail sizing and workspace layout are retained.
- Current source metadata and TH/EN guidance are V5.98, with prior manuals retained as archives. Build, Windows installation, live AI verification and production publication require separate evidence.

## V5.97 — Separate drawing image and editable quote text

- PDF/JPG Copy provides a drawing-only PNG and separate editable quote text in plain-text and HTML clipboard formats, matching the Home pattern. Quote text is no longer printed into the image.
- Destination applications choose the supported clipboard format. Image-only targets receive only the drawing; text-only targets receive editable quote text. The guide does not promise that every app pastes both together.
- Existing quote formatting, formulas, discounts, Excel thumbnail sizes, centered 3D behavior, STEP authority and all other workflows remain unchanged.
- Source metadata and TH/EN guides are V5.97, retaining earlier manuals as archives. Build, Windows installation and production publication are verified separately; this metadata update performs none of those release actions.

## V5.96 — Larger Excel images, image-plus-text Copy, centered 3D

- Home and PDF/JPG Excel thumbnails are 1.5x the V5.95 width and height. Image columns and row space grow proportionally; numeric quote values and existing pricing formulas remain unchanged.
- PDF/JPG changes the per-row button to Copy. It provides drawing image plus quote text clipboard formats; destination applications choose which formats they accept, so pasting image and text together is not guaranteed in every app.
- Interactive 3D starts with its reference target at the part center. Existing Center, Fit and camera-view controls remain available.
- Home Excel exports a tightly cropped transparent PNG of the part without the viewer background or reference marker, while preserving the interactive viewer state.
- Source labels and bilingual guidance are V5.96. The V5.95 manual is retained as an archive. Build, installation, live publication and public installer availability require separate verification; this source update performs none of those release actions.

## V5.95 — Matched drawing material and workflow status

- Multi-Assembly preserves an established STEP/PDF pair for Drawing enrichment, including a single-part PDF that has no BOM table. A completed read does not require that a new BOM row replace the STEP row.
- Explicit same-grade material aliases such as Aluminium5083 / Aluminum 5083 resolve to the user's configured A5083 material. Generic Aluminum or an unrecognized alloy is not silently mapped to a different grade; the row asks the user to choose material manually.
- Step 4 becomes gray after at least one real AI request succeeds, including a successful read with unresolved material. Local PDF matching alone, no eligible target, or total API failure does not count as AI completion. A gray step is not a confirmation that the manufacturing price is valid; unresolved rows still show their reason and request manual material selection.
- STEP geometry, surface area and occurrence quantity remain authoritative. Existing formulas, rounding/discount policy, Copy/Excel output and workspace layout are unchanged.
- Source labels and TH/EN guidance are V5.95; older guides are retained. Build, installation, live AI and production publication require separate verification and are not implied by this metadata update.

## V5.94 — AI timeout recovery and paired drawing enrichment

- Gemini drawing analysis allows up to 180 seconds and uses the appropriate supported low-thinking setting. Provider/model/key selection remains explicit; a timeout never authorizes a different provider or model.
- PDF/JPG offers an explicit retry for errored files while preserving successful rows, previews and results. Retrying is a new provider request and may incur AI usage; there is no silent automatic retry loop.
- Multi-Assembly recognizes an unambiguous paired drawing filename with a revision suffix and supports enrichment from a matched single-page drawing rather than treating that drawing as BOM-only.
- Exact STEP geometry, surface area and occurrence quantity remain authoritative. PDF/BOM quantity differences remain visible for review and do not replace STEP quantity.
- Generic Aluminum/material labels are not mapped to an arbitrary alloy grade. The user must select the actual grade before relying on a manufacturing price.
- Existing pricing formulas, discount/rounding policy, optional process costs, quote Copy/Excel format and workspace layout remain unchanged. Installer defaults do not contain user API keys; stored user settings are preserved on upgrade.
- TH/EN website source labels and the illustrated Thai guide are updated to V5.94. Build, Windows installation and any future production publication are verified separately; this change does not itself publish the website.

## V5.93 — Runtime, resource ownership, and consistent outputs

- Updated the desktop runtime to Electron 42.11.11, locally packaged PDF.js 6.4.299 legacy ESM, and better-sqlite3 13.0.3. Build/backend Node.js must be >=22 and satisfy dependency engine constraints; native modules must match the target runtime ABI.
- AI requests use the explicitly saved provider/model and the user's own keys. Retryable Gemini key rotation stays within that provider/model; a failed request never authorizes a cross-provider/model fallback. Installer defaults contain no API credentials.
- STEP work runs in bounded, isolated worker processes. A timeout terminates the worker before releasing its slot; clear timeout/busy messages let the user retry. Exact geometry formulas and STEP-authoritative quantity remain unchanged.
- PDF/JPG previews use a bounded cancellable queue and discard removed/replaced results. PDF loading tasks, pages and canvases are released after previews, errors, document replacement and page closure; Multi-Assembly retains documents only while needed for drawing analysis.
- Home, PDF/JPG and Multi-Assembly Copy/Excel boundaries use shared immutable numeric quote snapshots. Existing pricing, rounding, manual overrides, discount policy, setup allocation and layout are retained.
- Main Excel avoids repeated parsing of byte-identical validated content within a single write using SHA-256. Changed/corrupt bytes are revalidated; backup recovery and atomic replacement remain intact.
- Updated TH/EN web guidance and added an actual V5.93 Thai downloadable HTML guide. Older screenshots are explicitly labeled as illustrations. Publication/build/install verification is separate from these source changes.
- Plan prices remain Monthly ฿890, Yearly ฿8,900, Lifetime ฿53,400; validity remains 30/455/36,500 days. Free remains 15 STEP files per Bangkok calendar month; Monthly remains 30 files/day.

## V5.92 — Clipboard repair and audited safety/data-integrity fixes

- PDF/JPG Copy uses the trusted Electron clipboard bridge from its iframe; browser/legacy fallbacks verify success. Drawing thumbnail placement and existing quote formatting remain unchanged.
- Local filesystem/AI configuration APIs enforce loopback, Host and Origin checks; only public assets are served. Electron IPC validates the owning window/frame. PDF.js evaluator compilation is disabled for uploaded PDFs.
- STEP stock checks dimensions as well as volume. Short cylinders/disks and rounded-surface containment receive geometry regression coverage. MISUMI imports prefer net unit prices and reject inconsistent line totals without changing existing prices.
- Batch/run ownership prevents duplicate AI starts and deleted PDF rows returning. Assembly locks shared controls immediately. Library image imports retain editor ownership and reserve pending slots.
- Interrupted online session verification preserves the hidden work window for reauthentication instead of destroying it. Settings restore validates before committing and rolls back on failure; standard machining group invariants are protected.
- Main Stock +1 follows the existing rounding policy; Copy/Excel use one calculated numeric quote snapshot and reject stale uncalculated edits. Quantity validation no longer truncates decimals or exponent notation.
- Order confirmation is atomic and website proxy responses preserve binary image/PDF bytes. No pricing-policy changes, new paid AI calls, production deployment or user API keys are included in this repair.

## V5.91 — Row drawing thumbnails and accurate AI workflow state

- PDF/JPG removes the large drawing preview panel and displays the corresponding drawing thumbnail directly under each filename in the result table.
- PDF previews are prepared for every uploaded PDF so multi-file result rows can each show their own drawing.
- Multi-Assembly Step 4 turns gray after the AI pipeline completes at least one real API request, even when the result contains no new values to apply.
- A complete AI/API failure keeps Step 4 active so the user is not shown a false completion state.

## V5.90 — STEP-first paired drawing intelligence

- Multi-Assembly keeps STEP finished geometry and quantity authoritative while matched PDF/BOM data enriches material, drawing stock, precision, coating, surface, Wire Cut / EDM and engineering notes.
- When a valid drawing stock size is found, Removal % and CNC time are recalculated from drawing stock volume minus exact STEP finished volume; undersized or unreadable drawing stock is rejected safely.
- PDF/JPG adds a drawing preview panel and a per-row Copy quote button that includes only priced items.
- Excel thumbnails are 30% larger with higher-resolution source images and sharper JPEG encoding.
- Installer seeds the current calculation/catalog settings only when a setting is absent; user changes remain editable. AI API keys and other per-user secrets are excluded.

## V5.89 — MISUMI on-demand lookup through Chrome

- Added per-purchase-row MISUMI search and price return through a locally paired Chrome extension.
- Exact part identity, THB per-piece unit, quantity and total must agree before applying; unsuccessful or stale lookups preserve the current row.
- Quantity/supplier changes invalidate imported web prices; manual edits and Part Library remain available.
- Chrome extension is installed once separately; no bulk catalogue database or automatic purchase actions.

# V5.88 — Visual Part Library picker

- Purchase selection shows saved thumbnails, Part Code, Part Name, supplier, details and latest THB unit price in labeled responsive cards.
- Keeps the existing latest-price selection and STEP identity protection.

# V5.87 — Purchase Part Library selection and Main layout

- Multi-Assembly purchase rows can search and select an active Part Library item, apply its latest THB price and supplier, and preserve STEP identity and quantity. Explicit choices retain a price snapshot and are protected from automatic rematching.
- Main places Condition beside Include Mat, Exclude Mat below it, and uses the available width for Quantity with wrapping on smaller windows.
- Source validation: quote regression tests and browser fixtures; installer and production deployment are not part of this change.

# Changelog

## V5.86

- ซ่อมข้อมูลรอบงาน Excel ที่อ้างถึงชีต STEP ซึ่งไม่มีอยู่แล้ว โดยล้างเฉพาะรายการ Manifest ที่ยืนยันได้ว่าเป็น orphan และไม่แก้ไขชีตงานลูกค้า
- ยังคงหยุดบันทึกแบบ fail-closed เมื่อ Manifest เสีย ซ้ำ หรือกำกวม เพื่อไม่ให้ข้อมูลใน Workbook ถูกแก้ไขโดยคาดเดา
- ก่อนซ่อมสร้างไฟล์ `*.session-recovery.xlsx` แยกต่างหากจาก `.bak` และคงการหมุน Backup ปกติสำหรับการบันทึกครั้งถัดไป
- ใช้พฤติกรรมเดียวกันใน Electron, Node fallback และ Python/OpenPyXL fallback พร้อมตรวจความสมบูรณ์ของไฟล์ก่อนแทนที่ Workbook จริง

## V5.85

- ปรับ Excel จากหน้าหลักให้เหลือเฉพาะ 11 คอลัมน์ที่จำเป็น รวมคอลัมน์รูปไว้ตำแหน่ง B ตามรูปแบบ PDF/JPG และ Multi-Assembly
- แยก Material Cost ไว้ชัดเจน และรวม CNC หลังส่วนลด, Setup ต่อชิ้น, Coating, Surface, Wire Cut/EDM และค่า Process อื่นไว้ใน `CNC+Process/ชิ้น` โดยไม่บวกซ้ำ
- ใช้ราคาสุทธิต่อชิ้นเป็นฐานคำนวณ ทำให้กรณีรวม/ไม่รวม Material และการปัดราคายังคงตรงกับยอดบนหน้าจอ
- เพิ่มแถบหัวตารางสีน้ำเงิน ตัวอักษรสีขาว รูปแบบตัวเลขและความกว้างคอลัมน์ที่อ่านง่าย พร้อมใช้เหมือนกันใน Electron, Node และ Python fallback
- เริ่มรอบชีตรูปแบบใหม่โดยไม่แก้ไขชีตเก่าจาก V5.84 และคงระบบหนึ่งชีตต่อหนึ่งรอบงานเดิม

## V5.84

- ช่องราคาวัสดุใน Settings แสดงทศนิยม 6 ตำแหน่งทั้งช่องแก้ไขและตารางสรุป โดยไม่เปลี่ยนค่าตัวเลขที่ใช้คำนวณ
- เพิ่มคำอธิบายวิธีตั้งค่าแบบ 3 ขั้นตอนใต้พื้นที่ทำงานของ Settings 10 หมวด พร้อมภาษาไทยและอังกฤษ
- ไม่แสดงคำอธิบายในหน้าการจัดการสิทธิ์การใช้งานและคลังราคา Part ตามขอบเขตที่กำหนด
- ปรับตารางตัวเลขให้คงแนวและไม่ตัดขึ้นบรรทัดใหม่เมื่อแสดงราคาทศนิยม 6 ตำแหน่ง

## V5.83

- Main Excel now creates one worksheet per quote round and keeps consecutive STEP files together.
- Loading another STEP keeps the current worksheet; only **Start New** begins a new worksheet on the next save.
- Session worksheet names are collision-safe, and the legacy `Data` sheet remains untouched.
- Electron, Node fallback, and Python fallback use the same worksheet-session behavior and safe workbook writer.

## V5.82

- แก้การเพิ่มคอลัมน์รูปใน Excel หน้าหลักให้รองรับไฟล์เดิมที่มี Shared Formula โดยเลื่อนตำแหน่งสูตรและการอ้างอิงเซลล์อย่างถูกต้อง
- เปลี่ยนการบันทึก Excel เป็นแบบ Transaction: สร้างและตรวจไฟล์ใหม่ให้สมบูรณ์ก่อนแทนที่ไฟล์จริง จึงไม่ทำให้ไฟล์เดิมเหลือ 0 ไบต์เมื่อเขียนไม่สำเร็จ
- เก็บ Backup เฉพาะเมื่อไฟล์เดิมเป็น Excel ที่สมบูรณ์ เพื่อไม่ให้ไฟล์เสียหรือไฟล์ว่างเขียนทับ Backup ที่ยังใช้งานได้
- จัดคิวการบันทึก Excel จากหน้าหลัก ป้องกันการกดซ้ำหรือหลายหน้าต่างเขียนไฟล์เดียวกันพร้อมกัน
- เพิ่ม Regression Test จากโครงสร้าง Shared Formula แบบไฟล์ใช้งานจริง รวมถึงทดสอบว่าการเขียนล้มเหลวไม่กระทบไฟล์ต้นฉบับ

## V5.81

- เพิ่มตารางสรุปค่าที่บันทึกไว้ใต้ฟอร์ม Process Pricing, วัสดุ และ Coating โดยใช้ข้อมูลชุดเดิม ไม่เพิ่ม schema และไม่เปลี่ยนสูตรราคา
- ตาราง Process Pricing แสดงตัวคูณพร้อมรายชื่อวัสดุจริงในแต่ละกลุ่ม; ตารางวัสดุแสดงกลุ่ม Density ราคา และหน่วย; ตาราง Coating แยกค่าราคา 0 ออกจากรายการที่ยังไม่ได้ตั้งค่า
- คลิกแถวหรือกด Enter/Space เพื่อโหลดข้อมูลกลับขึ้นฟอร์มแก้ไข พร้อมไฮไลต์แถวและอัปเดตตารางทันทีหลังบันทึก
- รองรับภาษาไทย/อังกฤษและหน้าจอขนาดเล็ก รวมถึงเลื่อนแถบหมวด Settings ไปยังหัวข้อที่เลือกอัตโนมัติ
- ช่องเวลาที่กรอกเองบนหน้าหลักแสดงหน่วยถาวรเป็น ชั่วโมง/นาที แม้กรอกตัวเลขแล้ว เพื่อไม่ให้สับสนกับชั่วโมงทศนิยม
- Excel จากหน้าหลักแนบภาพโมเดล 3D มุมปัจจุบันในคอลัมน์รูปเดียวกับงาน PDF/JPG โดยย่อพอดีเซลล์; ถ้าไม่มีภาพยังบันทึกข้อมูลราคาได้ตามปกติ
- เมื่อไฟล์ Excel เปิดค้างจนถูกล็อก โปรแกรมแจ้งให้ปิดไฟล์แล้วลองบันทึกใหม่อย่างชัดเจนทั้งภาษาไทยและอังกฤษ

## V5.80

- จัดหน้า Settings เป็นเมนูด้านซ้ายและพื้นที่ตั้งค่าด้านขวา แสดงเฉพาะหัวข้อที่เลือก พร้อมสถานะ Active, คำเตือนเมื่อยังไม่บันทึก และภาษาไทย/อังกฤษครบ
- ย้าย Part Library และ License เข้า Settings โดยคงข้อมูล สถานะ และพฤติกรรมเดิม พร้อมซ่อนเมนูที่ไม่จำเป็นจากแถบหลัก
- หน้าหลักเหลือโหมด CNC สองปุ่มและคำนวณใหม่ทันที ส่วน PDF/JPG กับ Multi-Assembly ใช้โหมดจาก Settings โดยไม่แสดงตัวเลือกซ้ำ
- แสดงเวลาประมาณการ CNC ทุกโหมด และให้การกดคำนวณใหม่คืนเวลาที่แก้เองเป็นค่าประเมินอัตโนมัติ
- หน้า PDF/JPG ใช้ส่วนลดมูลค่าสูงอัตโนมัติเหมือน Multi-Assembly ส่วนหน้าหลักยังอนุมัติเองและกำหนดเปอร์เซ็นต์ต่อใบราคาได้
- เพิ่มภาพตัวอย่าง JPG/PNG หรือหน้า PDF ลงใน Excel ของ PDF/JPG โดยย่อภาพให้พอดีเซลล์และไม่เปิดเผยรายละเอียดสูตรภายใน

## V5.68

- แก้ Multi-Assembly หลัง AI อ่าน BOM แล้วสร้างแถวใหม่ให้ผูกกับ STEP/PDF ชุดปัจจุบันโดยอัตโนมัติ จึงไม่ถูกบล็อกว่าอ้างอิงไฟล์ชุดเก่าเมื่อ Export Excel
- คำนวณแถวที่สร้างใหม่กับราคาปัจจุบันอีกครั้งก่อน Export และยังคงบล็อกเมื่อผู้ใช้เปลี่ยนไฟล์ต้นฉบับจริงโดยยังไม่ได้วิเคราะห์ใหม่
- แสดงข้อความที่บล็อก Export เป็นสีแดง และล้างสถานะสีแดงอัตโนมัติเมื่อมีสถานะปกติถัดไป

## V5.67

- เร่ง `AI อ่าน BOM / ช่วยจับคู่` ใน Multi-Assembly ด้วย Small Batch สูงสุด 4 Part ต่อชุด และประมวลผลพร้อมกันแบบจำกัดจำนวน เพื่อให้เร็วขึ้นโดยไม่ยิง AI ซ้ำทีละ Part โดยไม่จำเป็น
- อ่าน BOM จาก PDF ทั้งฉบับก่อน แล้วตรวจยืนยันหน้าที่พบตาราง BOM; หากผลไม่ครบ ถูกตัด หรือไม่มีหลักฐาน ระบบจะย้อนกลับไปอ่านรายหน้าแบบ fail-closed
- ใช้ผลรายหน้าเป็นข้อมูลหลักเมื่อเทียบกับผลรวมทั้ง PDF และส่งรายการความมั่นใจต่ำกลับไปวิเคราะห์เดี่ยวแทนการเดา
- ตรวจ `rowId`, Candidate Product ID, Evidence, Confidence, Precision และ Removal ก่อนนำผล AI มาใช้ พร้อมคงการยืนยันของ Engineer สำหรับการจับคู่ STEP
- Cache ภาพหน้า Drawing และ Exact XCAF Geometry ลดการ render หน้าเดิมและการคำนวณ Geometry ซ้ำ
- ปรับ Gemini multi-key rotation, timeout และการตรวจคำตอบที่ถูกตัดจาก Gemini/OpenRouter ให้ไม่รับผลลัพธ์ไม่สมบูรณ์เงียบ ๆ

## V5.66

- ปรับ Free/Monthly ให้ใช้บัญชี Google หรือบัญชีเว็บไซต์โดยตรง ไม่ต้องขอรหัสปลดล็อกหรือไฟล์ `.json` / `license.dat`
- หลังยืนยันบัญชีสำเร็จ โปรแกรมเปิดหน้าหลักอัตโนมัติ
- ตรวจสิทธิ์กับเว็บไซต์ก่อนเปิดโปรแกรม ทุกครั้งก่อนโหลด STEP ทุก 30 วินาที และเมื่อผู้ใช้กลับมาโฟกัสหน้าต่างโปรแกรม
- ป้องกันการเปิดข้ามหน้า Activation จากเมนู Tray
- สงวน `license.dat` สำหรับ Yearly/Lifetime ที่ต้องการใช้งานออฟไลน์

## V5.65

- เปลี่ยน Free Plan เป็นโควต้ารวม 15 ไฟล์ STEP ต่อเดือนปฏิทิน (เวลาไทย) ใช้กระจายหลายวันหรือใช้ครบ 15 ไฟล์ในวันเดียวได้
- รีเซ็ตโควต้าเมื่อขึ้นเดือนใหม่ และคง Monthly ที่ 30 ไฟล์ต่อวัน ส่วน Yearly/Lifetime ไม่จำกัดตามเดิม
- นับโควต้าเมื่ออ่าน STEP สำเร็จเพียงครั้งเดียว ไม่หักซ้ำเมื่อกดคำนวณราคา และอนุญาตไฟล์ที่ 15 ก่อนบล็อกไฟล์ที่ 16
- เพิ่ม atomic quota guard สำหรับหลายอุปกรณ์ พร้อมอัปเดต Desktop, Activation, Account, Website และคู่มือให้แสดงรอบเดือนตรงกัน

## V5.47

- เพิ่ม Interactive 3D Preview สำหรับ Single STEP พร้อมมุม ISO, Front, Top, Right, Fit, drag หมุน, Shift/right-drag เลื่อน และ scroll zoom
- ใช้ PythonOCC สร้าง display mesh จาก STEP ที่ผ่าน single-product validation เดิม โดยระบุชัดว่า mesh ใช้แสดงผลเท่านั้น
- แสดง Finished Volume, Stock Volume และ Remove Volume จากผล Exact CAD เดิม โดยไม่เปลี่ยนสูตรราคา Material, CNC, Setup, Precision, Coating, Surface หรือ Wire Cut / EDM
- เพิ่ม contract test สำหรับ `/api/step/preview` และเก็บ Three.js/STLLoader แบบ local runtime เช่นเดิม

## V5.46

- เพิ่มตัวเลือก `W/C+EDM ตามแบบ` / `W/C+EDM per drawing` ในหน้าหลัก, PDF/JPG และ Multi-Assembly รวมเป็น Dropdown 4 ค่า
- ตัวเลือกใหม่ใช้ฐานราคา Wire Cut / EDM ต่อ mm เดิม และรองรับการบันทึก กู้คืน และ Excel Export เช่นเดียวกับตัวเลือกเดิม

## V5.45

- เปลี่ยนชื่อกระบวนการเป็น `Wire Cut / EDM` ให้ตรงกันทั้งหน้าหลัก, PDF/JPG, Settings, Multi-Assembly, Website, คู่มือ และ Excel Export
- ลด Dropdown เหลือ 3 ค่า: `ไม่มี`, `W/C ตามแบบ`, `EDM ตามแบบ` พร้อมภาษาอังกฤษ `None`, `W/C per drawing`, `EDM per drawing`
- ใช้อัตราราคา Wire Cut / EDM ต่อ mm เดิมกับทั้งสองกระบวนการ เพื่อรักษาสูตรราคาและฐานข้อมูลตั้งค่าปัจจุบัน
- แปลงค่าเก่า `ตัดตามแบบ`, `ตัดรูใน`, `ตัดขอบนอก` เป็น `W/C ตามแบบ` อัตโนมัติเมื่อเปิดงานเดิมหรืออ่านผล AI เก่า

## V5.44

- ใช้จำนวน Occurrence จาก STEP เป็น Source of Truth สำหรับรายการที่จับคู่แล้ว โดย PDF/BOM ใช้เป็นข้อมูลเปรียบเทียบ
- รวม BOM ที่อ้างถึง STEP Product เดียวกันหลายหน้าไว้ในแถวเดียว ป้องกันการคูณจำนวนและราคารวมซ้ำ
- แสดงที่มาของจำนวนใต้ช่อง Qty เช่น `STEP 2 · PDF/BOM 1` และแสดงจำนวนหน้าอ้างอิง PDF เพิ่มเติม
- รักษารายการ STEP ที่ไม่พบใน BOM ไว้ครบ และเปิดให้ Engineer ตรวจรายการ PDF ที่ยังจับคู่ไม่ได้แยกต่างหาก
- เพิ่มการลอง XCAF Geometry ซ้ำเมื่อ backend กำลังปิดงาน Assembly ก่อนหน้า และไม่ปล่อยให้ PDF เขียนทับจำนวน STEP
- ป้องกันข้อความ `XCAF STEP Exact` ซ้ำเมื่อเรียก AI หรือ Geometry มากกว่าหนึ่งครั้ง

## V5.43

- เพิ่มปุ่ม “ตรวจสอบแล้ว” สำหรับรายการสถานะรอตรวจสอบและเฉพาะ STEP
- เมื่อ Engineer ยืนยัน ระบบจะเปลี่ยนสถานะเป็นตรวจสอบแล้วตามประเภท Manufacture, Purchase หรือ Ignore ที่เลือก
- รายการที่ยืนยันแล้วจะออกจากตัวกรองรอตรวจสอบ และจำนวนรายการรอตรวจสอบจะอัปเดตทันที

## V5.42

- **Large Assembly timeout:** Multi-Assembly ใช้เวลาได้สูงสุด 180 วินาที แยกจาก Single Part เพื่อรองรับ STEP ขนาดใหญ่ที่อ่าน XCAF ได้ถูกต้องแต่ใช้เวลามากกว่า 60 วินาที
- **Real timeout response:** แก้ ThreadPool ที่เคยรอ OCC ต่อหลังครบเวลา ทำให้ backend ดูเหมือนค้างนานกว่าค่า timeout
- **Single XCAF job:** ป้องกันการกดซ้ำแล้วเปิดงานวิเคราะห์ Assembly หนักพร้อมกัน ลด CPU/RAM พุ่งและคืนสถานะ Busy ที่เข้าใจได้
- **No duplicate backend:** เมื่อ Port 5001 ยังเปิดอยู่แต่ Health Check ตอบช้าเพราะกำลังอ่าน STEP โปรแกรมจะแสดง “กำลังวิเคราะห์ STEP” และไม่เปิด backend ซ้ำ

## V5.41

- **Non-destructive AI enrichment:** ปุ่ม AI อ่าน Drawing ที่จับคู่ไว้ทีละ Part และห้ามนำผล BOM บางส่วนมาทับตาราง STEP เดิม
- **Material from Drawing:** เติม Material จาก PDF ลงแต่ละแถว โดยคงข้อความจริงไว้เมื่อยังไม่มีชื่อในฐานข้อมูล
- **Precision evidence:** AI แนะนำ Precision เฉพาะระดับที่รองรับ พร้อมบันทึกเหตุผลจาก Tolerance, GD&T, Fit, Datum หรือ Surface finish ลงหมายเหตุ
- **STEP Source of Truth:** Stock Size และ Removal % แบบ `STEP EXACT` ไม่ถูก AI เขียนทับ
- **Repeat-safe notes:** เรียก AI ซ้ำแล้วอัปเดตส่วน `AI Drawing` เดิมโดยไม่เพิ่มหมายเหตุซ้ำ

## V5.40

- **Multi-Assembly:** เปลี่ยนชื่อแท็บ `Assembly_File` เป็น `Multi-Assembly` และรองรับการเลือก STEP หลายไฟล์ในงานเดียว
- **Separated Part workflow:** รองรับชุด Part STEP ที่แยกสำเร็จแล้ว จับคู่กับ PDF หลายไฟล์ด้วยชื่อไฟล์ตรงกันโดยอัตโนมัติ
- **File-safe Geometry:** คำนวณ XCAF Stock Size และ Removal % จาก STEP ต้นทางของแต่ละ Part โดยไม่สลับ Geometry ข้ามไฟล์
- **Backward compatible:** Assembly STEP ไฟล์เดียวและ Multi-PDF/BOM เดิมยังใช้งานได้

All notable changes to this project will be documented in this file.

## [5.39.0] - 2026-07-25

- **Selectable result fields:** เพิ่ม Checkbox หน้าแต่ละรายการในผลลัพธ์ พร้อมตัวเลือก “เลือกทั้งหมด” และสถานะเลือกบางส่วน
- **Selective copy:** ปุ่มคัดลอกสร้างข้อความเฉพาะรายการที่เลือก ไม่รวมข้อมูลที่ปิด Checkbox
- **Safe Excel selection:** ปุ่มบันทึก Excel ใส่เฉพาะค่าที่เลือก และเว้นคอลัมน์อื่นว่างโดยคงหัวตารางเดิม ป้องกันข้อมูลแถวใหม่เลื่อนผิดคอลัมน์
- **Bilingual guidance:** เพิ่มคำแนะนำและข้อความตรวจสอบการเลือกทั้งภาษาไทยและ English

## [5.38.0] - 2026-07-25

- **1 mm Stock round-up:** ปุ่ม Round up ปัดเศษทศนิยมขึ้นเป็นจำนวนเต็มรายแกน เช่น `19.00 × 31.73 × 105.95` เป็น `19.00 × 32.00 × 106.00`
- **Clickable Stock dimensions:** ตัวเลขแต่ละแกนในผลลัพธ์ Stock Mat กดเพิ่มได้ครั้งละ `1.00 mm` แยกจากกัน
- **Live price recalculation:** เมื่อเพิ่มขนาด ระบบปรับช่อง Stock Mat, Material Cost, CNC Process, Coating, Surface, Wire Cut และราคารวมทันที
- **Floating-point guard:** ค่าจำนวนเต็มที่มี noise เล็กมากจะไม่ถูกปัดเกินโดยไม่จำเป็น และ Stock ที่ปรับแล้วต้องมีปริมาตรไม่น้อยกว่าชิ้นงาน

## [5.37.0] - 2026-07-25

- **Description-only BOM:** อ่านตาราง BOM ที่มี `ITEM / DESCRIPTION / MATERIAL / QTY` แม้ไม่มีคอลัมน์ `PART NUMBER`
- **Single-part identity fallback:** เมื่อ STEP มี Product เดียวแต่ตั้งชื่อทั่วไปว่า `Part` ระบบใช้ชื่อไฟล์เป็นชื่อสำหรับจับคู่ โดยยังเก็บชื่อ XCAF จริงไว้คำนวณ Geometry
- **Drawing-page link:** จับ `Item No.` ใน BOM กับหน้า Drawing รายละเอียด ทำให้ `Cover_Jig RT-0059` เชื่อมไปหน้า 3 อัตโนมัติ
- **Coverage guard:** ถ้าอ่าน BOM ได้เพียงบางส่วนเมื่อเทียบกับ Assembly ขนาดใหญ่ ระบบคงรายการ XCAF เดิมไว้ ไม่ยุบตารางเหลือไม่กี่รายการ
- **AI image fallback:** AI BOM reader รองรับตารางที่ไม่มี Part Number โดยใช้ Description เป็นรหัสรายการเมื่อผู้ใช้สั่งให้ AI ตรวจภาพ

## [5.36.0] - 2026-07-20

- **MISUMI code extraction:** ดึงรหัสสินค้าจากชื่อ Assembly/STEP แบบมีคำอธิบาย วงเล็บ `[MISUMI]` และนามสกุล `.step` ก่อนส่งออก CSV
- **Contained exact-code match:** ใบเสนอราคา PDF จับกับรหัส MISUMI ที่อยู่ภายในชื่อเต็มได้ เมื่อพบรหัสเดียวแบบไม่คลุมเครือและ QTY ตรงกัน
- **Authoritative write-back:** หลังจับคู่สำเร็จ ระบบเติมรหัสจริงจากใบเสนอราคากลับลงช่อง MISUMI Part No. พร้อมราคาและแหล่งอ้างอิง
- **Production fixture:** ชุดจริง C-BMSB10-15, SSPR5-40, WT16-15 และ WM27-60 จับครบ 4 รายการ รวม 197.44 บาท

## [5.35.0] - 2026-07-20

- **MISUMI PDF quotation:** นำเข้าใบเสนอราคา PDF อย่างเป็นทางการของ MISUMI จากปุ่มนำเข้าราคาเดิมได้โดยตรง
- **Local deterministic parser:** อ่าน Part No., QTY, ราคาต่อหน่วย และราคารวมในเครื่องโดยไม่เรียก AI และไม่เสียค่า API
- **Exact safety match:** เติมราคาเฉพาะ Purchase ที่เลือกและ Part No. + QTY ตรงกัน พร้อมตรวจราคารวมก่อนยอมรับข้อมูล
- **Source audit:** บันทึกหน้า PDF, ลำดับรายการ, ชื่อไฟล์ และเวลานำเข้าราคา โดยยังรองรับ Excel/CSV เดิมครบถ้วน

## [5.34.0] - 2026-07-20

- **Selected Purchase CSV:** ปุ่ม MISUMI เปิดใช้งานเมื่อมีรายการที่ติ๊กเลือกและเป็นประเภท Purchase โดยไม่บังคับให้ตั้ง Supplier ก่อน
- **Export all purchases:** ส่งออก Purchase ที่เลือกทั้งหมดในไฟล์ CSV เดียว และไม่รวมรายการ Manufacture/Ignore
- **Part No. fallback:** ใช้ MISUMI Part No. เมื่อกรอกไว้ มิฉะนั้นใช้ Part No. หลักของรายการเพื่อขอเทียบราคา
- **Safe selected import:** นำราคากลับเข้าเฉพาะ Purchase ที่ยังถูกเลือก และต้องตรงกันแบบ Exact Part No. + QTY

## [5.33.0] - 2026-07-20

- **MISUMI Quote Connector:** ระบุ Supplier และ MISUMI Part No. สำหรับรายการ Purchase แล้วส่งออก CSV ที่มี Part Number + Quantity ไปใช้กับ MISUMI WOS
- **Safe quote import:** นำเข้าไฟล์ราคา `.xlsx`, `.xlsm` หรือ `.csv` และเติมราคาเฉพาะ Part No. + QTY ที่ตรงกันแบบ Exact เท่านั้น
- **Audit trail:** เก็บแหล่งไฟล์ แถวอ้างอิง และเวลาตรวจราคา พร้อมแสดง MISUMI PRICE ในตาราง
- **Stale-price guard:** ล้างราคาที่นำเข้าจาก WOS เมื่อผู้ใช้แก้ Supplier, Supplier Part No. หรือ QTY
- **No credential automation:** ไม่เก็บรหัสผ่าน ไม่ล็อกอิน MISUMI แทนผู้ใช้ และไม่ scrape เว็บไซต์

## [5.32.0] - 2026-07-20

- แสดงค่าใช้ AI รวมเป็นเงินบาทในหน้า PDF/JPG และ Assembly_File
- แสดง Provider, Model, Token และ API Key แบบปกปิด โดยไม่เปิดเผย Secret เต็ม
- ใช้ค่าใช้จ่ายที่ Provider รายงานเมื่อมี และระบุรายการที่คำนวณแบบประมาณการ

## [5.31.0] - 2026-07-20

- **Five-step Assembly workflow:** Move AI BOM reading to step 4 and make engineer table review/edit step 5.
- **Visible completion:** Step 5 turns gray after the user edits a row or changes visible-row selection.
- **Optional PDF relink:** Remove its step number and provide hover guidance for restored tables or PDFs added later.

## [5.30.0] - 2026-07-20

- **AI fallback after PDF linking:** Keep step 5 available whenever a PDF is parsed and the working table exists, even when deterministic matching finds zero rows.
- **Clear next action:** Tell the user to run AI BOM reading and assisted matching when exact Part No. matching cannot link the PDF.

## [5.29.0] - 2026-07-19

- **Larger UI text:** เพิ่มขนาดตัวอักษรในแผงโหลดไฟล์, dashboard, status, ตาราง และคู่มือของ PDF/JPG กับ Assembly_File
- **Completed-step state:** หมายเลขและปุ่มขั้นตอนเปลี่ยนจากสีน้ำเงินเป็นสีเทาหลังขั้นตอนสำเร็จ พร้อมสะท้อนสถานะในคู่มือลอย
- **Safe UI-only state:** แยกสถานะ workflow ออกจากข้อมูลราคาและสูตรคำนวณเดิม

## [5.28.0] - 2026-07-19

- **Compact workspaces:** จัดแผงโหลดไฟล์และ dashboard แบบซ้าย–ขวา เพื่อคืนพื้นที่แนวตั้งให้ตาราง Assembly_File และ PDF/JPG
- **Guided workflow:** เพิ่มหมายเลขขั้นตอนที่จุดทำงานหลัก พร้อมคู่มือ TH/EN แบบลอยที่ปิดและเปิดใหม่ได้
- **Larger working table:** เพิ่มพื้นที่เลื่อนแนวตั้งและหัวตารางแบบ sticky โดยคงสูตรคำนวณและ workflow เดิม

## [5.27.0] - 2026-07-19

- **Hierarchy-aware Assembly:** Read XCAF root assemblies, subassemblies, leaf products, quantities, and paths without depending on `P1`-style names.
- **Drawing BOM parser:** Read multi-level item numbers and BOM columns from text PDFs, exclude title-block noise, and build the Engineer table from the drawing BOM.
- **Safe deterministic matching:** Match BOM rows to exact/normalized XCAF names with confidence and ambiguity checks; uncertain rows stay unselected for Engineer confirmation.
- **AI-assisted recovery:** On demand, AI can extract scanned/irregular BOM pages, suggest uncertain STEP matches, and fill selected drawing details without overriding exact STEP geometry.
- **Fixture validation:** `Fixture ICP 5505700533` produces 27 BOM rows, 27 deterministic STEP matches, and 18 exact manufacture geometries; the 18-file STEP safety corpus remains green.

## [5.26.0] - 2026-07-19

- **Faster STEP stock:** Skip dense triangulation for clearly non-rotational box stock and reserve mesh containment for credible cylinder candidates.
- **Exact nominal dimensions:** Exclude OCCT modeling tolerance inflation from optimal AABB extrema, preventing a nominal 25.00 mm plate from becoming 25.01/26.00 mm.
- **Single-pass Home analysis:** Upload and parse each STEP once to return finished volume and safe stock together instead of separate volume and stock requests.
- **UI precision:** Display the backend's containment-checked two-decimal stock dimensions without a second whole-millimetre round-up.
- **Corpus benchmark:** Validate all 18 STEP files in 9.410 seconds; AL_Base resolves to 25.00 x 300.00 x 920.00 in 0.918 seconds in the source regression run.

## [5.25.0] - 2026-07-19

- **Single-product guard:** The Home STEP workflow rejects true XCAF assemblies and routes users to `Assembly_File`, while still accepting a multi-body STEP that belongs to one XCAF product.
- **Safe stock envelope:** Compare valid AABB/OBB candidates, round dimensions upward only, and verify containment after rounding.
- **Cylinder proof:** Classify cylindrical stock only when an outer cylindrical surface is confirmed and every mesh point fits inside the returned diameter and length.
- **Shared accuracy:** Apply the same containment-checked stock engine to XCAF parts, and keep displayed Stock Volume aligned with the rounded dimensions used for pricing.
- **Regression corpus:** Verify all 18 STEP files under `Test File`, including real box, cylinder, multi-body, and assembly cases plus synthetic square-bar/cylinder checks.

## [5.24.0] - 2026-07-19

- **Concise AI Chat:** Return the answer first, avoid repeated questions and filler, and keep normal replies within three bullets or five short lines unless engineering detail is required.

## [5.23.0] - 2026-07-19

- **Offline UI runtime:** Bundle Tailwind CSS, React, ReactDOM, Babel, PDF.js/Worker, and Three.js inside the desktop installer instead of loading them from third-party CDNs.
- **Stable startup:** Home, Activation, PDF/JPG, and Assembly_File now render without internet access; Google Fonts network requests are removed in favor of the system font stack.
- **Supply-chain guard:** Record pinned runtime versions and SHA-256 hashes, and fail release verification when any bundled vendor asset is missing or changed unexpectedly.
- **Offline PDF validation:** Confirm Assembly_File can parse the production PDF drawing into 44 rows while all HTTPS requests are blocked.
- **OneFile recovery:** Retry the packaged Python backend directly instead of waiting forever for DLLs that exist only after extraction, with a 30-second launch cooldown to prevent duplicate backend processes during startup.

## [5.22.0] - 2026-07-18

- **Modern AI workspace:** Add a blue, indigo, violet, and cyan visual system with soft gradients, clearer card hierarchy, stronger focus states, and less empty white space.
- **Responsive usability:** Keep the main navigation readable at narrower desktop widths and give long Home forms their own safe scrolling area without covering calculation controls.
- **Consistent work pages:** Align Home, PDF/JPG, Assembly_File, Settings, License, and Chat presentation while preserving every heading, workflow, event handler, and pricing formula.

## [5.21.0] - 2026-07-18

- **PDF/JPG working table:** Redesign the page to match Assembly_File with a compact upload area, per-file queue/progress, summary cards, and one editable quotation row per uploaded PDF/image.
- **Engineer controls:** Add editable Removal, Precision, Coating, Surface, Wire Cut, engineering notes, and manual CNC/Ea. override with automatic-formula restore.
- **Live pricing:** Recalculate material, CNC, Coating, Surface, Wire Cut, Price/Ea., and Total immediately from shared system settings whenever an engineer changes a row.
- **Excel alignment:** Export file identity and the three finishing processes with their per-item costs.

## [5.20.0] - 2026-07-18

- **Review-row pricing:** Every Manufacture row now recalculates material, Coating, Surface, Wire Cut, price per item, and total as soon as its inputs are usable, even when its selection checkbox is off.
- **Manual CNC override:** CNC per item is editable per row; clearing the field restores the existing automatic CNC formula.
- **Selection separation:** Row checkboxes now control only selected totals and Excel export, not whether a row is allowed to calculate.

## [5.19.0] - 2026-07-18

- **Precision pricing:** Apply the selected Precision multiplier after the CNC minimum-price base so every Precision change recalculates the quoted price.
- **Assembly processes:** Add editable Surface and Wire Cut choices using the existing process-price settings, and show Coating/Surface/Wire Cut costs in red below each selection.
- **Bilingual UI:** Assembly_File menus, buttons, filters, table headers, file pickers, and row choices follow the TH/EN setting.
- **Compact table:** Reduce Material, Stock Size, quantity, and supporting column widths while retaining editable fields.
- **Clean Excel export:** Remove internal status/geometry/removal/volume/precision fields and export `noOption` process values as blank cells.

## [5.18.0] - 2026-07-18

- **Immediate actions:** Remove blocking OK and confirmation dialogs from the main, PDF/JPG, and Assembly_File workflows.
- **Inline feedback:** Success, validation, quota, and error messages now appear inside the active page without interrupting the user.
- **Direct commands:** AI processing, clear project, delete settings, sign out, and partial-quota processing start immediately when their buttons are pressed.

## [5.17.0] - 2026-07-18

- **Purchase pricing:** Purchase rows now provide an editable purchase price per item and calculate the row total from price multiplied by quantity.
- **Formula isolation:** Purchase prices remain outside the material and CNC formulas while still contributing to the selected project total and Excel export.

## [5.16.0] - 2026-07-18

- **Searchable material:** Material cells now accept typed searches and show matching materials from the system pricing database.
- **Multiple drawing PDFs:** Assembly_File accepts multiple PDF files in one job, combines their pages for Part No. matching, and preserves the source filename/page on every row.
- **AI page routing:** Each matched row keeps its PDF document index so AI analysis renders the correct page even when page numbers repeat across files.

## [5.15.0] - 2026-07-18

- **Assembly_File:** Add a dedicated STEP Assembly + PDF Drawing tab with automatic Part No. matching.
- **Engineer working table:** Edit type, material, stock size, quantity, removal ratio, precision, coating, and notes per item before pricing.
- **AI-assisted prefill:** Analyze selected drawing pages only after explicit confirmation, then recalculate with the existing CNC Costify pricing rules.
- **Safety:** Keep the existing STEP and PDF/JPG workflows isolated and unchanged.

## [5.13.0] - 2026-06-17

- **PDF/JPG stability:** Pin Babel JSX to the classic React runtime so `/aey` no longer becomes blank when the unpinned Babel CDN changes its default runtime.
- **Release identity:** Align Desktop, installer, backend log, website labels, and version metadata on CNC Costify AI V5.13.
- **Compatibility:** Preserve the existing V5.12 cache, image resize, connection pre-warm, ETA, and parallel batch processing behavior.

## [3.0.0] - 2026-03-01

- **Major Update**: Reorganized project structure and updated documentation.
- **File Support**: Discontinued support for .x_t (Parasolid) files due to licensing constraints. The system now exclusively supports .STEP/.STP files for precise 3D geometric analysis.
- **Documentation**: Updated `CNC Costify AI 2027.MD` and `INSTALL.md` to reflect current architecture and installation procedures.
- **Backend**: Streamlined `server.py` to focus on OpenCASCADE STEP processing.
- **Frontend**: Cleaned up file upload interface to remove misleading .x_t options.

## [1.3.0] - 2025-10-29

- UI: Separated AI Chat from License Management; License page now focuses solely on licensing functions.
- UI: Added Users & Rights section with search and status filter (Active/Grace/Expired/Revoked).
- API: Introduced `/api/license/users` endpoint serving user-license assignments from `license_users.json`.
- Docs: Added `docs/License_Management_User_Guide_th.md` detailing usage and testing steps.

### Preview & Tests
- Open `http://localhost:5000/` and click the `สิทธิ์การใช้งาน` tab.
- Verify no chat components appear within the License page.
- Test importing license files and refreshing status.
- Use search and filter to validate the Users & Rights list works and fits the viewport without scrollbars.

## [1.2.9] - 2025-10-11

- Security: Upgrade `electron` devDependency from `^31.0.0` to `^35.7.5` to mitigate ASAR Integrity Bypass (`GHSA-vmqv-hx8q-j7mg`).
- Security: Update `electron-builder` toolchain within `^24.x`; effective build version observed `24.13.3`.
- Build: Verified `npm run dist:win` succeeds; installer produced at `release\\CNCcostifyAI Setup-1.2.9.exe`.
- Docs: Update `Electron_Offline_License_System.md` and `Electron_Offline_License_System_EN.md` with a Dependencies & Security Update Log.
- UI: Activation page aligned with V6 theme; added logo bar and TH/EN language switch; file picker and install location options now localized.

### Commands
```
npm audit
npm audit fix
npm install
npm run dist:win
```

### Status
- `npm audit` reports `found 0 vulnerabilities` after updates.
