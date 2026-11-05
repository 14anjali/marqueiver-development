/**
 * A state, as a small badge.
 *
 * ── Always the word, never the colour alone ─────────────────────────────────
 *
 * Completed-jade and rejected-rose separate by about ΔE 4 under deuteranopia —
 * well below the floor of 8 — so a red-green colourblind reader cannot tell
 * "finished well" from "finished badly" by colour. No reordering of the palette
 * fixes that, which is why the label is not optional and there is no icon-only or
 * dot-only variant of this component. The colour is a second signal; the word is
 * the first.
 *
 * ── Why the mapping lives here ──────────────────────────────────────────────
 *
 * One place decides what "Pending" looks like, so the same state is the same
 * colour on the dashboard, in a table and in a drawer. An unknown state gets the
 * neutral treatment rather than a guessed colour — a state nobody has classified
 * should look unclassified, not green.
 */

const TONE = {
  /* Live, healthy, done. */
  active: 'good',
  verified: 'good',
  completed: 'good',
  published: 'good',
  paid: 'good',

  /* Waiting on someone — work in a queue, not a problem. */
  pending: 'warn',
  draft: 'warn',
  review: 'warn',
  submitted: 'warn',

  /* Actually wrong. */
  rejected: 'bad',
  failed: 'bad',
  disputed: 'bad',
  suspended: 'bad',

  /* In flight. */
  ongoing: 'brand',
  'in progress': 'brand',
};

export default function StatusBadge({ status, className = '' }) {
  if (!status) return null;
  const tone = TONE[String(status).toLowerCase()] ?? 'neutral';
  return (
    <span className={`admin-badge admin-badge-${tone} ${className}`}>{status}</span>
  );
}
