import { IconInfo } from '../icons';

/**
 * The card a chart sits in — and the four states it can be in.
 *
 * Every chart on the dashboard shares this shell, which is what keeps the
 * analytics row reading as one row. It also puts loading, error and empty in one
 * place, so a chart component only has to know how to draw data it has. When the
 * real endpoints arrive, `loading` and `error` come from the fetch and nothing
 * inside the charts changes.
 *
 * The four states are deliberately not interchangeable:
 *
 *  • **loading** — a skeleton the size of the plot, so nothing reflows.
 *  • **error** — says the data could not be loaded. Never an empty chart, which
 *    would read as "zero", and zero is a finding.
 *  • **empty** — says there is nothing recorded yet, which is different again
 *    from failing to ask.
 *  • **data** — the chart.
 *
 * `height` is fixed rather than an aspect ratio. A chart that reflows its height
 * with the viewport moves everything below it on every resize, and on a phone a
 * 16:9 plot of six months is 90px tall.
 */
export default function ChartCard({
  title,
  subtitle,
  height = 232,
  loading = false,
  error = null,
  isEmpty = false,
  children,
}) {
  return (
    <section className="admin-surface p-4 sm:p-5 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="admin-section-title">{title}</h3>
          {subtitle && <p className="admin-section-sub">{subtitle}</p>}
        </div>
      </div>

      <div className="mt-4 min-w-0" style={{ height }}>
        {loading && (
          <div className="admin-skeleton h-full w-full rounded-xl2" aria-label={`Loading ${title}`} />
        )}

        {!loading && error && <ChartMessage tone="error" text={error} />}

        {!loading && !error && isEmpty && (
          <ChartMessage
            tone="empty"
            text="Nothing recorded for this period yet."
          />
        )}

        {!loading && !error && !isEmpty && children}
      </div>
    </section>
  );
}

function ChartMessage({ tone, text }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={`h-full grid place-items-center rounded-xl2 border border-dashed px-5 text-center ${
        tone === 'error'
          ? 'border-rose-200 bg-rose-50/50'
          : 'border-line bg-bg/60'}`}
    >
      <p className={`flex items-center gap-2 text-[13px] ${
        tone === 'error' ? 'text-rose-800' : 'text-muted'}`}
      >
        <IconInfo className="w-4 h-4 shrink-0" />
        {text}
      </p>
    </div>
  );
}
