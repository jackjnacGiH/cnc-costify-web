export type MetricThreadRow = {
  designation: string;
  pitch: number;
  tapDrill: number;
  pitchDiameter: number;
  minorDiameter: number;
  clearanceDrill?: number;
};

export const metricCoarseThreads: readonly MetricThreadRow[] = [
  { designation: "M1.6", pitch: 0.35, tapDrill: 1.25, pitchDiameter: 1.373, minorDiameter: 1.221, clearanceDrill: 1.8 },
  { designation: "M2", pitch: 0.4, tapDrill: 1.6, pitchDiameter: 1.74, minorDiameter: 1.567, clearanceDrill: 2.4 },
  { designation: "M2.5", pitch: 0.45, tapDrill: 2.05, pitchDiameter: 2.208, minorDiameter: 2.013, clearanceDrill: 2.9 },
  { designation: "M3", pitch: 0.5, tapDrill: 2.5, pitchDiameter: 2.675, minorDiameter: 2.459, clearanceDrill: 3.4 },
  { designation: "M4", pitch: 0.7, tapDrill: 3.3, pitchDiameter: 3.545, minorDiameter: 3.242, clearanceDrill: 4.5 },
  { designation: "M5", pitch: 0.8, tapDrill: 4.2, pitchDiameter: 4.48, minorDiameter: 4.134, clearanceDrill: 5.5 },
  { designation: "M6", pitch: 1, tapDrill: 5, pitchDiameter: 5.35, minorDiameter: 4.917, clearanceDrill: 6.6 },
  { designation: "M8", pitch: 1.25, tapDrill: 6.8, pitchDiameter: 7.188, minorDiameter: 6.647, clearanceDrill: 9 },
  { designation: "M10", pitch: 1.5, tapDrill: 8.5, pitchDiameter: 9.026, minorDiameter: 8.376, clearanceDrill: 11 },
  { designation: "M12", pitch: 1.75, tapDrill: 10.2, pitchDiameter: 10.863, minorDiameter: 10.106, clearanceDrill: 13.5 },
  { designation: "M14", pitch: 2, tapDrill: 12, pitchDiameter: 12.701, minorDiameter: 11.835, clearanceDrill: 15.5 },
  { designation: "M16", pitch: 2, tapDrill: 14, pitchDiameter: 14.701, minorDiameter: 13.835, clearanceDrill: 17.5 },
  { designation: "M18", pitch: 2.5, tapDrill: 15.5, pitchDiameter: 16.376, minorDiameter: 15.294, clearanceDrill: 20 },
  { designation: "M20", pitch: 2.5, tapDrill: 17.5, pitchDiameter: 18.376, minorDiameter: 17.294, clearanceDrill: 22 },
  { designation: "M22", pitch: 2.5, tapDrill: 19.5, pitchDiameter: 20.376, minorDiameter: 19.294, clearanceDrill: 24 },
  { designation: "M24", pitch: 3, tapDrill: 21, pitchDiameter: 22.051, minorDiameter: 20.752, clearanceDrill: 26 },
  { designation: "M27", pitch: 3, tapDrill: 24, pitchDiameter: 25.051, minorDiameter: 23.752, clearanceDrill: 30 },
  { designation: "M30", pitch: 3.5, tapDrill: 26.5, pitchDiameter: 27.727, minorDiameter: 26.211, clearanceDrill: 33 },
  { designation: "M33", pitch: 3.5, tapDrill: 29.5, pitchDiameter: 30.727, minorDiameter: 29.211, clearanceDrill: 36 },
  { designation: "M36", pitch: 4, tapDrill: 32, pitchDiameter: 33.402, minorDiameter: 31.67, clearanceDrill: 39 },
  { designation: "M42", pitch: 4.5, tapDrill: 37.5, pitchDiameter: 39.077, minorDiameter: 37.129, clearanceDrill: 45 },
  { designation: "M48", pitch: 5, tapDrill: 43, pitchDiameter: 44.752, minorDiameter: 42.587, clearanceDrill: 52 },
];

