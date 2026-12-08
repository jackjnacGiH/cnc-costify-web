import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { FileText, ShieldCheck, KeyRound, CreditCard, AlertTriangle, Mail } from "lucide-react";

type Props = { params: Promise<{ locale: string }> };

export default async function TermsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isTh = locale === "th";

  const cards = [
    {
      icon: KeyRound,
      title: isTh ? "1. สิทธิ์การใช้งานและการผูกอุปกรณ์" : "1. Licensing & Hardware Binding",
      body: isTh
        ? "สิทธิ์การใช้งาน CNC Costify AI แบบ Yearly และ Lifetime ผูกกับ Hardware ID แบบ 1 สิทธิ์ต่อ 1 เครื่อง ห้ามทำซ้ำ แจกจ่าย หรือดัดแปลงไฟล์สิทธิ์การใช้งาน หากจำเป็นต้องย้ายเครื่องกรุณาติดต่อทีมงานโดยตรง"
        : "Yearly and Lifetime offline licenses are bound 1:1 to a single device Hardware ID. Redistribution or tampering with license files is prohibited. Contact our support team if you need to transfer a license to a replacement machine.",
    },
    {
      icon: ShieldCheck,
      title: isTh ? "2. แพ็กเกจและโควตาการใช้งาน" : "2. Plans, Quotas & BYOK AI Policy",
      body: isTh
        ? "แพ็กเกจ Free ใช้งานไฟล์ STEP ได้ 15 ไฟล์ต่อเดือนตามปฏิทินไทย และต้องเชื่อมต่ออินเทอร์เน็ต แพ็กเกจ Monthly ใช้งานได้ 30 ไฟล์ต่อวัน (30 วัน) ส่วนแพ็กเกจ Yearly (455 วัน) และ Lifetime ใช้งานได้ไม่จำกัดแบบออฟไลน์ ทุกแพ็กเกจใช้ API Key ของผู้ใช้งานเอง (BYOK)"
        : "The Free plan includes 15 STEP files per Bangkok calendar month and requires an active internet connection. Monthly includes 30 files/day for 30 days. Yearly (455 days) and Lifetime allow unlimited offline desktop usage. All plans use your own AI provider API keys (BYOK).",
    },
    {
      icon: CreditCard,
      title: isTh ? "3. การชำระเงินและการเปิดสิทธิ์" : "3. Payments & Activation",
      body: isTh
        ? "การอัปเกรดแพ็กเกจจะเปิดสิทธิ์และออกไฟล์ license.dat (สำหรับ Yearly/Lifetime) หลังจากผู้ดูแลตรวจสอบหลักฐานการชำระเงินเรียบร้อยแล้ว ค่าบริการไม่รวมค่า API ของผู้ให้บริการ AI ภายนอกที่ผู้ใช้เชื่อมต่อเอง"
        : "Plan upgrades and offline license.dat issuance are activated after payment verification by our team. Subscription fees do not include third-party AI API charges incurred under your own API keys.",
    },
    {
      icon: AlertTriangle,
      title: isTh ? "4. ขอบเขตความรับผิดชอบด้านการประเมินราคา" : "4. Quotation Responsibility",
      body: isTh
        ? "ผลลัพธ์จากซอฟต์แวร์และการวิเคราะห์ด้วย AI เป็นเครื่องมือช่วยประเมินต้นทุนเบื้องต้น ผู้ใช้งานและวิศวกรควรตรวจสอบเกรดวัสดุ ขนาด Stock ค่า Tolerance และราคาก่อนส่งใบเสนอราคาจริงให้ลูกค้าทุกครั้ง"
        : "Software calculations and AI drawing extraction are engineering decision-support tools. Engineers and estimators remain responsible for reviewing material grades, stock sizes, tolerances, and final quoted prices prior to customer submission.",
    },
  ];

  return (
    <>
      <Navbar />
      <section className="site-hero pt-16 pb-12 md:pt-24 md:pb-16">
        <div className="site-hero-orb" />
        <div className="relative max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="site-eyebrow mb-6">
            <FileText size={16} className="text-blue-300" />
            {isTh ? "ข้อกำหนดและเงื่อนไขการใช้งาน" : "Terms of Service"}
          </div>
          <h1 className="site-hero-title text-3xl md:text-5xl font-black tracking-tight mb-4">
            {isTh ? "เงื่อนไขการใช้บริการ " : "Terms of "}
            <span className="site-hero-highlight">CNC Costify AI</span>
          </h1>
          <p className="site-hero-copy text-base md:text-lg max-w-2xl mx-auto">
            {isTh
              ? "บริษัท เจ แนค (ประเทศไทย) จำกัด — สรุปเงื่อนไขสำคัญเกี่ยวกับสิทธิ์การใช้งาน แพ็กเกจ และการประเมินราคา"
              : "J Nac (Thailand) Co., Ltd. — Key terms covering software licensing, quotas, payments, and quotation responsibility."}
          </p>
        </div>
      </section>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <section
              key={card.title}
              className="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm"
            >
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
                  <Icon size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 mb-2">{card.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed">{card.body}</p>
                </div>
              </div>
            </section>
          );
        })}

        <section className="rounded-2xl bg-slate-900 text-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Mail size={20} className="text-blue-400 flex-shrink-0 mt-0.5" />
            <div>
              <h2 className="font-bold text-white text-base">
                {isTh ? "มีคำถามเกี่ยวกับเงื่อนไขการใช้งาน?" : "Questions about these terms?"}
              </h2>
              <p className="text-sm text-slate-400">
                {isTh
                  ? "ติดต่อ info@cnccostify.cloud หรืออ่านนโยบายความเป็นส่วนตัวเพิ่มเติม"
                  : "Contact info@cnccostify.cloud or review our Privacy Policy."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href={`/${locale}/privacy`}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-white transition"
            >
              {isTh ? "นโยบายความเป็นส่วนตัว" : "Privacy Policy"}
            </Link>
            <Link
              href={`/${locale}/contact`}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white transition"
            >
              {isTh ? "ติดต่อเรา" : "Contact Us"}
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
