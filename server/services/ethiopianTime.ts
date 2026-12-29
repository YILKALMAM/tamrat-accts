export const ETHIOPIC_MONTHS = [
  'መስከረም',
  'ጥቅምት',
  'ኅዳር',
  'ታኅሣሥ',
  'ጥር',
  'የካቲት',
  'መጋቢት',
  'ሚያዝያ',
  'ግንቦት',
  'ሰኔ',
  'ሐምሌ',
  'ነሐሴ',
  'ጳጉሜን',
] as const;

export interface EthiopianDateTime {
  year: number;
  month: number;
  day: number;
  monthName: string;
  ethHour: number;
  minute: number;
  period: 'ጠዋት' | 'ከሰዓት' | 'ምሽት' | 'ሌሊት';
  formattedDate: string;
  formattedTime: string;
  formatted: string;
}

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

/**
 * Converts a UTC Date to East Africa Time (EAT, UTC+3), Ethiopian calendar date,
 * and traditional 12-hour Ethiopian clock (06:00 EAT = 12:00, 08:00 EAT = 2:00 ጠዋት).
 */
export function toEthiopianDateTime(date: Date = new Date()): EthiopianDateTime {
  const eatMs = date.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);

  const gYear = eat.getUTCFullYear();
  const gMonth = eat.getUTCMonth() + 1;
  const gDay = eat.getUTCDate();
  const eatHour = eat.getUTCHours();
  const minute = eat.getUTCMinutes();

  const jdn = gregorianToJdn(gYear, gMonth, gDay);
  const ERA = 1723856;
  const r = (jdn - ERA) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year = 4 * Math.floor((jdn - ERA) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  const monthName = ETHIOPIC_MONTHS[month - 1] || 'መስከረም';

  let period: EthiopianDateTime['period'];
  if (eatHour >= 6 && eatHour < 12) period = 'ጠዋት';
  else if (eatHour >= 12 && eatHour < 18) period = 'ከሰዓት';
  else if (eatHour >= 18) period = 'ምሽት';
  else period = 'ሌሊት';

  const ethHourRaw = (eatHour + 6) % 12;
  const ethHour = ethHourRaw === 0 ? 12 : ethHourRaw;
  const minStr = String(minute).padStart(2, '0');

  const formattedDate = `${day} ${monthName} ${year}`;
  const formattedTime = `${ethHour}:${minStr} ${period}`;

  return {
    year,
    month,
    day,
    monthName,
    ethHour,
    minute,
    period,
    formattedDate,
    formattedTime,
    formatted: `${formattedDate}, ${formattedTime}`,
  };
}

/**
 * Formats a timestamp keeping standard Gregorian EAT/UTC beside the Ethiopian calendar and clock
 * so databases/monitoring tools keep standard timestamps while users see Ethiopian time.
 */
export function formatDualEthiopianTimestamp(date: Date = new Date()): string {
  const eatMs = date.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  const isoDate = eat.toISOString().slice(0, 10);
  const hh = String(eat.getUTCHours()).padStart(2, '0');
  const mm = String(eat.getUTCMinutes()).padStart(2, '0');
  const eth = toEthiopianDateTime(date);
  return `${isoDate} ${hh}:${mm} EAT (${eth.formatted})`;
}
