// Airports, timetable and peaks.
// Times: Civil Aviation Authority of Nepal, Buddha Air domestic schedule,
// 15 April to 30 June 2026. Replace FLIGHTS when a newer schedule is published.

export interface Airport { name: string; ne: string; lat: number; lon: number; note?: string; abroad?: boolean }
export interface Service { minutes: number; days?: string | null; rows: { n: string; dep: string; arr: string }[] }
export interface Route { from: string; to: string; a: Airport; b: Airport; f: Service; bearing: number; km: number; side: 'left' | 'right'; compass: string }

export const AIRPORTS: Record<string, Airport> = {
  KTM: { name: 'Kathmandu', ne: 'काठमाडौं', lat: 27.6966, lon: 85.3591 },
  PKR: { name: 'Pokhara', ne: 'पोखरा', lat: 28.1848, lon: 84.0144 },
  BWA: { name: 'Bhairahawa', ne: 'भैरहवा', lat: 27.5057, lon: 83.4163, note: 'for Lumbini' },
  BHR: { name: 'Bharatpur', ne: 'भरतपुर', lat: 27.6781, lon: 84.4294, note: 'for Chitwan' },
  SIF: { name: 'Simara', ne: 'सिमरा', lat: 27.1595, lon: 84.9801 },
  JKR: { name: 'Janakpur', ne: 'जनकपुर', lat: 26.7088, lon: 85.9224 },
  RJB: { name: 'Rajbiraj', ne: 'राजविराज', lat: 26.5101, lon: 86.7339 },
  BIR: { name: 'Biratnagar', ne: 'विराटनगर', lat: 26.4815, lon: 87.264 },
  BDP: { name: 'Bhadrapur', ne: 'भद्रपुर', lat: 26.5708, lon: 88.0796 },
  TMI: { name: 'Tumlingtar', ne: 'तुम्लिङटार', lat: 27.315, lon: 87.1933 },
  KEP: { name: 'Nepalgunj', ne: 'नेपालगन्ज', lat: 28.1036, lon: 81.667 },
  SKH: { name: 'Surkhet', ne: 'सुर्खेत', lat: 28.586, lon: 81.636 },
  DHI: { name: 'Dhangadhi', ne: 'धनगढी', lat: 28.7533, lon: 80.5819 },
  VNS: { name: 'Varanasi', ne: 'वाराणसी', lat: 25.4524, lon: 82.8593, abroad: true },
  CCU: { name: 'Kolkata', ne: 'कोलकाता', lat: 22.6547, lon: 88.4467, abroad: true },
};