export const metricFineThreads: readonly MetricThreadRow[] = [
  { designation: "M8×1", pitch: 1, tapDrill: 7, pitchDiameter: 7.35, minorDiameter: 6.917 },
  { designation: "M10×1.25", pitch: 1.25, tapDrill: 8.8, pitchDiameter: 9.188, minorDiameter: 8.647 },
  { designation: "M10×1", pitch: 1, tapDrill: 9, pitchDiameter: 9.35, minorDiameter: 8.917 },
  { designation: "M12×1.5", pitch: 1.5, tapDrill: 10.5, pitchDiameter: 11.026, minorDiameter: 10.376 },
  { designation: "M12×1.25", pitch: 1.25, tapDrill: 10.8, pitchDiameter: 11.188, minorDiameter: 10.647 },
  { designation: "M14×1.5", pitch: 1.5, tapDrill: 12.5, pitchDiameter: 13.026, minorDiameter: 12.376 },
  { designation: "M16×1.5", pitch: 1.5, tapDrill: 14.5, pitchDiameter: 15.026, minorDiameter: 14.376 },
  { designation: "M18×1.5", pitch: 1.5, tapDrill: 16.5, pitchDiameter: 17.026, minorDiameter: 16.376 },
  { designation: "M20×1.5", pitch: 1.5, tapDrill: 18.5, pitchDiameter: 19.026, minorDiameter: 18.376 },
  { designation: "M22×1.5", pitch: 1.5, tapDrill: 20.5, pitchDiameter: 21.026, minorDiameter: 20.376 },
  { designation: "M24×2", pitch: 2, tapDrill: 22, pitchDiameter: 22.701, minorDiameter: 21.835 },
  { designation: "M30×2", pitch: 2, tapDrill: 28, pitchDiameter: 28.701, minorDiameter: 27.835 },
  { designation: "M36×3", pitch: 3, tapDrill: 33, pitchDiameter: 34.051, minorDiameter: 32.752 },
];

export const pipeThreads = [
  { designation: "R/Rc ⅛", tpi: 28, pitch: 0.907, majorDiameter: 9.728, tapDrill: 8.4 },
  { designation: "R/Rc ¼", tpi: 19, pitch: 1.337, majorDiameter: 13.157, tapDrill: 11.2 },
  { designation: "R/Rc ⅜", tpi: 19, pitch: 1.337, majorDiameter: 16.662, tapDrill: 14.75 },
  { designation: "R/Rc ½", tpi: 14, pitch: 1.814, majorDiameter: 20.955, tapDrill: 18.25 },
  { designation: "R/Rc ¾", tpi: 14, pitch: 1.814, majorDiameter: 26.441, tapDrill: 23.75 },
  { designation: "R/Rc 1", tpi: 11, pitch: 2.309, majorDiameter: 33.249, tapDrill: 30 },
  { designation: "R/Rc 1¼", tpi: 11, pitch: 2.309, majorDiameter: 41.91, tapDrill: 38.75 },
  { designation: "R/Rc 1½", tpi: 11, pitch: 2.309, majorDiameter: 47.803, tapDrill: 44.5 },
  { designation: "R/Rc 2", tpi: 11, pitch: 2.309, majorDiameter: 59.614, tapDrill: 56 },
] as const;

export const gdtCharacteristics = [
  { code: "STR", en: "Straightness", th: "ความตรง", groupEn: "Form", groupTh: "รูปทรง", datum: "no" },
  { code: "FLT", en: "Flatness", th: "ความราบ", groupEn: "Form", groupTh: "รูปทรง", datum: "no" },
  { code: "CIR", en: "Circularity (roundness)", th: "ความกลม", groupEn: "Form", groupTh: "รูปทรง", datum: "no" },
  { code: "CYL", en: "Cylindricity", th: "ความเป็นทรงกระบอก", groupEn: "Form", groupTh: "รูปทรง", datum: "no" },
  { code: "PFL", en: "Profile of a line", th: "โปรไฟล์ของเส้น", groupEn: "Profile", groupTh: "โปรไฟล์", datum: "optional" },
  { code: "PFS", en: "Profile of a surface", th: "โปรไฟล์ของผิว", groupEn: "Profile", groupTh: "โปรไฟล์", datum: "optional" },
  { code: "PAR", en: "Parallelism", th: "ความขนาน", groupEn: "Orientation", groupTh: "ทิศทาง", datum: "yes" },
  { code: "PER", en: "Perpendicularity", th: "ความตั้งฉาก", groupEn: "Orientation", groupTh: "ทิศทาง", datum: "yes" },
  { code: "ANG", en: "Angularity", th: "ความเป็นมุม", groupEn: "Orientation", groupTh: "ทิศทาง", datum: "yes" },
  { code: "POS", en: "Position", th: "ตำแหน่ง", groupEn: "Location", groupTh: "ตำแหน่ง", datum: "yes" },
  { code: "CON", en: "Concentricity / coaxiality", th: "ความร่วมศูนย์", groupEn: "Location", groupTh: "ตำแหน่ง", datum: "yes" },
  { code: "SYM", en: "Symmetry", th: "ความสมมาตร", groupEn: "Location", groupTh: "ตำแหน่ง", datum: "yes" },
  { code: "CRO", en: "Circular run-out", th: "รันเอาต์แบบวงกลม", groupEn: "Run-out", groupTh: "รันเอาต์", datum: "yes" },
  { code: "TRO", en: "Total run-out", th: "รันเอาต์รวม", groupEn: "Run-out", groupTh: "รันเอาต์", datum: "yes" },
] as const;

