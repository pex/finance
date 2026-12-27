const whole = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("de-DE", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 2 });

const noMinusZero = (n: number) => (Object.is(n, -0) ? 0 : n);
export const euro = (n: number) => whole.format(noMinusZero(Math.round(n)));
export const thousands = (n: number) => whole.format(noMinusZero(Math.round(n / 1_000) * 1_000));
/** Short enough for a sign: "1,40 Mio. €", "340 Tsd. €". */
export function short(n: number): string {
  const rounded = Math.round(n / 1_000);
  if (rounded === 0) return "0 €";
  return Math.abs(rounded) >= 1_000 ? `${(rounded / 1_000).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Mio. €` : `${rounded} Tsd. €`;
}
/** With a sign in front. Zero has none. */
export const difference = (n: number, format: (n: number) => string) => (n > 0 ? `+${format(n)}` : format(n));
export const pct = (n: number) => percent.format(n);
export const compact = (n: number) =>
  n === 0 ? "0" : Math.abs(n) >= 1e6 ? `${(n / 1e6).toLocaleString("de-DE")} Mio.` : `${(n / 1e3).toLocaleString("de-DE")} Tsd.`;

const MONTHS = ["Jan.", "Feb.", "März", "April", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
export const month = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** For tables on narrow screens, such as 5.7.2027. */
export const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE");
export const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" });
