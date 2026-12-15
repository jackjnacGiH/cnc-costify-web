import { setRequestLocale } from "next-intl/server";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { Download, Monitor, HardDrive, Cpu } from "lucide-react";

type Props = { params: Promise<{ locale: string }> };

export default async function DownloadPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <Navbar />
      <section className="site-hero py-16 md:py-20">
        <div className="site-hero-orb" />
        <div className="relative max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="inline-flex w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500 to-purple-600 items-center justify-center text-white shadow-xl mb-4">
              <Download size={28} />
            </div>
            <h1 className="site-hero-title text-4xl md:text-5xl font-black mb-4">
              {locale === "th" ? "ดาวน์โหลด CNC Costify AI" : "Download CNC Costify AI"}
            </h1>
            <p className="site-hero-copy text-lg">
              {locale === "th"
                ? "เวอร์ชั่น Desktop สำหรับ Windows — ติดตั้งและใช้งานแบบ Local รองรับไฟล์ขนาดใหญ่"
                : "Desktop version for Windows — local install supports large files"}
            </p>
          </div>

          {/* Download CTA */}
          <div className="site-surface rounded-2xl p-6 mb-8 text-slate-900">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex-1 min-w-[260px]">
                <h3 className="font-black text-lg text-slate-900 mb-1">
                  {locale === "th" ? "CNC Costify AI V6.02 — Windows" : "CNC Costify AI V6.02 — Windows"}
                </h3>
                <p className="text-sm text-slate-600 mb-3">
                  {locale === "th"
                    ? "ทดลอง STEP ฟรี 15 ไฟล์/เดือน — ใช้วันเดียวครบ 15 ไฟล์ก็ได้"
                    : "Free trial: 15 STEP files/month — use all 15 in one day if needed"}
                </p>
                <ul className="text-xs text-slate-700 space-y-1">
                  <li>✓ {locale === "th" ? "V6.02: หน้าตา Industrial Dual-Tone UI โฉมใหม่ พร้อมปุ่มสลับธีม (Dual-Tone / Light) และหน้าตั้งค่า Sidebar 3 กลุ่ม + แบ่ง 2 โซน โดยคงสูตรคำนวณและ STEP authority เดิม" : "V6.02: Industrial Dual-Tone UI with live Theme Switcher (Dual-Tone / Light) and redesigned 3-group Sidebar & 2-zone Settings, preserving all formulas and STEP authority"}</li>
                  <li>✓ {locale === "th" ? "V6.02: ตัวเลือก Material ใต้ปุ่ม Copy ในหน้า PDF/JPG แบบเลือกได้ข้อเดียว (ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat' / ราคาที่เสนอรวม Mat' แล้ว) พร้อมซิงค์ข้อความ Copy และหมายเหตุ Excel" : "V6.02: PDF/JPG mutually exclusive Material checkboxes below Copy (exclude Mat' / include Mat') synced with Copy text and Excel notes"}</li>
                  <li>✓ {locale === "th" ? "V6.02: ปรับปรุงเสถียรภาพ ประสิทธิภาพ และความปลอดภัย (ปิดโปรเซส Python สะอาด, กู้คืนแบ็กเอนด์อัตโนมัติ, 3D เรนเดอร์แบบ on-demand กันภาพแซงคิว, เร่งความเร็ว PDF/JPG โหมด BYOK และรองรับ Hardware ID บน Windows 11 รุ่นใหม่โดยคง license.dat เดิม)" : "V6.02: desktop stability, performance and security hardening (clean Python shutdown, auto-restart recovery, on-demand race-safe 3D preview, faster BYOK PDF/JPG analysis, and Windows 11 MachineGuid fallback preserving existing license.dat)"}</li>
                  <li>✓ {locale === "th" ? "V6.02: ชีต Excel ที่สร้างใหม่อยู่ซ้ายสุดและเปิดชีตนั้นเสมอ ทั้งหน้าหลัก PDF/JPG และ Multi-Assembly โดยคงการบันทึกต่อในรอบงานเดิม" : "V6.02: newly created Home, PDF/JPG and Multi-Assembly Excel sheets are first and active; appending to an existing quote session is unchanged"}</li>
                  <li>✓ {locale === "th" ? "V6.02: Excel Multi-Assembly ใส่รูป STEP รายชิ้น ขนาดเท่าหน้าหลักสูงสุด 81.9 px; ภาพในตารางยังชี้ขยาย 5 เท่าได้ตามเดิม" : "V6.02: Multi-Assembly Excel includes per-part STEP images at Home's compact 81.9 px maximum; existing 5x table hover previews remain available"}</li>
                  <li>✓ {locale === "th" ? "แยกคำเตือน AI อ่านไม่สำเร็จจากแบบไม่ระบุเกรดวัสดุ ให้ผู้ใช้เลือกเกรดจริงเอง ส่วน Aluminium5083 ยังจับคู่ A5083 เกรดเดียวกันได้" : "AI read errors stay separate from an unspecified material grade requiring manual selection; Aluminium5083 still matches the configured A5083 grade"}</li>
                  <li>✓ {locale === "th" ? "Drawing No. ว่างใช้ Part Name/ชื่อไฟล์ที่ไม่กำกวม; MATERIAL/Mat’ ชัดเจนเป็นหลัก ไม่ดึงวัสดุอื่นจาก Notes" : "Blank Drawing No. uses an unambiguous Part Name/filename; explicit MATERIAL/Mat’ takes priority over incidental material in Notes"}</li>
                  <li>✓ {locale === "th" ? "ขั้นตอน 4 สีเทาหลัง AI สำเร็จอย่างน้อยหนึ่งคำขอ; จับคู่ในเครื่องอย่างเดียวหรือ API ล้มเหลวทั้งหมดไม่ถือว่า AI เสร็จ" : "Step 4 is gray after at least one real AI request succeeds; local pairing alone or total API failure is not completion"}</li>
                  <li>✓ {locale === "th" ? "V6.02: Gemini รออ่านแบบสูงสุด 180 วินาที และลองใหม่เฉพาะ PDF/JPG ที่ผิดพลาดได้ โดยคงผลสำเร็จเดิม" : "V6.02: up to 180 seconds for Gemini drawing analysis and explicit failed-file retry without clearing successful PDF/JPG results"}</li>
                  <li>✓ {locale === "th" ? "เชื่อม STEP กับ PDF หน้าเดียวและชื่อท้าย Revision เมื่อคู่ชัดเจน ยังคงจำนวนและ Geometry จาก STEP" : "Pairs unambiguous revision-suffixed and single-page drawings while keeping STEP geometry and quantity authoritative"}</li>
                  <li>✓ {locale === "th" ? "ใช้ AI Provider/Model ที่เลือกและบันทึกไว้ ไม่เปลี่ยนบริการอัตโนมัติเมื่อผิดพลาด" : "Uses your saved AI provider/model; failures never automatically switch services"}</li>
                  <li>✓ {locale === "th" ? "PDF Preview เข้าคิวและยกเลิกงานเก่าได้; STEP หมดเวลาแล้วหยุดงานเบื้องหลังเพื่อให้ลองใหม่" : "Bounded cancellable PDF previews; timed-out STEP workers stop before a retry"}</li>
                  <li>✓ {locale === "th" ? "Copy/Excel ใช้ชุดตัวเลขผลคำนวณเดียวกัน และลดการอ่าน Excel ซ้ำระหว่างบันทึกอย่างปลอดภัย" : "Copy/Excel share calculated numeric snapshots, with safe duplicate XLSX validation reuse during saves"}</li>
                  <li>✓ {locale === "th" ? "API Key เป็นของผู้ใช้แต่ละคน ตั้งภายหลังและไม่ฝังในตัวติดตั้ง" : "Bring your own API key after installation; personal keys are never embedded"}</li>
                  <li>✓ {locale === "th" ? "ค้นหา MISUMI ผ่านส่วนขยาย Chrome พร้อมเติมราคา/ชิ้นและยอดรวม" : "MISUMI Chrome lookup with unit price and row total"}</li>
                  <li>✓ {locale === "th" ? "Part Library แสดงรูป รหัส ชื่อ ผู้จำหน่ายและรายละเอียดก่อนเลือก" : "Part Library shows images, codes, names, suppliers and descriptions"}</li>
                  <li>✓ {locale === "th" ? "V6.02: PDF/JPG Copy แยกภาพแบบงานออกจากข้อความใบราคาที่แก้ไขได้ ไม่พิมพ์ราคาในรูป; แอปปลายทางเป็นผู้เลือกชนิดข้อมูลที่วางได้" : "V6.02: PDF/JPG Copy supplies a drawing-only image and separate editable quote text without printing prices into the image; the destination app decides which clipboard formats it accepts"}</li>
                  <li>✓ {locale === "th" ? "V6.02: หน้าหลักคงรูป Excel 70% ของ V5.98 และ Multi-Assembly เพิ่มรูปขนาดเท่าหน้าหลัก ไม่ย่อรูปเก่า PDF/JPG คงขนาดเดิม; ภาพ 3D ไม่มีพื้นหลัง Viewer" : "V6.02: Home Excel keeps 70% of V5.98 image dimensions, and Multi-Assembly adds Home-sized part images. Old images are not resized; PDF/JPG keeps its existing size and 3D images exclude the viewer background"}</li>
                  <li>✓ {locale === "th" ? "Interactive 3D เริ่มต้นด้วยจุดอ้างอิง Center ของชิ้นงาน" : "Interactive 3D starts with the reference target at the part center"}</li>
                  <li>✓ {locale === "th" ? "STEP volume + Stock Size อัตโนมัติ (OpenCASCADE)" : "STEP volume + Stock Size auto (OpenCASCADE)"}</li>
                  <li>✓ {locale === "th" ? "ส่วนลด CNC ตามจำนวนชุดเดียวกัน พร้อม Approval และ Price Floor" : "One CNC quantity-discount policy with approval and price floor"}</li>
                  <li>✓ {locale === "th" ? "Pricing Core เดียวกันทุกหน้า: เลือกสูตร Removal หรือประเมินชั่วโมง Rough + Finish ตามวัสดุ" : "One Pricing Core everywhere: choose Removal or material-aware Rough + Finish hourly estimates"}</li>
                  <li>✓ {locale === "th" ? "Multi-Assembly คำนวณจำนวนต่อชุด × จำนวน Assembly ที่สั่ง" : "Multi-Assembly prices per-assembly quantity × assembly order quantity"}</li>
                  <li>✓ {locale === "th" ? "เลือกหลายแถวแล้วเปลี่ยนเป็น ผลิต / จัดซื้อ / ไม่คำนวณพร้อมกัน ราคาอัปเดตทันที" : "Change every selected row to Manufacture / Purchase / Ignore at once with instant repricing"}</li>
                  <li>✓ {locale === "th" ? "Stable XCAF Product ID ป้องกันชื่อ STEP ซ้ำจับผิดชิ้น" : "Stable XCAF Product IDs prevent duplicate STEP names from cross-matching"}</li>
                  <li>✓ {locale === "th" ? "ราคา MISUMI ผูกกับ Part No./QTY และล้างอัตโนมัติเมื่อจำนวนเปลี่ยน" : "MISUMI prices are bound to part/quantity and cleared when quantity changes"}</li>
                  <li>✓ {locale === "th" ? "PDF/JPG Excel ใช้ราคาสุทธิเดียวกับหน้าจอ รวม Setup และ Process ครบใน CNC+Process" : "PDF/JPG Excel matches the final on-screen price and folds setup plus every process into CNC+Process"}</li>
                </ul>
              </div>
              <a
                href="https://api.cnccostify.cloud/downloads/CNC-Costify-AI-V6.02-Setup.exe"
                download
                className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white font-bold rounded-lg shadow-md hover:shadow-lg hover:scale-105 transition-all"
              >
                <Download size={18} />
                {locale === "th" ? "ดาวน์โหลด V6.02" : "Download V6.02"}
              </a>
            </div>
          </div>

          <div className="site-surface rounded-2xl p-6 mb-8 text-slate-900">
            <h2 className="text-xl font-black mb-3">CNC Costify MISUMI Connector</h2>
            <p className="text-sm text-slate-600 mb-4">{locale === "th" ? "สำหรับปุ่มค้นหา MISUMI ใน Multi-Assembly — ต้องติดตั้งส่วนขยาย Chrome แยกครั้งแรกในแต่ละเครื่อง" : "For Search MISUMI in Multi-Assembly. Install this Chrome extension separately on each computer."}</p>
            <div className="flex flex-wrap gap-3 mb-4">
              <a href="/downloads/CNC-Costify-MISUMI-Connector-0.1.0.zip" download className="rounded-lg bg-blue-600 px-5 py-3 text-white font-bold">{locale === "th" ? "ดาวน์โหลดส่วนขยาย Chrome (.zip)" : "Download Chrome extension (.zip)"}</a>
              <a href="/downloads/MISUMI-Connector-Guide-TH.html" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-blue-200 px-5 py-3 text-blue-700 font-bold">{locale === "th" ? "อ่านคู่มือติดตั้งและใช้งาน" : "Installation guide (Thai)"}</a>
            </div>
            <ol className="list-decimal pl-5 space-y-2 text-sm text-slate-700">
              <li>{locale === "th" ? "แตก ZIP ไว้ในโฟลเดอร์ถาวร อย่าลบหรือย้ายหลังติดตั้ง" : "Extract the ZIP to a permanent folder. Keep that folder after installation."}</li>
              <li>{locale === "th" ? "เปิด chrome://extensions เปิด Developer mode แล้วกด Load unpacked เลือกโฟลเดอร์ที่มี manifest.json" : "Open chrome://extensions, enable Developer mode, and use Load unpacked to select the folder containing manifest.json."}</li>
              <li>{locale === "th" ? "เปิด CNC Costify เลือกแถวจัดซื้อ ตรวจรหัสกับจำนวน แล้วกดค้นหา MISUMI รอเชื่อมต่อ Chrome" : "Open CNC Costify, check a Purchase row’s part code and quantity, then select Search MISUMI and wait for Chrome pairing."}</li>
            </ol>
            <p className="text-xs text-slate-500 mt-4">{locale === "th" ? "เมื่ออัปเดตส่วนขยาย ให้แตกไฟล์ทับโฟลเดอร์เดิมแล้วกด Reload ใน Chrome ส่วนขยายอ่านราคาหน้า MISUMI และเชื่อมกับโปรแกรมในเครื่อง ไม่มีการสั่งซื้อ" : "To update, replace the extension files and select Reload in Chrome. The extension reads MISUMI prices and connects locally; it does not place orders."}</p>
          </div>

          <div className="site-surface rounded-2xl p-6 mb-8 text-slate-900"><h2 className="text-xl font-black mb-3">{locale === "th" ? "คู่มือ V6.02 พร้อมภาพประกอบ" : "V6.02 illustrated manual"}</h2><p className="text-sm text-slate-600 mb-4">{locale === "th" ? "11 หัวข้อสำหรับ V6.02: STEP, PDF/JPG, Multi-Assembly, Part Library, MISUMI, AI, Excel และการแก้ปัญหา พร้อมภาพหน้าจอจริงของ V6.02 Industrial Dual-Tone UI (ส่วนตัวอย่างตาราง Excel แยกป้ายอ้างอิงโครงร่าง V5.89)" : "11 chapters for V6.02 covering STEP, PDF/JPG, Multi-Assembly, Part Library, MISUMI, AI, Excel and troubleshooting, featuring real V6.02 Industrial Dual-Tone UI screenshots (the Excel layout example is labeled separately as a V5.89 reference)."}</p><a href="/downloads/CNC-Costify-V6.02-User-Guide-TH.html" target="_blank" rel="noopener noreferrer" className="text-blue-700 font-bold">{locale === "th" ? "เปิดคู่มือ / พิมพ์เป็น PDF" : "Read the manual / print to PDF"}</a></div>
          <div className="site-surface rounded-2xl p-6 mb-8 text-sm text-slate-700">
            <p>{locale === "th" ? "ตัวติดตั้ง V6.02 บิวด์และตรวจสอบเมื่อ 15 ธันวาคม 2569 ขนาดไฟล์ 713,407,368 bytes (713.41 MB / 680.36 MiB)" : "V6.02 installer built and verified on 15 December 2026. File size: 713,407,368 bytes (713.41 MB / 680.36 MiB)."}</p>
            <p className="mt-2">{locale === "th" ? "SHA-256 สำหรับตรวจไฟล์ที่ดาวน์โหลด:" : "SHA-256 to verify your download:"}</p>
            <code className="mt-1 block break-all text-xs">8629EC83EC712C6A927AC6086975A2E782E0ACA823FCFD93C124DE0E95ACF5DF</code>
            <p className="mt-2 text-xs">{locale === "th" ? "สถานะลายเซ็นดิจิทัล: NotSigned — ตัวติดตั้งยังไม่มีลายเซ็น Authenticode และ Windows อาจแสดงคำเตือนผู้เผยแพร่ ให้ตรวจแหล่งดาวน์โหลดและ SHA-256 ก่อนติดตั้ง" : "Digital-signature status: NotSigned. This installer has no Authenticode signature, so Windows may show an unknown-publisher warning. Check the download source and SHA-256 before installing."}</p>
          </div>
          {/* Quick start */}
          <div className="site-surface rounded-2xl p-6 mb-8 text-slate-900">
            <h2 className="text-xl font-black text-slate-900 mb-3">
              {locale === "th" ? "เริ่มใช้งาน 3 ขั้นตอน" : "Get started in 3 steps"}
            </h2>
            <ol className="space-y-3 text-sm">
              <li className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center font-bold text-xs">1</span>
                <span>{locale === "th" ? "ดาวน์โหลด + ติดตั้ง CNC Costify AI V6.02" : "Download + install CNC Costify AI V6.02"}</span>
              </li>
              <li className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center font-bold text-xs">2</span>
                <span>
                  {locale === "th"
                    ? <>เปิดแอป → กด <strong>&ldquo;เข้าสู่ระบบด้วยบัญชีเว็บไซต์&rdquo;</strong> (หรือนำเข้า license.dat)</>
                    : <>Open the app → click <strong>&ldquo;Sign in via Website&rdquo;</strong> (or import license.dat)</>}
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center font-bold text-xs">3</span>
                <span>{locale === "th" ? "เลือกหน้าทำงานตามไฟล์ → หากใช้ AI ให้ตั้ง Provider/Model และคีย์ของตนเอง → วิเคราะห์และตรวจราคาก่อนนำไปใช้" : "Choose the workflow for your files; for AI, save your provider/model and own key, then analyze and review the quote"}</span>
              </li>
            </ol>
          </div>

          {/* System requirements */}
          <div className="site-surface rounded-2xl p-6 text-slate-900">
            <h2 className="text-xl font-black text-slate-900 mb-4">
              {locale === "th" ? "ความต้องการของระบบ" : "System Requirements"}
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="flex items-start gap-3">
                <Monitor size={20} className="text-blue-600 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900 text-sm">{locale === "th" ? "ระบบปฏิบัติการ" : "OS"}</div>
                  <div className="text-sm text-slate-600">Windows 10 / 11 (64-bit)</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Cpu size={20} className="text-blue-600 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900 text-sm">RAM</div>
                  <div className="text-sm text-slate-600">{locale === "th" ? "ขั้นต่ำ 4 GB (แนะนำ 8 GB)" : "Minimum 4 GB (recommended 8 GB)"}</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <HardDrive size={20} className="text-blue-600 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900 text-sm">{locale === "th" ? "พื้นที่ว่าง" : "Storage"}</div>
                  <div className="text-sm text-slate-600">{locale === "th" ? "อย่างน้อย 2 GB" : "At least 2 GB"}</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Download size={20} className="text-blue-600 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-900 text-sm">{locale === "th" ? "ขนาดไฟล์ติดตั้ง" : "Installer size"}</div>
                  <div className="text-sm text-slate-600">~713 MB (680 MiB)</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}
