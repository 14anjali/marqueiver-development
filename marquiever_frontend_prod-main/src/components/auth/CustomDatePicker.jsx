export default function CustomDatePicker({ value, onChange, error, hint }) {
  const [open, setOpen] = useState(false);
  const today = new Date();

  const maxDate = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );

  const initialDate = value
    ? new Date(`${value}T00:00:00`)
    : new Date(
        today.getFullYear() - 18,
        today.getMonth(),
        today.getDate()
      );

  const [viewDate, setViewDate] = useState(initialDate);

  const monthLabel = viewDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const daysInMonth = new Date(
    viewDate.getFullYear(),
    viewDate.getMonth() + 1,
    0
  ).getDate();

  const firstDay = new Date(
    viewDate.getFullYear(),
    viewDate.getMonth(),
    1
  ).getDay();

  const days = [];

  for (let i = 0; i < firstDay; i += 1) {
    days.push(null);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    days.push(day);
  }

  const formatDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  };

  const selectDate = (day) => {
    if (!day) return;

    const selected = new Date(
      viewDate.getFullYear(),
      viewDate.getMonth(),
      day
    );

    if (selected > maxDate) return;

    onChange(formatDate(selected));
    setOpen(false);
  };

  const previousMonth = () => {
    setViewDate(
      new Date(
        viewDate.getFullYear(),
        viewDate.getMonth() - 1,
        1
      )
    );
  };

  const nextMonth = () => {
    const next = new Date(
      viewDate.getFullYear(),
      viewDate.getMonth() + 1,
      1
    );

    if (
      next.getFullYear() > maxDate.getFullYear() ||
      (
        next.getFullYear() === maxDate.getFullYear() &&
        next.getMonth() > maxDate.getMonth()
      )
    ) {
      return;
    }

    setViewDate(next);
  };

  const displayValue = value
    ? new Date(`${value}T00:00:00`).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '';

  return (
    <div className="relative">
      <label
        htmlFor="signup-dob"
        className="block text-sm font-semibold text-ink mb-2"
      >
        Date of birth
      </label>

      <button
        id="signup-dob"
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`
          w-full h-12 rounded-xl2 border px-4
          flex items-center justify-between
          bg-white/5 text-left transition-all
          ${
            error
              ? 'border-red-400/70'
              : 'border-white/10 hover:border-brand-400/50'
          }
        `}
      >
        <span
          className={
            displayValue
              ? 'text-ink'
              : 'text-muted'
          }
        >
          {displayValue || 'Select your date of birth'}
        </span>

        <svg
          className="w-5 h-5 text-brand-500"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-full max-w-[360px] rounded-2xl border border-white/10 bg-[#171221]/95 backdrop-blur-xl shadow-2xl p-4">
          <div className="flex items-center justify-between mb-4">
            <button
              type="button"
              onClick={previousMonth}
              className="w-9 h-9 rounded-lg hover:bg-white/10 flex items-center justify-center text-white"
            >
              ‹
            </button>

            <span className="font-semibold text-white">
              {monthLabel}
            </span>

            <button
              type="button"
              onClick={nextMonth}
              className="w-9 h-9 rounded-lg hover:bg-white/10 flex items-center justify-center text-white"
            >
              ›
            </button>
          </div>

          <div className="grid grid-cols-7 mb-2">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(
              (day) => (
                <span
                  key={day}
                  className="text-center text-xs font-semibold text-white/40 py-2"
                >
                  {day}
                </span>
              )
            )}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {days.map((day, index) => {
              if (!day) {
                return <span key={`empty-${index}`} />;
              }

              const current = new Date(
                viewDate.getFullYear(),
                viewDate.getMonth(),
                day
              );

              const dateString = formatDate(current);
              const selected = value === dateString;
              const future = current > maxDate;

              return (
                <button
                  key={day}
                  type="button"
                  disabled={future}
                  onClick={() => selectDate(day)}
                  className={`
                    h-10 rounded-lg text-sm transition-all
                    ${
                      selected
                        ? 'bg-gradient-to-r from-brand-500 to-pink-500 text-white font-bold'
                        : future
                          ? 'text-white/20 cursor-not-allowed'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }
                  `}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error && (
        <p className="mt-1.5 text-xs text-red-400">
          {error}
        </p>
      )}

      {hint && !error && (
        <p className="mt-1.5 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}