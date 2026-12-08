"use client";

import { useState, type ReactNode } from "react";
import { BookOpen, CircleDot, Hammer, Layers3, Sparkles, Wrench } from "lucide-react";
import {
  boltGrades,
  elementaryWelds,
  gdtCharacteristics,
  gdtModifiers,
  hardnessHrbRows,
  hardnessHrcRows,
  hskTapers,
  metricCoarseThreads,
  metricFineThreads,
  morseTapers,
  parallelKeys,
  pipeThreads,
  standardEquivalents,
  steepTapers,
  supplementaryWelds,
  surfaceFinishRows,
} from "./referenceData";

export type ReferenceCategory = "threads" | "gdt" | "materials" | "fabrication";

type TabOption<T extends string> = { id: T; th: string; en: string };

function TabBar<T extends string>({
  value,
  options,
  th,
  ariaLabel,
  onChange,
}: {
  value: T;
  options: readonly TabOption<T>[];
  th: boolean;
  ariaLabel: string;
  onChange: (value: T) => void;
}) {
  return <div className="flex gap-2 overflow-x-auto rounded-2xl bg-slate-100 p-1.5" role="tablist" aria-label={ariaLabel}>
    {options.map((option) => <button
      type="button"
      role="tab"
      aria-selected={value === option.id}
      key={option.id}
      onClick={() => onChange(option.id)}
      className={`min-w-max rounded-xl px-4 py-2 text-sm font-black transition ${value === option.id ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow" : "text-slate-600 hover:bg-white hover:text-blue-700"}`}
    >{th ? option.th : option.en}</button>)}
  </div>;
}

function PanelFrame({
  icon,
  standard,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  standard: string;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return <div className="overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-xl shadow-blue-900/5">
    <div className="flex flex-col gap-4 border-b border-blue-100 bg-gradient-to-r from-blue-50 via-white to-purple-50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3">
        <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 p-3 text-white shadow-lg shadow-blue-900/15">{icon}</div>
        <div><div className="text-xs font-black uppercase tracking-[.14em] text-blue-600">{standard}</div><h2 className="mt-1 text-2xl font-black text-slate-950">{title}</h2><p className="mt-1 text-sm leading-6 text-slate-500">{subtitle}</p></div>
      </div>
    </div>
    <div className="p-4 sm:p-6">{children}</div>
  </div>;
}

function TableShell({ children, minWidth = "min-w-[720px]" }: { children: ReactNode; minWidth?: string }) {
  return <div className="overflow-x-auto rounded-2xl border border-slate-200">
    <table className={`w-full ${minWidth} text-left text-sm`}>{children}</table>
  </div>;
}

const headClass = "border-b border-slate-200 bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500";
const cellClass = "border-b border-slate-100 px-3 py-2.5 last:border-b-0";

function MetricThreadTable({ th, series }: { th: boolean; series: "coarse" | "fine" }) {
  const rows = series === "coarse" ? metricCoarseThreads : metricFineThreads;
  return <TableShell minWidth="min-w-[760px]">
    <thead><tr className={headClass}><th className="px-3 py-3">{th ? "เกลียว" : "Thread"}</th><th className="px-3 py-3">Pitch (mm)</th><th className="px-3 py-3">{th ? "ดอกต๊าปโดยประมาณ" : "Typical tap drill"}</th><th className="px-3 py-3">d2 (mm)</th><th className="px-3 py-3">D1 (mm)</th><th className="px-3 py-3">{th ? "รูเคลียร์รันซ์" : "Clearance drill"}</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.designation} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.designation}</td><td className={cellClass}>{row.pitch}</td><td className={`${cellClass} font-bold`}>⌀{row.tapDrill}</td><td className={cellClass}>{row.pitchDiameter.toFixed(3)}</td><td className={cellClass}>{row.minorDiameter.toFixed(3)}</td><td className={cellClass}>{row.clearanceDrill == null ? "—" : `⌀${row.clearanceDrill}`}</td></tr>)}</tbody>
  </TableShell>;
}

