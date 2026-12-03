const berlinDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

export const vehicleTaxToday = () => berlinDate.format(new Date());

function dueInYear(year, month, day) {
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [year, month, Math.min(day, maxDay)]
    .map(value => String(value).padStart(2, "0")).join("-");
}

export function vehicleTaxDue(firstDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDate || "")) return null;
  const [year, month, day] = firstDate.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || dueInYear(year, month, day) !== firstDate) return null;
  if (firstDate >= today) return firstDate;
  const currentYear = Number(today.slice(0, 4));
  const thisYear = dueInYear(currentYear, month, day);
  return thisYear >= today ? thisYear : dueInYear(currentYear + 1, month, day);
}

export function vehicleTaxReminder(car, today) {
  if (car.active === false || car.taxRemind !== true) return null;
  const due = vehicleTaxDue(car.taxDueDate, today);
  if (!due) return null;
  const days = (Date.parse(due) - Date.parse(today)) / 86400000;
  const lead = Math.min(365, Math.max(0, Number(car.taxLeadDays) || 0));
  return days >= 0 && days <= lead ? due : null;
}
