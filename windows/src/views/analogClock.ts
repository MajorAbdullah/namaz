/** The angles, in degrees clockwise from twelve o'clock, of the hands of an analogue clock. */
export interface ClockHands {
  hour: number;
  minute: number;
  second: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** The hands for `instant` (seconds) as the clocks of `timeZone` show it. */
export function clockHands(instant: number, timeZone: string): ClockHands {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23", timeZone });
    formats.set(timeZone, format);
  }
  const part = (type: string) => Number(format.formatToParts(new Date(Math.floor(instant) * 1000)).find((p) => p.type === type)?.value ?? 0);
  const hours = part("hour") % 12;
  const minutes = part("minute");
  const seconds = part("second");
  return {
    hour: (hours + minutes / 60 + seconds / 3600) * 30,
    minute: (minutes + seconds / 60) * 6,
    second: seconds * 6,
  };
}