function ThreadsPanel({ th, query }: { th: boolean; query: string }) {
  const normalizedQuery = query.trim().toLowerCase();
  const [tab, setTab] = useState<"metric" | "pipe">(() => /pipe|bsp|iso 7|iso 228|เกลียวท่อ/.test(normalizedQuery) ? "pipe" : "metric");
  const [series, setSeries] = useState<"coarse" | "fine">("coarse");
  return <PanelFrame icon={<Wrench size={24}/>} standard={tab === "metric" ? "ISO 261 / ISO 965" : "ISO 7 / ISO 228"} title={th ? "ตารางเกลียว" : "Thread reference"} subtitle={th ? "เลือก Metric หรือ Pipe แล้วเปิดตารางที่ต้องใช้ได้ทันที" : "Switch between metric and pipe-thread shop references."}>
    <TabBar value={tab} onChange={setTab} th={th} ariaLabel={th ? "ชนิดเกลียว" : "Thread family"} options={[{ id: "metric", th: "Metric", en: "Metric" }, { id: "pipe", th: "Pipe", en: "Pipe" }]}/>
    {tab === "metric" ? <div className="mt-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-black">{th ? "เกลียวเมตริกและขนาดดอกต๊าป" : "Metric threads and tap drill"}</h3><p className="mt-1 text-sm text-slate-500">{th ? "d2 และ D1 เป็น basic profile; ขนาดดอกจริงต้องตรวจวัสดุและเปอร์เซ็นต์เกลียว" : "d2 and D1 are basic-profile values; confirm the drill for material and thread percentage."}</p></div><div className="inline-flex rounded-xl bg-slate-100 p-1"><button type="button" onClick={() => setSeries("coarse")} className={`rounded-lg px-3 py-1.5 text-sm font-black ${series === "coarse" ? "bg-white text-blue-700 shadow" : "text-slate-500"}`}>{th ? "Pitch หยาบ" : "Coarse"}</button><button type="button" onClick={() => setSeries("fine")} className={`rounded-lg px-3 py-1.5 text-sm font-black ${series === "fine" ? "bg-white text-purple-700 shadow" : "text-slate-500"}`}>{th ? "Pitch ละเอียด" : "Fine"}</button></div></div>
      <MetricThreadTable th={th} series={series}/>
    </div> : <div className="mt-5">
      <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><strong>{th ? "เลือกชนิดให้ถูก:" : "Choose the correct form:"}</strong> {th ? "R/Rc ใช้ระบบเกลียวซีลแบบ taper ส่วน G/Rp เป็นเกลียวขนานและต้องพิจารณาซีลแยก ห้ามเลือกแทนกันจาก TPI อย่างเดียว" : "R/Rc are pressure-tight taper-thread forms. G/Rp are parallel forms and require a separate sealing decision; matching TPI alone is not enough."}</div>
      <TableShell minWidth="min-w-[620px]"><thead><tr className={headClass}><th className="px-3 py-3">Designation</th><th className="px-3 py-3">TPI</th><th className="px-3 py-3">Pitch (mm)</th><th className="px-3 py-3">Major ⌀ (mm)</th><th className="px-3 py-3">{th ? "ดอกต๊าปโดยประมาณ" : "Typical tap drill"}</th></tr></thead><tbody>{pipeThreads.map((row) => <tr key={row.designation} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.designation}</td><td className={cellClass}>{row.tpi}</td><td className={cellClass}>{row.pitch.toFixed(3)}</td><td className={cellClass}>{row.majorDiameter.toFixed(3)}</td><td className={`${cellClass} font-bold`}>⌀{row.tapDrill}</td></tr>)}</tbody></TableShell>
    </div>}
  </PanelFrame>;
}

