// Ministry codes used in the synthetic data (ticket 23, D19) and in the
// Kuala Lumpur idle-land figure (ticket 33, D24).
//
// Every `ministry` value in data/parcels.json must be one of these codes, and
// validation (§9.4) accepts no other. The full names let summaries (ticket 24)
// show "Ministry of Health (KKM)" rather than the code alone. Listed in code
// order; a new code needs its Malay and English names here first.

export interface MinistryInfo {
  /** The code the data uses, for example "KKM". */
  code: string;
  /** Full name in Malay. */
  nameMs: string;
  /** Full name in English. */
  nameEn: string;
}

export const MINISTRIES = [
  // JPM is a department, not a ministry; it holds federal land like one (ticket 33).
  { code: "JPM", nameMs: "Jabatan Perdana Menteri", nameEn: "Prime Minister's Department" },
  { code: "KBS", nameMs: "Kementerian Belia dan Sukan", nameEn: "Ministry of Youth and Sports" },
  { code: "KDN", nameMs: "Kementerian Dalam Negeri", nameEn: "Ministry of Home Affairs" },
  // Named as JKPTG WPKL's idle-land list names it (ticket 33).
  { code: "KKD", nameMs: "Kementerian Komunikasi dan Digital", nameEn: "Ministry of Communications and Digital" },
  { code: "KKM", nameMs: "Kementerian Kesihatan", nameEn: "Ministry of Health" },
  { code: "KKR", nameMs: "Kementerian Kerja Raya", nameEn: "Ministry of Works" },
  {
    code: "KPKM",
    nameMs: "Kementerian Pertanian dan Keterjaminan Makanan",
    nameEn: "Ministry of Agriculture and Food Security",
  },
  {
    code: "KPKT",
    nameMs: "Kementerian Pembangunan Kerajaan Tempatan",
    nameEn: "Ministry of Local Government Development",
  },
  { code: "KPM", nameMs: "Kementerian Pendidikan", nameEn: "Ministry of Education" },
  { code: "KPT", nameMs: "Kementerian Pendidikan Tinggi", nameEn: "Ministry of Higher Education" },
  {
    code: "KPWKM",
    nameMs: "Kementerian Pembangunan Wanita, Keluarga dan Masyarakat",
    nameEn: "Ministry of Women, Family and Community Development",
  },
  { code: "MINDEF", nameMs: "Kementerian Pertahanan", nameEn: "Ministry of Defence" },
  { code: "MOF", nameMs: "Kementerian Kewangan", nameEn: "Ministry of Finance" },
  { code: "MOT", nameMs: "Kementerian Pengangkutan", nameEn: "Ministry of Transport" },
  {
    code: "NRES",
    nameMs: "Kementerian Sumber Asli dan Kelestarian Alam",
    nameEn: "Ministry of Natural Resources and Environmental Sustainability",
  },
] as const satisfies readonly MinistryInfo[];

export type MinistryCode = (typeof MINISTRIES)[number]["code"];

/** Ministry codes in the order above. */
export const MINISTRY_CODES: readonly MinistryCode[] = MINISTRIES.map((m) => m.code);

const BY_CODE: ReadonlyMap<string, MinistryInfo> = new Map(MINISTRIES.map((m) => [m.code, m]));

export function isMinistryCode(value: string): value is MinistryCode {
  return BY_CODE.has(value);
}

/** The entry for a ministry code, or undefined if the code is not listed. */
export function ministryInfo(code: string): MinistryInfo | undefined {
  return BY_CODE.get(code);
}
