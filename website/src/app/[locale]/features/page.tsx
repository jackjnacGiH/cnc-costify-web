import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import {
  Sparkles, FileBox, ScanLine, Calculator, FileSpreadsheet, Brain, MessageSquare,
  Database, Zap, Shield, ShieldCheck, Cpu, Globe, Languages, Cloud, Lock, Settings2,
  Layers, Download, RefreshCw, Award, ArrowRight, Check, Wrench, ShoppingCart,
  PaintBucket, Ruler, Clock, Server,
} from "lucide-react";

type Props = { params: Promise<{ locale: string }> };

export default async function FeaturesPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isTh = locale === "th";

  return (
    <>
      <Navbar />

      {/* ── Hero ───────────────────────────────────────────────── */}
      <section className="site-hero pt-16 pb-20 md:pt-24 md:pb-24">
        <div className="site-hero-orb" />

        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="site-eyebrow mb-8">
            <Sparkles size={16} className="text-fuchsia-300" />
            {isTh ? "ฟีเจอร์ทั้งหมด • V6.02" : "All Features • V6.02"}
          </div>

          <h1 className="site-hero-title text-4xl md:text-6xl font-black tracking-tight mb-6">
            {isTh ? "ครบทุกเครื่องมือ " : "Everything you need to "}
            <span className="site-hero-highlight">
              {isTh ? "คำนวณราคา CNC" : "quote CNC parts"}
            </span>
            <br />
            {isTh ? "ในซอฟต์แวร์เดียว" : "in one tool"}
          </h1>

          <p className="site-hero-copy text-lg md:text-xl max-w-3xl mx-auto leading-relaxed">
            {isTh
              ? "ตั้งแต่อ่านไฟล์ STEP/PDF/JPG ไปจนถึง Export Excel — ทุกขั้นตอนทำงานใน CNC Costify AI"
              : "From STEP/PDF/JPG analysis to Excel export — every step happens inside CNC Costify AI"}
          </p>
        </div>
      </section>

      <FeatureSection
        eyebrow={isTh ? "อัปเดตล่าสุด V6.02" : "Latest updates in V6.02"}
        title={isTh ? "จากแบบงานถึงราคาจัดซื้อและไฟล์เสนอราคา" : "From drawings to purchase prices and exported quotes"}
        accentFrom="from-indigo-500" accentTo="to-blue-500"
        items={[
          { icon: Settings2, title: isTh ? "V6.02: Industrial Dual-Tone UI และ Live Theme Switcher" : "V6.02: Industrial Dual-Tone UI & Live Theme Switcher",
            desc: isTh ? "หน้าตา Industrial Dual-Tone UI พร้อมปุ่มสลับธีม (Dual-Tone / Light) ที่แถบบน และหน้าตั้งค่าโฉมใหม่แบบ Sidebar 3 กลุ่ม + แผง 2 โซน โดยคงสูตรคำนวณและ STEP authority เดิมทั้งหมด" : "Industrial Dual-Tone UI with a live Theme Switcher (Dual-Tone / Light) in the top bar plus redesigned 3-group Sidebar & 2-zone Settings panels, preserving all existing formulas and STEP authority.",
            bullets: isTh ? ["สลับธีม Dual-Tone / Light ได้ทันทีและซิงค์ทุกแท็บ", "Sidebar 3 กลุ่มจัดหมวดชัดเจน พร้อมแผงตั้งค่าและตารางสรุป 2 โซน", "คงสูตรคำนวณราคา นโยบายส่วนลด และ STEP authority เดิมครบ"] : ["Instant Dual-Tone / Light switching synced across sub-apps", "3-group Sidebar and 2-zone Settings panel layout", "Preserves all existing pricing formulas and STEP authority"] },
          { icon: FileBox, title: isTh ? "V6.02: รูป STEP รายชิ้นและ Hover 5 เท่า" : "V6.02: per-part STEP thumbnails and 5x hover",
            desc: isTh ? "Multi-Assembly แสดงรูปจาก Geometry STEP ของ Part นั้นใต้ประเภท ไม่ใช้ภาพทั้ง Assembly หรือภาพ PDF มาแทนรูป STEP" : "Multi-Assembly shows each part's actual STEP geometry below Type, rather than substituting the whole assembly or a PDF drawing.",
            bullets: isTh ? ["ชี้รูปใน Multi-Assembly และ PDF/JPG เพื่อขยาย 5 เท่า", "เลื่อนเมาส์ออกภาพขยายหาย ไม่บังการแก้ตารางค้างไว้", "จำกัดภาพให้พอดีหน้าจอหาก 5 เท่าล้นพื้นที่; ไม่เปลี่ยน Copy หรือสูตรราคา"] : ["Hover thumbnails in Multi-Assembly and PDF/JPG for 5x previews", "Mouse leave hides the enlarged preview", "Fit within the viewport when 5x would overflow; Copy and pricing are unchanged"] },
          { icon: ScanLine, title: isTh ? "V6.02: แยก AI อ่านไม่สำเร็จกับวัสดุไม่ระบุเกรด" : "V6.02: distinguish AI failure from an unspecified material grade",
            desc: isTh ? "Drawing No. ว่างได้เมื่อ Part Name หรือชื่อไฟล์จับคู่ STEP อย่างไม่กำกวม ใช้ MATERIAL/Mat’ ที่ระบุชัดเป็นหลักและจับ Aluminium5083 กับ A5083 ที่มีใน Settings" : "An empty Drawing No. can use an unambiguous Part Name or STEP-matching filename. Explicit MATERIAL/Mat’ takes priority, and Aluminium5083 resolves to configured A5083.",
            bullets: isTh ? ["แสดงข้อผิดพลาด AI แยกจากผลการอ่านวัสดุ ไม่สรุปว่าไม่มีเกรดเมื่อ AI อ่านไม่สำเร็จ", "แบบไม่ระบุเกรดวัสดุ: กรุณาเลือกเกรดเอง ไม่เดา Aluminium เป็น A5083/A6061", "ขั้นตอน 4 สีเทาหลังมีคำขอ AI สำเร็จอย่างน้อยหนึ่งครั้ง ไม่ใช่แค่จับคู่ในเครื่อง"] : ["AI read errors are distinct from material results; a failed read does not prove a missing grade", "An unspecified material grade requires manual material selection, not an invented Aluminium alloy", "Step 4 is gray after at least one real AI request succeeds, not local pairing alone"] },
          { icon: ShoppingCart, title: isTh ? "ค้นหาราคา MISUMI จากแถวจัดซื้อ" : "Look up MISUMI purchase prices",
            desc: isTh ? "กดค้นหาเฉพาะรายการผ่านส่วนขยาย Chrome เมื่อรหัสตรงครบและอ่านราคาได้ ระบบเติมราคา/ชิ้นและคำนวณยอดรวมตามจำนวน" : "Search a purchase row through the Chrome extension. An exact code match with a readable price fills unit price and calculates the row total.",
            bullets: isTh ? ["ติดตั้งส่วนขยายแยก พร้อมไฟล์ดาวน์โหลดและคู่มือ", "ไม่พบรหัสหรือราคา: คงข้อมูลเดิมให้ตรวจและกรอกเอง", "ราคาขึ้นกับข้อมูลที่ MISUMI แสดงและจำนวนซื้อ"] : ["Separate extension download and installation guide", "Unsuccessful web lookup preserves existing data", "Price depends on the MISUMI page and order quantity"] },
          { icon: Database, title: isTh ? "Part Library พร้อมรูปและรายละเอียด" : "Visual Part Library picker",
            desc: isTh ? "เลือกรายการจัดซื้อจากคลังในเครื่อง เห็นรูป Part Code, Part Name, ผู้จำหน่าย รายละเอียดและราคา ช่วยตรวจรุ่นก่อนเลือก" : "Choose a purchase item from your local library with images, part code, name, supplier, description and price.",
            bullets: isTh ? ["ค้นหาแล้วเลือก Part ให้ตรงกับงาน", "นำราคาจากคลังมาเติมในรายการ", "เปลี่ยนรายการหรือกำหนดราคาเองได้"] : ["Find and select the correct part", "Fill the row with the library price", "Change selection or enter a manual price"] },
          { icon: FileSpreadsheet, title: isTh ? "Multi-Assembly Excel พร้อมรูป STEP" : "Multi-Assembly Excel with STEP images",
            desc: isTh ? "V6.02 เพิ่มรูป STEP รายชิ้นใน Excel Multi-Assembly ขนาดสูงสุด 81.9 px เท่าหน้าหลัก ซึ่งคง 70% ของ V5.98 โดย PDF/JPG คง 117 px และสูตรราคาไม่เปลี่ยน" : "V6.02 adds actual per-part STEP images to Multi-Assembly Excel at the same compact 81.9 px maximum as Home, whose footprint remains 70% of V5.98. PDF/JPG stays at 117 px; pricing is unchanged.",
            bullets: isTh ? ["ภาพ 3D เฉพาะชิ้นงาน ไม่มีพื้นหลัง Viewer", "Interactive 3D เริ่มที่ Center", "ชีตที่สร้างใหม่อยู่ซ้ายสุดและเปิดชีตนั้นเสมอ; รอบงานเดิมยังบันทึกต่อในชีตเดิม"] : ["3D images contain the part, not the viewer background", "Interactive 3D starts centered", "New sheets are first and active; existing quote sessions keep appending to the same sheet"] },
          { icon: ScanLine, title: isTh ? "PDF/JPG: รูปและ Copy ต่อรายการ" : "PDF/JPG: per-row preview and quote Copy",
            desc: isTh ? "ดูแบบใต้ชื่อไฟล์และกด Copy เพื่อคัดลอกเฉพาะภาพแบบงานกับข้อความใบราคาที่แยกกัน ไม่พิมพ์ข้อความราคาไว้ในรูป ข้อความแก้ไขได้ในแอปที่รองรับและละกระบวนการที่ไม่มีราคา แอปปลายทางเป็นผู้เลือกว่ารับภาพ ข้อความ หรือทั้งสองอย่าง" : "See the drawing below its filename and use Copy for a drawing-only image and separate editable quote text, omitting unpriced processes. Quote text is never printed into the image. The destination app determines whether it accepts image, text, or both.",
            bullets: isTh ? ["ภาพอยู่กับรายการ ไม่ใช่ Preview ใหญ่ด้านบน", "Copy/Excel ใช้ชุดตัวเลขผลคำนวณเดียวกัน", "ตรวจสิ่งที่วางก่อนส่ง; ลองใหม่เฉพาะไฟล์ Error ได้", "checkbox แบบเลือกได้ข้อเดียวใต้ Copy: “ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'” / “ราคาที่เสนอรวม Mat' แล้ว” ซิงค์กับ Copy และหมายเหตุ Excel"] : ["Preview stays with the row, not in a large top panel", "Copy/Excel use the same calculated numeric snapshot", "Review the pasted content; explicitly retry failed files", "Mutually exclusive Material checkboxes below Copy (“ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'” / “ราคาที่เสนอรวม Mat' แล้ว”) synced with Copy and Excel notes"] }
        ]}
      />

      <section className="py-12 bg-slate-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 mb-3">{isTh ? "ฟังก์ชันย่อยที่ช่วยทำงานประจำวัน" : "Everyday tools and options"}</h2>
          <p className="text-slate-600 mb-6">{isTh ? "ดูแต่ละตัวเลือกได้ชัดเจน ตั้งแต่รับไฟล์ ตรวจชิ้นงาน ตั้งราคา จนถึงส่งออก" : "Explore individual options from file input and part review to pricing and export."}</p>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(isTh ? [
              "01 · อัปโหลดไฟล์ STEP/STP", "02 · แสดงชิ้นงาน 3D", "03 · เปลี่ยนมุม ISO / Front / Top / Right", "04 · เริ่มต้น Center พร้อมปุ่ม Center และ Fit",
              "05 · ตรวจปริมาตรชิ้นงานและ Stock", "06 · เลือก Stock สี่เหลี่ยมหรือทรงกระบอก", "07 · เลือกสูตรตามปริมาณตัดออก", "08 · เลือกคิดตามชั่วโมง",
              "09 · กำหนดวัสดุและราคาวัสดุ", "10 · เลือก Coating และราคา", "11 · กำหนด Surface", "12 · กำหนด Wire Cut / EDM",
              "13 · ปรับ Precision Base", "14 · เลือกรวมหรือไม่รวมวัสดุ", "15 · กำหนดจำนวนชิ้น", "16 · ปัดราคาด้วย Round up",
              "17 · ปรับ CNC และ Setup Cost", "18 · คัดลอกผลคำนวณ", "19 · เลือกประเภทผลิต / จัดซื้อ / ไม่คำนวณ", "20 · เปลี่ยนประเภทหลายแถวพร้อมกัน",
              "21 · คำนวณจำนวนต่อชุด × จำนวน Assembly", "22 · ค้นหา MISUMI ตามรหัสในแถว", "23 · เติมราคาต่อชิ้นจากเว็บเมื่อข้อมูลตรง", "24 · คำนวณยอดรวมของรายการจัดซื้อ",
              "25 · เลือก Part Library พร้อมรูป", "26 · ตรวจ Part Code และ Part Name", "27 · ดูผู้จำหน่ายและรายละเอียด Part", "28 · กรอกราคาจัดซื้อเอง",
              "29 · เก็บรูปและประวัติราคาในคลัง", "30 · สำรองและกู้คืนคลัง Part", "31 · ส่งออก CSV สำหรับ MISUMI", "32 · นำเข้าไฟล์ใบราคา MISUMI",
              "33 · วิเคราะห์แบบ PDF/JPG", "34 · ส่งออก Excel พร้อมรูปแบบแนบ", "35 · แยกรอบเสนอราคาเป็นชีต", "36 · แสดงราคาต่อชิ้นและยอดรวมใน Excel"
            ] : [
              "01 · STEP/STP upload", "02 · 3D part viewer", "03 · ISO / Front / Top / Right views", "04 · Centered start, Center and Fit controls",
              "05 · Finished and stock volume", "06 · Box or cylinder stock", "07 · Removed-volume pricing mode", "08 · Hourly pricing mode",
              "09 · Material and material price", "10 · Coating and coating price", "11 · Surface processes", "12 · Wire Cut / EDM",
              "13 · Precision Base", "14 · Include or exclude material", "15 · Part quantity", "16 · Round up prices",
              "17 · CNC and setup adjustments", "18 · Copy calculation results", "19 · Manufacture / Purchase / Ignore types", "20 · Bulk row-type changes",
              "21 · Per-assembly × assembly quantity", "22 · MISUMI row-code search", "23 · Verified web unit-price filling", "24 · Purchase row totals",
              "25 · Visual Part Library picker", "26 · Part code and name review", "27 · Supplier and part details", "28 · Manual purchase price",
              "29 · Library images and price history", "30 · Part Library backup and restore", "31 · MISUMI CSV export", "32 · MISUMI quote-file import",
              "33 · PDF/JPG drawing analysis", "34 · Excel with drawing thumbnails", "35 · Separate sheets per quote session", "36 · Excel unit prices and totals"
            ]).map(item => <li key={item} className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800">{item}</li>)}
          </ol>
          <p className="text-sm text-slate-500 mt-5">{isTh ? "ฟังก์ชันแสดงตามหน้าการทำงานและสิทธิ์ของแพ็กเกจ ค้นหา MISUMI ต้องติดตั้งส่วนขยาย Chrome ส่วน AI ใช้ API Key ของผู้ใช้" : "Availability depends on the workspace and plan. MISUMI search requires the Chrome extension; AI requires your own API key."}</p>
          <div className="flex flex-wrap gap-3 mt-6">
            <Link href={`/${locale}/pricing`} className="rounded-lg bg-blue-600 px-6 py-3 font-bold text-white">{isTh ? "เลือกแพ็กเกจใช้งาน" : "Choose your plan"}</Link>
            <Link href={`/${locale}/download`} className="rounded-lg border border-blue-200 px-6 py-3 font-bold text-blue-700">{isTh ? "ดาวน์โหลดโปรแกรมและส่วนขยาย" : "Download app and extension"}</Link>
          </div>
        </div>
      </section>

      {/* ── Category 1: Input ──────────────────────────────────── */}
      <FeatureSection
        eyebrow={isTh ? "การรับข้อมูลแบบงาน" : "Input Methods"}
        title={isTh ? "อัปโหลดได้ทุกรูปแบบไฟล์" : "Accept any drawing format"}
        accentFrom="from-blue-500"
        accentTo="to-cyan-500"
        items={[
          {
            icon: FileBox,
            title: isTh ? "วิเคราะห์ไฟล์ STEP อัตโนมัติ" : "Automated STEP Analysis",
            desc: isTh
              ? "ลากไฟล์ .step / .stp เข้ามา → ระบบใช้ OpenCASCADE คำนวณปริมาตรชิ้นงานและขนาด Stock อัตโนมัติ"
              : "Drag in .step/.stp → OpenCASCADE engine computes volume and stock size automatically",
            bullets: isTh
              ? ["ปริมาตรแม่นยำระดับวิศวกรรม", "Stock Size เลือก Box หรือ Cylinder ได้", "รองรับไฟล์ขนาดใหญ่ (Solid + Assembly)"]
              : ["Engineering-grade volume accuracy", "Box or Cylinder stock detection", "Handles large files (Solid + Assembly)"],
          },
          {
            icon: ScanLine,
            title: isTh ? "AI อ่านแบบงาน PDF / JPG" : "AI PDF/JPG Drawing Reader",
            desc: isTh
              ? "อัปโหลดแบบงานทีละหลายไฟล์ — AI ดึง Material, Stock Size, Coating, Part No, Drawing No, Tolerance ออกมาให้พร้อมแก้ไขได้"
              : "Upload many drawings at once — AI extracts Material, Stock Size, Coating, Part No, Drawing No, Tolerance (all editable)",
            bullets: isTh
              ? ["Batch upload หลายสิบไฟล์ในครั้งเดียว", "ดึง Part No / Drawing No อัตโนมัติ", "แสดงค่า AI เป็นบาทและ API Key แบบปกปิด", "แก้ไขค่าที่ AI เดาผิดได้ทุกฟิลด์"]
              : ["Batch upload dozens of files at once", "Auto-extract Part No / Drawing No", "AI cost in THB with masked API key", "Edit any AI-guessed value"],
          },
          {
            icon: Settings2,
            title: isTh ? "กรอกแบบ Manual ได้ตลอด" : "Manual Entry Always Available",
            desc: isTh
              ? "ไม่อยากใช้ AI? พิมพ์ Material และ Stock Size เองได้ ใช้งานได้รวดเร็วเหมือนเครื่องคิดเลข"
              : "Don't want AI? Type material and stock size manually — works as fast as a calculator",
            bullets: isTh
              ? ["ใช้กับงาน Repeat Order ได้สะดวก", "ไม่ต้องพึ่งอินเทอร์เน็ตในกรณี Manual", "เก็บเป็น Template ได้"]
              : ["Convenient for repeat orders", "No internet needed for manual mode", "Save as templates"],
          },
        ]}
      />

      {/* ── Category 2: Pricing engine ─────────────────────────── */}
      <FeatureSection
        bg="bg-slate-50"
        eyebrow={isTh ? "เครื่องคำนวณต้นทุน" : "Pricing Engine"}
        title={isTh ? "สูตรการคำนวณระดับวิศวกรอาวุโส" : "Senior-engineer pricing logic"}
        accentFrom="from-emerald-500"
        accentTo="to-teal-500"
        items={[
          {
            icon: Calculator,
            title: isTh ? "คำนวณครบทุกต้นทุน" : "All Cost Components Covered",
            desc: isTh
              ? "เริ่มจากค่าวัสดุจริงและยังไม่รวม Setup จากนั้นเลือกใช้ Material ขั้นต่ำหรือเพิ่ม Setup Cost ได้ทั้งรายแถวและหลายแถว"
              : "Start from actual material cost with Setup excluded, then apply the material minimum or Setup Cost per row or to selected rows",
            bullets: isTh
              ? ["Material ขั้นต่ำจะไม่ลดราคาที่คำนวณจริง", "Setup Cost คิดหนึ่งครั้งต่อ Part แล้วหารตามจำนวน", "คลิกซ้ำเพื่อถอดค่าที่เพิ่มได้ทันที"]
              : ["The material minimum never lowers a higher actual cost", "Setup is charged once per Part and amortized by quantity", "Click again to remove an applied option immediately"],
          },
          {
            icon: ShieldCheck,
            title: isTh ? "Shared Discount Policy + Quote Integrity" : "Shared Discount Policy + Quote Integrity",
            desc: isTh
              ? "Main, PDF/JPG และ Multi-Assembly ใช้กติกาส่วนลด CNC ตามจำนวนชุดเดียวกัน พร้อมแสดง Base, Saving, Net, Price Floor และ Policy Version"
              : "Main, PDF/JPG, and Multi-Assembly share one CNC quantity-discount policy with visible base, savings, net, price floor, and policy version",
            bullets: isTh
              ? ["QTY 2–4 ลด 2%, 5–9 ลด 4%, 10–24 ลด 6%, 25–49 ลด 8%, 50+ ลด 10%", "Multi-Assembly ใช้ส่วนลดมูลค่าสูง +10% อัตโนมัติเมื่อเข้าเงื่อนไข และรวมไม่เกิน 20%", "Multi-Assembly คิด QTY จริง = จำนวนต่อ Assembly × จำนวน Assembly ที่สั่ง", "เปลี่ยนแถวที่เลือกเป็น ผลิต / จัดซื้อ / ไม่คำนวณพร้อมกัน แล้วราคาและยอดรวมอัปเดตทันที"]
              : ["QTY 2–4: 2%, 5–9: 4%, 10–24: 6%, 25–49: 8%, 50+: 10%", "Multi-Assembly automatically applies the eligible high-value +10%; combined discount is capped at 20%", "Multi-Assembly prices effective QTY as qty per assembly × assembly order qty", "Bulk-change selected rows to Manufacture / Purchase / Ignore and refresh prices and totals immediately"],
          },
          {
            icon: Layers,
            title: isTh ? "Precision ตามรายละเอียดของแต่ละชิ้น" : "Per-part Precision Base",
            desc: isTh
              ? "เริ่ม ×1.0 และเลือก ×1.5, ×2.0, ×2.5, ×3.0 หรือ ×3.5 ตามหลักฐาน Tolerance ในแบบ ให้ Engineer ตรวจระดับก่อนใช้ราคา"
              : "Start at ×1.0 and select ×1.5, ×2.0, ×2.5, ×3.0 or ×3.5 from drawing-tolerance evidence. An engineer should review the level before quoting",
            bullets: isTh
              ? ["ตั้งค่า Default Precision Base ได้", "ปรับเฉพาะแถวต่อชิ้นงานในหน้า PDF/JPG", "Multiplier โปร่งใส คำนวณตามสูตรที่ระบุ"]
              : ["Set default Precision Base", "Per-row override on PDF/JPG page", "Transparent multiplier — formula-based"],
          },
          {
            icon: Database,
            title: isTh ? "ฐานข้อมูลวัสดุ 100+ รายการ" : "100+ Material Database",
            desc: isTh
              ? "Pre-loaded ตั้งแต่เหล็กก่อสร้าง สแตนเลส อลูมิเนียม ทองเหลือง พลาสติก พร้อม Density และราคามาตรฐาน — แก้ไขเพิ่มเองได้"
              : "Pre-loaded with steel, stainless, aluminum, brass, plastics — including density and standard pricing — fully editable",
            bullets: isTh
              ? ["จัดกลุ่ม Easy / Medium / Hard / Very Hard / Extremely Hard", "บันทึก/Restore Backup การตั้งค่าได้", "เพิ่มวัสดุใหม่ได้ไม่จำกัด"]
              : ["Grouped Easy / Medium / Hard / Very Hard / Extremely Hard", "Backup/Restore settings", "Add unlimited custom materials"],
          },
          {
            icon: PaintBucket,
            title: isTh ? "Coating CRUD แบบเต็มรูปแบบ" : "Full Coating CRUD",
            desc: isTh
              ? "เพิ่ม / แก้ไข / ลบ รายการ Coating ได้เอง พร้อมตั้งราคาต่อตารางนิ้วหรือต่อกิโลกรัม"
              : "Add / edit / delete coating items with pricing per sq.inch or per kg",
            bullets: isTh
              ? ["รวมถึง Anodize, Hard Chrome, Zinc, Painting, Hardening", "เปลี่ยนชื่อ migrate ราคาเดิมอัตโนมัติ", "Sync กับหน้า PDF/JPG ทันที"]
              : ["Includes Anodize, Hard Chrome, Zinc, Painting, Hardening", "Rename auto-migrates existing prices", "Real-time sync with PDF/JPG page"],
          },
        ]}
      />

      {/* ── Category 3: AI ─────────────────────────────────────── */}
      <FeatureSection
        eyebrow={isTh ? "ปัญญาประดิษฐ์" : "AI Capabilities"}
        title={isTh ? "เลือก AI Provider และ Model ของคุณเอง" : "Choose your AI provider and model"}
        accentFrom="from-purple-500"
        accentTo="to-pink-500"
        items={[
          {
            icon: Brain,
            title: isTh ? "Multi-AI Engine" : "Multi-AI Engine",
            desc: isTh
              ? "เลือก Gemini, OpenRouter หรือ OpenAI และ Model ใน Settings ทุกคำขอใช้ค่าที่บันทึกไว้ ไม่สลับ Provider หรือ Model อัตโนมัติเมื่อผิดพลาด"
              : "Select Gemini, OpenRouter or OpenAI and its model in Settings. Each request uses your saved choice; failures never automatically switch provider or model",
            bullets: isTh
              ? ["API Key ของผู้ใช้ ตั้งภายหลังและไม่ฝังในตัวติดตั้ง", "Gemini ลองคีย์ที่ตั้งไว้ได้ภายใน Provider/Model เดิม", "Gemini อ่านแบบรอสูงสุด 180 วินาที; PDF/JPG ลองใหม่เฉพาะไฟล์ Error โดยคงผลสำเร็จ", "การลองใหม่อาจมีค่า AI เพิ่มกับบัญชีเจ้าของคีย์"]
              : ["Bring your own key after installation; no personal keys are embedded", "Gemini may try configured keys within the same provider/model", "Gemini drawing timeout is up to 180 seconds; explicitly retry PDF/JPG errors while preserving successes", "A retry may incur AI usage on the key owner's account"],
          },
          {
            icon: ScanLine,
            title: isTh ? "AI อ่าน Drawing แบบไม่ทับตาราง" : "Non-Destructive Drawing AI",
            desc: isTh
              ? "ใน Multi-Assembly AI อ่าน PDF ที่จับคู่ไว้ทีละ Part แล้วเติม Material, Stock, Precision และ Process ลงแถวเดิม โดยยึด Finished Geometry และจำนวน Occurrence จาก STEP พร้อมคำนวณ Removal ใหม่จาก Stock ที่ตรวจผ่าน"
              : "In Multi-Assembly, AI enriches each paired PDF row with material, stock, precision and processes while STEP finished geometry and occurrence quantity remain authoritative; removal is recalculated from validated stock",
            bullets: isTh
              ? ["Finished Volume, Surface Area และจำนวน STEP เป็น Source of Truth", "PDF/BOM เติม Material, Stock, Precision, Coating, Surface และ Wire Cut / EDM", "Stock จากแบบต้องครอบชิ้นงาน STEP ทุกมิติ ไม่ใช่ดูปริมาตรอย่างเดียว", "คำนวณ Removal และเวลา CNC ใหม่จาก Drawing Stock − STEP Finished Volume", "บันทึก Tolerance, GD&T, Fit, Datum และ Surface finish ในหมายเหตุ"]
              : ["STEP finished volume, surface area, and quantity are the source of truth", "PDF/BOM enriches material, stock, precision, coating, surface, and Wire Cut / EDM", "Drawing stock must contain STEP dimensions, not merely exceed its volume", "Removal and CNC time are recalculated from drawing stock minus STEP finished volume", "Records tolerance, GD&T, fit, datum, and surface-finish evidence"],
          },
          {
            icon: MessageSquare,
            title: isTh ? "AI Chat ปรึกษาวัสดุ" : "AI Material Chat",
            desc: isTh
              ? "ปรึกษาเรื่อง Density, Spec วัสดุ, การชุบแข็ง, Tolerance และงานผลิตผ่าน Provider/Model ที่ตั้งไว้ เวลาและค่า AI ขึ้นกับบริการและคำถาม"
              : "Ask about density, material specs, hardening, tolerance and manufacturing through your configured provider/model. Response time and AI cost depend on the service and question",
            bullets: isTh
              ? ["รองรับภาษาไทย/อังกฤษ", "ใช้ Provider/Model ที่บันทึกไว้", "ใช้ API Key และโควตา AI ของผู้ใช้เอง ตรวจคำตอบก่อนนำไปผลิต"]
              : ["Thai/English supported", "Uses the saved provider/model", "Uses your own key and AI quota; verify answers before manufacturing"],
          },
          {
            icon: Cpu,
            title: isTh ? "Engine แสดงผลโปร่งใส" : "Transparent Engine Display",
            desc: isTh
              ? "แต่ละไฟล์แสดง Badge ว่าใช้ AI ตัวไหนวิเคราะห์ พร้อมต้นทุน Token เป็นบาท ตรวจสอบได้ทุกครั้ง"
              : "Each file shows a badge of which AI processed it, plus token cost in THB — fully auditable",
            bullets: isTh
              ? ["แยก Gemini / OpenRouter / OpenAI ชัดเจน", "บอก Model ที่ใช้และ Key แบบปกปิด", "บอก Token เข้า/ออกและค่า AI เป็นบาท โดยระบุยอดประมาณการเมื่อไม่มี cost จาก Provider"]
              : ["Gemini / OpenRouter / OpenAI clearly labeled", "Shows the model and masked key", "Input/output tokens and THB cost, marked estimated when the provider reports no cost"],
          },
        ]}
      />

      {/* ── Category 4: Output & Integration ───────────────────── */}
      <FeatureSection
        bg="bg-slate-50"
        eyebrow={isTh ? "การส่งออกและเชื่อมต่อ" : "Output & Integration"}
        title={isTh ? "ส่งต่องานได้ทันที" : "Hand off your work instantly"}
        accentFrom="from-amber-500"
        accentTo="to-orange-500"
        items={[
          {
            icon: FileSpreadsheet,
            title: isTh ? "Export Excel พร้อมใช้งานจริง" : "Production-Ready Excel Export",
            desc: isTh
              ? "ส่งออกแถวที่เลือกพร้อมรูปแบบ ราคาและยอดรวม หน้าหลักบันทึก STEP ต่อในชีตรอบงานเดียวกัน และกดเริ่มใหม่เพื่อเริ่มรอบเสนอราคาใหม่"
              : "Export selected rows with drawings, prices and totals. Home appends STEP saves to the current quote-round sheet; Start New begins a new quote round",
            bullets: isTh
              ? ["เลือก path ไฟล์ Excel ปลายทางได้", "รูปใหม่หน้าหลัก 70% ของ V5.98; PDF/JPG คง 1.5 เท่าของ V5.95", "ไม่ย่อรูป/แถวเก่า และคงคอลัมน์กว้างเดิมถ้ามีรูปใหญ่ในชีตแล้ว", "PDF/JPG ส่งออก 14 คอลัมน์: ข้อมูล 13 คอลัมน์และรูปแบบงาน 1 คอลัมน์ คงไฟล์ ชื่องาน Part No. และ Drawing No. สำหรับติดตามงาน", "Multi-Assembly ส่งออก 12 คอลัมน์: ข้อมูล 11 คอลัมน์และรูป STEP 1 คอลัมน์", "ทั้งสองหน้ารวม CNC สุทธิ + Setup + Coating + Surface + Wire Cut/EDM ใน CNC+Process และเขียน Process ที่รวมแล้วในหมายเหตุ"]
              : ["Pick the destination Excel file path", "New Home images are 70% of V5.98; PDF/JPG retains 1.5x the V5.95 dimensions", "Old images/rows are not resized; an existing wider image column is kept when large images are present", "PDF/JPG exports 14 columns: 13 data columns plus one drawing image column, retaining file, part name, part number, and drawing number for traceability", "Multi-Assembly exports 12 columns: 11 data columns plus one STEP image column", "Both workflows combine net CNC, setup, coating, surface, and Wire Cut/EDM into CNC+Process and list included processes in notes"],
          },
          {
            icon: ShoppingCart,
            title: isTh ? "MISUMI Quote Connector" : "MISUMI Quote Connector",
            desc: isTh
              ? "ส่งออกรายการ Purchase ที่เลือกทั้งหมดเป็น CSV ไปเทียบราคากับ MISUMI แล้วนำไฟล์ราคากลับมาเติมในตารางอย่างปลอดภัย โดยผูกราคากับ Part No., QTY จริง และไฟล์ต้นทาง โดยไม่เก็บรหัสผ่านและไม่ scrape เว็บไซต์"
              : "Export selected Purchase rows as CSV for MISUMI quoting, then safely bind returned prices to exact part number, effective quantity, and source evidence without storing credentials or scraping the website",
            bullets: isTh
              ? ["ใช้ MISUMI Part No. แบบ exact เท่านั้น ไม่เดาจากชื่อที่คลุมเครือ", "ส่งออก CSV: Part Number + Effective Quantity", "นำเข้าใบเสนอราคา MISUMI PDF หรือ .xlsx/.xlsm/.csv", "QTY หรือ Part No. เปลี่ยนแล้วล้างราคานำเข้าเดิมอัตโนมัติ", "เก็บหน้า/รายการ แหล่งราคา เวลาตรวจสอบ และ Price Fingerprint"]
              : ["Requires an exact MISUMI part number instead of guessing from ambiguous names", "CSV export: Part Number + Effective Quantity", "Import official MISUMI PDF or .xlsx/.xlsm/.csv quotes", "Changing QTY or part number automatically invalidates the prior imported price", "Records page/item, price source, checked time, and price fingerprint"],
          },
          {
            icon: Download,
            title: isTh ? "บันทึก / กู้คืนการตั้งค่า" : "Backup / Restore Settings",
            desc: isTh
              ? "Backup ตั้งค่าทั้งหมด (Material, Coating, Process Prices, Start Prices) เป็นไฟล์ JSON — ย้ายเครื่องหรือแชร์กับทีมได้"
              : "Backup all settings (Material, Coating, Process, Start Prices) as JSON — move between machines or share with team",
            bullets: isTh
              ? ["ไฟล์ JSON สำหรับชุดค่าราคาและวัสดุ", "Backup ก่อน Restore; ตรวจโครงสร้างและตัวเลขก่อนแทนค่า", "ไม่แชร์ API Key หรือข้อมูลลับกับทีม; คีย์ตั้งแยกภายหลัง"]
              : ["JSON pricing/material settings", "Back up before restore; validate structure and numeric values before replacement", "Never share keys or secrets; configure personal API keys separately"],
          },
        ]}
      />

      {/* ── Category 5: Platform / Security ───────────────────── */}
      <FeatureSection
        eyebrow={isTh ? "แพลตฟอร์มและความปลอดภัย" : "Platform & Security"}
        title={isTh ? "ติดตั้งบนเครื่องคุณ ข้อมูลปลอดภัย" : "Installed locally, your data stays private"}
        accentFrom="from-slate-700"
        accentTo="to-slate-900"
        items={[
          {
            icon: Lock,
            title: isTh ? "Desktop App ทำงาน Local" : "Local Desktop Application",
            desc: isTh
              ? "Geometry STEP และสูตรคำนวณทำในเครื่อง เมื่อใช้ AI ภาพ/PDF ที่จำเป็นและ Prompt จะถูกส่งไป Provider ที่คุณเลือก ตรวจสิทธิ์แชร์แบบลูกค้าก่อนใช้"
              : "STEP geometry and pricing formulas run locally. AI sends the required drawing image/PDF and prompt to your selected provider; check permission to share customer drawings first",
            bullets: isTh
              ? ["ไม่ส่ง STEP ไปบริการ AI เพื่อวัด Geometry", "การใช้ AI ต้องออนไลน์; Offline ตามสิทธิ์ Yearly/Lifetime", "Hardware ID ผูกสิทธิ์ใช้งานกับเครื่อง"]
              : ["STEP geometry measurement does not require an AI upload", "AI requires internet; offline access follows Yearly/Lifetime rights", "Hardware ID binds access to the device"],
          },
          {
            icon: Shield,
            title: isTh ? "ระบบ License Ed25519" : "Ed25519 License System",
            desc: isTh
              ? "Yearly/Lifetime ใช้ license.dat ลงลายเซ็น Ed25519 สำหรับเครื่องที่ผูกไว้ ส่วน Free/Monthly ยืนยันบัญชีเว็บไซต์และโควตาแบบออนไลน์"
              : "Yearly/Lifetime use an Ed25519-signed license.dat bound to the device. Free/Monthly validate website account access and quota online",
            bullets: isTh
              ? ["1 License = 1 เครื่อง", "อายุสิทธิ์และ Grace ตามไฟล์สิทธิ์ที่ออกจริง", "การตรวจออนไลน์ผิดพลาดคงงานไว้เพื่อยืนยันตัวตนใหม่ ไม่ถือว่าอนุญาต AI ออฟไลน์"]
              : ["1 license = 1 device", "Validity and grace follow the issued license", "Online verification errors preserve work for reauthentication; they do not enable offline AI"],
          },
          {
            icon: Languages,
            title: isTh ? "รองรับ 2 ภาษา (TH/EN)" : "Bilingual (Thai/English)",
            desc: isTh
              ? "สลับ TH ↔ EN ได้ทันทีในแอปและเว็บไซต์ — ทุก label, error message, ผลลัพธ์การคำนวณ"
              : "Switch TH ↔ EN instantly in app & website — every label, error, calculation result",
            bullets: isTh
              ? ["บันทึกภาษาที่เลือกไว้", "AI Chat ตอบในภาษาที่ถาม", "Excel Export ใช้ภาษาที่เลือก"]
              : ["Remembers your language choice", "AI Chat replies in your language", "Excel export uses chosen language"],
          },
          {
            icon: RefreshCw,
            title: isTh ? "ติดตั้งอัปเดตเมื่อคุณพร้อม" : "Install updates when ready",
            desc: isTh
              ? "ดาวน์โหลดตัวติดตั้งรุ่นที่เผยแพร่จากเว็บไซต์แล้วติดตั้งเอง ระบบยังไม่ติดตั้งอัปเดตอัตโนมัติ ตรวจหมายเลขรุ่นและคู่มือก่อนใช้งาน"
              : "Download a published installer from the website and install it yourself. Updates are not installed automatically; check the version and guide before use",
            bullets: isTh
              ? ["Free upgrade ภายในเวอร์ชันใหญ่เดียวกัน", "Changelog แจ้งทุกการเปลี่ยนแปลง", "ไม่บังคับอัปเดต ใช้เวอร์ชันเดิมต่อได้"]
              : ["Free upgrade within same major version", "Changelog for every release", "No forced updates"],
          },
        ]}
      />

      {/* ── Comparison Table ───────────────────────────────────── */}
      <section className="bg-gradient-to-b from-white to-slate-50 py-16 md:py-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-black text-slate-900 mb-4">
              {isTh ? "เทียบกับวิธีเดิม" : "Compared to Traditional"}
            </h2>
            <p className="text-slate-600 max-w-2xl mx-auto">
              {isTh ? "เห็นความแตกต่างชัดเจนใน 6 มิติหลัก" : "Six clear differences"}
            </p>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="grid grid-cols-3 bg-gradient-to-r from-slate-100 to-slate-50 border-b border-slate-200">
              <div className="p-4 font-black text-slate-900 text-sm md:text-base">{isTh ? "หัวข้อ" : "Aspect"}</div>
              <div className="p-4 font-black text-rose-600 text-sm md:text-base text-center border-l border-slate-200">{isTh ? "วิธีเดิม" : "Old Way"}</div>
              <div className="p-4 font-black text-emerald-600 text-sm md:text-base text-center border-l border-slate-200">CNC Costify AI</div>
            </div>
            {[
              { aspect: isTh ? "เวลาคำนวณ / ใบ" : "Time per quote",         old: isTh ? "เปิดแบบและคีย์ข้อมูลเอง" : "Review and enter manually", ours: isTh ? "ช่วยอ่านและคำนวณตามไฟล์จริง" : "Assisted extraction and calculation" },
              { aspect: isTh ? "ความแม่นยำ" : "Accuracy",                   old: isTh ? "ขึ้นอยู่กับคน" : "Depends on person", ours: isTh ? "สูตรเดียวทุกครั้ง" : "Same formula every time" },
              { aspect: isTh ? "ไฟล์ STEP" : "STEP files",                   old: isTh ? "เปิดด้วย CAD แล้ววัดเอง" : "Open CAD + measure manually", ours: isTh ? "Auto ด้วย OpenCASCADE" : "Auto via OpenCASCADE" },
              { aspect: isTh ? "อ่านแบบ PDF/JPG" : "Read PDF/JPG drawings", old: isTh ? "ต้องอ่านเอง" : "Read manually",          ours: isTh ? "AI ดึงข้อมูลให้" : "AI extracts data" },
              { aspect: isTh ? "ฐานข้อมูลวัสดุ" : "Material database",      old: isTh ? "Excel + ความจำ" : "Excel + memory",      ours: isTh ? "100+ พร้อม Density" : "100+ with density" },
              { aspect: isTh ? "บันทึกผลลัพธ์" : "Save results",            old: isTh ? "Copy ใส่ Excel เอง" : "Copy/paste to Excel", ours: isTh ? "Auto Export Format ครบ" : "Auto export, formatted" },
            ].map((row, i) => (
              <div key={i} className={`grid grid-cols-3 border-b border-slate-100 last:border-b-0 ${i % 2 === 0 ? "bg-white" : "bg-slate-50/50"}`}>
                <div className="p-4 font-bold text-slate-700 text-xs md:text-sm">{row.aspect}</div>
                <div className="p-4 text-rose-700 text-xs md:text-sm text-center border-l border-slate-100 line-through opacity-70">{row.old}</div>
                <div className="p-4 text-emerald-700 font-bold text-xs md:text-sm text-center border-l border-slate-100 flex items-center justify-center gap-1">
                  <Check size={14} className="text-emerald-500 flex-shrink-0" />
                  <span>{row.ours}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Tech Specs ─────────────────────────────────────────── */}
      <section className="bg-white py-16 md:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-black text-slate-900 mb-4">
              {isTh ? "รายละเอียดทางเทคนิค" : "Technical Specs"}
            </h2>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { icon: Server,   label: isTh ? "OS" : "Operating System",     value: "Windows 10 / 11 (64-bit)" },
              { icon: Cpu,      label: "RAM",                                 value: isTh ? "ขั้นต่ำ 4 GB" : "4 GB minimum" },
              { icon: Download, label: isTh ? "ขนาดไฟล์ติดตั้ง" : "Installer size", value: "ตรวจขนาดที่ดาวน์โหลด / Check download size" },
              { icon: Cloud,    label: isTh ? "การเชื่อมต่อ" : "Connectivity", value: isTh ? "AI ออนไลน์; Offline ตามสิทธิ์" : "AI online; licensed offline access" },
              { icon: Wrench,   label: isTh ? "เทคโนโลยีหลัก" : "Core Tech",   value: "Electron + Python + OCC" },
              { icon: Brain,    label: isTh ? "AI Provider" : "AI Provider",  value: "Gemini / OpenRouter / OpenAI" },
              { icon: Ruler,    label: isTh ? "หน่วยที่รองรับ" : "Units",     value: "mm, mm³, in², kg" },
              { icon: Globe,    label: isTh ? "ภาษา" : "Languages",            value: "ไทย / English" },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="bg-slate-50 rounded-2xl p-5 border border-slate-200 hover:bg-white hover:shadow-md transition-all">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-slate-700 to-slate-900 flex items-center justify-center">
                    <Icon size={16} className="text-white" />
                  </div>
                  <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">{label}</div>
                </div>
                <div className="text-sm font-black text-slate-900">{value}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ────────────────────────────────────────────────── */}
      <section className="bg-gradient-to-br from-blue-50 via-purple-50 to-pink-50 py-16 md:py-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl md:text-4xl font-black text-slate-900 mb-4">
            {isTh ? "พร้อมลองทุกฟีเจอร์แล้วใช่ไหม?" : "Ready to try every feature?"}
          </h2>
          <p className="text-lg text-slate-600 mb-8 max-w-2xl mx-auto">
            {isTh ? "ทดลอง STEP ฟรี 15 ไฟล์/เดือน — ใช้วันเดียวครบ 15 ไฟล์ก็ได้" : "Try 15 STEP files/month — use all 15 in one day if needed"}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href={`/${locale}/download`}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30 hover:shadow-xl hover:scale-105 transition-all"
            >
              {isTh ? "ดาวน์โหลดทดลองฟรี" : "Download Free Trial"}
              <ArrowRight size={18} />
            </Link>
            <Link
              href={`/${locale}/pricing`}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-white hover:bg-slate-50 text-slate-700 font-bold rounded-xl border border-slate-300 shadow-sm hover:shadow transition-all"
            >
              {isTh ? "ดูราคาและแพ็กเกจ" : "View Pricing"}
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </>
  );
}

/* ── Reusable section component ───────────────────────────────────── */
type FeatureItem = {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  desc: string;
  bullets: string[];
};

function FeatureSection({
  eyebrow, title, items, accentFrom, accentTo, bg = "bg-white",
}: {
  eyebrow: string;
  title: string;
  items: FeatureItem[];
  accentFrom: string;
  accentTo: string;
  bg?: string;
}) {
  return (
    <section className={`${bg} py-16 md:py-20`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <div className={`inline-block px-3 py-1 rounded-full bg-gradient-to-r ${accentFrom} ${accentTo} text-white text-xs font-black uppercase tracking-wider mb-3`}>
            {eyebrow}
          </div>
          <h2 className="text-3xl md:text-4xl font-black text-slate-900">
            {title}
          </h2>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 lg:gap-6">
          {items.map(({ icon: Icon, title: itemTitle, desc, bullets }) => (
            <div key={itemTitle} className="group bg-white rounded-2xl p-6 border border-slate-200 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all">
              <div className={`inline-flex w-12 h-12 rounded-xl bg-gradient-to-br ${accentFrom} ${accentTo} items-center justify-center mb-4 shadow-md group-hover:scale-110 transition-transform`}>
                <Icon size={22} className="text-white" />
              </div>
              <h3 className="text-lg font-black text-slate-900 mb-2">{itemTitle}</h3>
              <p className="text-sm text-slate-600 mb-4 leading-relaxed">{desc}</p>
              <ul className="space-y-1.5 text-sm text-slate-700">
                {bullets.map((b, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <Check size={14} className="text-emerald-500 mt-0.5 flex-shrink-0" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
