import { useState, useId } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { FAQ, FAQ_CATEGORIES } from '../../pages/public/content';
import { ChevDown, ChevRight } from '../icons';
import { Reveal, RevealItem, fadeUp, motion, useReducedMotion, EASE } from './motion';
import { Modal } from '../overlay';
import { Field } from '../profile/shared';
import { Spinner } from '../../lib/ui-state';
import { SuccessMark } from '../feedback';
import { api } from '../../lib/api';

/**
 * Scope §4 — FAQ / supporting informational content.
 *
 * Two modes, one accordion.
 *
 *   `limit`   preview. The home and role pages show the first few questions
 *             flat, with a link through to the full page. Category tabs on a
 *             four-question teaser would be chrome around nothing.
 *   no limit  the FAQ page. Four categories as selectable cards, and only the
 *             selected category's questions are rendered — not hidden with CSS,
 *             not rendered and collapsed. Sixteen answers present at once is
 *             the thing the categories exist to prevent, and a `display: none`
 *             version of that is still sixteen answers in the accessibility
 *             tree and in a Ctrl+F.
 *
 * `FaqItem` is shared by both so there is one accordion in the codebase rather
 * than one per surface — the previous version's open/close behaviour would
 * otherwise have to be reimplemented here and would drift.
 *
 * ── On the animation ────────────────────────────────────────────────────────
 *
 * The answer animates `height: auto`, which is the one place this file departs
 * from the site's transform-and-opacity-only rule. There is no honest way to
 * reveal text of unknown length without animating a layout property, and the
 * alternative — a fixed max-height — either clips a long answer or leaves a gap
 * under a short one. It is one element at a time, on a click, so the cost is
 * bounded. `prefers-reduced-motion` skips it entirely, as everywhere else.
 */

/* ──────────────────────────────── accordion ────────────────────────────────── */