export const gdtModifiers = [
  { symbol: "Ⓜ", en: "Maximum material condition (MMC)", th: "สภาวะเนื้อวัสดุมากสุด (MMC)" },
  { symbol: "Ⓛ", en: "Least material condition (LMC)", th: "สภาวะเนื้อวัสดุน้อยสุด (LMC)" },
  { symbol: "Ⓟ", en: "Projected tolerance zone", th: "โซนพิกัดแบบยื่น" },
  { symbol: "Ⓔ", en: "Envelope requirement", th: "เงื่อนไขซองหุ้ม" },
  { symbol: "Ⓕ", en: "Free state", th: "สภาพอิสระสำหรับชิ้นงานไม่แข็งเกร็ง" },
  { symbol: "⌀", en: "Cylindrical tolerance zone", th: "โซนพิกัดทรงกระบอก" },
] as const;

export const surfaceFinishRows = [
  { ra: 0.025, grade: "N1", en: "Lapping / superfinishing — gauge or seal faces", th: "ขัดแลป / ซูเปอร์ฟินิช — ผิวเกจหรือหน้าซีล" },
  { ra: 0.05, grade: "N2", en: "Lapping / honing — precision bearings", th: "ขัดแลป / โฮนนิ่ง — แบริ่งความเที่ยงสูง" },
  { ra: 0.1, grade: "N3", en: "Fine honing / cylindrical grinding", th: "โฮนนิ่งละเอียด / เจียรทรงกระบอก" },
  { ra: 0.2, grade: "N4", en: "Precision grinding — sliding surfaces", th: "เจียรละเอียด — ผิวเลื่อน" },
  { ra: 0.4, grade: "N5", en: "Grinding / fine turning — mating fits", th: "เจียร / กลึงละเอียด — ผิวสวมประกอบ" },
  { ra: 0.8, grade: "N6", en: "Fine turning / reaming / grinding", th: "กลึงละเอียด / รีม / เจียร" },
  { ra: 1.6, grade: "N7", en: "Finish turning or milling — general fits", th: "กลึงหรือกัดละเอียด — งานสวมทั่วไป" },
  { ra: 3.2, grade: "N8", en: "Turning / milling — normal machined surfaces", th: "กลึง / กัด — ผิวแมชชีนทั่วไป" },
  { ra: 6.3, grade: "N9", en: "Rough turning / milling / drilling", th: "กลึงหรือกัดหยาบ / เจาะ" },
  { ra: 12.5, grade: "N10", en: "Rough machining / coarse feed", th: "แมชชีนหยาบ / ป้อนหยาบ" },
  { ra: 25, grade: "N11", en: "Sawing / rough cast or forged surface", th: "เลื่อย / ผิวหล่อหรือตีขึ้นรูปหยาบ" },
  { ra: 50, grade: "N12", en: "Flame cut / sand cast without machining", th: "ตัดแก๊ส / หล่อทรายโดยไม่แมชชีน" },
] as const;

export const hardnessHrcRows = [
  { scale: "HRC", value: 20, hv: 244, hbw: 226, tensile: 835 },
  { scale: "HRC", value: 30, hv: 305, hbw: 286, tensile: 1050 },
  { scale: "HRC", value: 40, hv: 392, hbw: 371, tensile: 1350 },
  { scale: "HRC", value: 50, hv: 513, hbw: 481, tensile: 1770 },
  { scale: "HRC", value: 60, hv: 697, hbw: null, tensile: 2400 },
] as const;

export const hardnessHrbRows = [
  { scale: "HRB", value: 60, hv: 118, hbw: 118, tensile: 405 },
  { scale: "HRB", value: 70, hv: 130, hbw: 125, tensile: 460 },
  { scale: "HRB", value: 80, hv: 163, hbw: 163, tensile: 560 },
  { scale: "HRB", value: 90, hv: 195, hbw: 185, tensile: 650 },
  { scale: "HRB", value: 100, hv: 240, hbw: 240, tensile: 820 },
] as const;

