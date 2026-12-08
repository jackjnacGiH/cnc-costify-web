"use client";

import { useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import {
  BookOpen, Calculator, CircleDot, DraftingCompass, Gauge, Grid3X3,
  Hammer, KeyRound, Ruler, Search, ShieldCheck, Sparkles, Wrench,
} from "lucide-react";
import { ReferencePanels, type ReferenceCategory } from "./ReferencePanels";
import { GeneralReferenceTables, GeneralTabs, type GeneralTab } from "./GeneralPanels";

type Topic = { standard: string; th: string; en: string; detailTh: string; detailEn: string; icon: typeof Ruler };

const topics: Topic[] = [
  { standard: "ISO 2768-1", th: "ขนาดเชิงเส้น", en: "Linear dimensions", detailTh: "ค่าความเผื่อทั่วไปสำหรับมิติที่ไม่ได้ระบุ tolerance แยก โดยเลือกชั้น f, m, c หรือ v", detailEn: "General tolerances for dimensions without an individual tolerance using classes f, m, c or v.", icon: Ruler },
  { standard: "ISO 2768-1", th: "ขอบและมุม", en: "Edges & angles", detailTh: "ค่าความเผื่อมุม รัศมีภายนอก และความสูงลบคม", detailEn: "Angular dimensions, external radii and chamfer heights.", icon: DraftingCompass },
  { standard: "ISO 2768-2", th: "ความเผื่อทางเรขาคณิตทั่วไป", en: "General geometrical tolerance", detailTh: "ความตรง ความราบ ความตั้งฉาก ความสมมาตร และ run-out ที่ไม่ได้ระบุรายจุด", detailEn: "Unspecified straightness, flatness, perpendicularity, symmetry and run-out.", icon: Grid3X3 },
  { standard: "ISO 286-1", th: "เกรด IT", en: "IT grades", detailTh: "คำนวณความกว้าง tolerance ตามขนาด nominal และระดับ IT5–IT11", detailEn: "Calculate tolerance width from nominal size and IT5–IT11 grade.", icon: Gauge },
  { standard: "ISO 286", th: "รูและเพลา", en: "Holes & shafts", detailTh: "ช่วยเลือก Clearance, Transition หรือ Interference fit และดูคู่ fit ที่ใช้บ่อย", detailEn: "Select clearance, transition or interference fits and common fit pairs.", icon: CircleDot },
  { standard: "ISO 1101", th: "GD&T", en: "GD&T", detailTh: "สัญลักษณ์ form, orientation, location และ run-out พร้อมความหมายใช้งาน", detailEn: "Form, orientation, location and run-out symbols with practical meanings.", icon: DraftingCompass },
  { standard: "ISO 261 / 965", th: "เกลียวเมตริก", en: "Metric threads", detailTh: "ขนาดเกลียวมาตรฐาน pitch หยาบ/ละเอียด และแนวทางเลือก tolerance class", detailEn: "Standard metric sizes, coarse/fine pitches and tolerance class guidance.", icon: Wrench },
  { standard: "ISO 7 / ISO 228", th: "เกลียวท่อ", en: "Pipe threads", detailTh: "แยกเกลียวซีลด้วยเกลียวกับเกลียวขนานที่ต้องใช้ซีลเสริม", detailEn: "Distinguish pressure-tight threads from parallel threads requiring a seal.", icon: Wrench },
  { standard: "ISO 1302", th: "ความหยาบผิว", en: "Surface finish", detailTh: "เทียบ Ra, N grade และแนวทางเลือกกระบวนการผลิต", detailEn: "Ra, N grade and typical process capability reference.", icon: Sparkles },
  { standard: "ISO 773 / DIN 6885", th: "ลิ่มและร่องลิ่ม", en: "Keys & keyways", detailTh: "ขนาดลิ่มมาตรฐานและหลักเลือก fit ของร่องเพลา/ดุม", detailEn: "Standard parallel key sizes and shaft/hub keyway fit guidance.", icon: KeyRound },
  { standard: "ISO 898-1", th: "เกรดโบลต์", en: "Bolt grades", detailTh: "อ่าน property class และค่าความแข็งแรงเชิงสัมพันธ์ของโบลต์", detailEn: "Read bolt property classes and their relative strength levels.", icon: ShieldCheck },
  { standard: "ISO 18265", th: "เทียบค่าความแข็ง", en: "Hardness conversion", detailTh: "แนวทางเทียบ HRC, HBW และ HV สำหรับเหล็กโดยประมาณ", detailEn: "Approximate HRC, HBW and HV conversion guidance for steels.", icon: Hammer },
  { standard: "ISO 2553", th: "สัญลักษณ์งานเชื่อม", en: "Welding symbols", detailTh: "ส่วนประกอบของสัญลักษณ์ แนวอ้างอิง ด้านลูกศร และขนาดรอยเชื่อม", detailEn: "Reference line, arrow side and weld-size notation.", icon: DraftingCompass },
  { standard: "ISO / JIS", th: "มาตรฐานเทียบเคียง", en: "Standards equivalents", detailTh: "จุดเริ่มต้นสำหรับเทียบมาตรฐาน ISO, JIS, DIN และ TIS ก่อนตรวจเอกสารฉบับจริง", detailEn: "Starting point for ISO, JIS, DIN and TIS cross-reference before checking the source standard.", icon: BookOpen },
  { standard: "Morse / ISO / HSK", th: "เทเปอร์และ Tool holder", en: "Tapers & holders", detailTh: "ภาพรวม Morse, steep taper และ HSK พร้อมการใช้งานที่ต่างกัน", detailEn: "Overview of Morse, steep tapers and HSK with their typical applications.", icon: DraftingCompass },
];

const linearRanges = [
  { min: 0.5, max: 3, f: 0.05, m: 0.1, c: 0.2, v: null },
  { min: 3, max: 6, f: 0.05, m: 0.1, c: 0.3, v: 0.5 },
  { min: 6, max: 30, f: 0.1, m: 0.2, c: 0.5, v: 1 },
  { min: 30, max: 120, f: 0.15, m: 0.3, c: 0.8, v: 1.5 },
  { min: 120, max: 400, f: 0.2, m: 0.5, c: 1.2, v: 2.5 },
  { min: 400, max: 1000, f: 0.3, m: 0.8, c: 2, v: 4 },
  { min: 1000, max: 2000, f: 0.5, m: 1.2, c: 3, v: 6 },
  { min: 2000, max: 4000, f: null, m: 2, c: 4, v: 8 },
] as const;

type Iso286Tab = "fits" | "grades";
type ShaftZone = "h" | "g" | "f" | "e" | "d" | "k" | "n" | "p" | "js";
type Deviation = { lower: number; upper: number };
type ToleranceCategoryId = "general" | "fits" | ReferenceCategory;

const iso286SizeSteps = [[0.5,3],[3,6],[6,10],[10,18],[18,30],[30,50],[50,80],[80,120],[120,180],[180,250],[250,315],[315,400],[400,500]] as const;
const itGradeOptions = [5, 6, 7, 8, 9, 10, 11] as const;
const itWidthsByStep = [
  [4,6,10,14,25,40,60], [5,8,12,18,30,48,75], [6,9,15,22,36,58,90],
  [8,11,18,27,43,70,110], [9,13,21,33,52,84,130], [11,16,25,39,62,100,160],
  [13,19,30,46,74,120,190], [15,22,35,54,87,140,220], [18,25,40,63,100,160,250],
  [20,29,46,72,115,185,290], [23,32,52,81,130,210,320], [25,36,57,89,140,230,360],
  [27,40,63,97,155,250,400],
] as const;
const shaftUpperByStep = {
  d: [-20,-30,-40,-50,-65,-80,-100,-120,-145,-170,-190,-210,-230],
  e: [-14,-20,-25,-32,-40,-50,-60,-72,-85,-100,-110,-125,-135],
  f: [-6,-10,-13,-16,-20,-25,-30,-36,-43,-50,-56,-62,-68],
  g: [-2,-4,-5,-6,-7,-9,-10,-12,-14,-15,-17,-18,-20],
} as const;
const shaftLowerByStep = {
  k: [0,1,1,1,2,2,2,3,3,4,4,4,5],
  n: [4,8,10,12,15,17,20,23,27,31,34,37,40],
  p: [6,12,15,18,22,26,32,37,43,50,56,62,68],
} as const;
const holeGradeOptions = [6, 7, 8, 9, 11] as const;
const shaftGroups: { zone: ShaftZone; grades: readonly number[] }[] = [
  { zone: "h", grades: [5, 6, 7, 8, 9, 11] },
  { zone: "g", grades: [5, 6, 7] },
  { zone: "f", grades: [6, 7, 8] },
  { zone: "e", grades: [7, 8, 9] },
  { zone: "d", grades: [8, 9, 11] },
  { zone: "k", grades: [5, 6, 7] },
  { zone: "n", grades: [5, 6, 7] },
  { zone: "p", grades: [5, 6, 7] },
  { zone: "js", grades: [5, 6, 7, 8, 9, 11] },
];
const fitPresets: { hole: number; zone: ShaftZone; shaft: number }[] = [
  { hole: 7, zone: "g", shaft: 6 },
  { hole: 7, zone: "h", shaft: 6 },
  { hole: 8, zone: "f", shaft: 7 },
  { hole: 9, zone: "d", shaft: 9 },
  { hole: 7, zone: "k", shaft: 6 },
  { hole: 7, zone: "n", shaft: 6 },
  { hole: 7, zone: "p", shaft: 6 },
];
const toleranceCategories: { id: ToleranceCategoryId; th: string; en: string; icon: typeof Ruler; topicIndexes: readonly number[] }[] = [
  { id: "general", th: "พิกัดทั่วไป", en: "General tolerances", icon: Ruler, topicIndexes: [0, 1, 2] },
  { id: "fits", th: "พิกัด & การสวม", en: "Limits & fits", icon: CircleDot, topicIndexes: [3, 4] },
  { id: "threads", th: "เกลียว", en: "Threads", icon: Wrench, topicIndexes: [6, 7] },
  { id: "gdt", th: "GD&T & ผิว", en: "GD&T & finish", icon: DraftingCompass, topicIndexes: [5, 8] },
  { id: "materials", th: "วัสดุ & น็อต", en: "Materials & bolts", icon: ShieldCheck, topicIndexes: [9, 10, 11] },
  { id: "fabrication", th: "เชื่อม / เทเปอร์ / เทียบ", en: "Weld / taper / cross-ref", icon: Hammer, topicIndexes: [12, 13, 14] },
];
const fits = [
  { code: "H11/c11", typeTh: "หลวมมาก", typeEn: "Loose running", useTh: "ชิ้นส่วนมีฝุ่น/อุณหภูมิเปลี่ยน", useEn: "Dusty parts or large temperature change" },
  { code: "H9/d9", typeTh: "หมุนอิสระ", typeEn: "Free running", useTh: "เพลาหมุนช้าและงานทั่วไป", useEn: "Slow rotation and general mechanisms" },
  { code: "H8/f7", typeTh: "เลื่อนแม่นยำ", typeEn: "Close running", useTh: "เพลาสปินเดิลและ sliding fit", useEn: "Spindles and controlled sliding fits" },
  { code: "H7/g6", typeTh: "เคลียร์รันนิ่ง", typeEn: "Precision running", useTh: "การหมุนแม่นยำ มีช่องว่างเล็ก", useEn: "Precise rotation with small clearance" },
  { code: "H7/h6", typeTh: "สวมเลื่อน", typeEn: "Locational clearance", useTh: "จัดตำแหน่งและถอดประกอบได้", useEn: "Accurate location and hand assembly" },
  { code: "H7/k6", typeTh: "ทรานซิชัน", typeEn: "Transition", useTh: "จัดศูนย์แน่น อาจต้องเคาะเบา", useEn: "Accurate location, light assembly force" },
  { code: "H7/n6", typeTh: "อัดปานกลาง", typeEn: "Medium press", useTh: "เฟือง ปลอก และชิ้นส่วนยึดแน่น", useEn: "Gears, bushes and fixed components" },
  { code: "H7/p6", typeTh: "อัดแน่น", typeEn: "Press fit", useTh: "ข้อต่อถาวร รับแรงบิด", useEn: "Permanent joints and torque transfer" },
];

const topicNotes: Record<string, { th: string[]; en: string[] }> = {
  "Linear dimensions": { th: ["ใช้เฉพาะมิติที่ไม่มี tolerance ระบุแยก", "f = ละเอียด, m = ปานกลาง, c = หยาบ, v = หยาบมาก", "ข้อความใน title block เช่น ISO 2768-m เป็นตัวกำหนด class"], en: ["Applies only when no individual tolerance is shown", "f fine, m medium, c coarse, v very coarse", "The title-block callout defines the class"] },
  "Edges & angles": { th: ["มุมใช้ความยาวด้านที่สั้นกว่าเป็นฐานเลือกช่วง", "รัศมีภายนอกและ chamfer มีตารางแยกจากมิติเชิงเส้น", "มิติที่ระบุ tolerance แล้วไม่ใช้ค่าทั่วไปซ้ำ"], en: ["Angular tolerance uses the shorter side length", "External radii and chamfers use a separate table", "Do not apply a general tolerance twice"] },
  "General geometrical tolerance": { th: ["ต้องระบุ class H, K หรือ L ใน title block", "ค่า flatness/straightness ขึ้นกับช่วงความยาว", "GD&T ที่ระบุเป็นราย feature มีลำดับเหนือ general tolerance"], en: ["Title block identifies class H, K or L", "Flatness and straightness depend on length", "An individual GD&T callout takes precedence"] },
  "IT grades": { th: ["เลข IT ต่ำ = tolerance แคบและผลิตยากขึ้น", "ค่า IT เปลี่ยนตามช่วง nominal size", "IT grade บอกความกว้าง zone แต่ยังไม่บอกตำแหน่ง zone"], en: ["Lower IT number means a tighter tolerance", "IT value changes with nominal-size step", "IT grade defines width, not zone position"] },
  "Holes & shafts": { th: ["ตัวอักษรใหญ่ใช้กับรู ตัวอักษรเล็กใช้กับเพลา", "H hole-basis มี lower deviation = 0", "ต้องคำนวณ min/max ของทั้งรูและเพลาก่อนสรุปชนิด fit"], en: ["Uppercase letters are holes; lowercase are shafts", "H hole-basis has zero lower deviation", "Use both hole and shaft limits to classify the fit"] },
  "GD&T": { th: ["Form ไม่ต้องอ้าง datum", "Orientation และ location มักต้องอ้าง datum", "MMC/LMC/RFS เปลี่ยนเงื่อนไขขอบเขต tolerance"], en: ["Form controls do not require a datum", "Orientation and location usually reference datums", "MMC, LMC and RFS change the tolerance boundary"] },
  "Metric threads": { th: ["M ตามด้วย diameter × pitch", "เกลียวในทั่วไปใช้ 6H และเกลียวนอกทั่วไปใช้ 6g", "ขนาดดอก tap drill เป็นค่าเตรียมงาน ไม่ใช่ minor diameter สำหรับตรวจรับ"], en: ["M is followed by diameter × pitch", "6H internal and 6g external are common", "Tap drill size is a process value, not an inspection limit"] },
  "Pipe threads": { th: ["Rp/G เป็นเกลียวขนาน", "R เป็นเกลียวนอก taper และ Rc เป็นเกลียวใน taper", "ห้ามสรุปว่า BSPP และ BSPT ใช้แทนกันได้จาก pitch อย่างเดียว"], en: ["Rp/G are parallel forms", "R is external taper and Rc internal taper", "Do not interchange BSPP and BSPT based on pitch alone"] },
  "Surface finish": { th: ["Ra ต่ำไม่ได้แปลว่า geometry แม่นเสมอ", "กระบวนการต้องทำได้ทั้งขนาด รูปทรง และผิว", "ระบุ lay หรือ machining allowance เมื่อมีผลต่อหน้าที่"], en: ["Low Ra does not guarantee geometric accuracy", "The process must satisfy size, geometry and finish", "Specify lay or machining allowance where functional"] },
  "Keys & keyways": { th: ["เลือกหน้าตัดลิ่มจาก diameter ของเพลา", "fit ด้านข้างลิ่มเป็นตัวถ่ายทอด torque", "ตรวจทั้งความลึกร่องเพลาและดุม"], en: ["Select key section from shaft diameter", "Key side fit transfers torque", "Check both shaft and hub keyway depths"] },
  "Bolt grades": { th: ["8.8: ตัวหน้า ×100 เป็น tensile strength โดยประมาณ", "ผลคูณเลขหน้าและเลขหลังสัมพันธ์กับ yield strength", "แรงขันจริงขึ้นกับเกลียว ผิวเคลือบ และ lubrication"], en: ["For 8.8, first number ×100 approximates tensile strength", "The two numbers relate to yield strength", "Torque depends on thread, coating and lubrication"] },
  "Hardness conversion": { th: ["ตารางแปลงเป็นค่าประมาณสำหรับวัสดุกลุ่มที่กำหนด", "อย่าแปลงข้ามสเกลเพื่อใช้เป็น acceptance โดยไม่มีข้อตกลง", "ชิ้นบางและผิวชุบแข็งต้องเลือกแรงกดให้เหมาะ"], en: ["Conversions are approximate and material-dependent", "Do not use a conversion for acceptance without agreement", "Thin parts and case-hardened surfaces require suitable test force"] },
  "Welding symbols": { th: ["ตำแหน่งสัญลักษณ์บน/ล่างเส้นอ้างอิงระบุด้านงาน", "ตัวเลขด้านซ้ายมักเป็นขนาดรอยเชื่อม", "ความยาวและ pitch อยู่ด้านขวาตามระบบสัญลักษณ์"], en: ["Symbol position identifies the applicable side", "Left-side value commonly gives weld size", "Length and pitch are shown to the right"] },
  "Standards equivalents": { th: ["มาตรฐานเทียบเคียงไม่จำเป็นต้องเท่ากันทุกข้อ", "ตรวจ edition และขอบเขตก่อนแทนมาตรฐาน", "TIS/JIS/DIN อาจรับ ISO แต่มีข้อกำหนดประเทศเพิ่มเติม"], en: ["Equivalent does not mean identical in every clause", "Verify edition and scope before substitution", "National standards may adopt ISO with local provisions"] },
  "Tapers & holders": { th: ["Morse taper เหมาะกับแรงตามแกนและการยึดตัวเอง", "7/24 steep taper ใช้ drawbar และเปลี่ยน tool ได้เร็ว", "HSK สัมผัสทั้ง taper และหน้า flange เหมาะกับรอบสูง"], en: ["Morse taper is self-holding for axial loads", "7/24 steep taper uses a drawbar and fast tool changes", "HSK contacts taper and flange face for high speed"] },
};

function iso286StepIndex(n: number) {
  const index = iso286SizeSteps.findIndex(([lo, hi], stepIndex) => (stepIndex === 0 ? n >= lo : n > lo) && n <= hi);
  return index < 0 ? (n < 0.5 ? 0 : iso286SizeSteps.length - 1) : index;
}

function itWidthMicrons(nominal: number, grade: number) {
  const gradeIndex = itGradeOptions.indexOf(grade as (typeof itGradeOptions)[number]);
  return itWidthsByStep[iso286StepIndex(nominal)][Math.max(0, gradeIndex)];
}

function shaftDeviationMicrons(zone: ShaftZone, nominal: number, grade: number): Deviation {
  const stepIndex = iso286StepIndex(nominal);
  const width = itWidthMicrons(nominal, grade);
  if (zone === "js") return { lower: -width / 2, upper: width / 2 };
  if (zone === "h") return { lower: -width, upper: 0 };
  if (zone === "g" || zone === "f" || zone === "e" || zone === "d") {
    const upper = shaftUpperByStep[zone][stepIndex];
    return { lower: upper - width, upper };
  }
  const lower = shaftLowerByStep[zone][stepIndex];
  return { lower, upper: lower + width };
}

function formatMm(value: number) {
  return value.toFixed(4).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

function formatLimitMm(value: number) {
  const hasHalfMicron = Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-7;
  return value.toFixed(hasHalfMicron ? 4 : 3);
}

function formatMicrons(value: number) {
  const formatted = Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
  return `${value > 0 ? "+" : ""}${formatted}`;
}

export default function TolerancePage() {
  const locale = useLocale();
  const th = locale === "th";
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<ToleranceCategoryId>("fits");
  const [generalTab, setGeneralTab] = useState<GeneralTab>("linear");
  const [nominal, setNominal] = useState(50);
  const [tolClass, setTolClass] = useState<"f"|"m"|"c"|"v">("m");
  const [iso286Tab, setIso286Tab] = useState<Iso286Tab>("fits");
  const [fitNominal, setFitNominal] = useState(50);
  const [itGrade, setItGrade] = useState(7);
  const [holeGrade, setHoleGrade] = useState(7);
  const [shaftZone, setShaftZone] = useState<ShaftZone>("g");
  const [shaftGrade, setShaftGrade] = useState(6);
  const [activeTopic, setActiveTopic] = useState(4);
  const activeCategoryConfig = toleranceCategories.find((category)=>category.id===activeCategory) || toleranceCategories[1];
  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return topics.filter((x, index) => {
      const matchesCategory = activeCategoryConfig.topicIndexes.includes(index);
      const searchKeywords = x.en === "Holes & shafts" ? "h7 h6 g6 f7 k6 n6 p6 clearance transition interference" : x.en === "IT grades" ? "it5 it6 it7 it8 it9 it10 it11" : "";
      const matchesQuery = `${x.standard} ${x.th} ${x.en} ${x.detailTh} ${x.detailEn} ${searchKeywords}`.toLowerCase().includes(normalizedQuery);
      return normalizedQuery ? matchesQuery : matchesCategory;
    });
  }, [activeCategoryConfig.topicIndexes, query]);
  const selectedTopic = topics[activeTopic] || topics[0];
  const selectedNotes = topicNotes[selectedTopic.en]?.[th ? "th" : "en"] || [];
  const row = linearRanges.find((x, index) => (index === 0 ? nominal >= x.min : nominal > x.min) && nominal <= x.max);
  const generalTol = row?.[tolClass] ?? null;
  const validFitNominal = Number.isFinite(fitNominal) && fitNominal >= 0.5 && fitNominal <= 500;
  const fitNominalForTable = Math.min(500, Math.max(0.5, Number.isFinite(fitNominal) ? fitNominal : 0.5));
  const itMicron = itWidthMicrons(fitNominalForTable, itGrade);
  const holeDeviation: Deviation = { lower: 0, upper: itWidthMicrons(fitNominalForTable, holeGrade) };
  const shaftDeviation = shaftDeviationMicrons(shaftZone, fitNominalForTable, shaftGrade);
  const minimumClearance = holeDeviation.lower - shaftDeviation.upper;
  const maximumClearance = holeDeviation.upper - shaftDeviation.lower;
  const fitKind = minimumClearance >= 0 ? "clearance" : maximumClearance <= 0 ? "interference" : "transition";
  const fitKindLabel = fitKind === "clearance" ? (th ? "สวมหลวม (Clearance)" : "Clearance fit") : fitKind === "interference" ? (th ? "สวมอัด (Interference)" : "Interference fit") : (th ? "สวมคาบเกี่ยว (Transition)" : "Transition fit");
  const fitKindClass = fitKind === "clearance" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : fitKind === "interference" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-800";

  const applyFitPreset = (hole: number, zone: ShaftZone, shaft: number) => {
    setIso286Tab("fits");
    setHoleGrade(hole);
    setShaftZone(zone);
    setShaftGrade(shaft);
  };

  const handleSearchChange = (value: string) => {
    setQuery(value);
    const normalizedQuery = value.trim().toLowerCase();
    if (!normalizedQuery) return;
    const aliasTopic = [
      { test: /(^|\s)it\d+|it grade|เกรด it/, index: 3 },
      { test: /(^|\s)h\d+|(^|\s)(?:js|[gfhkednp])\d+|fit|shaft|hole|การสวม|รูและเพลา/, index: 4 },
      { test: /(^|\s)ra(?:\s|$)|rough|surface finish|ความหยาบ|iso 1302/, index: 8 },
      { test: /gd&t|gdt|iso 1101/, index: 5 },
      { test: /pipe|bsp|iso 7|iso 228|เกลียวท่อ/, index: 7 },
      { test: /metric|iso 261|iso 965|เกลียวเมตริก/, index: 6 },
      { test: /key|keyway|ลิ่ม|ร่องลิ่ม|din 6885/, index: 9 },
      { test: /bolt|โบลต์|น็อต|iso 898/, index: 10 },
      { test: /hardness|hrc|hrb|ความแข็ง|iso 18265/, index: 11 },
      { test: /weld|เชื่อม|iso 2553/, index: 12 },
      { test: /equivalent|cross-reference|มาตรฐานเทียบ|jis|din|asme/, index: 13 },
      { test: /taper|holder|hsk|morse|เทเปอร์/, index: 14 },
      { test: /edge|angle|chamfer|ขอบ|มุม|ลบคม/, index: 1 },
      { test: /geometric|เรขาคณิต|flatness|straightness|ความราบ|ความตรง/, index: 2 },
      { test: /iso 2768|linear|เชิงเส้น/, index: 0 },
    ].find((alias) => alias.test.test(normalizedQuery));
    const topicIndex = aliasTopic?.index ?? topics.findIndex((topic) => {
      const searchKeywords = topic.en === "Holes & shafts" ? "h7 h6 g6 f7 k6 n6 p6 clearance transition interference" : topic.en === "IT grades" ? "it5 it6 it7 it8 it9 it10 it11" : "";
      return `${topic.standard} ${topic.th} ${topic.en} ${topic.detailTh} ${topic.detailEn} ${searchKeywords}`.toLowerCase().includes(normalizedQuery);
    });
    if (topicIndex < 0) return;
    setActiveTopic(topicIndex);
    if (topicIndex === 4) setIso286Tab("fits");
    if (topicIndex === 3) setIso286Tab("grades");
    if (topicIndex >= 0 && topicIndex <= 2) setGeneralTab(topicIndex === 0 ? "linear" : topicIndex === 1 ? "edges" : "geometric");
    const category = toleranceCategories.find((item) => item.topicIndexes.includes(topicIndex));
    if (category) setActiveCategory(category.id);
  };

  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <Navbar />
    <main>
      <section className="relative overflow-hidden border-b border-blue-100 bg-gradient-to-r from-blue-50 via-white to-purple-50">
        <div className="absolute inset-0 opacity-30 [background-image:linear-gradient(#dbeafe_1px,transparent_1px),linear-gradient(90deg,#dbeafe_1px,transparent_1px)] [background-size:32px_32px]" />
        <div className="relative mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 p-3 text-white shadow-lg shadow-blue-900/15"><Calculator size={24}/></div>
              <div><div className="text-xs font-black uppercase tracking-[.16em] text-blue-600">CNC Costify</div><h1 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Tolerance Desk</h1><p className="mt-0.5 text-sm text-slate-500">{th ? "คู่มือหน้างานสำหรับช่างและวิศวกร CNC" : "Shop-floor reference for CNC teams"}</p></div>
            </div>
            <div className="relative w-full lg:w-80"><Search className="absolute left-3.5 top-3 text-slate-400" size={18}/><input value={query} onChange={(e)=>handleSearchChange(e.target.value)} placeholder={th ? "ค้นหา H7, เกลียว, Ra..." : "Search H7, threads, Ra..."} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm shadow-sm outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"/></div>
          </div>

          <nav className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label={th ? "หมวดเครื่องมือ Tolerance" : "Tolerance tool categories"}>
            {toleranceCategories.map((category)=>{const Icon=category.icon;const active=activeCategory===category.id;return <button type="button" key={category.id} onClick={()=>{setActiveCategory(category.id);setActiveTopic(category.topicIndexes[0]);setQuery("");if(category.id==="general")setGeneralTab("linear");}} className={`flex min-w-max items-center gap-2 rounded-full border px-4 py-2 text-sm font-black transition ${active ? "border-blue-600 bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-md shadow-blue-900/15" : "border-slate-200 bg-white/90 text-slate-600 hover:border-blue-300 hover:text-blue-700"}`}><Icon size={16}/>{th ? category.th : category.en}</button>})}
          </nav>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {query.trim() && filtered.length === 0 ? <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center shadow-sm"><Search className="mx-auto text-slate-300" size={40}/><h2 className="mt-4 text-xl font-black">{th ? "ไม่พบหัวข้อที่ค้นหา" : "No matching reference"}</h2><p className="mt-2 text-sm text-slate-500">{th ? "ลองค้นหา H7, ISO 2768, เกลียว, GD&T, Ra, โบลต์ หรือเทเปอร์" : "Try H7, ISO 2768, threads, GD&T, Ra, bolts or tapers."}</p></div> : null}
        {activeCategory === "general" && (!query.trim() || filtered.length > 0) ? <GeneralTabs value={generalTab} onChange={setGeneralTab} th={th}/> : null}
        <div className={`${query.trim() && filtered.length === 0 ? "hidden" : "grid"} gap-5`}>
          {activeCategory === "general" && generalTab === "linear" ? <div className="rounded-3xl border border-blue-100 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3"><div className="rounded-xl bg-blue-100 p-2 text-blue-700"><Ruler/></div><div><h2 className="text-xl font-black">ISO 2768-1</h2><p className="text-sm text-slate-500">{th ? "ค่าความเผื่อทั่วไปของขนาดเชิงเส้น" : "General linear tolerances"}</p></div></div>
            <div className="mt-6 grid grid-cols-2 gap-4"><label className="text-sm font-bold text-slate-600">{th ? "ขนาด Nominal (mm)" : "Nominal size (mm)"}<input type="number" min="0.5" value={nominal} onChange={(e)=>setNominal(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-lg font-bold outline-none focus:border-blue-500"/></label><label className="text-sm font-bold text-slate-600">{th ? "Tolerance class" : "Tolerance class"}<select value={tolClass} onChange={(e)=>setTolClass(e.target.value as typeof tolClass)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-lg font-bold outline-none focus:border-blue-500"><option value="f">f — fine</option><option value="m">m — medium</option><option value="c">c — coarse</option><option value="v">v — very coarse</option></select></label></div>
            <div className="mt-5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 p-5 text-white"><div className="text-sm text-blue-100">{th ? "ผลอ้างอิง" : "Reference result"}</div><div className="mt-1 text-3xl font-black">{generalTol == null ? "—" : `± ${generalTol} mm`}</div><div className="mt-2 text-sm text-blue-100">{generalTol == null ? (th ? "ช่วงนี้ไม่มีค่ากำหนดใน class ที่เลือก" : "No value defined for this class/range") : `${(nominal-generalTol).toFixed(3)} – ${(nominal+generalTol).toFixed(3)} mm`}</div></div>
          </div> : null}

          {activeCategory === "fits" ? <div className="overflow-hidden rounded-3xl border border-purple-100 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 p-6 pb-4">
              <div className="flex items-center gap-3"><div className="rounded-xl bg-gradient-to-br from-blue-100 to-purple-100 p-2 text-purple-700"><Gauge/></div><div><h2 className="text-xl font-black">ISO 286 — {th ? "พิกัดและการสวม" : "Limits & fits"}</h2><p className="text-sm text-slate-500">{th ? "กดเลือก H7 และคู่เพลา แล้วดูค่าต่ำสุด–สูงสุดทันที" : "Select H7 and a shaft class to see both limits instantly."}</p></div></div>
              <div className="inline-flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label={th ? "โหมด ISO 286" : "ISO 286 mode"}>
                <button type="button" role="tab" aria-selected={iso286Tab === "fits"} onClick={()=>setIso286Tab("fits")} className={`rounded-lg px-4 py-2 text-sm font-black transition ${iso286Tab === "fits" ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow" : "text-slate-600 hover:text-blue-700"}`}>{th ? "การสวม" : "Fits"}</button>
                <button type="button" role="tab" aria-selected={iso286Tab === "grades"} onClick={()=>setIso286Tab("grades")} className={`rounded-lg px-4 py-2 text-sm font-black transition ${iso286Tab === "grades" ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow" : "text-slate-600 hover:text-blue-700"}`}>{th ? "เกรด IT" : "IT grades"}</button>
              </div>
            </div>

            <div className="border-t border-slate-100 bg-gradient-to-br from-white via-blue-50/30 to-purple-50/40 p-5 sm:p-6">
              <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
                <div>
                  <label className="block text-sm font-black text-slate-700">{th ? "ขนาด Nominal (mm)" : "Nominal size (mm)"}<input aria-label={th ? "ขนาด nominal สำหรับ ISO 286" : "ISO 286 nominal size"} type="number" min="0.5" max="500" step="0.001" value={fitNominal} onChange={(e)=>setFitNominal(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-lg font-black outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"/></label>
                  {!validFitNominal ? <p className="mt-2 text-xs font-bold text-rose-600">{th ? "รองรับขนาด 0.5–500 mm" : "Supported range: 0.5–500 mm"}</p> : null}

                  {iso286Tab === "fits" ? <>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <label className="text-sm font-black text-slate-700">{th ? "รู (Hole)" : "Hole"}<select aria-label={th ? "เลือกพิกัดรู" : "Select hole tolerance"} value={holeGrade} onChange={(e)=>setHoleGrade(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-lg font-black text-blue-700 outline-none focus:border-blue-500">{holeGradeOptions.map((grade)=><option key={grade} value={grade}>H{grade}</option>)}</select></label>
                      <label className="text-sm font-black text-slate-700">{th ? "เพลา (Shaft)" : "Shaft"}<select aria-label={th ? "เลือกพิกัดเพลา" : "Select shaft tolerance"} value={`${shaftZone}${shaftGrade}`} onChange={(e)=>{const match=/^(js|[hgfedknp])(\d+)$/.exec(e.target.value);if(match){setShaftZone(match[1] as ShaftZone);setShaftGrade(Number(match[2]));}}} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-lg font-black text-purple-700 outline-none focus:border-purple-500">{shaftGroups.map((group)=><optgroup key={group.zone} label={group.zone}>{group.grades.map((grade)=><option key={`${group.zone}${grade}`} value={`${group.zone}${grade}`}>{group.zone}{grade}</option>)}</optgroup>)}</select></label>
                    </div>
                    <div className="mt-5"><div className="text-xs font-black uppercase tracking-[.12em] text-slate-500">{th ? "คู่ที่ใช้บ่อย — กดเลือกได้เลย" : "Common presets — click to apply"}</div><div className="mt-2 flex flex-wrap gap-2">{fitPresets.map((preset)=>{const code=`H${preset.hole}/${preset.zone}${preset.shaft}`;const active=holeGrade===preset.hole&&shaftZone===preset.zone&&shaftGrade===preset.shaft;return <button type="button" key={code} onClick={()=>applyFitPreset(preset.hole,preset.zone,preset.shaft)} className={`rounded-lg border px-3 py-1.5 text-sm font-black transition ${active ? "border-blue-600 bg-blue-600 text-white shadow" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-700"}`}>{code}</button>})}</div></div>
                  </> : <>
                    <div className="mt-5 text-sm font-black text-slate-700">{th ? "เลือกเกรดมาตรฐาน" : "Select a standard grade"}</div>
                    <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">{itGradeOptions.map((grade)=><button type="button" key={grade} onClick={()=>setItGrade(grade)} className={`rounded-xl border px-2 py-3 text-sm font-black transition ${itGrade === grade ? "border-purple-600 bg-purple-600 text-white shadow" : "border-slate-200 bg-white text-slate-700 hover:border-purple-300 hover:text-purple-700"}`}>IT{grade}</button>)}</div>
                  </>}
                </div>

                {!validFitNominal ? <div className="flex min-h-48 items-center justify-center rounded-2xl border border-dashed border-rose-300 bg-rose-50 p-6 text-center"><div><div className="text-lg font-black text-rose-800">{th ? "กรอกขนาด 0.5–500 mm" : "Enter a size from 0.5–500 mm"}</div><p className="mt-2 text-sm text-rose-700">{th ? "ระบบจะไม่แสดงผล ISO 286 จนกว่าขนาด Nominal จะอยู่ในช่วงที่รองรับ" : "ISO 286 results stay hidden until the nominal size is within the supported range."}</p></div></div> : iso286Tab === "fits" ? <div className="rounded-2xl border border-blue-100 bg-white p-4 shadow-lg shadow-blue-900/5 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-xs font-black uppercase tracking-[.14em] text-blue-600">{th ? "ผลการสวม" : "Fit result"}</div><div className="mt-1 text-3xl font-black tracking-tight text-slate-950">Ø{formatMm(fitNominalForTable)} H{holeGrade}/{shaftZone}{shaftGrade}</div></div><span className={`rounded-full border px-3 py-1.5 text-xs font-black ${fitKindClass}`}>{fitKindLabel}</span></div>
                  <div className="mt-5 grid gap-3 lg:grid-cols-3">
                    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4"><div className="text-xs font-black tracking-wide text-blue-600">{th ? "ขนาดรู" : "Hole limits"} · H{holeGrade}</div><div className="mt-2 text-xl font-black text-slate-950">{formatLimitMm(fitNominalForTable + holeDeviation.lower / 1000)} – {formatLimitMm(fitNominalForTable + holeDeviation.upper / 1000)}</div><div className="mt-1 text-xs font-bold text-slate-500">EI {formatMicrons(holeDeviation.lower)} / ES {formatMicrons(holeDeviation.upper)} μm</div></div>
                    <div className="rounded-xl border border-purple-100 bg-purple-50 p-4"><div className="text-xs font-black tracking-wide text-purple-600">{th ? "ขนาดเพลา" : "Shaft limits"} · {shaftZone}{shaftGrade}</div><div className="mt-2 text-xl font-black text-slate-950">{formatLimitMm(fitNominalForTable + shaftDeviation.lower / 1000)} – {formatLimitMm(fitNominalForTable + shaftDeviation.upper / 1000)}</div><div className="mt-1 text-xs font-bold text-slate-500">ei {formatMicrons(shaftDeviation.lower)} / es {formatMicrons(shaftDeviation.upper)} μm</div></div>
                    <div className="rounded-xl bg-slate-950 p-4 text-white"><div className="text-xs font-black uppercase tracking-wide text-slate-400">{th ? "ช่วงช่องว่าง" : "Clearance range"}</div><div className="mt-2 text-xl font-black">{formatMicrons(minimumClearance)} – {formatMicrons(maximumClearance)} μm</div><div className="mt-1 text-xs font-bold text-slate-400">{th ? "ต่ำสุด – สูงสุด" : "minimum – maximum"}</div></div>
                  </div>
                </div> : <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-600 p-6 text-white shadow-lg shadow-purple-900/15"><div className="text-sm font-bold text-blue-100">ISO 286 · IT{itGrade} · Ø{formatMm(fitNominalForTable)} mm</div><div className="mt-3 text-5xl font-black">{itMicron} <span className="text-2xl">μm</span></div><div className="mt-2 text-lg font-bold text-purple-100">{formatMm(itMicron / 1000)} mm</div><p className="mt-5 text-sm leading-6 text-blue-100">{th ? "ค่า IT คือความกว้างของ tolerance zone เท่านั้น ตำแหน่งจริงต้องเลือกตัวอักษรของรูหรือเพลาในแท็บการสวม" : "IT defines the zone width only. Choose the hole and shaft letters in the Fits tab to place that zone."}</p></div>}
              </div>
            </div>
            <div className="border-t border-slate-100 bg-white px-6 py-3 text-xs leading-5 text-slate-500">{th ? "ตาราง ISO 286 สำหรับช่วง 0.5–500 mm · ค่าลบในช่องว่างหมายถึงเกิดการอัด" : "ISO 286 table values for 0.5–500 mm · negative clearance indicates interference."}</div>
          </div> : null}
        </div>

        <div className={`${query.trim() && filtered.length === 0 ? "hidden" : "grid"} mt-5 gap-5`}>
          {activeCategory === "general" && generalTab === "linear" ? <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="text-2xl font-black">ISO 2768-1:1989</h2><p className="mt-1 text-slate-500">{th ? "ตาราง Linear tolerance ที่ยังพบใช้ทั่วไปใน Drawing" : "Linear tolerance table still commonly seen on drawings"}</p><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[560px] text-center text-sm"><thead><tr className="border-b border-slate-200 text-slate-500"><th className="p-2 text-left">mm</th><th>f</th><th>m</th><th>c</th><th>v</th></tr></thead><tbody>{linearRanges.map((r, rowIndex)=><tr key={r.max} className="border-b border-slate-100 last:border-0"><td className="p-2 text-left font-bold">{rowIndex === 0 ? "" : ">"}{r.min}–{r.max}</td>{([r.f,r.m,r.c,r.v] as (number|null)[]).map((v,i)=><td key={i}>{v == null ? "—" : `±${v}`}</td>)}</tr>)}</tbody></table></div></div> : null}
          {activeCategory === "fits" ? <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-black">{th ? "คู่ Fit ที่ใช้บ่อย" : "Common fit selections"}</h2><p className="mt-1 text-slate-500">{th ? "เริ่มจากวัตถุประสงค์ แล้วตรวจค่าจริงตามขนาด" : "Start from intent, then verify actual limits."}</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">Hole-basis</span></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-slate-500"><th className="p-3">Fit</th><th className="p-3">{th ? "ลักษณะ" : "Type"}</th><th className="p-3">{th ? "งานที่เหมาะ" : "Typical use"}</th></tr></thead><tbody>{fits.map((f)=><tr key={f.code} className="border-b border-slate-100 last:border-0 hover:bg-blue-50/50"><td className="p-3 font-black text-blue-700">{f.code}</td><td className="p-3 font-bold">{th ? f.typeTh : f.typeEn}</td><td className="p-3 text-slate-600">{th ? f.useTh : f.useEn}</td></tr>)}</tbody></table></div></div> : null}
        </div>

        {activeCategory === "general" && (!query.trim() || filtered.length > 0) ? <GeneralReferenceTables tab={generalTab} th={th}/> : null}
        {(!query.trim() || filtered.length > 0) && ["threads", "gdt", "materials", "fabrication"].includes(activeCategory) ? <ReferencePanels key={`${activeCategory}:${activeTopic}`} category={activeCategory as ReferenceCategory} th={th} query={query}/> : null}

        {false ? <><div className="mt-12 flex items-center justify-between gap-4"><div><h2 className="text-2xl font-black">{th ? "ผลการค้นหา" : "Search results"}</h2><p className="mt-1 text-slate-500">{th ? "เลือกหัวข้อเพื่ออ่านคำอธิบายเพิ่มเติม" : "Choose a result for additional guidance."}</p></div></div>
        <div className="mt-5 overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-xl shadow-blue-900/5 lg:grid lg:grid-cols-[290px_1fr]">
          <aside className="border-b border-blue-100 bg-gradient-to-b from-slate-950 via-blue-950 to-indigo-950 p-3 lg:border-b-0 lg:border-r">
            <div className="mb-3 px-3 pt-2 text-xs font-black uppercase tracking-[.16em] text-blue-200">{query ? (th ? "ผลการค้นหา" : "Search results") : (th ? activeCategoryConfig.th : activeCategoryConfig.en)}</div>
            <div className="flex gap-2 overflow-x-auto pb-2 lg:block lg:space-y-1 lg:overflow-visible">{filtered.map((x)=>{const Icon=x.icon;const idx=topics.findIndex((t)=>t.en===x.en);const on=idx===activeTopic;return <button key={x.en} onClick={()=>setActiveTopic(idx)} className={`flex min-w-max items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition lg:w-full ${on ? "bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg" : "text-slate-300 hover:bg-white/10 hover:text-white"}`}><Icon size={18}/><span className="flex-1">{th ? x.th : x.en}</span><span className={`hidden text-[10px] lg:inline ${on ? "text-blue-100" : "text-slate-500"}`}>{x.standard}</span></button>})}</div>
          </aside>
          <section className="relative min-h-[440px] overflow-hidden p-6 sm:p-8">
            <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-purple-100/60 blur-3xl"/><div className="absolute -bottom-24 left-20 h-56 w-56 rounded-full bg-blue-100/70 blur-3xl"/>
            <div className="relative">
              <div className="flex flex-wrap items-start justify-between gap-4"><div><span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700">{selectedTopic.standard}</span><h3 className="mt-3 text-3xl font-black">{th ? selectedTopic.th : selectedTopic.en}</h3><p className="mt-3 max-w-3xl text-base leading-7 text-slate-600">{th ? selectedTopic.detailTh : selectedTopic.detailEn}</p></div><div className="rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 p-4 text-white shadow-lg"><selectedTopic.icon size={32}/></div></div>
              <div className="mt-7 grid gap-3 sm:grid-cols-3">{selectedNotes.map((n,i)=><div key={n} className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm"><div className="mb-3 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-purple-600 text-xs font-black text-white">{i+1}</div><p className="text-sm leading-6 text-slate-700">{n}</p></div>)}</div>
              <div className="mt-7 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-purple-50 p-5"><div className="font-black text-slate-900">{th ? "วิธีใช้งานใน CNC Costify" : "How to use it in CNC Costify"}</div><p className="mt-2 text-sm leading-6 text-slate-600">{selectedTopic.en === "Linear dimensions" ? (th ? "ใส่ Nominal และเลือก class ในเครื่องคำนวณ ISO 2768 ด้านบน ระบบจะแสดงค่าต่ำสุด–สูงสุดทันที" : "Enter the nominal size and class in the ISO 2768 calculator above.") : selectedTopic.en === "IT grades" ? (th ? "กดแท็บเกรด IT ด้านบน ใส่ Nominal แล้วกดเกรดที่ต้องการเพื่อดูความกว้าง tolerance" : "Open the IT grades tab, enter the nominal size and click the required grade.") : selectedTopic.en === "Holes & shafts" ? (th ? "เปิดแท็บการสวม เลือก H7 และพิกัดเพลา หรือกดคู่ Preset เพื่อดู limits และช่วงช่องว่างทันที" : "Open the Fits tab, select H7 and a shaft class or use a preset to see limits and clearance.") : (th ? "เลือกหัวข้อนี้เพื่อใช้เป็น checklist อ่าน Drawing และกำหนดกระบวนการผลิต โดยยึดข้อกำหนดในแบบเป็นหลัก" : "Use this topic as a drawing-review and process-planning checklist; the drawing remains authoritative.")}</p></div>
            </div>
          </section>
        </div></> : null}

        <div className="mt-10 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><strong>{th ? "หลักการใช้งาน:" : "Engineering note:"}</strong> {th ? "หน้านี้เป็นเครื่องมืออ้างอิงสำหรับประเมินและสื่อสารงานผลิต แบบ Drawing, ข้อกำหนดลูกค้า และมาตรฐานฉบับที่โครงการระบุ มีลำดับเหนือผลจากเครื่องมือนี้เสมอ การเลือก tolerance ที่แคบเกินความจำเป็นทำให้เวลาตัดเฉือนและต้นทุนตรวจสอบสูงขึ้น" : "This is a manufacturing reference tool. The drawing, customer specification and the project-specified edition of each standard always take precedence. Unnecessarily tight tolerances increase machining and inspection cost."}</div>
      </section>
    </main>
    <Footer />
  </div>;
}
