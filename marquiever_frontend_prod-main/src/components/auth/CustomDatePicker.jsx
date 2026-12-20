import { useState, useMemo, useRef, useEffect } from 'react';

/**
 * Date of birth picker.
 *
 * ── What this pass fixed ────────────────────────────────────────────────────
 *
 *  1. **It crashed the step it was on.** The file called `useState` without ever
 *     importing it. `CustomDatePicker` is rendered on the creator signup's
 *     "details" step, so every creator reaching that step hit
 *     `ReferenceError: useState is not defined` and the form went blank — no
 *     date of birth, therefore no account. This is the first line of the file
 *     now.
 *  2. **It was painted for a dark surface.** `bg-[#171221]`, `text-white/80`,
 *     `border-white/10`, `text-red-400`: a near-black popover with white text,
 *     dropped onto Marqueiver's white card. Retyped in the system's own tokens —
 *     white surface, `ink` text, `line` borders, `brand` for the selection,
 *     `rose` for the error — so it matches every other field on the form.
 *  3. **Reaching a birth year took 216 clicks.** The only navigation was a
 *     one-month-at-a-time chevron, starting eighteen years ago. Month and year
 *     are selects now; the chevrons remain for the last nudge.
 *  4. **It never closed.** No Escape, no click-outside. On a phone the popover
 *     covered the rest of the form until a date was picked.
 *
 * The value is a plain `YYYY-MM-DD` string, unchanged, so the caller is
 * untouched. Dates after today are unreachable — a future date of birth is not
 * a validation message, it is a state the control should not offer.
 */

/* Short forms: the select has to fit beside a year and two chevrons inside a
   360px popover, and "September" was being clipped to "Septe…" on a phone. The
   chosen date is still written out in full on the button above. */
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function CustomDatePicker({ value, onChange, error, hint, label = 'Date of birth' }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const pop = useRef(null);

  const today = useMemo(() => new Date(), []);
  const maxDate = useMemo(
    () => new Date(today.getFullYear(), today.getMonth(), today.getDate()),
    [today],
  );

  /* Eighteen years ago is where a date-of-birth picker should open: it is the
     boundary the form is checking, so the first thing on screen is the first
     year that could possibly be valid. */
  const [viewDate, setViewDate] = useState(() => (
    value
      ? new Date(`${value}T00:00:00`)
      : new Date(today.getFullYear() - 18, today.getMonth(), 1)
  ));

  /* A century of years is plenty and keeps the select scrollable rather than
     endless. Newest first, because the people signing up are nearer to it. */
  const years = useMemo(() => {
    const newest = maxDate.getFullYear();
    return Array.from({ length: 100 }, (_, i) => newest - i);
  }, [maxDate]);

  /* On a phone the popover opens below a field that is already two-thirds down
     the screen, so the last two weeks of the month were off the bottom with
     nothing indicating there was more. */
  useEffect(() => {
    if (open) pop.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leading = new Date(year, month, 1).getDay();
  const cells = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const atMaxMonth = year === maxDate.getFullYear() && month >= maxDate.getMonth();

  const shiftMonth = (by) => {
    const next = new Date(year, month + by, 1);
    if (next > new Date(maxDate.getFullYear(), maxDate.getMonth(), 1)) return;
    setViewDate(next);
  };

  const pick = (day) => {
    const selected = new Date(year, month, day);
    if (selected > maxDate) return;
    onChange(iso(selected));
    setOpen(false);
  };

  const display = value
    ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
      day: 'numeric', month: 'long', year: 'numeric',
    })
    : '';

  return (
    <div className="relative" ref={wrap}>
      <label htmlFor="signup-dob" className="field-label">{label}</label>

      <button
        id="signup-dob"
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={Boolean(error)}
        className={`w-full h-12 rounded-xl2 border px-4 flex items-center justify-between gap-3
                    bg-white text-left transition-colors focusable
                    ${error
                      ? 'border-rose-300 hover:border-rose-400'
                      : 'border-line hover:border-brand-300'}`}
      >
        <span className={display ? 'text-ink' : 'text-muted'}>
          {display || 'Select your date of birth'}
        </span>
        <svg className="w-5 h-5 text-brand-600 shrink-0" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
          aria-hidden="true">
          <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
          <path d="M16 2.5v4M8 2.5v4M3 10h18" />
        </svg>
      </button>

      {open && (
        <div
          ref={pop}
          role="dialog"
          aria-label="Choose a date of birth"
          className="absolute z-50 mt-2 w-full max-w-[22rem] rounded-xl3 border border-line
                     bg-white shadow-lifted p-3.5 anim-rise"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="w-9 h-9 rounded-xl2 border border-line text-ink-soft shrink-0
                         hover:bg-bg hover:text-ink transition-colors focusable
                         flex items-center justify-center"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <select
              value={month}
              onChange={(e) => setViewDate(new Date(year, Number(e.target.value), 1))}
              aria-label="Month"
              className="field !h-9 !py-0 !text-sm flex-1 min-w-0 bg-white"
            >
              {MONTHS.map((name, i) => (
                <option
                  key={name}
                  value={i}
                  disabled={year === maxDate.getFullYear() && i > maxDate.getMonth()}
                >
                  {name}
                </option>
              ))}
            </select>

            <select
              value={year}
              onChange={(e) => {
                const y = Number(e.target.value);
                const m = y === maxDate.getFullYear() ? Math.min(month, maxDate.getMonth()) : month;
                setViewDate(new Date(y, m, 1));
              }}
              aria-label="Year"
              className="field !h-9 !py-0 !text-sm w-[5.75rem] shrink-0 bg-white tnum"
            >
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>

            <button
              type="button"
              onClick={() => shiftMonth(1)}
              disabled={atMaxMonth}
              aria-label="Next month"
              className="w-9 h-9 rounded-xl2 border border-line text-ink-soft shrink-0
                         hover:bg-bg hover:text-ink transition-colors focusable
                         disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed
                         flex items-center justify-center"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>

          <div className="grid grid-cols-7 mt-3" aria-hidden="true">
            {WEEKDAYS.map((d) => (
              <span key={d} className="text-center text-[11px] font-semibold text-muted py-1.5">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((day, i) => {
              if (!day) return <span key={`pad-${i}`} aria-hidden="true" />;

              const date = new Date(year, month, day);
              const selected = value === iso(date);
              const future = date > maxDate;

              return (
                <button
                  key={day}
                  type="button"
                  disabled={future}
                  onClick={() => pick(day)}
                  aria-pressed={selected}
                  className={`h-9 rounded-xl2 text-sm tnum transition-colors focusable
                    ${selected
                      ? 'bg-brand-600 text-white font-bold'
                      : future
                        ? 'text-muted/40 cursor-not-allowed'
                        : 'text-ink-soft hover:bg-lilac hover:text-brand-700'}`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error && <p className="field-error">{error}</p>}
      {!error && hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}