function GdtTable({ th }: { th: boolean }) {
  return <>
    <div className="mb-4 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-950">{th ? "คำย่อ STR, FLT, POS และรายการอื่นในตารางนี้ใช้ช่วยค้นหาเฉพาะในหน้านี้ ไม่ใช่สัญลักษณ์ GD&T ทางการบน Drawing การเขียนแบบต้องใช้สัญลักษณ์ตาม ISO 1101 ฉบับที่โครงการระบุ" : "STR, FLT, POS and the other abbreviations in this table are screen mnemonics for this page, not official GD&T drawing symbols. Drawings must use the symbols from the project-specified edition of ISO 1101."}</div>
    <TableShell minWidth="min-w-[700px]"><thead><tr className={headClass}><th className="px-3 py-3">{th ? "คำย่อในหน้านี้" : "Screen mnemonic"}</th><th className="px-3 py-3">{th ? "คุณลักษณะ" : "Characteristic"}</th><th className="px-3 py-3">{th ? "กลุ่ม" : "Control group"}</th><th className="px-3 py-3">Datum</th></tr></thead><tbody>{gdtCharacteristics.map((row) => <tr key={row.code} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.code}</td><td className={`${cellClass} font-bold`}>{th ? row.th : row.en}</td><td className={cellClass}>{th ? row.groupTh : row.groupEn}</td><td className={cellClass}>{row.datum === "yes" ? (th ? "ต้องอ้าง" : "Required") : row.datum === "optional" ? (th ? "เลือกอ้างได้" : "Optional") : (th ? "ไม่ใช้" : "Not used")}</td></tr>)}</tbody></TableShell>
    <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <div><h3 className="text-lg font-black">{th ? "ตัวปรับเงื่อนไข" : "Modifiers"}</h3><div className="mt-3 grid gap-2 sm:grid-cols-2">{gdtModifiers.map((row) => <div key={row.symbol} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-xl font-black text-blue-700">{row.symbol}</span><span className="text-sm font-bold text-slate-700">{th ? row.th : row.en}</span></div>)}</div></div>
      <div className="rounded-2xl bg-slate-950 p-5 text-white"><div className="text-xs font-black uppercase tracking-[.14em] text-blue-300">Feature control frame</div><div className="mt-4 flex flex-wrap items-stretch font-mono text-lg font-black"><span className="border border-slate-500 px-3 py-2">POS</span><span className="border border-l-0 border-slate-500 px-3 py-2">⌀0.10 Ⓜ</span><span className="border border-l-0 border-slate-500 px-3 py-2">A</span><span className="border border-l-0 border-slate-500 px-3 py-2">B</span><span className="border border-l-0 border-slate-500 px-3 py-2">C</span></div><p className="mt-4 text-sm leading-6 text-slate-300">{th ? "ตัวอย่าง: ควบคุมตำแหน่งด้วยโซนทรงกระบอก ⌀0.10 ที่ MMC และอ้าง datum A-B-C ต้องอ่านร่วมกับ feature และขนาดบนแบบ" : "Example: position within a ⌀0.10 cylindrical zone at MMC, referenced to datums A-B-C. Read it together with the controlled feature and drawing dimensions."}</p></div>
    </div>
  </>;
}

function SurfaceTable({ th }: { th: boolean }) {
  return <><div className="mb-4 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-950">{th ? "Ra เป็นค่าเฉลี่ยเชิงเลขคณิตของโปรไฟล์ผิว ค่าต่ำไม่ได้ยืนยันความแม่นยำด้านรูปทรง และกระบวนการด้านล่างเป็นเพียงแนวทางทั่วไป" : "Ra is the arithmetic mean profile roughness. A low Ra does not guarantee geometric accuracy; the listed processes are typical references only."}</div><TableShell minWidth="min-w-[660px]"><thead><tr className={headClass}><th className="px-3 py-3">Ra (μm)</th><th className="px-3 py-3">Ra (μin)</th><th className="px-3 py-3">N grade</th><th className="px-3 py-3">{th ? "กระบวนการ / การใช้งานทั่วไป" : "Typical process / use"}</th></tr></thead><tbody>{surfaceFinishRows.map((row) => <tr key={row.grade} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.ra}</td><td className={cellClass}>{Math.round(row.ra * 39.37)}</td><td className={`${cellClass} font-black`}>{row.grade}</td><td className={cellClass}>{th ? row.th : row.en}</td></tr>)}</tbody></TableShell></>;
}