// 'number departure arrival'
const S: Record<string, string> = {
  'KTM-PKR': '601 0710 0745,603 0800 0835,605 0900 0935,607 0930 1005,609 1035 1110,611 1140 1215,613 1240 1315,615 1340 1415,617 1440 1515,619 1550 1625,661 1650 1725,663 1730 1805,665 1830 1905',
  'PKR-KTM': '602 0810 0845,604 0900 0935,608 1030 1105,610 1135 1210,612 1240 1315,606 1335 1410,614 1340 1415,616 1440 1515,618 1540 1615,620 1650 1725,662 1750 1825,664 1825 1900,666 1930 2005',
  'KTM-BWA': '851 0800 0840,853 0915 0955,855 1115 1155,811 1205 1245,857 1325 1405,859 1415 1455,801 1600 1640,803 1735 1815,805 1815 1855',
  'BWA-KTM': '852 0900 0940,854 1020 1100,856 1220 1300,812 1300 1340,858 1430 1510,860 1510 1550,802 1700 1740,804 1835 1915,806 1920 2000',
  'KTM-BIR': '701 0720 0805,703 0950 1035,705 1200 1245,707 1300 1345,709 1400 1445,711 1450 1535,713 1655 1740,715 1805 1850',
  'BIR-KTM': '702 0830 0915,704 1100 1145,706 1315 1400,708 1410 1455,710 1515 1600,712 1600 1645,714 1805 1850,716 1915 2000',
  'KTM-BDP': '951 0700 0750,953 0945 1035,955 1135 1225,957 1420 1510,959 1725 1815',
  'BDP-KTM': '952 0815 0905,954 1100 1150,956 1250 1340,958 1535 1625,960 1840 1930',
  'KTM-KEP': '451 0720 0820,403 1025 1125,405 1245 1345,407 1600 1700,411 1720 1820',
  'KEP-KTM': '452 0845 0945,404 1150 1250,406 1410 1510,408 1720 1820,412 1845 1945',
  'KTM-JKR': '501 0715 0740,503 1015 1040,505 1230 1255,507 1405 1430,509 1625 1650,511 1750 1815',
  'JKR-KTM': '502 0805 0830,504 1105 1130,506 1320 1345,508 1455 1520,510 1715 1740,512 1840 1905',
  'KTM-BHR': '351 0700 0725,353 0800 0825,355 1000 1025,371 1100 1125,357 1420 1445,379 1545 1610',
  'BHR-KTM': '352 0750 0815,354 0850 0915,356 1050 1115,372 1310 1335,358 1510 1535,380 1630 1655',
  'KTM-SIF': '551 0745 0800,553 1100 1115,555 1230 1245,557 1455 1510,559 1700 1715',
  'SIF-KTM': '552 0825 0840,554 1145 1200,556 1310 1325,558 1535 1550,560 1735 1750',
  'KTM-DHI': '251 0800 0910,253 1530 1640',
  'DHI-KTM': '252 0935 1045,254 1655 1805',
  'KTM-SKH': '133 0730 0840,137 1420 1530',
  'SKH-KTM': '134 0905 1015,138 1555 1705',
  'KTM-RJB': '171 1120 1200',
  'RJB-KTM': '172 1225 1305',
  'KTM-TMI': '281 0855 0930',
  'TMI-KTM': '282 0955 1030',
  'PKR-KEP': '461 1005 1040',
  'KEP-PKR': '462 1105 1140',
  'PKR-BWA': '681 1205 1225',
  'BWA-PKR': '682 1250 1310',
  'BHR-PKR': '642 1150 1210',
  'PKR-BHR': '641 1230 1250',
};
const t = (s: string) => s.slice(0, 2) + ':' + s.slice(2);
const mins = (s: string) => +s.slice(0, 2) * 60 + +s.slice(2);

export const FLIGHTS: Record<string, Service> = {};
for (const [k, v] of Object.entries(S)) {
  const rows = v.split(',').map((r) => r.split(' '));
  FLIGHTS[k] = {
    minutes: mins(rows[0][2]) - mins(rows[0][1]),
    days: k === 'PKR-KEP' || k === 'KEP-PKR' ? 'Sunday, Wednesday and Friday' : null,
    rows: rows.map(([n, d, a]) => ({ n, dep: t(d), arr: t(a) })),
  };
}
// Published flight times only; days and times come from reservations.
for (const [k, m] of ([['KTM-VNS', 50], ['VNS-KTM', 50], ['KTM-CCU', 90], ['CCU-KTM', 90]] as [string, number][])) {
  FLIGHTS[k] = { minutes: m, rows: [] };
}

export const directFrom = (code: string) =>
  Object.keys(FLIGHTS).filter((k) => k.startsWith(code + '-')).map((k) => k.slice(4));

const rad = Math.PI / 180;
export function routeInfo(from: string, to: string): Route {
  const a = AIRPORTS[from], b = AIRPORTS[to], f = FLIGHTS[from + '-' + to];
  const dl = (b.lon - a.lon) * rad, p1 = a.lat * rad, p2 = b.lat * rad;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  const bearing = (Math.atan2(y, x) / rad + 360) % 360;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  // The Himalaya runs along the north: heading west puts it on the right, east on the left.
  const side: 'left' | 'right' = bearing > 180 ? 'right' : 'left';
  const off = Math.abs(((bearing + 90) % 180) - 90); // degrees away from north-south
  const ew = side === 'right' ? 'west' : 'east';
  const compass = off > 54 ? ew : `${bearing > 90 && bearing < 270 ? 'south' : 'north'}-${ew}`;
  return { from, to, a, b, f, bearing, km, side, compass };
}