function FaqItem({ item, isOpen, onToggle }) {
  const reduce = useReducedMotion();
  const id = useId();

  return (
    <div className="border-b border-line last:border-b-0">
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-controls={`${id}-panel`}
          id={`${id}-button`}
          className="group w-full flex items-start justify-between gap-5 text-left py-5 sm:py-6
                     rounded-xl2 transition-colors
                     focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500
                     focus-visible:ring-offset-2"
        >
          <span className={`font-semibold text-[15px] sm:text-base leading-snug transition-colors
                            ${isOpen ? 'text-brand-700' : 'text-ink group-hover:text-brand-700'}`}>
            {item.q}
          </span>

          {/*
            The marker is its own surface rather than a bare chevron. At a row
            height this large a 20px glyph floating at the right edge reads as
            decoration; a bordered circle reads as the control, which is what it
            is — the whole row is the button.
          */}
          <span
            className={`shrink-0 w-8 h-8 grid place-items-center rounded-full border
                        transition-colors duration-200
                        ${isOpen
                          ? 'border-transparent bg-brand-600 text-white'
                          : 'border-line text-muted bg-white/70 group-hover:border-brand-300 group-hover:text-brand-600'}`}
          >
            <motion.span
              className="grid place-items-center"
              animate={{ rotate: isOpen ? 180 : 0 }}
              transition={reduce ? { duration: 0 } : { duration: 0.28, ease: EASE }}
            >
              <ChevDown className="w-4 h-4" />
            </motion.span>
          </span>
        </button>
      </h3>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="panel"
            id={`${id}-panel`}
            role="region"
            aria-labelledby={`${id}-button`}
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduce
              ? { duration: 0 }
              : { height: { duration: 0.34, ease: EASE }, opacity: { duration: 0.22, ease: EASE } }}
            className="overflow-hidden"
          >
            <p className="text-[15px] text-ink-soft leading-relaxed pb-6 pr-10 sm:pr-14 max-w-prose">
              {item.a}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ─────────────────────────────── category cards ────────────────────────────── */

function CategoryTabs({ categories, active, onSelect }) {
  const reduce = useReducedMotion();

  return (
    /*
      A tablist, because that is what it is: one of four, arrow keys move
      between them, and the selected one owns the panel below. Roving tabindex
      keeps Tab landing on the selection rather than walking all four.
    */
    <div
      role="tablist"
      aria-label="FAQ categories"
      /*
        Two columns from the smallest screen, not one. Stacked full-width these
        four cards ran to about a screen and a half on a phone, so the first
        question — the thing the page is for — started below the fold. The blurb
        is what does not fit at 175px, and it is also the part you do not need in
        order to choose, so it goes and the label, number and count stay.
      */
      className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const i = categories.findIndex((c) => c.key === active);
        const next = categories[(i + step + categories.length) % categories.length];
        onSelect(next.key);
        document.getElementById(`faq-tab-${next.key}`)?.focus();
      }}
    >
      {categories.map((c, i) => {
        const selected = c.key === active;
        return (
          <button
            key={c.key}
            id={`faq-tab-${c.key}`}
            role="tab"
            type="button"
            aria-selected={selected}
            aria-controls={`faq-panel-${c.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(c.key)}
            className={`relative text-left rounded-xl2 p-4 sm:p-5 border overflow-hidden
                        transition-[transform,box-shadow,border-color,background-color] duration-300 ease-out
                        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500
                        focus-visible:ring-offset-2
                        ${selected
                          ? 'border-transparent shadow-lifted text-white -translate-y-0.5'
                          : 'liquid-tile text-ink hover:border-brand-200 hover:shadow-card hover:-translate-y-0.5'}`}
            style={selected
              ? { background: 'linear-gradient(100deg, #7C3AED 0%, #A855F7 45%, #EC4899 100%)' }
              : undefined}
          >
            {/* The lit top edge the rest of the site uses on raised surfaces. */}
            {selected && (
              <span
                className="pointer-events-none absolute inset-x-4 top-0 h-px rounded-full"
                style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.9), transparent)' }}
              />
            )}

            <span className={`block text-[11px] font-semibold tracking-[0.16em] uppercase
                              ${selected ? 'text-white/70' : 'text-brand-600'}`}>
              {String(i + 1).padStart(2, '0')}
            </span>

            <span className={`block font-display font-bold mt-1.5 leading-tight
                              ${selected ? 'text-white' : 'text-ink'}`}>
              {c.label}
            </span>

            <span className={`hidden sm:block text-xs mt-1.5 leading-relaxed
                              ${selected ? 'text-white/75' : 'text-muted'}`}>
              {c.blurb}
            </span>

            {/*
              The count is the honest version of a progress hint: it tells you
              how much is behind the card before you commit a click to it.
            */}
            <span className={`block text-[11px] mt-2 sm:mt-3 font-medium
                              ${selected ? 'text-white/70' : 'text-muted'}`}>
              {c.items.length} questions
            </span>

            {selected && !reduce && (
              <motion.span
                layoutId="faq-tab-underline"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/60"
                transition={{ duration: 0.35, ease: EASE }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ──────────────────────────────── contact block ────────────────────────────── */

const SUPPORT_EMAIL = 'support@marqueiver.com';

/**
 * The enquiry form.
 *
 * Validation runs on submit and then on every change, so the form does not
 * scold someone for a half-typed email address while they are still typing it,
 * and does correct itself the moment they finish. The server validates the same
 * three fields again — this copy is for the person, not for the API.
 *
 * `website` is a honeypot the server also knows about. It is off-screen rather
 * than `display: none`, and carries `tabIndex={-1}` and `aria-hidden`, so it is
 * invisible to a person using a keyboard or a screen reader and still present
 * for anything filling fields by name.
 */
function ContactForm({ onDone }) {
  const [values, setValues] = useState({ name: '', email: '', message: '', website: '' });
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  const set = (k) => (v) => {
    const next = { ...values, [k]: v };
    setValues(next);
    if (touched) setErrors(validate(next));
  };

  function validate(v) {
    const e = {};
    if (v.name.trim().length < 2) e.name = 'Please tell us your name';
    else if (v.name.trim().length > 80) e.name = 'That is longer than we can store';
    // Deliberately loose. An address is proved by mail arriving at it, not by a
    // regular expression, and a strict one refuses valid addresses for real people.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) e.email = 'That email address does not look right';
    if (v.message.trim().length < 10) e.message = 'Please add a little more detail';
    return e;
  }

  async function submit(ev) {
    ev.preventDefault();
    setTouched(true);
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    setFailure(null);
    try {
      await api.contactSupport({
        name: values.name.trim(),
        email: values.email.trim(),
        message: values.message.trim(),
        website: values.website,
      });
      onDone();
    } catch (err) {
      /*
        Shown, not swallowed. Nothing keeps a copy of an enquiry that did not
        send, so "it looked like it worked" is the one outcome that must not
        happen — the message names the address to use instead.
      */
      setFailure(err?.message
        || `We could not send your message right now. Please email ${SUPPORT_EMAIL} directly.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {/*
        Only the question carries a counter. `Field` shows one whenever it is
        given a `maxLength`, and "0/80" over an empty name box plus "0/254" over
        an email box is a character budget for two answers nobody is at risk of
        overrunning — it makes a three-field form look like a form with limits.
        The lengths are still enforced: by `validate` below, and by the schema
        on the server.
      */}
      <Field
        id="contact-name"
        label="Your name"
        value={values.name}
        onChange={set('name')}
        error={touched ? errors.name : undefined}
        autoComplete="name"
        disabled={busy}
      />

      <Field
        id="contact-email"
        label="Email"
        type="email"
        inputMode="email"
        value={values.email}
        onChange={set('email')}
        error={touched ? errors.email : undefined}
        hint="So we can reply."
        autoComplete="email"
        disabled={busy}
      />

      <Field
        id="contact-message"
        label="Your question"
        textarea
        rows={5}
        value={values.message}
        onChange={set('message')}
        error={touched ? errors.message : undefined}
        maxLength={2000}
        disabled={busy}
      />

      <div className="absolute left-[-9999px] top-auto w-px h-px overflow-hidden" aria-hidden="true">
        <label htmlFor="contact-website">Leave this field empty</label>
        <input
          id="contact-website"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={values.website}
          onChange={(e) => setValues((v) => ({ ...v, website: e.target.value }))}
        />
      </div>

      {failure && (
        <p className="text-sm text-rose-600 bg-rose-50 border border-rose-100 rounded-xl2 px-4 py-3"
           role="alert">
          {failure}
        </p>
      )}

      <button type="submit" disabled={busy} className="btn-liquid w-full justify-center">
        {busy ? <><Spinner className="w-5 h-5" /> Sending…</> : 'Send question'}
      </button>
    </form>
  );
}

/**
 * The band at the foot of the FAQ, and the dialog it opens.
 *
 * `support@marqueiver.com` is still the fallback the failure message names,
 * because it is the address the rest of the product already hands people and
 * `/contact` is not a route that exists.
 */
function StillHaveAQuestion() {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);

  const close = () => {
    setOpen(false);
    // Reset after the exit animation, so the panel does not visibly swap back
    // to an empty form on its way out.
    setTimeout(() => setSent(false), 300);
  };

  return (
    <>
      <RevealItem
        variants={fadeUp}
        className="liquid-tile liquid-lit rounded-xl3 mt-14 px-6 py-10 sm:px-10 sm:py-12 text-center"
      >
        <h3 className="font-display font-extrabold text-2xl sm:text-3xl text-ink tracking-tight">
          Still have a question?
        </h3>
        <p className="text-ink-soft mt-3 text-lg">We’re here to help.</p>
        <button type="button" onClick={() => { setSent(false); setOpen(true); }} className="btn-liquid mt-7">
          Contact us <ChevRight className="w-4 h-4" />
        </button>
      </RevealItem>

      {/*
        `dismissible={!sent}` is wrong in both directions if it is simplified:
        a half-written question must not be lost to a stray Escape, and a
        confirmation that cannot be dismissed is a dialog that traps someone
        after the thing they came for is already done. So the form stays until
        it is sent or cancelled, and the confirmation closes on anything.
      */}
      <Modal
        open={open}
        onClose={close}
        dismissible
        size="md"
        title={sent ? 'Thanks — your question is on its way.' : 'Ask us anything'}
        description={sent
          ? 'We’ll reply to the email address you gave us.'
          : 'Tell us what you need and we’ll come back to you by email.'}
        footer={sent
          ? <button data-autofocus onClick={close} className="btn-liquid w-full sm:w-auto justify-center">Done</button>
          : undefined}
      >
        {sent
          ? <div className="flex justify-center py-2"><SuccessMark className="w-14 h-14" /></div>
          : <ContactForm onDone={() => setSent(true)} />}
      </Modal>
    </>
  );
}

/* ──────────────────────────────────── page ─────────────────────────────────── */

export default function FaqList({ limit }) {
  const [active, setActive] = useState(FAQ_CATEGORIES[0].key);

  /*
    One open question at a time, keyed by its text rather than its index —
    switching category would otherwise carry "the second one is open" across to
    a different category's second question, which looks like the page opened
    something on its own.
  */
  const [openQ, setOpenQ] = useState(null);

  const reduce = useReducedMotion();

  /* ── Preview mode (home page, role pages) ──────────────────────────────── */
  if (limit) {
    const items = FAQ.slice(0, limit);
    return (
      <section className="border-t border-line bg-bg">
        <div className="max-w-3xl mx-auto px-5 py-20 md:py-28">
          <h2 className="display-section mb-10">Questions people ask first</h2>

          <div className="border-y border-line">
            {items.map((f) => (
              <FaqItem
                key={f.q}
                item={f}
                isOpen={openQ === f.q}
                onToggle={() => setOpenQ(openQ === f.q ? null : f.q)}
              />
            ))}
          </div>

          {FAQ.length > limit && (
            <Link
              to="/faq"
              className="inline-flex items-center gap-1.5 mt-8 text-sm font-semibold text-brand-700 link-slide"
            >
              All questions <ChevRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </section>
    );
  }

  /* ── Full mode (the FAQ page) ──────────────────────────────────────────── */
  const category = FAQ_CATEGORIES.find((c) => c.key === active) ?? FAQ_CATEGORIES[0];

  return (
    <section className="bg-white pb-20 md:pb-28">
      <Reveal className="container-wide max-w-5xl">
        <RevealItem variants={fadeUp}>
          <CategoryTabs
            categories={FAQ_CATEGORIES}
            active={active}
            onSelect={(key) => { setActive(key); setOpenQ(null); }}
          />
        </RevealItem>

        <RevealItem variants={fadeUp}>
          {/*
            `mode="wait"` so the outgoing category finishes leaving before the
            incoming one arrives. Overlapping them makes the panel's height jump
            between two different question counts mid-flight, which reads as a
            glitch rather than a transition.
          */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={category.key}
              id={`faq-panel-${category.key}`}
              role="tabpanel"
              aria-labelledby={`faq-tab-${category.key}`}
              initial={reduce ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={reduce ? { duration: 0 } : { duration: 0.28, ease: EASE }}
              className="liquid-pane liquid-lit rounded-xl3 mt-8 px-5 sm:px-9 py-2 sm:py-3"
            >
              {category.items.map((f) => (
                <FaqItem
                  key={f.q}
                  item={f}
                  isOpen={openQ === f.q}
                  onToggle={() => setOpenQ(openQ === f.q ? null : f.q)}
                />
              ))}
            </motion.div>
          </AnimatePresence>
        </RevealItem>

        <StillHaveAQuestion />
      </Reveal>
    </section>
  );
}