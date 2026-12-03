const DAY_MS = 86400000;
export const paymentPreferencePrefix = household => 'payment-pref:' + household + ':';

export function normalizePaymentPreferences(input = {}) {
  const clean = kind => {
    const rule = input?.[kind];
    const validTime = typeof rule?.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time);
    return {
      enabled: rule?.enabled === true,
      lead: Number.isInteger(rule?.lead) && rule.lead >= 0 && rule.lead <= 365 ? rule.lead : 14,
      time: validTime ? rule.time : '09:00'
    };
  };
  const readings = Object.fromEntries(['strom','wasser','pellets']
    .map(type=>[type,input?.readings?.[type] === true]));
  return {tax:clean('tax'), insurance:clean('insurance'), readings};
}

export function nextInsurancePayment(first, interval, today) {
  if (typeof first !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(first) || ![1,3,6,12].includes(interval)) return null;
  const firstMs = Date.parse(first);
  if (!Number.isFinite(firstMs) || new Date(firstMs).toISOString().slice(0,10) !== first) return null;
  if (first >= today) return first;
  const [year,month,day] = first.split('-').map(Number);
  const [currentYear,currentMonth] = today.split('-').map(Number);
  const elapsed = (currentYear-year)*12 + currentMonth-month;
  const at = periods => {
    const monthIndex = month-1 + periods*interval;
    const maxDay = new Date(Date.UTC(year,monthIndex+1,0)).getUTCDate();
    return new Date(Date.UTC(year,monthIndex,Math.min(day,maxDay))).toISOString().slice(0,10);
  };
  const periods = Math.floor(elapsed/interval);
  const candidate = at(periods);
  return candidate >= today ? candidate : at(periods+1);
}

export function paymentWindow(rule, minute) {
  if (!rule.enabled) return false;
  const [h,m] = rule.time.split(':').map(Number);
  const late = minute - (h*60+m);
  return late >= 0 && late < 10;
}

export function paymentDueWithin(date, today, lead) {
  const days = (Date.parse(date)-Date.parse(today))/DAY_MS;
  return days >= 0 && days <= lead;
}
