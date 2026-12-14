import type { AutomationPolicy } from './automation.types';

const localTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function productionLocalClock(now:Date) {
  return Object.fromEntries(localTime.formatToParts(now).map(part=>[part.type,part.value]));
}

export function productionWindow(now:Date, schedule:AutomationPolicy['schedule']) {
  const p = productionLocalClock(now);
  const today = p.year + '-' + p.month + '-' + p.day, time = p.hour + ':' + p.minute;
  if (!schedule.enabled) return { dayKey: today, open: true };
  if (schedule.start === schedule.end) throw Error('INVALID_AUTOMATION_SCHEDULE');
  if (schedule.start < schedule.end)
    return {dayKey:today,open:time>=schedule.start&&time<schedule.end};
  return {
    dayKey: time < schedule.end
      ? new Date(Date.UTC(+p.year,+p.month-1,+p.day-1)).toISOString().slice(0,10) : today,
    open: time >= schedule.start || time < schedule.end,
  };
}