function GdtPanel({ th, query }: { th: boolean; query: string }) {
  const normalizedQuery = query.trim().toLowerCase();
  const [tab, setTab] = useState<"gdt" | "surface">(() => /ra|surface|rough|ความหยาบ|iso 1302/.test(normalizedQuery) ? "surface" : "gdt");
  return <PanelFrame icon={tab === "gdt" ? <CircleDot size={24}/> : <Sparkles size={24}/>} standard={tab === "gdt" ? "ISO 1101" : "ISO 1302"} title={th ? "GD&T และความหยาบผิว" : "GD&T and surface finish"} subtitle={th ? "เปิดสัญลักษณ์ คุณลักษณะ และค่า Ra/N ใน panel เดียว" : "Use characteristics, modifiers and Ra/N grades from one panel."}>
    <TabBar value={tab} onChange={setTab} th={th} ariaLabel={th ? "GD&T หรือความหยาบผิว" : "GD&T or surface finish"} options={[{ id: "gdt", th: "GD&T", en: "GD&T" }, { id: "surface", th: "ความหยาบผิว", en: "Surface finish" }]}/>
    <div className="mt-5">{tab === "gdt" ? <GdtTable th={th}/> : <SurfaceTable th={th}/>}</div>
  </PanelFrame>;
}

function HardnessTable({ th }: { th: boolean }) {
  const rows = [...hardnessHrcRows, ...hardnessHrbRows];
  return <><div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">{th ? "ค่าการเทียบ ISO 18265 เป็นค่าประมาณสำหรับเหล็ก อย่าใช้ผลแปลงเป็นเกณฑ์ตรวจรับโดยไม่มีข้อตกลงใน Drawing หรือ Specification" : "ISO 18265 conversion values are approximate for steels. Do not use a converted value for acceptance unless the drawing or specification permits it."}</div><TableShell minWidth="min-w-[620px]"><thead><tr className={headClass}><th className="px-3 py-3">Scale</th><th className="px-3 py-3">Value</th><th className="px-3 py-3">HV</th><th className="px-3 py-3">HBW</th><th className="px-3 py-3">Rm approx. (MPa)</th></tr></thead><tbody>{rows.map((row) => <tr key={`${row.scale}${row.value}`} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.scale}</td><td className={`${cellClass} font-black`}>{row.value}</td><td className={cellClass}>{row.hv}</td><td className={cellClass}>{row.hbw ?? "—"}</td><td className={cellClass}>{row.tensile}</td></tr>)}</tbody></TableShell></>;
}

function BoltTable({ th }: { th: boolean }) {
  return <TableShell minWidth="min-w-[820px]"><thead><tr className={headClass}><th className="px-3 py-3">Class</th><th className="px-3 py-3">Rm (MPa)</th><th className="px-3 py-3">Re (MPa)</th><th className="px-3 py-3">Proof (MPa)</th><th className="px-3 py-3">HV</th><th className="px-3 py-3">{th ? "วัสดุทั่วไป" : "Typical material"}</th></tr></thead><tbody>{boltGrades.map((row) => <tr key={row.grade} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.grade}</td><td className={cellClass}>{row.tensile}</td><td className={cellClass}>{row.yieldStrength}</td><td className={cellClass}>{row.proof}</td><td className={cellClass}>{row.hardness}</td><td className={cellClass}>{th ? row.th : row.en}</td></tr>)}</tbody></TableShell>;
}