export const boltGrades = [
  { grade: "4.6", tensile: 400, yieldStrength: 240, proof: 225, hardness: "120–220", en: "Low / medium carbon", th: "เหล็กคาร์บอนต่ำ / กลาง" },
  { grade: "4.8", tensile: 420, yieldStrength: 340, proof: 310, hardness: "130–220", en: "Low / medium carbon", th: "เหล็กคาร์บอนต่ำ / กลาง" },
  { grade: "5.6", tensile: 500, yieldStrength: 300, proof: 280, hardness: "140–220", en: "Medium carbon", th: "เหล็กคาร์บอนกลาง" },
  { grade: "5.8", tensile: 520, yieldStrength: 420, proof: 380, hardness: "160–220", en: "Low / medium carbon", th: "เหล็กคาร์บอนต่ำ / กลาง" },
  { grade: "6.8", tensile: 600, yieldStrength: 480, proof: 440, hardness: "190–250", en: "Medium carbon", th: "เหล็กคาร์บอนกลาง" },
  { grade: "8.8", tensile: 800, yieldStrength: 640, proof: 580, hardness: "250–320", en: "Medium carbon, quenched and tempered", th: "คาร์บอนกลาง ชุบแข็งและอบคืนไฟ" },
  { grade: "9.8", tensile: 900, yieldStrength: 720, proof: 650, hardness: "290–360", en: "Medium carbon, quenched and tempered", th: "คาร์บอนกลาง ชุบแข็งและอบคืนไฟ" },
  { grade: "10.9", tensile: 1040, yieldStrength: 940, proof: 830, hardness: "320–380", en: "Alloy steel, quenched and tempered", th: "เหล็กผสม ชุบแข็งและอบคืนไฟ" },
  { grade: "12.9", tensile: 1220, yieldStrength: 1100, proof: 970, hardness: "385–435", en: "Alloy steel, quenched and tempered", th: "เหล็กผสม ชุบแข็งและอบคืนไฟ" },
] as const;

export const parallelKeys = [
  ["6–8", "2×2", 1.2, 1], ["8–10", "3×3", 1.8, 1.4], ["10–12", "4×4", 2.5, 1.8],
  ["12–17", "5×5", 3, 2.3], ["17–22", "6×6", 3.5, 2.8], ["22–30", "8×7", 4, 3.3],
  ["30–38", "10×8", 5, 3.3], ["38–44", "12×8", 5, 3.3], ["44–50", "14×9", 5.5, 3.8],
  ["50–58", "16×10", 6, 4.3], ["58–65", "18×11", 7, 4.4], ["65–75", "20×12", 7.5, 4.9],
  ["75–85", "22×14", 9, 5.4], ["85–95", "25×14", 9, 5.4], ["95–110", "28×16", 10, 6.4],
  ["110–130", "32×18", 11, 7.4],
] as const;

export const elementaryWelds = [
  { code: "FIL", en: "Fillet weld", th: "รอยเชื่อมฟิลเลต" },
  { code: "SQ", en: "Square butt", th: "รอยชนขอบตรง" },
  { code: "V", en: "Single-V groove", th: "รอยชนร่องวี" },
  { code: "BEV", en: "Single-bevel groove", th: "รอยชนร่องเอียงข้างเดียว" },
  { code: "U", en: "U groove", th: "รอยชนร่องยู" },
  { code: "J", en: "J groove", th: "รอยชนร่องเจ" },
  { code: "PLG", en: "Plug / slot", th: "รอยเชื่อมอุด / ร่อง" },
  { code: "SPT", en: "Spot / resistance", th: "รอยเชื่อมจุด" },
  { code: "SEA", en: "Seam weld", th: "รอยเชื่อมตะเข็บ" },
  { code: "BCK", en: "Backing / root run", th: "รอยเชื่อมรองหลัง" },
  { code: "SUR", en: "Surfacing / build-up", th: "เชื่อมพอกผิว" },
] as const;

export const supplementaryWelds = [
  { code: "ALL", en: "Weld all around", th: "เชื่อมรอบด้าน" },
  { code: "FLD", en: "Field / site weld", th: "เชื่อมหน้างาน" },
  { code: "FLUSH", en: "Flush finish", th: "ผิวเรียบเสมอ" },
  { code: "CVX", en: "Convex finish", th: "ผิวนูน" },
  { code: "CCV", en: "Concave finish", th: "ผิวเว้า" },
] as const;

