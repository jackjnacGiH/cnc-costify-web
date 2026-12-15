import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import Image from "next/image";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import {
  BookOpen, Download, LogIn, FileBox, ScanLine, Settings2, Database,
  PaintBucket, Calculator, FileSpreadsheet, MessageSquare, ShieldCheck,
  AlertTriangle, HelpCircle, ArrowRight, Check, Info, Lightbulb, Wrench,
  Key, Mail, Phone, ExternalLink, Layers3, Sparkles,
} from "lucide-react";

type Props = { params: Promise<{ locale: string }> };

export default async function DocsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isTh = locale === "th";

  // ── Table of contents — sections used to render navigation + content ──
  const sections = [
    { id: "install",   label: isTh ? "ติดตั้งโปรแกรม"           : "Installation",         icon: Download },
    { id: "signin",    label: isTh ? "การเข้าสู่ระบบ"            : "Sign In",              icon: LogIn },
    { id: "step",      label: isTh ? "คำนวณจากไฟล์ STEP"        : "STEP File Workflow",   icon: FileBox },
    { id: "assembly",  label: isTh ? "Multi-Assembly"            : "Multi-Assembly",       icon: Layers3 },
    { id: "pdfjpg",    label: isTh ? "วิเคราะห์ PDF / JPG"       : "PDF/JPG Analysis",     icon: ScanLine },
    { id: "partlib",   label: isTh ? "คลังราคา Part"            : "Part Price Library",   icon: Database },
    { id: "settings",  label: isTh ? "ตั้งค่าราคาและวัสดุ"      : "Pricing Settings",     icon: Settings2 },
    { id: "coating",   label: isTh ? "จัดการ Coating"           : "Coating Management",   icon: PaintBucket },
    { id: "backup",    label: isTh ? "Backup / Restore"          : "Backup / Restore",     icon: Database },
    { id: "excel",     label: isTh ? "Export Excel"              : "Excel Export",         icon: FileSpreadsheet },
    { id: "chat",      label: isTh ? "AI Chat"                   : "AI Chat",              icon: MessageSquare },
    { id: "license",   label: isTh ? "สิทธิ์การใช้งาน"          : "License Management",   icon: ShieldCheck },
    { id: "trouble",   label: isTh ? "แก้ไขปัญหา"               : "Troubleshooting",      icon: AlertTriangle },
    { id: "faq",       label: "FAQ",                              icon: HelpCircle },
  ];

  return (
    <>
      <Navbar />

      {/* ── Hero ───────────────────────────────────────────────── */}
      <section className="site-hero pt-14 pb-10 md:pt-20 md:pb-14">
        <div className="site-hero-orb" />

        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="site-eyebrow mb-6">
            <BookOpen size={16} className="text-fuchsia-300" />
            {isTh ? "คู่มือการใช้งาน V6.02" : "V6.02 User Guide"}
          </div>

          <h1 className="site-hero-title text-4xl md:text-5xl font-black tracking-tight mb-4">
            {isTh ? "คู่มือ " : "Get started with "}
            <span className="site-hero-highlight">CNC Costify AI</span>
          </h1>

          <p className="text-lg text-slate-600 max-w-3xl mx-auto">
            {isTh
              ? "คู่มือแบบภาพ ทำตามได้ทีละขั้น ตั้งแต่เลือก Workflow วิเคราะห์ไฟล์ ตรวจราคา จนถึง Export Excel"
              : "A visual, step-by-step guide from choosing a workflow and analyzing files to reviewing prices and exporting Excel"}
          </p>

          <div className="mt-8 overflow-hidden rounded-3xl border border-white/70 bg-white/70 p-2 shadow-2xl shadow-blue-900/15 backdrop-blur">
            <p className="mb-4"><a href="/downloads/CNC-Costify-V6.02-User-Guide-TH.html" target="_blank" rel="noopener noreferrer" className="font-bold text-blue-700">{isTh ? "อ่านคู่มือ V6.02 ทั้ง 11 หัวข้อ พร้อมภาพประกอบ" : "Read the illustrated V6.02 manual: 11 chapters (Thai)"}</a></p>
            <Image
              src="/screenshots/v602-home-dualtone.png"
              alt={isTh ? "ภาพหน้าจอจริงหน้าหลัก CNC Costify AI V6.02 (Industrial Dual-Tone UI)" : "Actual CNC Costify AI V6.02 (Industrial Dual-Tone UI) Home screenshot"}
              width={1440}
              height={900}
              priority
              className="h-auto w-full rounded-[1.25rem]"
            />
          </div>

          <p className="mt-3 text-sm text-slate-500">{isTh ? "ภาพหน้าจอจริง CNC Costify AI V6.02 (Industrial Dual-Tone UI) พร้อมปุ่มสลับธีม (Theme Switcher: Dual-Tone / Light) แสดงด้วยข้อมูลตัวอย่างสังเคราะห์ โดยคงสูตรหลักและ STEP authority เดิม" : "Actual CNC Costify AI V6.02 (Industrial Dual-Tone UI) screenshot with live Theme Switcher (Dual-Tone / Light) and synthetic sample data, retaining existing layout contracts and core formulas"}</p>
          <div className="mt-6 grid gap-3 text-left sm:grid-cols-3">
            <WorkflowCard number="1" title="Single STEP" text={isTh ? "คำนวณชิ้นงานเดี่ยวจาก Geometry จริง" : "Quote one part from exact geometry"} />
            <WorkflowCard number="2" title="Multi-Assembly" text={isTh ? "รองรับ STEP/PDF หลายไฟล์ แยก Part จับคู่ Drawing/BOM และตรวจทีละรายการ" : "Analyze multiple STEP/PDF files, extract parts, match drawings/BOM, then review"} />
            <WorkflowCard number="3" title="PDF / JPG" text={isTh ? "อ่านแบบงานทีละไฟล์เป็นตารางแก้ไขได้" : "Analyze each drawing into an editable row"} />
          </div>
        </div>
      </section>

      {/* ── Main: TOC + Content ───────────────────────────────── */}
      <section className="bg-white pb-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-4 gap-8">
            {/* ── Sticky TOC ── */}
            <aside className="lg:col-span-1">
              <details className="rounded-2xl border border-slate-200 bg-slate-50 p-4 lg:hidden">
                <summary className="cursor-pointer font-black text-slate-800">
                  {isTh ? "เปิดสารบัญคู่มือ" : "Open guide contents"}
                </summary>
                <nav className="mt-3 grid gap-1 border-t border-slate-200 pt-3">
                  {sections.map(({ id, label, icon: Icon }) => (
                    <a key={id} href={`#${id}`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-blue-100 hover:text-blue-700">
                      <Icon size={14} className="flex-shrink-0 text-blue-600" />
                      {label}
                    </a>
                  ))}
                </nav>
              </details>
              <div className="lg:sticky lg:top-24">
                <div className="hidden bg-slate-50 rounded-2xl border border-slate-200 p-4 lg:block">
                  <div className="text-xs font-black text-slate-500 uppercase tracking-wider mb-3 px-2">
                    {isTh ? "สารบัญ" : "Contents"}
                  </div>
                  <nav className="space-y-0.5">
                    {sections.map(({ id, label, icon: Icon }) => (
                      <a
                        key={id}
                        href={`#${id}`}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-blue-100 hover:text-blue-700 rounded-lg transition-colors group"
                      >
                        <Icon size={14} className="text-slate-400 group-hover:text-blue-600 flex-shrink-0" />
                        <span className="font-medium">{label}</span>
                      </a>
                    ))}
                  </nav>
                </div>
              </div>
            </aside>

            {/* ── Content ── */}
            <article className="lg:col-span-3 space-y-12">

              {/* 1. Installation */}
              <DocSection id="install" icon={Download} title={isTh ? "ติดตั้งโปรแกรม" : "Installation"}>
                <Steps
                  steps={(isTh
                    ? [
                        { title: "ดาวน์โหลดตัวติดตั้ง V6.02", body: <>เข้า <Link href={`/${locale}/download`} className="text-blue-600 hover:underline font-bold">หน้าดาวน์โหลด</Link> → กดปุ่ม &ldquo;ดาวน์โหลด&rdquo;</> },
                        { title: "Run Installer", body: "ดับเบิลคลิกไฟล์ Setup.exe → เลือก Run as administrator → ทำตามขั้นตอน Wizard ถึง Finish" },
                        { title: "เปิดโปรแกรม", body: "Shortcut บน Desktop / Start Menu → คลิกเปิด — โปรแกรมจะเริ่มที่หน้าต้อนรับ (Activation)" },
                        { title: "เลือกวิธีเข้าใช้งาน", body: "Sign in ผ่านบัญชีเว็บไซต์ (สำหรับ Free / Monthly) หรือ Import license.dat (Yearly / Lifetime)" },
                      ]
                    : [
                        { title: "Download the V6.02 installer", body: <>Go to the <Link href={`/${locale}/download`} className="text-blue-600 hover:underline font-bold">Download page</Link> → click &ldquo;Download&rdquo;</> },
                        { title: "Run installer", body: "Double-click Setup.exe → Run as administrator → follow the Wizard to Finish" },
                        { title: "Launch the app", body: "Desktop / Start Menu shortcut → click to open — app starts on the Activation screen" },
                        { title: "Choose how to access", body: "Sign in via Website (for Free / Monthly) or Import license.dat (Yearly / Lifetime)" },
                      ]) as DocStep[]}
                />
                <Callout type="tip">
                  {isTh
                    ? "ระบบขั้นต่ำ: Windows 10/11 64-bit, RAM 4 GB ขึ้นไป, พื้นที่ว่าง ~2 GB"
                    : "Requirements: Windows 10/11 64-bit, 4 GB+ RAM, ~2 GB free space"}
                </Callout>
              </DocSection>

              {/* 2. Sign in */}
              <DocSection id="signin" icon={LogIn} title={isTh ? "การเข้าสู่ระบบ" : "Sign In"}>
                <p>
                  {isTh
                    ? "CNC Costify AI รองรับการยืนยันตัวตน 2 วิธี — เลือกได้ตามแพ็กเกจที่คุณใช้"
                    : "CNC Costify AI supports two authentication methods — choose based on your plan"}
                </p>

                <div className="grid md:grid-cols-2 gap-4 mt-4">
                  <div className="bg-blue-50 rounded-2xl p-5 border border-blue-200">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
                        <LogIn size={16} className="text-white" />
                      </div>
                      <h3 className="font-black text-slate-900">{isTh ? "เข้าสู่ระบบด้วยบัญชีเว็บ" : "Sign in via Website"}</h3>
                    </div>
                    <p className="text-sm text-slate-700 mb-3">
                      {isTh ? "สำหรับ Free + Monthly — ไม่ต้องขอรหัสหรือไฟล์ license.dat และต้องออนไลน์ตลอด" : "For Free + Monthly — no unlock code or license.dat required; continuous internet is required"}
                    </p>
                    <ol className="text-sm space-y-1.5 list-decimal list-inside text-slate-700">
                      <li>{isTh ? "เปิดแอป → กด \"เชื่อมบัญชี Google / เว็บไซต์\"" : "Open the app → click \"Connect Google / Web Account\""}</li>
                      <li>{isTh ? "สมัครหรือเข้าสู่ระบบด้วย Google/อีเมลบนเว็บไซต์" : "Sign up or sign in with Google/email on the website"}</li>
                      <li>{isTh ? "กดยืนยันการเชื่อมเครื่อง" : "Authorize the desktop connection"}</li>
                      <li>{isTh ? "โปรแกรมเปิดอัตโนมัติและตรวจสถานะกับเว็บไซต์ตลอดการใช้งาน" : "The app opens automatically and continuously verifies access with the website"}</li>
                    </ol>
                  </div>

                  <div className="bg-purple-50 rounded-2xl p-5 border border-purple-200">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-9 h-9 rounded-lg bg-purple-600 flex items-center justify-center">
                        <Key size={16} className="text-white" />
                      </div>
                      <h3 className="font-black text-slate-900">{isTh ? "นำเข้า License.dat" : "Import License.dat"}</h3>
                    </div>
                    <p className="text-sm text-slate-700 mb-3">
                      {isTh ? "สำหรับ Yearly + Lifetime (ใช้งาน Offline)" : "For Yearly + Lifetime (offline-capable)"}
                    </p>
                    <ol className="text-sm space-y-1.5 list-decimal list-inside text-slate-700">
                      <li>{isTh ? "ดาวน์โหลด license.dat จากหน้า \"บัญชีของฉัน\"" : "Download license.dat from \"My Account\""}</li>
                      <li>{isTh ? "เปิดแอป → แท็บ \"สิทธิ์การใช้งาน\"" : "Open app → \"License\" tab"}</li>
                      <li>{isTh ? "กด \"นำเข้าสิทธิ์การใช้งาน\" → เลือกไฟล์" : "Click \"Import License\" → pick file"}</li>
                      <li>{isTh ? "ระบบยืนยัน Hardware ID → ใช้งานได้ทันที" : "System verifies Hardware ID → ready to use"}</li>
                    </ol>
                  </div>
                </div>

                <Callout type="warn">
                  {isTh
                    ? "Free และ Monthly ไม่ใช้ไฟล์ license.dat ส่วน license.dat ใช้เฉพาะ Yearly/Lifetime แบบออฟไลน์และผูกกับ Hardware ID ของเครื่องที่สั่งซื้อ"
                    : "Free and Monthly do not use license.dat. Offline license.dat is only for Yearly/Lifetime and is bound to the purchased machine's Hardware ID."}
                </Callout>
              </DocSection>

              {/* 3. STEP workflow */}
              <DocSection id="step" icon={FileBox} title={isTh ? "คำนวณจากไฟล์ STEP" : "STEP File Workflow"}>
                <Steps
                  steps={(isTh
                    ? [
                        { title: "อัปโหลด STEP", body: "ที่แท็บ \"หน้าหลัก\" กดปุ่ม \"อัปโหลด\" หรือลากไฟล์ .step/.stp เข้ามา — ระบบใช้ OpenCASCADE คำนวณปริมาตรอัตโนมัติ" },
                        { title: "ตรวจ Stock Size", body: "ระบบจะแนะนำ Stock Size (Box หรือ Cylinder) — แก้ไขได้ที่ช่อง \"ขนาด Stock Mat\"" },
                        { title: "เลือกวัสดุ + Precision", body: "เลือกวัสดุจาก dropdown → ระบบดึงราคาจากฐานข้อมูล → เลือก Precision ให้เหมาะกับความละเอียดของงาน ราคาจะคำนวณใหม่ตามค่าที่เลือก" },
                        { title: "เพิ่มต้นทุนอื่น", body: "เลือก Coating, Surface (ผิวเจียร / ยิงทราย) และ Wire Cut / EDM (ไม่มี / W/C ตามแบบ / EDM ตามแบบ / W/C+EDM ตามแบบ) ตามกระบวนการจริง" },
                        { title: "กดคำนวณราคา", body: "ตรวจต้นทุนแยกแต่ละส่วน ปุ่ม Round up ใช้กติกาเดิมของแต่ละช่อง ส่วนราคาชิ้นงานปัดขึ้นหลัก 50 บาทก่อน และการกดถัดไปเพิ่ม 50 บาท" },
                        { title: "บันทึก", body: "กดปุ่ม \"บันทึกข้อมูล\" → ผลลัพธ์เข้าไฟล์ Excel ทันที" },
                      ]
                    : [
                        { title: "Upload STEP", body: "On \"Home\" tab → click Upload or drag .step/.stp — OpenCASCADE auto-computes volume" },
                        { title: "Check Stock Size", body: "System suggests Stock Size (Box/Cylinder) — editable in \"Stock Mat Size\" field" },
                        { title: "Pick material + precision", body: "Choose a material to load its database price, then select the required Precision. The price recalculates from the selected factor" },
                        { title: "Add other costs", body: "Pick Coating, Surface (grinding/sandblast), and Wire Cut / EDM (None / W/C per drawing / EDM per drawing / W/C+EDM per drawing) as needed" },
                        { title: "Calculate price", body: "Review the cost breakdown. Each Round up control retains its field-specific rule; unit price first rounds up to a multiple of THB 50, then increases by THB 50 on subsequent clicks" },
                        { title: "Save", body: "Click \"Save\" → result drops into your Excel file instantly" },
                      ]) as DocStep[]}
                />
                <Callout type="warn">
                  {isTh
                    ? "หน้า Home ใช้สำหรับ Single Part เท่านั้น หากตรวจพบ Assembly ระบบจะไม่รวมทั้งชุดเป็นชิ้นเดียว และจะแนะนำให้ไปที่แท็บ Multi-Assembly"
                    : "Home is for a Single Part. If an assembly is detected, the app will not quote the whole assembly as one block and will direct you to Multi-Assembly"}
                </Callout>
              </DocSection>

              {/* 4. Multi-Assembly */}
              <DocSection id="assembly" icon={Layers3} title="Multi-Assembly">
                <p>
                  {isTh
                    ? "ใช้ได้ทั้ง Assembly STEP ไฟล์เดียว และ Part STEP ที่แยกแล้วหลายไฟล์ โดย STEP เป็น Source of Truth ของ Finished Geometry และจำนวน Occurrence ส่วน PDF/BOM เติม Part No., Material, Stock, Precision และ Process เพื่อคำนวณแบบ Hybrid"
                    : "Use one Assembly STEP or multiple separated Part STEP files. STEP remains the source of truth for finished geometry and occurrence quantity, while PDF/BOM enriches part number, material, stock, precision, and processes for hybrid calculation"}
                </p>

                <GuideImage src="/screenshots/v602-multi-assembly-dualtone.png" alt="Multi-Assembly V6.02 Dual-Tone STEP previews" caption={isTh ? "ภาพหน้าจอจริง V6.02 (Industrial Dual-Tone UI): รูป STEP รายชิ้นใต้ประเภทงาน แสดงด้วยข้อมูลตัวอย่างสังเคราะห์" : "Actual V6.02 (Industrial Dual-Tone UI): per-part STEP previews below Type using synthetic sample data."} />
                <GuideImage src="/screenshots/v602-multi-assembly-hover-dualtone.png" alt="Multi-Assembly V6.02 Dual-Tone 5x enlarged STEP preview" caption={isTh ? "ภาพหน้าจอจริง Multi-Assembly V6.02 (Dual-Tone UI): วางเมาส์บนรูป STEP เพื่อขยาย 5 เท่า (ไม่ใช่ PDF/JPG zoom)" : "Actual Multi-Assembly V6.02 (Dual-Tone UI): hover a STEP thumbnail for a 5x preview (shows Multi-Assembly, not PDF/JPG zoom)."} />

                <WorkflowLegend isTh={isTh} />

                <Steps
                  steps={(isTh
                    ? [
                        { title: "โหลด Multi STEP / Assembly", body: "เลือก .stp/.step ได้หลายไฟล์ รองรับทั้ง Part ที่แยกแล้วและ Assembly โดย XCAF อ่าน Geometry แยกตามไฟล์ต้นทาง" },
                        { title: "โหลด Drawing / BOM PDF", body: "เลือกได้หลายไฟล์ ระบบรวมทุกหน้าและเตรียม Part No. สำหรับการจับคู่" },
                        { title: "วิเคราะห์ STEP + PDF", body: "ระบบแยก Product/Occurrence, รวม Product ซ้ำให้เหลือหนึ่งแถว และใช้จำนวนรวมจาก STEP ทันที ก่อนจับคู่หน้า PDF/BOM" },
                        { title: "AI อ่าน Drawing / BOM / ช่วยจับคู่", body: "AI อ่าน PDF ทีละ Part เพื่อเติม Material, Drawing Stock, Precision, Coating, Surface, Wire Cut / EDM และข้อกำหนดงาน โดยไม่เขียนทับ Finished Geometry หรือจำนวนจาก STEP จากนั้นคำนวณ Removal ใหม่เมื่อ Stock ผ่านการตรวจ ขั้นตอน 4 เป็นสีเทาเมื่อมีคำขอ AI สำเร็จอย่างน้อยหนึ่งครั้ง แม้ไม่มีค่าใหม่ให้เติมหรือวัสดุยังไม่พบ การจับคู่ PDF ในเครื่องหรือไม่พบแถวเป้าหมายเพียงอย่างเดียวยังไม่ถือว่า AI เสร็จ" },
                        { title: "เปลี่ยนประเภทหลายรายการและอัปเดตราคาทันที", body: "ติ๊กแถวที่ต้องการหรือกดเลือกที่แสดง แล้วใช้เมนูเปลี่ยนประเภทเป็น ผลิต จัดซื้อ หรือไม่คำนวณ ระบบคำนวณราคา/ชิ้นและยอดรวมใหม่ทันทีโดยไม่ต้องกดยืนยัน" },
                        { title: "Export Excel 12 คอลัมน์พร้อมรูป STEP", body: "เลือกแถวที่ต้องการและแก้เฉพาะแถวที่คำนวณไม่ได้ จากนั้นกด Export Excel ได้ข้อมูล 11 คอลัมน์และรูป STEP อีก 1 คอลัมน์ ระบบรวม CNC สุทธิหลังส่วนลดกับ Setup และ Process ทั้งหมดไว้ใน CNC+Process/ชิ้น และระบุ Process ที่รวมแล้วในหมายเหตุ" },
                      ]
                    : [
                        { title: "Load Multi STEP / Assembly", body: "Choose multiple .stp/.step files. Both separated Parts and Assemblies are supported, with XCAF geometry kept with its source file" },
                        { title: "Load Drawing / BOM PDF", body: "Choose multiple PDFs. All pages are collected and their part numbers prepared for matching" },
                        { title: "Analyze STEP + PDF", body: "The app extracts products and occurrences, consolidates duplicate products into one row, and applies the STEP roll-up quantity before PDF/BOM matching" },
                        { title: "AI reads drawings / BOM / assists matching", body: "AI enriches each matched row with material, drawing stock, precision, coating, surface, Wire Cut / EDM and manufacturing evidence without overwriting STEP finished geometry or quantity, then recalculates removal from validated stock. Step 4 turns gray after at least one real AI request succeeds, even with no new value or unresolved material. Local PDF matching alone or no eligible target does not count as AI completion" },
                        { title: "Bulk-change types and update prices immediately", body: "Check the required rows or select all visible rows, then change them to Manufacture, Purchase, or Ignore. Unit prices and selected totals refresh immediately without a confirmation step" },
                        { title: "Export 12 columns including STEP images", body: "Select the required rows and resolve only invalid prices. The sheet contains 11 data columns plus one STEP image column. Excel combines discounted net CNC, setup, and every process in CNC+Process/Ea. and lists the included processes in engineering notes" },
                      ]) as DocStep[]}
                />

                <Callout type="info">
                  {isTh
                    ? "แถบค่า AI จะแสดงยอดสะสมของโปรเจกต์เป็นบาท พร้อมจำนวนครั้ง Token, Provider, Model และ API Key แบบปกปิด ค่า Provider ที่รายงานมาจะใช้เป็นยอดจริง ส่วนรายการที่ไม่มีค่า cost จะระบุว่าเป็นประมาณการ"
                    : "The AI usage bar shows project cost in THB, call count, tokens, provider, model, and a masked API key. Provider-reported cost is used when available; otherwise the value is marked as estimated"}
                </Callout>

                <Callout type="tip">
                  {isTh
                    ? "V6.02: STEP เป็นหลักของ Finished Volume, Surface Area และจำนวนต่อ Assembly ส่วน PDF/BOM เติม Stock และ Process โดยตรวจว่าขนาด Stock ครอบชิ้นงานได้ ไม่ใช่ตรวจปริมาตรอย่างเดียว"
                    : "V6.02: STEP is authoritative for finished volume, surface area and per-assembly quantity. PDF/BOM enriches stock and processes; stock must contain the part dimensions, not merely exceed its volume"}
                </Callout>

                <Callout type="warn">
                  {isTh
                    ? "หนึ่ง Stable XCAF Product ID จะมีเพียงหนึ่งแถว แต่ Product คนละชิ้นที่ชื่อซ้ำกันจะไม่ถูกรวม ระบบบังคับเลือก Product ID/Drawing ให้ชัดก่อนใช้ Geometry หรือราคา"
                    : "Each stable XCAF Product ID has one row. Distinct products with duplicate names are never merged; Product ID and drawing evidence must be resolved before geometry or pricing is accepted"}
                </Callout>

                <Callout type="info">
                  {isTh
                    ? "V6.02: รูป STEP รายชิ้นแสดงใต้ประเภทของแถว Multi-Assembly ใช้ Geometry ของ Part ที่อ้างอิงจริง ไม่ใช้ภาพทั้ง Assembly หรือภาพ Drawing PDF แทนรูป STEP ชี้ภาพเพื่อขยาย 5 เท่า และเลื่อนเมาส์ออกเพื่อซ่อน หาก 5 เท่าล้นหน้าจอ ภาพจะลดให้พอดีพื้นที่ รูปช่วยตรวจชิ้นงาน ไม่เปลี่ยนจำนวน วัสดุ หรือสูตรคำนวณ"
                    : "V6.02 shows actual per-part STEP thumbnails below Type in Multi-Assembly, not the whole assembly or a substitute PDF drawing. Hover for a 5x preview; mouse leave hides it. When 5x would exceed the viewport, the preview fits the available area. Thumbnails do not change quantity, material or pricing"}
                </Callout>

                <Callout type="info">
                  {isTh
                    ? "V6.02 อ่าน Drawing ของคู่ STEP/PDF ที่ชัดเจนได้แม้ไม่มีตาราง BOM วัสดุที่ระบุเกรดเดียวกัน เช่น Aluminium5083 จับคู่กับ A5083 ที่มีใน Settings ได้ หากไม่พบคู่ที่เชื่อถือได้จะแจ้งให้เลือกวัสดุเอง ไม่เดาเกรดจากคำว่า Aluminum ขั้นตอน 4 เป็นสีเทาเมื่อมีคำขอ AI สำเร็จอย่างน้อยหนึ่งครั้ง แม้วัสดุยังไม่พบ แต่แถวที่ข้อมูลไม่ครบยังต้องตรวจและยังไม่ถือว่าราคาพร้อมใช้ การจับคู่ PDF ในเครื่องหรือไม่มีแถวให้ AI อ่านยังไม่ถือว่า AI เสร็จ"
                    : "V6.02 enriches an unambiguous STEP/PDF drawing pair even without a BOM table. Explicit same-grade names such as Aluminium5083 match A5083 in Settings; unresolved material asks for manual selection instead of guessing from Aluminum. Step 4 is gray after at least one real AI request succeeds, even with unresolved material, but incomplete rows are not valid quotes. Local PDF matching alone or no eligible AI target does not count as AI completion"}
                </Callout>

                <Callout type="tip">
                  {isTh
                    ? "ถ้าช่อง Drawing No. ว่าง ระบบตรวจ Part Name และชื่อไฟล์ที่ตรงกับ STEP อย่างไม่คลุมเครือ ไม่ดึง MATERIAL หรือข้อความช่องถัดไปมาเป็นเลขแบบ หากระบุ MATERIAL หรือ Mat’ ชัดเจน ค่านั้นเป็นหลักของวัสดุ ไม่เลือกคำวัสดุอื่นที่บังเอิญปรากฏใน Notes ถ้าเกรดไม่อยู่ใน Settings หรือมีหลายคู่ที่เป็นไปได้ ให้เลือกและตรวจเอง"
                    : "When Drawing No. is blank, the app checks Part Name and an unambiguous STEP-matching filename instead of borrowing MATERIAL or the next field as a drawing identifier. An explicit MATERIAL or Mat’ field is authoritative, not a different material mentioned elsewhere in Notes. A missing configured grade or ambiguous pair requires manual selection and review"}
                </Callout>

                <Callout type="warn">
                  {isTh
                    ? "V6.02 แยกคำเตือน AI อ่านไม่สำเร็จ ออกจาก แบบไม่ระบุเกรดวัสดุ กรุณาเลือกเกรดเอง การจับคู่ชื่อ STEP/PDF สำเร็จไม่ใช่หลักฐานว่า AI อ่านวัสดุแล้ว ถ้าแบบระบุเพียง Aluminium/Aluminum ให้ยืนยันเกรดจากข้อกำหนดลูกค้าแล้วเลือกเอง ไม่เดาเป็น A5083 หรือ A6061 ถ้า AI ล้มเหลวให้ตรวจรายละเอียดข้อผิดพลาดและแก้ Provider/Model/การเชื่อมต่อก่อนลองใหม่"
                    : "V6.02 distinguishes AI read failure from an unspecified material grade requiring manual selection. A matched STEP/PDF filename does not prove that AI read the material. Generic Aluminium/Aluminum requires the customer's actual grade, never an invented A5083 or A6061. If AI fails, review the error and correct the provider/model or connection before retrying"}
                </Callout>

                <Callout type="warn">
                  {isTh
                    ? "Precision เริ่มต้นที่ ×1.0 และเพิ่มความละเอียดได้ 5 ระดับ: ×1.5, ×2.0, ×2.5, ×3.0 และ ×3.5 หากหลักฐานจากแบบไม่ชัด AI จะคง ×1.0 และ Engineer ต้องตรวจ Material, Precision และข้อกำหนดการผลิตก่อนใช้ราคา"
                    : "Precision defaults to x1.0 with five higher levels: x1.5, x2.0, x2.5, x3.0, and x3.5. Weak drawing evidence stays at x1.0; an engineer must verify Material, Precision, and manufacturing controls before quoting"}
                </Callout>

                <Callout type="info">
                  {isTh
                    ? "ปุ่มตรวจ/เชื่อมไฟล์ต้นฉบับเดิมรองรับ STEP-only, PDF-only และ STEP+PDF หลัง Restore; ถ้า STEP เปลี่ยนจากชุดเดิม ระบบจะบังคับวิเคราะห์ใหม่และไม่ยอมใช้ Geometry เก่า"
                    : "Verify/link original sources supports restored STEP-only, PDF-only, and STEP+PDF jobs. If STEP bytes change, the app requires a new analysis and refuses stale geometry"}
                </Callout>

                <ExampleCard
                  title={isTh ? "ตัวอย่างใช้งาน" : "Practical example"}
                  body={isTh
                    ? "ตัวอย่าง STEP พบชิ้นงาน 2 Occurrences แต่ BOM ระบุ QTY 1: ตารางจะแสดง STEP 2 · PDF/BOM 1 ใช้ QTY 2 ในการคำนวณ และเก็บหน้า BOM ไว้ให้ Engineer ตรวจ โดย AI ยังคงเติม Material, Precision และข้อกำหนดการผลิตได้ตามปกติ"
                    : "Example: STEP contains two occurrences while BOM says QTY 1. The row displays STEP 2 · PDF/BOM 1, calculates with QTY 2, keeps the BOM page for review, and still accepts AI-enriched material, precision, and manufacturing controls"}
                />

                <Callout type="info">
                  {isTh
                    ? "MISUMI Quote Connector: ติ๊กเลือกรายการประเภท Purchase ที่ต้องการทั้งหมด แล้วส่งออก CSV ไปเทียบราคากับ MISUMI ได้ทันที ระบบดึงรหัส MISUMI ออกจากชื่อ Assembly/STEP ที่มีคำอธิบาย วงเล็บ หรือ .step ให้อัตโนมัติ เมื่อได้ใบเสนอราคา PDF หรือไฟล์ราคา .xlsx/.xlsm/.csv ให้นำเข้ากลับ ระบบจะยืนยันรหัสที่อยู่ในชื่อแบบไม่คลุมเครือและ QTY ต้องตรงกัน จากนั้นเติมรหัสจริง ราคา หน้า/รายการ แหล่งราคา และเวลา รายการไม่ตรงหรือพบได้หลายรหัสจะคงไว้ให้ Engineer ตรวจ"
                    : "MISUMI Quote Connector: select all Purchase rows and export CSV for MISUMI. The app extracts MISUMI codes from descriptive Assembly/STEP names, parentheses, and .step filenames. Import the official PDF or .xlsx/.xlsm/.csv quote; a unique contained product code and exact QTY are required before the app writes back the authoritative code, price, page/item, source, and timestamp. Missing or ambiguous rows remain unchanged for engineer review"}
                </Callout>

                <Callout type="info">
                  {isTh
                    ? "ค้นหา MISUMI ผ่าน Chrome: ต้องติดตั้ง CNC Costify MISUMI Connector แยกก่อน โดยแตก ZIP ไว้ในโฟลเดอร์ถาวร เปิด chrome://extensions เปิด Developer mode แล้วกด Load unpacked เลือกโฟลเดอร์ที่มี manifest.json จากนั้นในแถวจัดซื้อ ตรวจ Supplier Part No. และจำนวน แล้วกดค้นหา MISUMI รอหน้าจับคู่เชื่อมต่อ ระบบเติมราคา/ชิ้นและยอดรวมเมื่อรหัสตรงครบ หากไม่พบหรืออ่านราคาไม่ได้จะคงข้อมูลเดิมไว้"
                    : "Search MISUMI through Chrome: install CNC Costify MISUMI Connector separately. Extract its ZIP to a permanent folder, open chrome://extensions, enable Developer mode, and use Load unpacked to select the folder containing manifest.json. In a Purchase row, check Supplier Part No. and quantity, then select Search MISUMI and wait for pairing. An exact match with a verified price updates unit price and total; unsuccessful web lookups preserve existing data."}
                </Callout>
                <Callout type="warn">
                  {isTh
                    ? "อัปเดตส่วนขยายโดยแตกชุดใหม่ทับโฟลเดอร์เดิม แล้วกด Reload ใน Chrome การอัปเดตโปรแกรมอย่างเดียวไม่อัปเดตส่วนขยาย ระบบไม่เก็บรหัสผ่านและไม่สั่งซื้อ ราคาอาจเป็นราคามาตรฐานหรือราคาของบัญชีที่เปิดอยู่ เมื่อเปลี่ยนรหัสหรือจำนวน ระบบล้างราคานำเข้าเดิม ให้ค้นหาใหม่หรือกรอกราคาเอง การค้นหาเว็บและการนำเข้าไฟล์ใบราคาเป็นคนละวิธี"
                    : "To update the extension, replace files in its existing folder and select Reload in Chrome. App updates do not update the extension. No passwords are stored and no orders are placed. Prices may be standard or account-specific. Changing the code or quantity clears imported pricing; search again or enter a price manually. Web lookup and quote-file import are separate workflows."}
                </Callout>

                <Callout type="info">
                  {isTh
                    ? "ไม่จำเป็นต้องมีทั้งสองไฟล์เสมอ: STEP อย่างเดียวใช้แยก Geometry ได้ และ PDF อย่างเดียวใช้สร้างรายการจากแบบได้ แต่การจับคู่ทั้งสอง Source จะช่วยลดการกรอกซ้ำและเพิ่มความครบถ้วน"
                    : "Both files are not mandatory: STEP-only can extract geometry, and PDF-only can create drawing rows. Using both reduces repeated entry and improves completeness"}
                </Callout>
              </DocSection>

              {/* 5. PDF/JPG */}
              <DocSection id="pdfjpg" icon={ScanLine} title={isTh ? "วิเคราะห์ PDF / JPG" : "PDF/JPG Analysis"}>
                <p>
                  {isTh
                    ? "ใช้สำหรับแบบงานเดี่ยว: 1 ไฟล์หรือ 1 ภาพจะสร้างเป็น 1 รายการคำนวณในตาราง สามารถเลือกหลายไฟล์เพื่อเข้าคิวได้ แต่ระบบยังวิเคราะห์และแสดงผลแยกทีละไฟล์"
                    : "Use this for individual drawings: one file or image becomes one editable quotation row. You may queue multiple files, but each is analyzed and shown separately"}
                </p>

                <GuideImage src="/screenshots/v602-pdf-jpg-dualtone.png" alt="PDF/JPG V6.02 Dual-Tone drawing previews and Copy checkboxes" caption={isTh ? "ภาพหน้าจอจริง V6.02 (Industrial Dual-Tone UI): รูปแบบงานใต้ชื่อไฟล์ ปุ่ม Copy และตัวเลือก Mat' ใต้ปุ่ม Copy ด้วยข้อมูลตัวอย่างสังเคราะห์" : "Actual V6.02 (Industrial Dual-Tone UI): drawing previews below result filenames, Copy button, and Material checkboxes using synthetic sample data."} />
                <Callout type="info">
                  {isTh
                    ? "V6.02: ใต้ปุ่ม Copy ในหน้า PDF/JPG มี checkbox แบบเลือกได้ข้อเดียว (mutually exclusive) 2 ช่อง คือ “ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'” และ “ราคาที่เสนอรวม Mat' แล้ว” (ค่าเริ่มต้นคือรวม Mat') หากเลือกไม่รวม Mat' ระบบจะหักค่าวัสดุออกจากราคาที่เสนอ และซิงค์สถานะรวม/ไม่รวม Mat' ไปยังข้อความ Copy และหมายเหตุใน Excel อัตโนมัติ"
                    : "V6.02 adds two mutually exclusive checkboxes directly below Copy in PDF/JPG: “ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'” (exclude material) and “ราคาที่เสนอรวม Mat' แล้ว” (include material, default). Choosing exclude deducts material cost from the quoted price and syncs the choice with Copy quote text and Excel notes."}
                </Callout>

                <WorkflowLegend isTh={isTh} />

                <Steps
                  steps={(isTh
                    ? [
                        { title: "โหลดและ Preview ไฟล์แบบงาน", body: "เลือก PDF, JPG หรือ PNG ได้หลายไฟล์ ระบบแสดงภาพใต้ชื่อไฟล์ในแถวผลลัพธ์ ชี้ภาพเพื่อขยาย 5 เท่า เลื่อนเมาส์ออกเพื่อซ่อน หากล้นหน้าจอจะลดให้พอดีพื้นที่" },
                        { title: "ประมวลผล", body: "AI อ่าน Part No., Material, ขนาด, จำนวน และรายละเอียด Process จากแบบทีละไฟล์" },
                        { title: "ตรวจและปรับรายละเอียด", body: "ระบบเริ่มจากค่าวัสดุจริงและยังไม่รวม Setup เลือก Material แก้ Stock/QTY/Process แล้วคลิก Mat./ชิ้น หรือ CNC/ชิ้นเพื่อเพิ่ม/ถอดค่ากับแถวที่เลือกได้ทันที" },
                        { title: "ตรวจราคาและส่วนลด", body: "ตรวจ CNC Base, ส่วนลดตาม QTY, Saving, ราคาสุทธิ และ Price Floor; PDF/JPG และ Multi-Assembly ใช้ส่วนลดมูลค่าสูงอัตโนมัติเมื่อเข้าเกณฑ์ ส่วนหน้าหลักต้องอนุมัติ และ Manual CNC ถือเป็นราคาสุทธิ" },
                        { title: "Copy หรือ Export", body: "กด Copy ที่แต่ละแถวเพื่อคัดลอกเฉพาะภาพแบบงานกับข้อความเสนอราคาแยกกันเหมือนหน้าหลัก ไม่พิมพ์ข้อความไว้ในรูป ข้อความแก้ไขได้ในแอปที่รองรับและละกระบวนการที่ไม่มีราคา แอปปลายทางกำหนดว่ารับภาพ ข้อความ หรือทั้งสองอย่าง ตรวจสิ่งที่วางก่อนส่ง หรือเลือกแถวแล้วกด EXPORT EXCEL" },
                      ]
                    : [
                        { title: "Load and preview drawings", body: "Choose multiple PDF, JPG, or PNG files. Each result row shows its drawing thumbnail below the filename. Hover for a 5x preview and move the mouse away to hide it; oversized previews fit within the viewport" },
                        { title: "Process", body: "AI reads Part No., material, dimensions, quantity, and process notes one file at a time" },
                        { title: "Review and edit", body: "Quotes start at actual material cost with Setup excluded. Edit stock, quantity, and processes, then click Mat./Ea. or CNC/Ea. to apply or remove options for selected rows" },
                        { title: "Review prices and discounts", body: "Check CNC base, quantity discount, savings, net and floor. PDF/JPG and Multi-Assembly automatically apply eligible high-value discounts; Home requires approval. Manual CNC is net" },
                        { title: "Copy or export", body: "Use Copy on a priced row for a drawing-only image and separate editable quote text, as on Home. Quote text is not printed into the image, and unpriced processes are omitted. The destination app determines whether it accepts image, text, or both; review pasted content before sharing. Or select rows and export to Excel" },
                      ]) as DocStep[]}
                />
                <Callout type="info">
                  {isTh
                    ? "Dashboard แสดงค่า AI รวมเป็นบาท และแต่ละแถวแสดง Provider, ค่าใช้จ่าย และ API Key แบบปกปิด ผลจาก Cache จะแสดง 0 บาทเพราะไม่มีการเรียก API ใหม่"
                    : "The dashboard shows total AI cost in THB, while each row shows provider, cost, and a masked API key. Cache hits show THB 0 because no new API request is made"}
                </Callout>
                <Callout type="warn">
                  {isTh
                    ? "ส่วนลดตามจำนวน: 1 ชิ้น 0%, 2–4 ชิ้น 2%, 5–9 ชิ้น 4%, 10–24 ชิ้น 6%, 25–49 ชิ้น 8%, 50 ชิ้นขึ้นไป 10% ใช้กับค่า CNC เท่านั้น ใน PDF/JPG ส่วนลดมูลค่าสูง +10% ใช้อัตโนมัติเมื่อเข้าเกณฑ์ จำกัดรวมไม่เกิน 20% และไม่ต่ำกว่า Price Floor 80% ของ CNC Base — V6.02 ไม่เปลี่ยนนโยบายนี้"
                    : "Quantity discounts apply to CNC only: 1 = 0%, 2–4 = 2%, 5–9 = 4%, 10–24 = 6%, 25–49 = 8%, and 50+ = 10%. PDF/JPG automatically applies the eligible high-value +10%; the combined cap is 20% with an 80% CNC-base floor. V6.02 does not change this policy"}
                </Callout>
                <ExampleCard
                  title={isTh ? "ตัวอย่างใช้งาน" : "Practical example"}
                  body={isTh
                    ? "ได้รับแบบ P-001.pdf หนึ่งหน้า: AI เติม Part No., วัสดุและขนาดเบื้องต้น จากนั้น Engineer เลือกเกรดวัสดุจริง ปรับ Stock Size และ Process ก่อนใช้ราคาที่คำนวณเป็นใบเสนอราคา"
                    : "For a one-page P-001.pdf drawing, AI pre-fills the part number, material, and size. The engineer then confirms the actual grade, stock, and processes before using the calculated quote"}
                />
                <Callout type="tip">
                  {isTh ? "AI เป็นผู้ช่วยเติมข้อมูลเบื้องต้น ไม่ใช่ Source of Truth — ค่าที่ Engineer ตรวจและแก้ในตารางคือข้อมูลสุดท้ายสำหรับคำนวณ" : "AI provides a first draft, not the source of truth. Engineer-reviewed table values are final for calculation"}
                </Callout>
              </DocSection>

              {/* Part Price Library */}
              <DocSection id="partlib" icon={Database} title={isTh ? "คลังราคา Part" : "Part Price Library"}>
                <figure className="my-4"><Image src="/screenshots/v602-part-library-dualtone.png" alt={isTh ? "ภาพหน้าจอจริงคลังราคา Part V6.02 (Industrial Dual-Tone UI) พร้อมรูป รหัส ผู้จำหน่ายและราคา" : "Actual V6.02 (Industrial Dual-Tone UI) Part Library screenshot with images, codes, suppliers and prices"} width={1440} height={900} className="w-full h-auto rounded-xl border border-slate-200" /><figcaption className="mt-2 text-sm text-slate-500">{isTh ? "ภาพหน้าจอจริง V6.02 (Industrial Dual-Tone UI) แสดงด้วยข้อมูลตัวอย่างสังเคราะห์" : "Actual V6.02 (Industrial Dual-Tone UI) screenshot using synthetic sample data"}</figcaption></figure>
                <p>
                  {isTh
                    ? "ใช้เก็บ Part มาตรฐานที่ซื้อซ้ำ พร้อมรูปสินค้า 1–5 รูป รหัส Part ชื่อ ราคา ผู้จำหน่าย Supplier Part No. และประวัติราคาทุกครั้งที่แก้ไข"
                    : "Store frequently purchased standard parts with 1–5 product images, Part code and name, price, supplier, Supplier Part No., and append-only price history."}
                </p>
                <Steps
                  steps={(isTh
                    ? [
                        { title: "เพิ่ม Part", body: "กด “เพิ่ม Part” ใส่รหัส ชื่อ ราคา ผู้จำหน่าย และรูปอย่างน้อย 1 รูป จากนั้นบันทึก" },
                        { title: "ตรวจประวัติและรูป", body: "รูปเล็กอยู่หน้าสุดของตาราง คลิกเพื่อเปิด Gallery ขยาย/เลื่อนดูรูป และกด “ประวัติ” เพื่อดูราคาย้อนหลัง" },
                        { title: "เติมราคาอัตโนมัติ", body: "เมื่อ PDF/JPG หรือ Multi-Assembly พบรายการจัดซื้อที่รหัสตรงกันแบบ Exact Match ระบบเติมราคาล่าสุดให้ โดยไม่ทับราคาที่ผู้ใช้กรอกเองหรือราคาจาก MISUMI" },
                        { title: "Backup / Restore", body: "กด Backup เพื่อเก็บฐานข้อมูลพร้อมรูปและประวัติทั้งหมดเป็นไฟล์ .cncparts ไฟล์เดียว และใช้ Restore เมื่อต้องย้ายหรือกู้ข้อมูล" },
                      ]
                    : [
                        { title: "Add a part", body: "Click “Add Part”, enter its code, name, price, supplier, and at least one image, then save." },
                        { title: "Review images and history", body: "Click the leading thumbnail to zoom or browse the gallery, and click “History” to inspect prior prices." },
                        { title: "Autofill purchase prices", body: "PDF/JPG and Multi-Assembly use the latest price only for an exact purchasing match, without overwriting manual or MISUMI prices." },
                        { title: "Backup / Restore", body: "Backup stores the database, images, and complete history in one .cncparts file. Restore that file to migrate or recover the library." },
                      ]) as DocStep[]}
                />
                <Callout type="warn">
                  {isTh
                    ? "ระบบใช้ Exact Match และราคา THB เท่านั้น หากชื่อซ้ำ รหัสกำกวม หรือราคาในคลังเปลี่ยน ระบบจะไม่เดาและจะให้ตรวจรายการก่อน Export"
                    : "The library accepts THB and exact matches only. Duplicate names, ambiguous identities, or changed library prices are never guessed and must be reviewed before export."}
                </Callout>
              </DocSection>

              {/* Settings */}
              <DocSection id="settings" icon={Settings2} title={isTh ? "ตั้งค่าราคาและวัสดุ" : "Pricing Settings"}>
                <p>
                  {isTh ? "แท็บ \"ตั้งค่า\" รวมการตั้งค่าราคาทุกชนิดไว้ในที่เดียว ด้วย Sidebar 3 กลุ่มและแผง 2 โซน พร้อมปุ่มสลับธีม (Theme Switcher: Dual-Tone / Light) ที่ Topbar" : "The \"Settings\" tab gathers all pricing config in one place with a 3-group Sidebar, 2-zone panel layout, and Topbar Theme Switcher (Dual-Tone / Light)."}
                </p>
                <Callout type="info">
                  {isTh
                    ? "V6.02: ตั้งค่า API โดยเลือก Provider (Gemini / OpenRouter / OpenAI), เลือก Model และใส่ API Key ของคุณเอง แล้วบันทึก ระบบใช้ Provider/Model ที่เลือกตลอดคำขอนั้นและไม่สลับไปบริการอื่นอัตโนมัติ คีย์แต่ละคนไม่รวมในตัวติดตั้งหรือคู่มือ ค่าตั้งต้นด้านราคาแก้ไขได้ตามต้นทุนกิจการ"
                    : "V6.02: in API settings, select Gemini, OpenRouter or OpenAI, choose a model, enter your own key and save. Each request retains that provider/model and never automatically switches services. Personal keys are excluded from the installer and guide; pricing defaults remain editable"}
                </Callout>
                <figure className="my-4"><Image src="/screenshots/v602-settings-cnc-dualtone.png" alt={isTh ? "ภาพหน้าจอจริงหน้าตั้งค่า V6.02 (Industrial Dual-Tone UI) แบบ Sidebar 3 กลุ่มและแผง 2 โซน" : "Actual V6.02 (Industrial Dual-Tone UI) Settings screenshot with 3-group Sidebar and 2-zone panel layout"} width={1440} height={900} className="w-full h-auto rounded-xl border border-slate-200" /><figcaption className="mt-2 text-sm text-slate-500">{isTh ? "ภาพหน้าจอจริง V6.02 (Industrial Dual-Tone UI): Sidebar 3 กลุ่ม, แผงตั้งค่า 2 โซน และ Theme Switcher (Dual-Tone / Light) ที่แถบบน" : "Actual V6.02 (Industrial Dual-Tone UI): 3-group Sidebar, 2-zone panel layout, and Topbar Theme Switcher (Dual-Tone / Light)"}</figcaption></figure>
                <div className="grid sm:grid-cols-2 gap-3 mt-3">
                  {(isTh
                    ? [
                        { icon: Database, title: "ฐานข้อมูลวัสดุ",   desc: "Density + ราคา/kg หรือ /mm² + กลุ่มความยาก" },
                        { icon: PaintBucket, title: "ราคา Coating",  desc: "เพิ่ม/แก้ไข/ลบ coating + ราคาต่อ in² หรือ kg" },
                        { icon: Wrench, title: "ราคากระบวนการ",      desc: "Surface (เจียร/ยิงทราย) + Wire Cut / EDM" },
                        { icon: Calculator, title: "ราคาขั้นต่ำและ Setup", desc: "Material ขั้นต่ำใช้เมื่อกด Mat./ชิ้น, CNC ขั้นต่ำใช้อัตโนมัติ, Setup เพิ่มเมื่อผู้ใช้กด" },
                      ]
                    : [
                        { icon: Database, title: "Material Database", desc: "Density + price /kg or /mm² + difficulty group" },
                        { icon: PaintBucket, title: "Coating Prices", desc: "Add/edit/delete coatings + price /in² or /kg" },
                        { icon: Wrench, title: "Process Prices",      desc: "Surface (grinding/sandblast) + Wire Cut / EDM" },
                        { icon: Calculator, title: "Minimums and Setup", desc: "Material minimum is opt-in, CNC minimum stays automatic, and Setup is added only on click" },
                      ]
                  ).map(({ icon: Icon, title, desc }) => (
                    <div key={title} className="flex items-start gap-3 bg-slate-50 rounded-xl p-3 border border-slate-200">
                      <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0">
                        <Icon size={16} className="text-blue-600" />
                      </div>
                      <div>
                        <div className="font-black text-sm text-slate-900">{title}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </DocSection>

              {/* 6. Coating */}
              <DocSection id="coating" icon={PaintBucket} title={isTh ? "จัดการ Coating" : "Coating Management"}>
                <p>
                  {isTh
                    ? "หน้า \"ตั้งราคา Coating\" รองรับการ เพิ่ม / แก้ไข / ลบ รายการ Coating พร้อมตั้งราคา"
                    : "The \"Coating Prices\" panel supports add / edit / delete with pricing"}
                </p>
                <ul className="space-y-2 mt-3 text-sm">
                  <li className="flex gap-2"><Check size={16} className="text-emerald-500 mt-0.5 flex-shrink-0" /><span><b>{isTh ? "➕ เพิ่ม:" : "➕ Add:"}</b> {isTh ? "กดปุ่ม → ใส่ชื่อ Coating ใหม่ → ตั้งราคา/หน่วย → บันทึก" : "Click → enter new coating name → set price/unit → save"}</span></li>
                  <li className="flex gap-2"><Check size={16} className="text-emerald-500 mt-0.5 flex-shrink-0" /><span><b>{isTh ? "✏️ แก้ไข:" : "✏️ Edit:"}</b> {isTh ? "เลือก coating → กดปุ่ม → แก้ชื่อ → ราคาเดิม migrate อัตโนมัติ" : "Select coating → click → rename → existing price auto-migrates"}</span></li>
                  <li className="flex gap-2"><Check size={16} className="text-emerald-500 mt-0.5 flex-shrink-0" /><span><b>{isTh ? "🗑️ ลบ:" : "🗑️ Delete:"}</b> {isTh ? "เลือก coating → กดปุ่ม → ยืนยัน → ลบทั้งจาก list และ price" : "Select coating → click → confirm → removes from list & prices"}</span></li>
                </ul>
                <Callout type="info">
                  {isTh
                    ? "Coating list sync กับหน้า PDF/JPG ทันที — ไม่ต้องโหลดแอปใหม่"
                    : "Coating list syncs with PDF/JPG page instantly — no app restart needed"}
                </Callout>
              </DocSection>

              {/* 7. Backup / Restore */}
              <DocSection id="backup" icon={Database} title="Backup / Restore">
                <p>
                  {isTh
                    ? "แท็บ \"ตั้งค่า\" → \"สำรอง / กู้คืนข้อมูล\" บันทึกการตั้งค่าทั้งหมดเป็นไฟล์ JSON เพื่อย้ายเครื่องหรือแชร์กับทีม"
                    : "Settings tab → \"Backup / Restore\" exports all settings as a JSON file — for transferring or team sharing"}
                </p>
                <div className="bg-slate-900 rounded-xl p-4 mt-3 text-xs font-mono text-slate-200 overflow-x-auto">
                  <div className="text-emerald-400 mb-1">{"// "}{isTh ? "ข้อมูลที่บันทึก" : "Included in backup:"}</div>
                  <div>materialGroups · materialDensities · materialPrices</div>
                  <div>coatingPrices · coatingList · processPrices · startPrices</div>
                </div>
                <Callout type="warn">
                  {isTh
                    ? "Backup ก่อน Restore เสมอ ระบบตรวจโครงสร้างและค่าตัวเลขก่อนแทนชุดตั้งค่า และย้อนคืนเมื่อบันทึกไม่สำเร็จ ไฟล์สำรองด้านราคาไม่ควรมี API Key หรือข้อมูลลับของผู้ใช้"
                    : "Back up before restoring. The app validates structure and numeric values before replacing settings, and rolls back failed writes. Pricing backups must not include personal API keys or secrets"}
                </Callout>
              </DocSection>

              {/* 8. Excel */}
              <DocSection id="excel" icon={FileSpreadsheet} title="Excel Export">
                <Callout type="info">
                  {isTh
                    ? "V6.02: เมื่อสร้างเวิร์กชีตใหม่จากหน้าหลัก PDF/JPG หรือ Multi-Assembly ชีตใหม่จะอยู่ซ้ายสุดและเปิดเป็นชีตที่เลือกไว้เสมอ การบันทึกต่อในรอบงานหน้าหลักเดิมยังต่อแถวในชีตเดิม ไม่ย้ายชีตเก่า ไม่เปลี่ยนข้อมูล รูป หรือสูตรราคา"
                    : "V6.02: a newly created Home, PDF/JPG or Multi-Assembly export worksheet is placed first and saved as the active tab. Appending to the same Home quote session still adds rows to its existing sheet without moving older tabs or changing data, images or pricing formulas"}
                </Callout>
                <Callout type="warn">
                  {isTh
                    ? "ระบบเตรียมรูปของแถวที่เลือกทั้งหมด รวมถึงแถวที่อยู่นอกหน้าจอ โดยใช้รูปที่สร้างในเครื่องแล้วก่อนและไม่เรียก AI เพิ่ม หากแถวไม่มี STEP ที่จับคู่ได้ ช่องรูปจะว่างและยังส่งออกข้อมูลราคาได้ หากสร้างรูป STEP ไม่สำเร็จ ข้อความบันทึกจะแจ้งจำนวนและชื่อ Part ให้ตรวจ ไม่ใส่รูปผิดชิ้นแทน"
                    : "Export prepares every selected row, including off-screen rows, reusing local previews before rendering and making no extra AI request. Rows without a matched STEP keep a blank image cell and can still export their quote data. If an actual STEP preview fails, the final save message identifies the count and affected parts instead of inserting an incorrect image"}
                </Callout>
                <Callout type="info">
                  {isTh
                    ? "V6.02: Excel จาก Multi-Assembly เพิ่มคอลัมน์รูป STEP ของ Part ที่ตรงกับแต่ละแถว ขนาดกะทัดรัดเท่าหน้าหลักสูงสุด 81.9 px โดยคงอัตราส่วนภาพ แถวภาพ 68.25 pt และคอลัมน์ภาพ 13.65 ใช้รูปชิ้นงานจริง ไม่ใช้ภาพทั้ง Assembly หรือ Drawing PDF แทน จับคู่รูปกับ Part No. และตรวจยอดก่อนส่งลูกค้า จำนวนและสูตรราคาไม่เปลี่ยน"
                    : "V6.02 adds an actual per-part STEP image column to Multi-Assembly Excel. It matches Home's compact 81.9 px maximum, 68.25 pt image row and 13.65 image-column width while retaining aspect ratio. It does not substitute a whole assembly or a PDF drawing for the part image. Check the image against Part No. and review totals before sending; quantity and pricing formulas are unchanged"}
                </Callout>
                <Callout type="info">
                  {isTh
                    ? "V6.02 ให้ Copy และ Excel อ่านชุดตัวเลขผลคำนวณเดียวกันในแต่ละหน้า ไม่อ่านข้อความราคาไปแปลงใหม่ จึงคงการปัด ส่วนลด ราคาที่กรอกเอง และ Setup ตามผลล่าสุด โดยไม่เปลี่ยนสูตรเดิม ถ้าแก้ข้อมูลหน้าหลักหลังคำนวณ ให้คำนวณใหม่ก่อน Copy/บันทึก"
                    : "V6.02 Copy and Excel read the same calculated numeric snapshot in each workflow instead of reparsing displayed prices. Existing rounding, discounts, manual amounts and setup stay intact; formulas are unchanged. Recalculate Home after editing inputs before copying or saving"}
                </Callout>
                <figure className="my-4">
                  <Image src="/excel-pdf-current-v589.jpg" alt={isTh ? "ตัวอย่าง Excel ที่ส่งออกจาก PDF/JPG พร้อมรูปแบบ ราคาแต่ละรายการ และยอดรวม" : "PDF/JPG Excel export with drawing thumbnails, item prices and total"} width={1920} height={1032} className="w-full h-auto rounded-xl border border-slate-200" />
                  <figcaption className="mt-2 text-sm text-slate-500">{isTh ? "ภาพอ้างอิง Excel จาก V5.89 ไม่ใช่ขนาดปัจจุบัน: V6.02 ลดรูปใหม่เฉพาะหน้าหลักเหลือ 70% ของ V5.98 ส่วน PDF/JPG คง 1.5 เท่าของ V5.95 และ Multi-Assembly เพิ่มรูป STEP ขนาดเท่าหน้าหลัก ภาพ 3D มีเฉพาะชิ้นงาน ไม่มีพื้นหลัง Viewer และยอดใช้สูตรเดิม" : "V5.89 Excel illustration, not the current image size: V6.02 scales new Home-only images to 70% of V5.98. PDF/JPG retains 1.5x the V5.95 dimensions; Multi-Assembly adds STEP images at Home's compact size. Background-free 3D parts and existing pricing remain."}</figcaption>
                </figure>

                <Callout type="info">
                  {isTh
                    ? "ขนาดสำหรับบันทึกใหม่จากหน้าหลักและ Multi-Assembly: รูปสูงสุด 81.9 px, แถวภาพ 68.25 pt และคอลัมน์ภาพ 13.65 (70% ของ 117 px / 97.5 pt / 19.5 ใน V5.98) PDF/JPG คง 117 px / 97.5 pt / 19.5 ไม่ย่อรูปหรือแถวที่บันทึกแล้ว หากชีตเดิมมีรูปใหญ่จะคงคอลัมน์กว้างเดิมเพื่อไม่ให้ภาพล้น แถวใหม่ยังใช้รูปขนาดเล็กลง"
                    : "For new Home and Multi-Assembly exports: image maximum 81.9 px, image-row height 68.25 pt and image-column width 13.65 (70% of V5.98's 117 px / 97.5 pt / 19.5). PDF/JPG retains 117 px / 97.5 pt / 19.5. Existing images and rows are not resized; sheets containing older large images retain their wider column to prevent overflow, while new rows use smaller images"}
                </Callout>
                <Steps
                  steps={(isTh
                    ? [
                        { title: "ตั้ง Path ไฟล์ Excel", body: "ที่ \"ตั้งค่า\" → \"ตั้งค่าไฟล์บันทึก Excel\" → เลือกตำแหน่งไฟล์ (เช่น D:\\Costify Data.xlsx)" },
                        { title: "บันทึกจากหน้าหลัก", body: "หลังคำนวณ → กดบันทึกข้อมูล → บันทึกต่อในชีตรอบงานเดียวกัน โหลด STEP ถัดไปยังใช้ชีตเดิม กดเริ่มใหม่เมื่อต้องการรอบงานใหม่" },
                        { title: "Export จาก PDF/JPG", body: "หลัง batch analysis → ปุ่ม \"EXPORT EXCEL\" → ได้ตาราง 14 คอลัมน์: ข้อมูล 13 คอลัมน์และรูปแบบงานอีก 1 คอลัมน์ คงไฟล์/ชื่องาน/Part No./Drawing No. และรวม CNC สุทธิ + Setup + Process ใน CNC+Process โดยยอดรวมตรงกับหน้าจอ" },
                        { title: "Export จาก Multi-Assembly", body: "ระบบส่งออก 12 คอลัมน์: รูป STEP 1 คอลัมน์และข้อมูล 11 คอลัมน์ ได้แก่ ลำดับ, Part No., ประเภทงาน, วัสดุ, Stock Size, จำนวนจริง, ค่าวัสดุ/ชิ้น, CNC+Process/ชิ้น, ราคา/ชิ้น, รวม และหมายเหตุวิศวกรรม" },
                      ]
                    : [
                        { title: "Set Excel file path", body: "Settings → \"Excel file path\" → choose location (e.g., D:\\Costify Data.xlsx)" },
                        { title: "Save from main page", body: "Calculate, then Save into the current quote-round sheet. Loading another STEP keeps the same sheet; Start New begins a new quote round" },
                        { title: "Export from PDF/JPG", body: "After batch analysis → \"EXPORT EXCEL\" → writes 14 columns: 13 data columns plus one drawing image column. It keeps file/part/drawing identifiers and folds net CNC, setup, and every process into CNC+Process so totals match the screen" },
                        { title: "Export from Multi-Assembly", body: "The sheet uses 12 columns: one STEP image column plus 11 data columns for No., Part No., job type, material, stock size, effective quantity, material/ea., CNC+Process/ea., price/ea., total, and engineering notes" },
                      ]) as DocStep[]}
                />
              </DocSection>

              {/* 9. AI Chat */}
              <DocSection id="chat" icon={MessageSquare} title="AI Chat">
                <p>
                  {isTh
                    ? "แท็บ \"แชท AI\" ให้คุณถามคำถามเกี่ยวกับวัสดุ การตัดเฉือน Tolerance ฯลฯ"
                    : "The \"AI Chat\" tab lets you ask anything about materials, machining, tolerances, etc."}
                </p>
                <div className="bg-blue-50 rounded-xl p-4 border border-blue-200 mt-3">
                  <div className="text-xs font-black text-blue-700 uppercase mb-2">{isTh ? "ตัวอย่างคำถาม" : "Example questions"}</div>
                  <ul className="text-sm text-slate-700 space-y-1">
                    <li>• {isTh ? "Density ของ SS400 เทียบกับ S45C ต่างกันแค่ไหน?" : "How does density of SS400 differ from S45C?"}</li>
                    <li>• {isTh ? "ชิ้นงานต้องการ HRc 60 ควรใช้วัสดุอะไร?" : "For HRc 60 hardness, what material should I use?"}</li>
                    <li>• {isTh ? "Hard Chrome กับ Flat Chrome ต่างกันยังไง?" : "Hard Chrome vs Flat Chrome — what's the difference?"}</li>
                    <li>• {isTh ? "Tolerance H7 หมายความว่าอะไร?" : "What does Tolerance H7 mean?"}</li>
                  </ul>
                </div>
              </DocSection>

              {/* 10. License */}
              <DocSection id="license" icon={ShieldCheck} title={isTh ? "สิทธิ์การใช้งาน" : "License Management"}>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b-2 border-slate-300">
                        <th className="px-3 py-2 text-left font-black text-slate-700">{isTh ? "แพ็กเกจ" : "Plan"}</th>
                        <th className="px-3 py-2 text-left font-black text-slate-700">{isTh ? "โควตา" : "Quota"}</th>
                        <th className="px-3 py-2 text-left font-black text-slate-700">{isTh ? "ออนไลน์?" : "Online?"}</th>
                        <th className="px-3 py-2 text-left font-black text-slate-700">{isTh ? "อายุ" : "Validity"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { plan: "Free",     files: isTh ? "STEP 15 ไฟล์/เดือน" : "15 STEP files/month", online: isTh ? "ต้องออนไลน์" : "Required",  validity: isTh ? "รีเซ็ตทุกเดือน" : "Resets monthly" },
                        { plan: "Monthly",  files: isTh ? "30 ไฟล์/วัน" : "30 files/day", online: isTh ? "ต้องออนไลน์" : "Required",  validity: "30 " + (isTh ? "วัน" : "days") },
                        { plan: "Yearly",   files: isTh ? "ไม่จำกัด" : "Unlimited", online: isTh ? "ออฟไลน์ได้ (.dat)" : "Offline OK (.dat)", validity: "455 " + (isTh ? "วัน" : "days") },
                        { plan: "Lifetime", files: isTh ? "ไม่จำกัด" : "Unlimited", online: isTh ? "ออฟไลน์ได้ (.dat)" : "Offline OK (.dat)", validity: isTh ? "ตลอดชีพ" : "Lifetime" },
                      ].map(({ plan, files, online, validity }, i) => (
                        <tr key={plan} className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}>
                          <td className="px-3 py-2 font-bold text-slate-900">{plan}</td>
                          <td className="px-3 py-2 text-slate-700">{files}</td>
                          <td className="px-3 py-2 text-slate-700">{online}</td>
                          <td className="px-3 py-2 text-slate-700">{validity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Callout type="tip">
                  {isTh
                    ? "ดู Hardware ID ได้ที่แท็บ \"สิทธิ์การใช้งาน\" → ปุ่ม \"คัดลอก\" — ใช้ตอนสั่งซื้อ Yearly / Lifetime"
                    : "View your Hardware ID in \"License\" tab → \"Copy\" button — needed when ordering Yearly / Lifetime"}
                </Callout>
                <Callout type="info">
                  {isTh
                    ? "Free ใช้ STEP ได้ 15 ไฟล์ต่อเดือนปฏิทินตามเวลา Bangkok ใช้ครบในวันเดียวได้และรีเซ็ตเมื่อขึ้นเดือนใหม่ ต้องเชื่อมบัญชีเว็บไซต์ตลอดการใช้งาน PDF/JPG และ Multi-Assembly ต้องใช้แพ็กเกจแบบชำระเงิน ค่าแพ็กเกจไม่รวมค่า AI ของผู้ให้บริการ"
                    : "Free includes 15 STEP files per Bangkok calendar month, usable all at once and reset next month. Continuous website sign-in is required. PDF/JPG and Multi-Assembly need a paid plan. Plan prices exclude provider AI charges"}
                </Callout>
                <Callout type="info">
                  {isTh
                    ? "ราคาแพ็กเกจ: Monthly 890 บาท / 30 วัน, Yearly 8,900 บาท / 455 วัน, Lifetime 53,400 บาท (อายุสิทธิ์ในระบบ 36,500 วัน) โควตา Monthly 30 ไฟล์/วัน — V6.02 ไม่เปลี่ยนราคาและเงื่อนไขเหล่านี้"
                    : "Plan prices: Monthly THB 890 / 30 days, Yearly THB 8,900 / 455 days, Lifetime THB 53,400 (36,500-day system validity). Monthly includes 30 files/day. V6.02 does not change these prices or terms"}
                </Callout>
              </DocSection>

              {/* 11. Troubleshooting */}
              <DocSection id="trouble" icon={AlertTriangle} title={isTh ? "แก้ไขปัญหา" : "Troubleshooting"}>
                <div className="space-y-3">
                  {(isTh
                    ? [
                        { q: "กดคำนวณราคาแล้วขึ้น 'ยืนยันสิทธิ์'", a: "Free plan ต้อง Sign in ก่อน — ไปแท็บ \"สิทธิ์การใช้งาน\" → \"เข้าสู่ระบบด้วยบัญชีเว็บไซต์\"" },
                        { q: "Import license.dat แล้วขึ้น 'ข้อผิดพลาดที่ไม่รู้จัก'", a: "ตรวจสอบว่าใช้ V5.5+ แล้ว — V5.4 ไม่รองรับ admin-key-2026 ดาวน์โหลดเวอร์ชันล่าสุดจากเว็บไซต์" },
                        { q: "STEP file วิเคราะห์ไม่ได้", a: "ตรวจสอบว่าไฟล์เปิดได้ด้วย CAD อื่น — บางครั้งไฟล์ corrupt แนะนำให้ Export ใหม่จาก CAD" },
                        { q: "AI ตอบช้าหรือไม่ตอบ", a: "ตรวจ Provider, Model, API Key ที่บันทึกไว้ อินเทอร์เน็ตและโควตาของบริการนั้น ระบบไม่เปลี่ยน Provider หรือ Model อัตโนมัติเมื่อผิดพลาด ถ้าต้องการเปลี่ยนให้เลือกและบันทึกเองก่อนลองใหม่" },
                        { q: "Gemini หมดเวลารอ / PDF/JPG ขึ้น Error", a: "V6.02 ให้ Gemini รออ่านแบบสูงสุด 180 วินาที เมื่อคำขอจบ กดลองใหม่เฉพาะไฟล์ที่ผิดพลาดได้โดยไม่ล้างผลที่สำเร็จแล้ว อย่ากดงานซ้อน การลองใหม่อาจมีค่า AI เพิ่มกับบัญชีเจ้าของคีย์ และยังไม่สลับ Provider/Model อัตโนมัติ" },
                        { q: "STEP กับ PDF หน้าเดียวหรือชื่อท้าย Revision จับคู่ได้ไหม?", a: "V6.02 รองรับคู่ชื่อที่มี Revision เช่น Manifold-Type1.stp กับ Manifold-Type1-R1.pdf เมื่อเหลือคู่ชัดเจนเพียงคู่เดียว และอ่าน Drawing หน้าเดียวที่จับคู่แล้วได้ หากมีหลายคู่ที่เป็นไปได้ต้องเลือกเอง จำนวนและ Geometry ยึด STEP ส่วนวัสดุที่ระบุเพียง Aluminum ยังต้องเลือกเกรดจริง ไม่เดาเป็น A5083" },
                        { q: "แบบระบุ Aluminium5083 แต่ช่องวัสดุไม่ขึ้น / ขั้นตอน 4 สีเทาแล้ว", a: "V6.02 จับชื่อเกรดเดียวกัน เช่น Aluminium5083 กับ A5083 ใน Settings ไม่แทนด้วยวัสดุคนละเกรด หากไม่พบจะแจ้งให้เลือกวัสดุเอง สีเทาหมายถึงมีคำขอ AI สำเร็จอย่างน้อยหนึ่งครั้ง แม้วัสดุยังไม่พบ ไม่ได้ยืนยันว่าทุกช่องครบหรือคำนวณราคาได้แล้ว การจับคู่ในเครื่องหรือไม่มีแถวเป้าหมายยังไม่ถือว่า AI เสร็จ ตรวจวัสดุและเหตุผลของแถวก่อนใช้ราคา" },
                        { q: "Drawing No. ว่าง จับคู่ไฟล์ที่เป็นงานเดียวกันได้ไหม?", a: "V6.02 ตรวจ Part Name และชื่อไฟล์ที่ตรงกับ STEP อย่างไม่คลุมเครือ เช่น Base Table FCT 900x800xt12 mm.stp กับ .pdf โดยไม่เอาชื่อวัสดุจากช่องข้าง ๆ มาเป็นเลขแบบ MATERIAL/Mat’ ที่ระบุชัดเป็นหลักของวัสดุ หากมีหลายคู่หรือหลายเกรดที่เป็นไปได้ต้องตรวจเอง" },
                        { q: "STEP หมดเวลา / ระบบกำลังประมวลผล", a: "รอคำขอปัจจุบันจบก่อนกดซ้ำ เมื่อหมดเวลาระบบหยุด worker แล้วคืนช่องงาน ให้ลองไฟล์เดิมอีกครั้ง หากยังไม่ผ่านให้เปิดตรวจหรือ Export STEP ใหม่จาก CAD ไม่ใช้ราคาจาก Geometry ที่ยังอ่านไม่สำเร็จ" },
                        { q: "ลบไฟล์แล้วภาพหรือผล AI จะกลับมาไหม?", a: "ผลของรายการที่ลบระหว่างประมวลผลจะไม่กลับเข้าตาราง คิวภาพที่ยกเลิกจะคืนทรัพยากร แต่คำขอ AI ที่ส่งออกไปแล้วอาจมีค่าใช้จ่ายจาก Provider" },
                        { q: "Excel Export ไม่ได้", a: "แก้แถวที่ขึ้นว่า ‘คำนวณไม่ได้’ ก่อน หากข้อมูลครบแล้วให้ตรวจว่าไฟล์ปลายทางไม่ได้เปิดอยู่ใน Excel จากนั้น Export ใหม่" },
                      ]
                    : [
                        { q: "Calculate prompts for license", a: "Free plan needs sign-in first — go to \"License\" tab → \"Sign in via Website\"" },
                        { q: "license.dat import shows 'Unknown error'", a: "Make sure you're on V5.5+ — V5.4 doesn't support admin-key-2026. Download the latest from the website" },
                        { q: "STEP file analysis fails", a: "Check file opens in another CAD app — sometimes files corrupt. Re-export from CAD" },
                        { q: "AI slow or unresponsive", a: "Check the saved provider, model, key, connection and that provider's quota. Errors never switch provider or model automatically. Choose and save another provider yourself before retrying" },
                        { q: "Gemini timeout or PDF/JPG error", a: "V6.02 gives Gemini up to 180 seconds for drawing analysis. When the request finishes, explicitly retry failed files without clearing successful results. Avoid overlapping runs. A retry may incur AI usage on the key owner's account; provider/model never switch automatically" },
                        { q: "Can a single-page or revision-suffixed drawing match STEP?", a: "V6.02 supports an unambiguous pair such as Manifold-Type1.stp and Manifold-Type1-R1.pdf and enriches a matched single-page drawing. Choose manually when multiple candidates remain. STEP geometry and quantity stay authoritative; generic Aluminum still requires the actual alloy grade rather than guessing A5083" },
                        { q: "Aluminium5083 is in the drawing but material is blank / Step 4 is gray", a: "V6.02 resolves explicit same-grade names such as Aluminium5083 to A5083 in Settings, not a different alloy. Unresolved material prompts manual selection. Gray means at least one real AI request succeeded, even with unresolved material, not that every field is complete or a price is valid. Local matching alone or no eligible target is not AI completion. Review the row's material and unresolved reasons before quoting" },
                        { q: "Can the same part match when Drawing No. is blank?", a: "V6.02 checks Part Name and an unambiguous STEP-matching filename, such as Base Table FCT 900x800xt12 mm.stp and .pdf, without borrowing material from a neighbouring field as the drawing number. An explicit MATERIAL/Mat’ field is authoritative; multiple possible pairs or grades require review" },
                        { q: "STEP timeout or busy response", a: "Wait for the current request instead of repeatedly clicking. A timed-out worker stops before its slot is released. Retry; if it fails again, inspect or re-export STEP in CAD. Do not use unresolved geometry" },
                        { q: "Can deleted files return during processing?", a: "Late results for deleted rows are discarded and cancelled preview work releases its resources. An AI request already sent may still be billed by the provider" },
                        { q: "Excel Export fails", a: "Resolve rows marked ‘Cannot calculate’ first. If all rows are valid, close the target workbook in Excel and export again" },
                      ]
                  ).map(({ q, a }, i) => (
                    <details key={i} className="bg-slate-50 rounded-xl border border-slate-200 group">
                      <summary className="px-4 py-3 cursor-pointer font-bold text-sm text-slate-800 flex items-center justify-between hover:bg-slate-100 transition-colors rounded-xl">
                        <span>❓ {q}</span>
                        <span className="text-slate-400 group-open:rotate-180 transition-transform">▼</span>
                      </summary>
                      <div className="px-4 pb-3 text-sm text-slate-700 leading-relaxed">{a}</div>
                    </details>
                  ))}
                </div>
              </DocSection>

              {/* 12. FAQ */}
              <DocSection id="faq" icon={HelpCircle} title="FAQ">
                <div className="space-y-3">
                  {(isTh
                    ? [
                        { q: "ต้องติดตั้งส่วนขยาย MISUMI แยกไหม?", a: "ต้องติดตั้ง CNC Costify MISUMI Connector ใน Chrome แยกครั้งแรก ดาวน์โหลด ZIP จากหน้าดาวน์โหลด แตกไว้ในโฟลเดอร์ถาวร แล้วใช้ Load unpacked ตามคู่มือ การติดตั้งโปรแกรมอย่างเดียวไม่ติดตั้งส่วนขยายให้" },
                        { q: "ค้นหา MISUMI ต้องล็อกอินไหม?", a: "ไม่จำเป็นหากเว็บแสดงรหัสและราคาที่ตรวจสอบได้ หาก Chrome ล็อกอินบัญชี MISUMI อยู่ ราคาอาจเป็นราคาที่บัญชีนั้นเห็น โปรแกรมไม่ล็อกอินแทนและไม่เก็บรหัสผ่าน" },
                        { q: "ระบบดึงสินค้าทั้งเว็บไซต์มาเก็บหรือไม่?", a: "ไม่เก็บทั้งเว็บไซต์ ระบบค้นหาเฉพาะรหัสของแถวที่กด และเติมราคาเมื่อพบรหัสตรงครบพร้อมข้อมูลราคาที่ตรวจสอบได้" },
                        { q: "ราคา/ชิ้นกับยอดรวมต่างกันอย่างไร?", a: "ราคา/ชิ้นคือราคาของหนึ่งชิ้น ยอดรวมคือราคา/ชิ้นคูณจำนวนจริงในแถว เช่น 100 บาท จำนวน 3 ชิ้น รวม 300 บาท ใน Multi-Assembly ให้ตรวจจำนวนต่อชุดและจำนวนชุดที่สั่งด้วย" },
                        { q: "เปลี่ยนจำนวนแล้วทำไมราคา MISUMI หาย?", a: "ราคาอาจต่างกันตามจำนวนซื้อ เมื่อเปลี่ยนรหัสหรือจำนวน โปรแกรมล้างราคาที่นำเข้าเดิมเพื่อป้องกันใช้ราคาผิดรายการ ให้กดค้นหาใหม่หรือกรอกราคาเอง" },
                        { q: "ถ้าค้นหา MISUMI ไม่พบ จะเสียข้อมูลเดิมไหม?", a: "ปุ่มค้นหาเว็บจะคงข้อมูลเดิมเมื่อค้นไม่พบหรืออ่านราคาไม่ได้ ให้ตรวจรหัส Supplier Part No. หรือกรอกราคาเอง ระบบไม่เลือกรุ่นใกล้เคียงมาแทน" },
                        { q: "เลือก Part Library ผิด แก้ได้อย่างไร?", a: "กด Part Library ในแถวนั้นอีกครั้งแล้วเลือกใหม่ ตรวจรูป รหัส ชื่อ ผู้จำหน่ายและรายละเอียดก่อนเลือก หากยังไม่เลือกสามารถปิดหน้าต่างได้ หรือกรอกราคาจัดซื้อเองในแถว" },
                        { q: "ค้นหา MISUMI กับนำเข้าใบราคาเป็นปุ่มเดียวกันไหม?", a: "เป็นคนละวิธี ค้นหา MISUMI อ่านราคาหน้าเว็บผ่าน Chrome ส่วนนำเข้า PDF/ราคาอ่านไฟล์ใบเสนอราคา ต้องตรวจรหัส จำนวน สกุลเงินและสถานะแต่ละแถวหลังนำเข้า" },
                        { q: "อัปเดตโปรแกรมแล้วต้องอัปเดตส่วนขยายด้วยไหม?", a: "หากมีส่วนขยายรุ่นใหม่ ให้ดาวน์โหลดแล้วแตกทับโฟลเดอร์ส่วนขยายเดิม จากนั้นกด Reload ที่ chrome://extensions การอัปเดตโปรแกรมไม่ได้อัปเดตส่วนขยายอัตโนมัติ" },
                        { q: "Excel ที่ส่งออกมีรูปแบบแนบด้วยไหม?", a: "การส่งออกจาก PDF/JPG รองรับรูปแบบแนบในแต่ละรายการ พร้อมข้อมูลราคาและยอดรวม ดูตัวอย่างไฟล์จริงในคู่มือ และตรวจชีตรอบล่าสุดก่อนส่งให้ลูกค้า" },
                        { q: "มีคู่มือแบบละเอียดให้อ่านหรือเก็บเป็น PDF ไหม?", a: "มีคู่มือพร้อมภาพประกอบในหน้าดาวน์โหลด ครอบคลุมการตั้งค่า การคำนวณ Part Library, MISUMI และ Excel เปิดคู่มือแล้วใช้คำสั่งพิมพ์ของเบราว์เซอร์เพื่อบันทึกเป็น PDF ได้" },
                        { q: "ต้องซื้อ API Key เพื่อใช้ทุกฟังก์ชันไหม?", a: "การวิเคราะห์ด้วย AI และ AI Chat ต้องใช้ API Key ของผู้ใช้ตามบริการที่เลือก ส่วนการกรอกข้อมูล คำนวณจากข้อมูลที่มี Part Library และค้นหา MISUMI ไม่ใช้คีย์ AI สิทธิ์เปิดแต่ละหน้าขึ้นกับแพ็กเกจ" },

                        { q: "ข้อมูลของฉันส่งไปไหนบ้าง?", a: "Geometry STEP และสูตรวิเคราะห์ในเครื่อง เมื่อกดใช้ AI จะส่ง PDF/ภาพที่จำเป็นและ Prompt ไป Provider ที่เลือก ใน Multi-Assembly Prompt อาจมีรหัส/ชื่อ Part, Product ID/Label, จำนวนจาก STEP/BOM, ชื่อไฟล์และหน้า PDF เพื่อจับคู่ด้วย ไม่ใช่ส่งไฟล์ STEP ดิบเพื่อวัด Geometry ตรวจสิทธิ์แชร์แบบและข้อมูลรายการก่อนใช้ AI" },
                        { q: "ย้ายเครื่องได้ไหม?", a: "Yearly / Lifetime ผูกกับ Hardware ID หากต้องการย้าย ติดต่อ info@cnccostify.cloud เพื่อขอ re-issue license" },
                        { q: "ใช้งานร่วมกับเครื่องอื่นได้ไหม?", a: "1 License = 1 เครื่อง หากต้องการหลายเครื่อง ซื้อเพิ่มหรือสมัครแพ็กเกจ Team (ติดต่อเรา)" },
                        { q: "อัปเดตฟรีไหม?", a: "Free สำหรับ Minor updates ภายในเวอร์ชันใหญ่เดียวกัน (เช่น V6.02 → V6.02) — Major version ใหม่อาจมีค่าใช้จ่าย" },
                        { q: "ยกเลิกแพ็กเกจได้ไหม?", a: "Monthly ยกเลิกได้ทุกเดือน — Yearly และ Lifetime ไม่มีการคืนเงินแต่ใช้งานจนหมดอายุได้" },
                        { q: "ใช้งาน Mac / Linux ได้ไหม?", a: "ปัจจุบันรองรับเฉพาะ Windows 10/11 64-bit — เวอร์ชัน Mac กำลังพิจารณาตาม Demand" },
                      ]
                    : [
                        { q: "Do I install the MISUMI extension separately?", a: "Yes. Download the CNC Costify MISUMI Connector ZIP, extract it to a permanent folder, and use Chrome Load unpacked as described in the guide. Installing the app alone does not install the extension." },
                        { q: "Does MISUMI search require a login?", a: "Not when the website shows a verifiable code and price publicly. If Chrome is signed in to MISUMI, the price may reflect that account. The app does not log in for you or store your password." },
                        { q: "Does it download the entire MISUMI catalog?", a: "No. It searches only the code of the row you select and applies a price only when the full code and price information can be verified." },
                        { q: "What is the difference between unit price and total?", a: "Unit price is the price of one piece. Total is unit price multiplied by the effective row quantity. For example, 100 THB × 3 pieces = 300 THB. Also check per-assembly and assembly order quantities." },
                        { q: "Why does the MISUMI price clear when I change quantity?", a: "Pricing may depend on order quantity. Changing the code or quantity clears the imported price to avoid applying it to the wrong basis. Search again or enter a manual price." },
                        { q: "Will a failed MISUMI search remove my existing data?", a: "Web lookup preserves existing data if the part or a verifiable price cannot be found. Check Supplier Part No. or enter a price manually. Similar models are not substituted automatically." },
                        { q: "How do I correct a wrong Part Library selection?", a: "Open Part Library again for that row and choose the correct item after checking its image, code, name, supplier and description. Close the picker without selecting to leave the row unchanged, or enter a manual purchase price." },
                        { q: "Are MISUMI search and quote import the same?", a: "No. Search MISUMI reads the website through Chrome. Import PDF/quote reads a quotation file. Review the code, quantity, currency and status of each imported row." },
                        { q: "Does updating the app also update the extension?", a: "No. When an extension update is available, replace files in the existing extension folder and select Reload at chrome://extensions." },
                        { q: "Does exported Excel include drawing images?", a: "PDF/JPG exports support drawing thumbnails alongside item prices and totals. See the real example in the guide and check the latest quote sheet before sharing it." },
                        { q: "Is there a detailed manual I can save as PDF?", a: "The download page links to an illustrated manual covering setup, pricing, Part Library, MISUMI and Excel. Use your browser print command to save it as PDF. The detailed manual is written in Thai." },
                        { q: "Does every feature require an AI API key?", a: "AI analysis and AI Chat require your own provider key. Manual entry, calculations on existing data, Part Library and MISUMI search do not use an AI key. Workspace access depends on your plan." },

                        { q: "Where does my data go?", a: "STEP geometry and formulas run locally. AI sends required PDFs/images and prompts to your selected provider. Multi-Assembly prompts may also include part codes/names, product IDs/labels, STEP/BOM quantities, filenames and PDF page references for matching, not raw STEP geometry for measurement. Check permission to share drawings and row metadata before invoking AI" },
                        { q: "Can I move machines?", a: "Yearly/Lifetime are bound to Hardware ID. To move, contact info@cnccostify.cloud to re-issue the license" },
                        { q: "Can I share with another machine?", a: "1 License = 1 machine. For multiple machines, buy additional licenses or contact us for a Team plan" },
                        { q: "Are updates free?", a: "Free for minor updates within the same major version (e.g., V6.02 → V6.02). New major versions may incur a fee" },
                        { q: "Can I cancel?", a: "Monthly: cancel any month. Yearly/Lifetime: no refunds but usable until expiry" },
                        { q: "Mac / Linux support?", a: "Currently Windows 10/11 64-bit only — Mac version being considered based on demand" },
                      ]
                  ).map(({ q, a }, i) => (
                    <details key={i} className="bg-white rounded-xl border border-slate-200 group">
                      <summary className="px-4 py-3 cursor-pointer font-bold text-sm text-slate-800 flex items-center justify-between hover:bg-slate-50 transition-colors rounded-xl">
                        <span>❓ {q}</span>
                        <span className="text-slate-400 group-open:rotate-180 transition-transform">▼</span>
                      </summary>
                      <div className="px-4 pb-3 text-sm text-slate-700 leading-relaxed">{a}</div>
                    </details>
                  ))}
                </div>
              </DocSection>

              {/* Contact CTA */}
              <div className="bg-gradient-to-br from-blue-600 to-purple-700 rounded-2xl p-6 md:p-8 text-white shadow-xl">
                <h3 className="text-2xl font-black mb-2">
                  {isTh ? "ยังไม่เจอคำตอบ?" : "Still need help?"}
                </h3>
                <p className="text-blue-100 mb-5">
                  {isTh ? "ทีมงานพร้อมตอบทุกคำถาม — ภายใน 24 ชั่วโมง" : "Our team responds to every inquiry within 24 hours"}
                </p>
                <div className="flex flex-wrap gap-3">
                  <a href="mailto:info@cnccostify.cloud" className="inline-flex items-center gap-2 px-4 py-2 bg-white text-blue-700 font-bold rounded-lg hover:bg-blue-50 transition">
                    <Mail size={16} /> info@cnccostify.cloud
                  </a>
                  <a href="tel:0811442000" className="inline-flex items-center gap-2 px-4 py-2 bg-white/20 backdrop-blur text-white font-bold rounded-lg hover:bg-white/30 transition border border-white/30">
                    <Phone size={16} /> 08 1144 2000
                  </a>
                  <Link href={`/${locale}/contact`} className="inline-flex items-center gap-2 px-4 py-2 bg-white/20 backdrop-blur text-white font-bold rounded-lg hover:bg-white/30 transition border border-white/30">
                    {isTh ? "หน้าติดต่อ" : "Contact page"} <ExternalLink size={14} />
                  </Link>
                </div>
              </div>

            </article>
          </div>
        </div>
      </section>

      <Footer />
    </>
  );
}

/* ── Reusable building blocks ─────────────────────────────────────── */

function WorkflowCard({ number, title, text }: { number: string; title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-white/70 bg-white/80 p-4 shadow-lg shadow-blue-900/5 backdrop-blur">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-xs font-black text-white">{number}</span>
        <strong className="text-slate-900">{title}</strong>
      </div>
      <p className="text-sm leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}

function GuideImage({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="my-5 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-lg shadow-slate-900/5">
      <a href={src} target="_blank" rel="noreferrer" className="block overflow-hidden bg-gradient-to-br from-blue-50 to-violet-50">
        <Image src={src} alt={alt} width={1600} height={900} className="h-auto w-full transition duration-300 hover:scale-[1.01]" />
      </a>
      <figcaption className="flex items-start gap-2 border-t border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        <ScanLine size={16} className="mt-0.5 flex-shrink-0 text-blue-600" />
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}

function WorkflowLegend({ isTh }: { isTh: boolean }) {
  return (
    <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
      <span className="inline-flex items-center gap-2 font-semibold text-blue-700"><span className="h-3 w-3 rounded-full bg-blue-600" />{isTh ? "สีฟ้า = ขั้นตอนที่พร้อมทำ" : "Blue = ready action"}</span>
      <span className="inline-flex items-center gap-2 font-semibold text-slate-600"><span className="h-3 w-3 rounded-full bg-slate-400" />{isTh ? "สีเทา = ทำขั้นตอนนี้แล้ว" : "Gray = completed step"}</span>
    </div>
  );
}

function ExampleCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="my-4 rounded-2xl border border-violet-200 bg-gradient-to-r from-blue-50 to-violet-50 p-5">
      <div className="mb-2 flex items-center gap-2 font-black text-violet-900"><Sparkles size={18} className="text-violet-600" />{title}</div>
      <p className="text-sm leading-relaxed text-slate-700">{body}</p>
    </div>
  );
}

function DocSection({
  id, icon: Icon, title, children,
}: {
  id: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="flex items-center gap-3 mb-4 pb-3 border-b-2 border-slate-200">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center shadow-md">
          <Icon size={20} className="text-white" />
        </div>
        <h2 className="text-2xl md:text-3xl font-black text-slate-900">{title}</h2>
      </div>
      <div className="space-y-3 text-slate-700 leading-relaxed">{children}</div>
    </section>
  );
}

type DocStep = { title: string; body: React.ReactNode };

function Steps({ steps }: { steps: DocStep[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-3">
          <div className="flex-shrink-0 w-7 h-7 rounded-full bg-gradient-to-br from-blue-600 to-purple-600 text-white font-black text-xs flex items-center justify-center mt-0.5 shadow">
            {i + 1}
          </div>
          <div>
            <div className="font-bold text-slate-900 text-sm md:text-base mb-0.5">{step.title}</div>
            <div className="text-sm text-slate-600">{step.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Callout({
  type, children,
}: {
  type: "tip" | "warn" | "info";
  children: React.ReactNode;
}) {
  const styles = {
    tip:  { bg: "bg-emerald-50", border: "border-emerald-200", text: "text-emerald-800", icon: Lightbulb,    iconColor: "text-emerald-600" },
    warn: { bg: "bg-amber-50",   border: "border-amber-200",   text: "text-amber-800",   icon: AlertTriangle, iconColor: "text-amber-600" },
    info: { bg: "bg-blue-50",    border: "border-blue-200",    text: "text-blue-800",    icon: Info,          iconColor: "text-blue-600" },
  }[type];
  const Icon = styles.icon;
  return (
    <div className={`flex items-start gap-2.5 ${styles.bg} ${styles.border} ${styles.text} border rounded-xl p-3 text-sm mt-3`}>
      <Icon size={18} className={`${styles.iconColor} flex-shrink-0 mt-0.5`} />
      <div className="flex-1">{children}</div>
    </div>
  );
}