function KeysTable({ th }: { th: boolean }) {
  return <><div className="mb-4 text-sm leading-6 text-slate-600">{th ? "เลือกหน้าตัดลิ่มจากช่วงเส้นผ่านศูนย์กลางเพลา แล้วตรวจ tolerance ของร่องเพลา/ดุมจากมาตรฐานฉบับที่ Drawing อ้าง" : "Select the key section from the shaft-diameter range, then verify shaft and hub keyway tolerances in the drawing-specified standard."}</div><TableShell minWidth="min-w-[560px]"><thead><tr className={headClass}><th className="px-3 py-3">{th ? "ช่วงเพลา ⌀ (mm)" : "Shaft ⌀ range (mm)"}</th><th className="px-3 py-3">Key b×h (mm)</th><th className="px-3 py-3">t1 (mm)</th><th className="px-3 py-3">t2 (mm)</th></tr></thead><tbody>{parallelKeys.map(([shaft, key, t1, t2]) => <tr key={shaft} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{shaft}</td><td className={`${cellClass} font-black`}>{key}</td><td className={cellClass}>{t1}</td><td className={cellClass}>{t2}</td></tr>)}</tbody></TableShell></>;
}

function MaterialsPanel({ th, query }: { th: boolean; query: string }) {
  const normalizedQuery = query.trim().toLowerCase();
  const [tab, setTab] = useState<"hardness" | "bolts" | "keys">(() => /bolt|โบลต์|น็อต|iso 898/.test(normalizedQuery) ? "bolts" : /key|keyway|ลิ่ม|ร่องลิ่ม|din 6885/.test(normalizedQuery) ? "keys" : "hardness");
  return <PanelFrame icon={<Layers3 size={24}/>} standard={tab === "hardness" ? "ISO 18265" : tab === "bolts" ? "ISO 898-1" : "ISO 773 / DIN 6885"} title={th ? "วัสดุ โบลต์ และลิ่ม" : "Materials, bolts and keys"} subtitle={th ? "สลับตารางที่ใช้หน้างานโดยไม่ออกจากหน้า Tolerance" : "Switch between common shop-floor material and hardware tables."}>
    <TabBar value={tab} onChange={setTab} th={th} ariaLabel={th ? "วัสดุและน็อต" : "Materials and fasteners"} options={[{ id: "hardness", th: "เทียบความแข็ง", en: "Hardness" }, { id: "bolts", th: "เกรดโบลต์", en: "Bolt grades" }, { id: "keys", th: "ลิ่ม / ร่องลิ่ม", en: "Keys" }]}/>
    <div className="mt-5">{tab === "hardness" ? <HardnessTable th={th}/> : tab === "bolts" ? <BoltTable th={th}/> : <KeysTable th={th}/>}</div>
  </PanelFrame>;
}

