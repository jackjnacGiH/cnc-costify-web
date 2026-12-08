"use client";

import { DraftingCompass, Grid3X3, Ruler } from "lucide-react";

export type GeneralTab = "linear" | "edges" | "geometric";

const generalTabs = [
  { id: "linear", th: "Linear", en: "Linear", icon: Ruler },
  { id: "edges", th: "ขอบและมุม", en: "Edges & angles", icon: DraftingCompass },
  { id: "geometric", th: "Geometric", en: "Geometric", icon: Grid3X3 },
] as const;

const edgeRows = [
  { range: "0.5–3", f: 0.2, m: 0.2, c: 0.4, v: 0.4 },
  { range: "3–6", f: 0.5, m: 0.5, c: 1, v: 1 },
  { range: ">6", f: 1, m: 1, c: 2, v: 2 },
] as const;

const angularRows = [
  { range: "≤10", f: "±1°", m: "±1°", c: "±1°30′", v: "±3°" },
  { range: ">10–50", f: "±0°30′", m: "±0°30′", c: "±1°", v: "±2°" },
  { range: ">50–120", f: "±0°20′", m: "±0°20′", c: "±0°30′", v: "±1°" },
  { range: ">120–400", f: "±0°10′", m: "±0°10′", c: "±0°15′", v: "±0°30′" },
  { range: ">400", f: "±0°5′", m: "±0°5′", c: "±0°10′", v: "±0°20′" },
] as const;

const flatnessRows = [
  { range: "≤10", H: 0.02, K: 0.05, L: 0.1 },
  { range: ">10–30", H: 0.05, K: 0.1, L: 0.2 },
  { range: ">30–100", H: 0.1, K: 0.2, L: 0.4 },
  { range: ">100–300", H: 0.2, K: 0.4, L: 0.8 },
  { range: ">300–1000", H: 0.3, K: 0.6, L: 1.2 },
  { range: ">1000–3000", H: 0.4, K: 0.8, L: 1.6 },
] as const;

const perpendicularityRows = [
  { range: "≤100", H: 0.2, K: 0.4, L: 0.6 },
  { range: ">100–300", H: 0.3, K: 0.6, L: 1 },
  { range: ">300–1000", H: 0.4, K: 0.8, L: 1.5 },
  { range: ">1000–3000", H: 0.5, K: 1, L: 2 },
] as const;

const symmetryRows = [
  { range: "≤100", H: 0.5, K: 0.6, L: 0.6 },
  { range: ">100–300", H: 0.5, K: 0.6, L: 1 },
  { range: ">300–1000", H: 0.5, K: 0.8, L: 1.5 },
  { range: ">1000–3000", H: 0.5, K: 1, L: 2 },
] as const;

const tableHeadClass = "border-b border-slate-200 bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500";
const tableCellClass = "border-b border-slate-100 px-3 py-2.5";

export function GeneralTabs({ value, onChange, th }: { value: GeneralTab; onChange: (tab: GeneralTab) => void; th: boolean }) {
  return <div className="mb-5 flex gap-2 overflow-x-auto rounded-2xl border border-blue-100 bg-white p-1.5 shadow-sm" role="tablist" aria-label={th ? "หมวดพิกัดทั่วไป" : "General tolerance sections"}>
    {generalTabs.map((tab) => {
      const Icon = tab.icon;
      return <button type="button" role="tab" aria-selected={value === tab.id} key={tab.id} onClick={() => onChange(tab.id)} className={`flex min-w-max items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black transition ${value === tab.id ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow" : "text-slate-600 hover:bg-blue-50 hover:text-blue-700"}`}><Icon size={16}/>{th ? tab.th : tab.en}</button>;
    })}
  </div>;
}

function MatrixTable({
  rows,
  th,
}: {
  rows: readonly { range: string; H: number; K: number; L: number }[];
  th: boolean;
}) {
  return <div className="overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[520px] text-center text-sm"><thead><tr className={tableHeadClass}><th className="px-3 py-3 text-left">{th ? "ช่วงความยาว (mm)" : "Length range (mm)"}</th><th className="px-3 py-3">H</th><th className="px-3 py-3">K</th><th className="px-3 py-3">L</th></tr></thead><tbody>{rows.map((row) => <tr key={row.range} className="hover:bg-blue-50/50"><td className={`${tableCellClass} text-left font-black text-blue-700`}>{row.range}</td><td className={tableCellClass}>{row.H}</td><td className={tableCellClass}>{row.K}</td><td className={tableCellClass}>{row.L}</td></tr>)}</tbody></table></div>;
}