export const steepTapers = [
  { designation: "ISO / BT / CAT 30", gauge: 31.75, ratio: "7:24", en: "Light / high-speed spindles", th: "สปินเดิลเบา / รอบสูง" },
  { designation: "ISO / BT / CAT 40", gauge: 44.45, ratio: "7:24", en: "General machining centres", th: "เครื่องแมชชีนนิงทั่วไป" },
  { designation: "ISO / BT / CAT 45", gauge: 57.15, ratio: "7:24", en: "Larger machines", th: "เครื่องขนาดใหญ่" },
  { designation: "ISO / BT / CAT 50", gauge: 69.85, ratio: "7:24", en: "Heavy cuts / large tools", th: "งานตัดหนัก / เครื่องมือใหญ่" },
] as const;

export const hskTapers = [
  { designation: "HSK-A40", gauge: 40, en: "Compact / high speed", th: "กะทัดรัด / รอบสูง" },
  { designation: "HSK-A50", gauge: 50, en: "Small to medium machines", th: "เครื่องเล็กถึงกลาง" },
  { designation: "HSK-A63", gauge: 63, en: "Common general-purpose size", th: "ขนาดที่พบมากสำหรับงานทั่วไป" },
  { designation: "HSK-A80", gauge: 80, en: "Larger / heavier machines", th: "เครื่องใหญ่ / งานหนักขึ้น" },
  { designation: "HSK-A100", gauge: 100, en: "Heavy machining", th: "งานตัดหนัก" },
  { designation: "HSK-A125", gauge: 125, en: "Very large machines", th: "เครื่องขนาดใหญ่มาก" },
] as const;

export const morseTapers = [
  { designation: "MT0", large: 9.045, small: 6.401, length: 50 },
  { designation: "MT1", large: 12.065, small: 9.37, length: 53.5 },
  { designation: "MT2", large: 17.78, small: 14.534, length: 64 },
  { designation: "MT3", large: 23.825, small: 19.76, length: 81 },
  { designation: "MT4", large: 31.267, small: 25.909, length: 102.5 },
  { designation: "MT5", large: 44.399, small: 37.47, length: 129.5 },
  { designation: "MT6", large: 63.348, small: 53.905, length: 182 },
] as const;

export const standardEquivalents = [
  { en: "General tolerances (linear / angular)", th: "พิกัดทั่วไป เชิงเส้น / มุม", iso: "ISO 2768-1", jis: "JIS B 0405", din: "DIN 2768-1*", other: "—" },
  { en: "General geometric tolerances", th: "พิกัดเรขาคณิตทั่วไป", iso: "ISO 2768-2", jis: "JIS B 0419", din: "DIN 2768-2*", other: "—" },
  { en: "Limits and fits", th: "พิกัดและการสวม", iso: "ISO 286", jis: "JIS B 0401", din: "DIN ISO 286", other: "ANSI B4.2" },
  { en: "Geometrical tolerancing (GD&T)", th: "การกำหนดพิกัดเรขาคณิต", iso: "ISO 1101", jis: "JIS B 0021", din: "—", other: "ASME Y14.5†" },
  { en: "Surface texture indication", th: "การระบุความหยาบผิว", iso: "ISO 1302", jis: "JIS B 0031", din: "—", other: "ASME Y14.36" },
  { en: "Metric screw threads", th: "เกลียวเมตริก", iso: "ISO 261 / 965", jis: "JIS B 0205 / 0209", din: "DIN 13", other: "ASME B1.13M" },
  { en: "Pipe threads", th: "เกลียวท่อ", iso: "ISO 7 / 228", jis: "JIS B 0203 / 0202", din: "EN 10226", other: "ASME B1.20.1‡" },
  { en: "Bolt property classes", th: "เกรดความแข็งแรงโบลต์", iso: "ISO 898-1", jis: "JIS B 1051", din: "—", other: "SAE J429‡" },
  { en: "Parallel keys and keyways", th: "ลิ่มขนานและร่องลิ่ม", iso: "ISO 773 / 2491", jis: "JIS B 1301", din: "DIN 6885", other: "ANSI B17.1" },
  { en: "Welding symbols", th: "สัญลักษณ์งานเชื่อม", iso: "ISO 2553", jis: "JIS Z 3021", din: "—", other: "AWS A2.4†" },
] as const;