function WeldingTable({ th }: { th: boolean }) {
  return <div className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
    <div><div className="mb-4 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-950">{th ? "คำย่อ FIL, SQ, BEV และรายการอื่นใช้ช่วยค้นหาเฉพาะในหน้านี้ ไม่ใช่สัญลักษณ์งานเชื่อมทางการบน Drawing การเขียนแบบต้องใช้สัญลักษณ์กราฟิกตาม ISO 2553 ฉบับที่โครงการระบุ" : "FIL, SQ, BEV and the other abbreviations are screen mnemonics for this page, not official welding symbols for drawings. Drawings must use the graphical symbols from the project-specified edition of ISO 2553."}</div><h3 className="mb-3 text-lg font-black">{th ? "ชนิดรอยเชื่อมพื้นฐาน" : "Elementary weld types"}</h3><TableShell minWidth="min-w-[420px]"><thead><tr className={headClass}><th className="px-3 py-3">{th ? "คำย่อในหน้านี้" : "Screen mnemonic"}</th><th className="px-3 py-3">{th ? "ชนิดรอยเชื่อม" : "Weld type"}</th></tr></thead><tbody>{elementaryWelds.map((row) => <tr key={row.code} className="hover:bg-blue-50/50"><td className={`${cellClass} font-mono font-black text-blue-700`}>{row.code}</td><td className={cellClass}>{th ? row.th : row.en}</td></tr>)}</tbody></TableShell></div>
    <div><div className="rounded-2xl bg-slate-950 p-5 text-white"><div className="text-xs font-black uppercase tracking-[.14em] text-purple-300">ISO 2553 reading order</div><div className="mt-5 flex items-center"><div className="h-px flex-1 bg-slate-400"/><div className="border border-slate-400 px-4 py-2 font-mono font-black">a  FIL  50–100</div><div className="h-px flex-1 bg-slate-400"/></div><p className="mt-4 text-sm leading-6 text-slate-300">{th ? "อ่านชนิดรอย ขนาดด้านซ้าย และความยาว/ระยะ pitch ด้านขวา พร้อมตรวจว่าระบุด้านลูกศรหรือด้านตรงข้าม" : "Read weld type, left-side size and right-side length/pitch, then confirm arrow side versus other side."}</p></div><h3 className="mb-3 mt-5 text-lg font-black">{th ? "สัญลักษณ์เสริม" : "Supplementary symbols"}</h3><div className="grid gap-2">{supplementaryWelds.map((row) => <div key={row.code} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3"><span className="w-16 rounded-lg bg-purple-50 px-2 py-1 text-center font-mono text-xs font-black text-purple-700">{row.code}</span><span className="text-sm font-bold">{th ? row.th : row.en}</span></div>)}</div></div>
  </div>;
}

function TaperTable({ th }: { th: boolean }) {
  return <div className="space-y-6">
    <div><h3 className="mb-3 text-lg font-black">7:24 · ISO / BT / CAT</h3><div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-950"><strong>{th ? "ห้ามสรุปว่าใช้แทนกันได้:" : "Do not assume interchangeability:"}</strong> {th ? "แม้ ISO, BT และ CAT จะใช้เทเปอร์ 7:24 และเลขขนาดเดียวกัน แต่หน้าแปลน ร่องขับ pull stud / retention knob และระบบ ATC อาจต่างกัน ต้องตรวจมาตรฐานสปินเดิลของเครื่องก่อนเลือก Holder" : "ISO, BT and CAT may share a 7:24 taper and nominal size, but their flanges, drive slots, pull studs or retention knobs, and ATC interfaces can differ. Verify the machine spindle standard before selecting a holder."}</div><TableShell minWidth="min-w-[620px]"><thead><tr className={headClass}><th className="px-3 py-3">Designation</th><th className="px-3 py-3">Gauge ⌀ (mm)</th><th className="px-3 py-3">Ratio</th><th className="px-3 py-3">{th ? "การใช้งานทั่วไป" : "Typical use"}</th></tr></thead><tbody>{steepTapers.map((row) => <tr key={row.designation} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.designation}</td><td className={cellClass}>{row.gauge}</td><td className={cellClass}>{row.ratio}</td><td className={cellClass}>{th ? row.th : row.en}</td></tr>)}</tbody></TableShell></div>
    <div><h3 className="mb-3 text-lg font-black">HSK · ISO 12164</h3><TableShell minWidth="min-w-[560px]"><thead><tr className={headClass}><th className="px-3 py-3">Designation</th><th className="px-3 py-3">{th ? "ขนาด Nominal (mm)" : "Nominal size (mm)"}</th><th className="px-3 py-3">{th ? "การใช้งานทั่วไป" : "Typical use"}</th></tr></thead><tbody>{hskTapers.map((row) => <tr key={row.designation} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.designation}</td><td className={cellClass}>{row.gauge}</td><td className={cellClass}>{th ? row.th : row.en}</td></tr>)}</tbody></TableShell></div>
    <div><h3 className="mb-3 text-lg font-black">Morse · ISO 296</h3><TableShell minWidth="min-w-[620px]"><thead><tr className={headClass}><th className="px-3 py-3">Designation</th><th className="px-3 py-3">Large ⌀ (mm)</th><th className="px-3 py-3">Small ⌀ (mm)</th><th className="px-3 py-3">Length (mm)</th></tr></thead><tbody>{morseTapers.map((row) => <tr key={row.designation} className="hover:bg-blue-50/50"><td className={`${cellClass} font-black text-blue-700`}>{row.designation}</td><td className={cellClass}>{row.large.toFixed(3)}</td><td className={cellClass}>{row.small.toFixed(3)}</td><td className={cellClass}>{row.length.toFixed(1)}</td></tr>)}</tbody></TableShell></div>
  </div>;
}

function EquivalentsTable({ th }: { th: boolean }) {
  return <><div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-950"><strong>{th ? "ไม่ใช่การรับรองว่าแทนกันได้:" : "Not an interchangeability statement:"}</strong> {th ? "มาตรฐานเทียบเคียงอาจต่างกันด้าน edition, symbol, thread form หรือ acceptance rule ต้องตรวจเอกสารต้นฉบับก่อนใช้แทน" : "Cross-references can differ by edition, symbol rules, thread form or acceptance criteria. Verify the source standards before substitution."}</div><TableShell minWidth="min-w-[900px]"><thead><tr className={headClass}><th className="px-3 py-3">{th ? "หัวข้อ" : "Subject"}</th><th className="px-3 py-3">ISO</th><th className="px-3 py-3">JIS</th><th className="px-3 py-3">DIN / EN</th><th className="px-3 py-3">Other</th></tr></thead><tbody>{standardEquivalents.map((row) => <tr key={row.iso} className="hover:bg-blue-50/50"><td className={`${cellClass} font-bold`}>{th ? row.th : row.en}</td><td className={`${cellClass} font-black text-blue-700`}>{row.iso}</td><td className={cellClass}>{row.jis}</td><td className={cellClass}>{row.din}</td><td className={cellClass}>{row.other}</td></tr>)}</tbody></TableShell><p className="mt-3 text-xs leading-5 text-slate-500">{th ? "* DIN 2768 ถูกถอนและใช้ ISO 2768 แทน · † ใช้สัญลักษณ์คล้ายกันแต่กฎต่างกัน · ‡ เป็นคนละระบบและใช้แทนกันโดยตรงไม่ได้" : "* DIN 2768 withdrawn in favor of ISO 2768 · † similar symbols with different rules · ‡ different system and not directly interchangeable"}</p></>;
}

function FabricationPanel({ th, query }: { th: boolean; query: string }) {
  const normalizedQuery = query.trim().toLowerCase();
  const [tab, setTab] = useState<"welding" | "tapers" | "equivalents">(() => /taper|holder|hsk|morse|เทเปอร์|iso 7388|iso 12164|iso 296/.test(normalizedQuery) ? "tapers" : /equivalent|cross-reference|เทียบ|jis|din|asme/.test(normalizedQuery) ? "equivalents" : "welding");
  return <PanelFrame icon={tab === "welding" ? <Hammer size={24}/> : tab === "tapers" ? <CircleDot size={24}/> : <BookOpen size={24}/>} standard={tab === "welding" ? "ISO 2553" : tab === "tapers" ? "ISO 7388 / 12164 / 296" : "ISO · JIS · DIN · ASME"} title={th ? "งานเชื่อม เทเปอร์ และมาตรฐานเทียบเคียง" : "Welding, tapers and standards cross-reference"} subtitle={th ? "รวม reference งานประกอบและเครื่องมือไว้ในพื้นที่เดียว" : "Shop references for fabrication, holders and standards lookup."}>
    <TabBar value={tab} onChange={setTab} th={th} ariaLabel={th ? "งานเชื่อม เทเปอร์ หรือมาตรฐาน" : "Welding, tapers or equivalents"} options={[{ id: "welding", th: "งานเชื่อม", en: "Welding" }, { id: "tapers", th: "เทเปอร์ / Holder", en: "Tapers" }, { id: "equivalents", th: "มาตรฐานเทียบ", en: "Equivalents" }]}/>
    <div className="mt-5">{tab === "welding" ? <WeldingTable th={th}/> : tab === "tapers" ? <TaperTable th={th}/> : <EquivalentsTable th={th}/>}</div>
  </PanelFrame>;
}

export function ReferencePanels({ category, th, query }: { category: ReferenceCategory; th: boolean; query: string }) {
  if (category === "threads") return <ThreadsPanel th={th} query={query}/>;
  if (category === "gdt") return <GdtPanel th={th} query={query}/>;
  if (category === "materials") return <MaterialsPanel th={th} query={query}/>;
  return <FabricationPanel th={th} query={query}/>;
}