export interface Peak { name: string; ne?: string; m: string; lat: number; lon: number; top?: boolean }
export const PEAKS: Peak[] = [
  { name: 'Gauri Shankar', ne: 'गौरीशंकर', m: '7,134', lat: 27.965, lon: 86.336 },
  { name: 'Menlungtse', ne: 'मेलुङत्से', m: '7,181', lat: 27.9736, lon: 86.4317 },
  { name: 'Cho Oyu', ne: 'चोयु', m: '8,188', lat: 28.0942, lon: 86.6608 },
  { name: 'Gyachung Kang', ne: 'ग्याचुङ काङ', m: '7,952', lat: 28.0981, lon: 86.7419 },
  { name: 'Nuptse', ne: 'नुप्त्से', m: '7,861', lat: 27.9664, lon: 86.89 },
  { name: 'Everest', ne: 'सगरमाथा', m: '8,848.86', lat: 27.9881, lon: 86.925, top: true },
  { name: 'Lhotse', ne: 'ल्होत्से', m: '8,516', lat: 27.9617, lon: 86.9333 },
  { name: 'Ama Dablam', ne: 'आमा दब्लम', m: '6,812', lat: 27.8617, lon: 86.8614 },
  { name: 'Makalu', ne: 'मकालु', m: '8,485', lat: 27.8897, lon: 87.0886 },
];
/** Every named summit a passenger might see from a scheduled flight, Dhaulagiri to Kanchenjunga. */
export const RANGE: Peak[] = [
  ...PEAKS,
  { name: 'Dhaulagiri', m: '8,167', lat: 28.6967, lon: 83.4875 },
  { name: 'Annapurna I', m: '8,091', lat: 28.5958, lon: 83.8203 },
  { name: 'Annapurna South', m: '7,219', lat: 28.5181, lon: 83.8061 },
  { name: 'Machapuchare', m: '6,993', lat: 28.495, lon: 83.9492 },
  { name: 'Annapurna III', m: '7,555', lat: 28.5856, lon: 83.9903 },
  { name: 'Annapurna IV', m: '7,525', lat: 28.5372, lon: 84.0825 },
  { name: 'Annapurna II', m: '7,937', lat: 28.5358, lon: 84.1217 },
  { name: 'Lamjung Himal', m: '6,983', lat: 28.4828, lon: 84.1889 },
  { name: 'Manaslu', m: '8,163', lat: 28.5497, lon: 84.5597 },
  { name: 'Himalchuli', m: '7,893', lat: 28.4347, lon: 84.6392 },
  { name: 'Ngadi Chuli', m: '7,871', lat: 28.5033, lon: 84.5675 },
  { name: 'Ganesh Himal', m: '7,422', lat: 28.3914, lon: 85.1272 },
  { name: 'Langtang Lirung', m: '7,234', lat: 28.2561, lon: 85.5169 },
  { name: 'Shishapangma', m: '8,027', lat: 28.3532, lon: 85.7797 },
  { name: 'Dorje Lakpa', m: '6,966', lat: 28.1739, lon: 85.7797 },
  { name: 'Chamlang', m: '7,319', lat: 27.775, lon: 86.9797 },
  { name: 'Jannu', m: '7,711', lat: 27.6825, lon: 88.0442 },
  { name: 'Kanchenjunga', m: '8,586', lat: 27.7025, lon: 88.1475 },
];

export const nice = (m: number) => (m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `1 hour ${m - 60} minutes`);
export const WORDS = ['Zero', 'One flight', 'Two flights', 'Three flights', 'Four flights', 'Five flights', 'Six flights', 'Seven flights', 'Eight flights', 'Nine flights', 'Ten flights', 'Eleven flights', 'Twelve flights', 'Thirteen flights'];