function EdgesAndAngles({ th }: { th: boolean }) {
  return <div className="grid gap-5 xl:grid-cols-2">
    <section className="rounded-3xl border border-blue-100 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3"><div className="rounded-xl bg-blue-100 p-2 text-blue-700"><DraftingCompass size={20}/></div><div><div className="text-xs font-black uppercase tracking-[.14em] text-blue-600">ISO 2768-1</div><h2 className="mt-1 text-xl font-black">{th ? "รัศมีภายนอกและความสูงลบคม" : "External radii and chamfer heights"}</h2></div></div>
      <p className="mt-3 text-sm leading-6 text-slate-500">{th ? "ค่าความเผื่อ ±mm สำหรับมิติขอบที่ไม่ได้ระบุ tolerance แยก" : "Tolerance in ±mm for edge dimensions without an individual tolerance."}</p>
      <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[560px] text-center text-sm"><thead><tr className={tableHeadClass}><th className="px-3 py-3 text-left">{th ? "ช่วงขนาด (mm)" : "Size range (mm)"}</th><th className="px-3 py-3">f</th><th className="px-3 py-3">m</th><th className="px-3 py-3">c</th><th className="px-3 py-3">v</th></tr></thead><tbody>{edgeRows.map((row) => <tr key={row.range} className="hover:bg-blue-50/50"><td className={`${tableCellClass} text-left font-black text-blue-700`}>{row.range}</td><td className={tableCellClass}>±{row.f}</td><td className={tableCellClass}>±{row.m}</td><td className={tableCellClass}>±{row.c}</td><td className={tableCellClass}>±{row.v}</td></tr>)}</tbody></table></div>
    </section>

    <section className="rounded-3xl border border-purple-100 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3"><div className="rounded-xl bg-purple-100 p-2 text-purple-700"><DraftingCompass size={20}/></div><div><div className="text-xs font-black uppercase tracking-[.14em] text-purple-600">ISO 2768-1</div><h2 className="mt-1 text-xl font-black">{th ? "พิกัดมุม" : "Angular tolerances"}</h2></div></div>
      <p className="mt-3 text-sm leading-6 text-slate-500">{th ? "เลือกช่วงจากความยาวด้านที่สั้นกว่าของมุม ไม่ใช่จากค่ามุมเป็นองศา" : "Choose the range from the shorter side length, not from the angle value itself."}</p>
      <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[600px] text-center text-sm"><thead><tr className={tableHeadClass}><th className="px-3 py-3 text-left">{th ? "ด้านสั้น (mm)" : "Shorter side (mm)"}</th><th className="px-3 py-3">f</th><th className="px-3 py-3">m</th><th className="px-3 py-3">c</th><th className="px-3 py-3">v</th></tr></thead><tbody>{angularRows.map((row) => <tr key={row.range} className="hover:bg-purple-50/50"><td className={`${tableCellClass} text-left font-black text-purple-700`}>{row.range}</td><td className={tableCellClass}>{row.f}</td><td className={tableCellClass}>{row.m}</td><td className={tableCellClass}>{row.c}</td><td className={tableCellClass}>{row.v}</td></tr>)}</tbody></table></div>
    </section>
  </div>;
}

function GeometricTables({ th }: { th: boolean }) {
  return <div className="space-y-5">
    <div className="rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-purple-50 p-4 text-sm leading-6 text-slate-700"><strong>ISO 2768-2 · H / K / L:</strong> {th ? "ใช้กับคุณลักษณะที่ไม่ได้ระบุ GD&T รายจุดเท่านั้น ถ้ามี feature control frame ในแบบ ให้ยึดค่าที่ระบุในแบบ" : "Use only for characteristics without an individual GD&T callout. A feature control frame on the drawing takes precedence."}</div>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-3xl border border-blue-100 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-center gap-3"><div className="rounded-xl bg-blue-100 p-2 font-black text-blue-700">— / ▱</div><div><h2 className="text-xl font-black">{th ? "ความตรงและความราบ" : "Straightness and flatness"}</h2><p className="text-sm text-slate-500">mm</p></div></div><div className="mt-5"><MatrixTable rows={flatnessRows} th={th}/></div></section>
      <section className="rounded-3xl border border-purple-100 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-center gap-3"><div className="rounded-xl bg-purple-100 p-2 font-black text-purple-700">PER</div><div><h2 className="text-xl font-black">{th ? "ความตั้งฉาก" : "Perpendicularity"}</h2><p className="text-sm text-slate-500">mm</p></div></div><div className="mt-5"><MatrixTable rows={perpendicularityRows} th={th}/></div></section>
      <section className="rounded-3xl border border-indigo-100 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-center gap-3"><div className="rounded-xl bg-indigo-100 p-2 font-black text-indigo-700">SYM</div><div><h2 className="text-xl font-black">{th ? "ความสมมาตร" : "Symmetry"}</h2><p className="text-sm text-slate-500">mm</p></div></div><div className="mt-5"><MatrixTable rows={symmetryRows} th={th}/></div></section>
      <section className="rounded-3xl border border-slate-800 bg-slate-950 p-5 text-white shadow-sm sm:p-6"><div className="flex items-center gap-3"><div className="rounded-xl bg-white/10 p-2 font-black text-blue-300">CRO</div><div><h2 className="text-xl font-black">{th ? "รันเอาต์แบบวงกลม" : "Circular run-out"}</h2><p className="text-sm text-slate-400">mm</p></div></div><div className="mt-6 grid grid-cols-3 gap-3">{([{ grade: "H", value: 0.1 }, { grade: "K", value: 0.2 }, { grade: "L", value: 0.5 }] as const).map((row) => <div key={row.grade} className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center"><div className="text-sm font-black text-slate-400">Class {row.grade}</div><div className="mt-2 text-2xl font-black">{row.value}</div></div>)}</div></section>
    </div>
  </div>;
}

export function GeneralReferenceTables({ tab, th }: { tab: GeneralTab; th: boolean }) {
  if (tab === "edges") return <EdgesAndAngles th={th}/>;
  if (tab === "geometric") return <GeometricTables th={th}/>;
  return null;
}
