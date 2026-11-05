import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';

import { Logo } from '../components/ui';
import { Check, X } from '../components/icons';
import { Skeleton, SuccessMark } from '../components/feedback';
import { Spinner, useToast, ErrorBlock } from '../lib/ui-state';
import { rise, withReducedMotion, usePrefersReducedMotion } from '../lib/motion';
import { ContactVerify } from '../components/auth/ContactVerify';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

const CATEGORIES = [
  'Beauty & Personal Care', 'Fashion', 'Food & Beverage', 'Fitness',
  'Technology', 'Travel', 'Finance', 'Sportswear', 'Home & Living',
  'Health & Wellness', 'Education', 'Automotive', 'Gaming', 'Other',
];

const ABOUT_MAX = 600;
const LOGO_MAX_MB = 2;

export default function BrandOnboarding() {
  const nav = useNavigate();
  const toast = useToast();
  const { refresh } = useAuth();
  const reduced = usePrefersReducedMotion();

  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [nonce, setNonce] = useState(0);

  const [form, setForm] = useState({
    companyName: '', contactPerson: '',
    industry: '', city: '', about: '', website: '',
  });

  const [logoUrl, setLogoUrl] = useState('');
  const [preview, setPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [done, setDone] = useState(false);
  const [verifiedContact, setVerifiedContact] = useState(null);

  const set = (key, value) => setForm((c) => ({ ...c, [key]: value }));

  /* ---------------------------- Load state ---------------------------- */

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoadError(null);
      setState(null);
    }
    try {
      const { data } = await api.onboardingState();
      if (data.onboardingComplete) {
        nav('/dashboard', { replace: true });
        return;
      }
      setState(data);
      setForm((c) => ({
        ...c,
        companyName: c.companyName || data.known.displayName || '',
        city: c.city || data.known.city || '',
        about: c.about || data.known.bio || '',
        website: c.website || data.known.website || '',
      }));
      setLogoUrl((v) => v || data.known.avatarUrl || '');
    } catch (err) {
      setLoadError(err);
    }
  }, [nav]);

  useEffect(() => { load(); }, [load, nonce]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  /* ---------------------------- Validation ---------------------------- */

  const asking = useMemo(() => {
    if (!state) return null;
    if (state.needs.phone) return 'phone';
    if (state.needs.email) return 'email';
    return null;
  }, [state]);

  const contactOk = !asking;

  const websiteValid =
    !form.website.trim() || /^https?:\/\/.+\..+/.test(form.website.trim());

  const canSubmit =
    form.companyName.trim().length >= 2 &&
    Boolean(form.industry) &&
    contactOk &&
    websiteValid &&
    !busy;

  /* ---------------------------- Logo upload --------------------------- */

  async function onLogoPick(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.push('That file is not an image', 'error');
      return;
    }
    if (file.size > LOGO_MAX_MB * 1024 * 1024) {
      toast.push(`Logos need to be under ${LOGO_MAX_MB} MB`, 'error');
      return;
    }

    setPreview(URL.createObjectURL(file));
    setUploading(true);
    setUploadFailed(false);

    try {
      const { data } = await api.logoUploadUrl(file.name, file.type);
      if (!data?.publicUrl) throw new Error('The upload service did not return a URL');
      setLogoUrl(data.publicUrl);
      toast.push('Logo attached', 'success');
    } catch {
      setLogoUrl('');
      setUploadFailed(true);
      toast.push('We could not upload that logo — you can add one later from Profile', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  function clearLogo() {
    setPreview('');
    setLogoUrl('');
    setUploadFailed(false);
  }

  /* ---------------------------- Submit -------------------------------- */

  async function finish() {
    if (!canSubmit) return;
    setBusy(true);
    setSaveError(null);
    try {
      await api.updateBrand({
        companyName: form.companyName.trim(),
        industry: form.industry,
        about: form.about.trim() || undefined,
        website: form.website.trim() || undefined,
        logo: logoUrl || undefined,
        contactPerson: form.contactPerson.trim() || undefined,
        location: { city: form.city.trim(), country: 'India' },
      });
      await api.completeOnboarding();
      await refresh();
      setDone(true);
      setTimeout(() => nav('/dashboard', { replace: true }), 900);
    } catch (err) {
      setSaveError(err);
      setBusy(false);
    }
  }

  /* ---------------------------- Card body ----------------------------- */

  const fade = withReducedMotion(rise, reduced);
  const hasLogo = Boolean(preview || logoUrl);

  let body;

  if (done) {
    body = (
      <div className="py-10 text-center" role="status" aria-live="polite">
        <SuccessMark className="w-14 h-14 mx-auto" />
        <h2 className="font-display font-extrabold text-xl text-ink mt-5">
          {form.companyName} is set up
        </h2>
        <p className="text-sm text-muted mt-2">Taking you to your dashboard.</p>
      </div>
    );
  } else if (loadError) {
    body = <ErrorBlock error={loadError} onRetry={() => setNonce((n) => n + 1)} />;
  } else if (!state) {
    body = (
      <div aria-busy="true" aria-live="polite" aria-label="Loading your details">
        <Skeleton className="h-1.5 w-full rounded" />
        <Skeleton className="h-6 w-44 rounded-lg mt-6" />
        <Skeleton className="h-16 w-full rounded-xl mt-5" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="mt-4">
            <Skeleton className="h-3 w-24 rounded" />
            <Skeleton className="h-9 w-full rounded-lg mt-2" />
          </div>
        ))}
      </div>
    );
  } else {
    body = (
      <>
        {/* Progress */}
        <div>
          <div className="h-[3px] w-full rounded-full bg-violet-100 overflow-hidden">
            <div className="h-full w-[55%] rounded-full bg-gradient-to-r from-violet-600 to-pink-500" />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
            <span>Your business</span>
            <span>1 of 1</span>
          </div>
        </div>

        <h1 className="mt-3 font-display font-extrabold text-xl text-ink leading-tight">
          Set up your brand
        </h1>
        <p className="mt-1 text-[12.5px] text-muted leading-snug">
          This is what creators see when a brief arrives from you. You can change any
          of it later from your profile.
        </p>

        {saveError && (
          <div className="mt-3">
            <ErrorBlock error={saveError} onRetry={finish} />
          </div>
        )}

        <div className="mt-3 space-y-2.5">
          {/* Logo */}
          <div
            className={`flex items-center gap-3 rounded-xl border p-2 ${
              uploadFailed ? 'border-rose-300' : 'border-line'
            }`}
          >
            <label
              htmlFor="brand-logo"
              className="relative w-12 h-12 shrink-0 rounded-lg border border-dashed border-line bg-slate-50 hover:border-brand-400 grid place-items-center cursor-pointer overflow-hidden transition-colors focusable"
            >
              {hasLogo ? (
                <img src={preview || logoUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <ImageIcon className="w-5 h-5 text-slate-400" />
              )}
              {uploading && (
                <span className="absolute inset-0 grid place-items-center bg-white/70">
                  <Spinner className="w-5 h-5 text-brand-600" />
                </span>
              )}
              <input
                id="brand-logo"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={onLogoPick}
                disabled={uploading}
              />
            </label>

            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ink">Company logo</p>
              {uploadFailed ? (
                <p className="text-[11px] text-rose-600 leading-snug">
                  Upload did not complete. You can add a logo later from Profile.
                </p>
              ) : logoUrl ? (
                <p className="text-[11px] text-jade-600 inline-flex items-center gap-1">
                  <Check className="w-3 h-3" /> Uploaded
                </p>
              ) : (
                <>
                  <p className="text-[11px] text-muted">Upload a logo</p>
                  <p className="text-[10px] text-slate-400">
                    PNG, JPG or SVG (max {LOGO_MAX_MB}MB)
                  </p>
                </>
              )}
              {hasLogo && (
                <button
                  type="button"
                  onClick={clearLogo}
                  className="text-[11px] text-muted hover:text-ink inline-flex items-center gap-1 focusable"
                >
                  <X className="w-3 h-3" /> Remove
                </button>
              )}
            </div>
          </div>

          <TextField
            id="brand-name"
            label="Company name"
            required
            value={form.companyName}
            onChange={(v) => set('companyName', v)}
            placeholder="Your Company Name"
            autoComplete="organization"
            hint={
              state.known.displayName
                ? 'From your signup — edit it if it should read differently.'
                : undefined
            }
          />

          <div className="grid grid-cols-2 gap-3">
            <SelectField
              id="brand-industry"
              label="Business category"
              required
              value={form.industry}
              onChange={(v) => set('industry', v)}
              options={CATEGORIES}
              placeholder="Choose one"
            />
            <TextField
              id="brand-city"
              label="City"
              value={form.city}
              onChange={(v) => set('city', v)}
              placeholder="e.g. Mumbai"
              autoComplete="address-level2"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="brand-contact-person"
              label="Contact person"
              value={form.contactPerson}
              onChange={(v) => set('contactPerson', v)}
              placeholder="Who creators will hear from"
              autoComplete="name"
            />

            {asking ? (
              <ContactVerify
                compact
                channel={asking}
                onVerified={async (value) => {
                  setVerifiedContact({ channel: asking, value });
                  await load({ silent: true });
                  toast.push(
                    asking === 'phone' ? 'Mobile number verified' : 'Email address verified',
                    'success',
                  );
                }}
              />
            ) : (
              <div>
                <label
                  htmlFor="brand-contact-verified"
                  className="field-label !text-[12px] !leading-4 font-semibold"
                >
                  {verifiedContact
                    ? verifiedContact.channel === 'phone' ? 'Mobile number' : 'Email address'
                    : state.known.email ? 'Email address' : 'Mobile number'}
                </label>
                <div className="mt-1 relative">
                  <input
                    id="brand-contact-verified"
                    readOnly
                    value={verifiedContact?.value || state.known.email || state.known.phone || ''}
                    className={`${inputBase} !h-9 !py-0 !pr-9 border-line bg-slate-50`}
                  />
                  <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-jade-600" />
                </div>
                <p className="text-[11px] text-jade-600 mt-1">Verified</p>
              </div>
            )}
          </div>

          <TextField
            id="brand-website"
            label="Website"
            type="url"
            inputMode="url"
            autoComplete="url"
            icon={<LinkIcon className="w-4 h-4" />}
            value={form.website}
            onChange={(v) => set('website', v)}
            placeholder="https://your-website.com"
            error={
              form.website && !websiteValid ? 'Include the https:// prefix.' : undefined
            }
            hint="Optional — it helps creators recognise you."
          />

          <TextField
            id="brand-about"
            label="What your brand does"
            textarea
            maxLength={ABOUT_MAX}
            value={form.about}
            onChange={(v) => set('about', v)}
            placeholder="A couple of sentences a creator can read before deciding whether to work with you."
            hint={`Optional. ${ABOUT_MAX - form.about.length} characters left.`}
          />

          <motion.button
            whileTap={reduced || !canSubmit ? undefined : { scale: 0.99 }}
            onClick={finish}
            disabled={!canSubmit}
            className="btn-brand w-full justify-center py-2.5 text-sm"
          >
            {busy ? (
              <>
                <Spinner className="w-4 h-4" />
                Setting up your account…
              </>
            ) : (
              'Finish and start hiring →'
            )}
          </motion.button>
        </div>
      </>
    );
  }

  /* ---------------------------- Render -------------------------------- */

  return (
    <div
      className="relative min-h-screen lg:h-screen lg:overflow-hidden bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/images/brand-onboarding.png')" }}
    >
      {/* soft overlay over the full-page background */}
      <div className="absolute inset-0 bg-white/20 pointer-events-none" />

      <div className="relative z-10 grid min-h-screen lg:h-screen lg:grid-cols-2">
      {/* LEFT — marketing content over the full-page background */}
      <aside className="hidden lg:flex flex-col justify-between pl-12 xl:pl-20 pr-6 py-9">
        <Logo />

        <div className="max-w-[440px]">
          <h2 className="font-display font-extrabold text-4xl xl:text-[52px] leading-[1.06] text-ink">
            Your brand.
            <br />
            The right creators.
            <br />
            <span className="bg-gradient-to-r from-violet-600 via-fuchsia-500 to-pink-500 bg-clip-text text-transparent">
              Real growth.
            </span>
          </h2>

          <p className="mt-4 text-sm xl:text-base leading-relaxed text-muted max-w-sm">
            Collaborate with creators, run campaigns and scale your brand — all in one
            place.
          </p>

          <div className="mt-7 space-y-4">
            <BrandFeature
              tone="violet"
              icon="users"
              title="Find the right creators"
              description="From nano to top creators across niches."
            />
            <BrandFeature
              tone="pink"
              icon="zap"
              title="Run campaigns easily"
              description="Manage, track and collaborate in one place."
            />
            <BrandFeature
              tone="orange"
              icon="chart"
              title="Grow your brand"
              description="Real reach. Real results."
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-brand-500">
          <BrandWaveIcon />
          <p className="text-xs text-muted font-medium">
            Creators. Brands. Bigger Possibilities.
          </p>
        </div>
      </aside>

      {/* RIGHT — form (scrolls only if the screen is very short) */}

<main className="lg:h-screen lg:overflow-y-auto px-4 sm:px-8 py-4 bg-white">
  <div className="lg:hidden mb-5">
    <Logo />
  </div>

  <div className="min-h-full flex items-start justify-center pt-0">
    <motion.div
      variants={fade}
      initial="hidden"
      animate="visible"
      className="
        w-full
        max-w-[650px]
        rounded-2xl
        bg-white/95
        backdrop-blur-xl
        p-5
        border border-white/70
        shadow-[0_10px_40px_-12px_rgba(91,33,182,0.18)]
      "
    >
      {body}
    </motion.div>
  </div>
</main>
      </div>
    </div>
  );
}

/* ========================================================================== */
/* Left-panel pieces                                                           */
/* ========================================================================== */

const TONES = {
  violet: 'bg-violet-50 text-violet-600',
  pink: 'bg-pink-50 text-pink-500',
  orange: 'bg-orange-50 text-orange-500',
};

function BrandFeature({ icon, title, description, tone }) {
  const svg = {
    className: 'w-5 h-5',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };

  const icons = {
    users: (
      <svg {...svg}>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    zap: (
      <svg {...svg}>
        <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />
      </svg>
    ),
    chart: (
      <svg {...svg}>
        <path d="M5 20V10M11 20V4M17 20v-7M22 20V8" />
      </svg>
    ),
  };

  return (
    <div className="flex items-center gap-3.5">
      <div
        className={`w-11 h-11 rounded-xl grid place-items-center shrink-0 ${TONES[tone]}`}
      >
        {icons[icon]}
      </div>
      <div>
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="text-xs text-muted mt-0.5">{description}</p>
      </div>
    </div>
  );
}

function BrandWaveIcon() {
  return (
    <svg viewBox="0 0 48 20" fill="none" className="h-5 w-12 shrink-0">
      <path
        d="M2 14C8 14 9 5 15 5s7 10 13 10 7-13 18-13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="text-brand-500"
      />
      <path
        d="M2 17C8 17 10 8 15 8s7 9 13 9 8-10 18-10"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        className="text-pink-400"
      />
    </svg>
  );
}

/* ========================================================================== */
/* Small icons                                                                 */
/* ========================================================================== */

function ImageIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="9" cy="9" r="1.6" />
      <path d="m21 15-5-5L5 21" />
    </svg>
  );
}

function LinkIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
      <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
  );
}

/* ========================================================================== */
/* Fields (compact)                                                            */
/* ========================================================================== */

const inputBase =
  'w-full rounded-lg border bg-white px-3 !text-[13px] text-ink placeholder:text-slate-400 transition-colors focusable focus:ring-2 focus:ring-brand-500/20';

function TextField({
  id, label, value, onChange, textarea, type = 'text',
  error, hint, required, icon, ...props
}) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  const common = {
    id,
    value,
    onChange: (e) => onChange(e.target.value),
    'aria-invalid': Boolean(error) || undefined,
    'aria-describedby': describedBy,
    'aria-required': required || undefined,
    className: `${inputBase} ${textarea ? '!py-2' : '!h-9 !py-0'} ${icon ? '!pl-9' : ''} ${
      error ? 'border-rose-300' : 'border-line focus:border-brand-500'
    }`,
    ...props,
  };

  return (
    <div>
      <label htmlFor={id} className="field-label !text-[12px] !leading-4 font-semibold">
        {label}
        {required && (
          <span className="ml-0.5 text-rose-500" aria-hidden="true">*</span>
        )}
      </label>

      <div className="mt-1 relative">
        {icon && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500 pointer-events-none">
            {icon}
          </span>
        )}
        {textarea ? (
          <textarea rows={2} {...common} className={`${common.className} resize-none`} />
        ) : (
          <input type={type} {...common} />
        )}
      </div>

      {error && <p id={`${id}-error`} className="field-error text-[11px]">{error}</p>}
      {!error && hint && (
        <p id={`${id}-hint`} className="mt-1 !text-[11px] !leading-4 text-muted">{hint}</p>
      )}
    </div>
  );
}

function SelectField({ id, label, value, onChange, options, placeholder, required }) {
  return (
    <div>
      <label htmlFor={id} className="field-label !text-[12px] !leading-4 font-semibold">
        {label}
        {required && (
          <span className="ml-0.5 text-rose-500" aria-hidden="true">*</span>
        )}
      </label>

      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-required={required || undefined}
        className={`mt-1 ${inputBase} !h-9 !py-0 border-line focus:border-brand-500`}
      >
        <option value="" disabled>{placeholder}</option>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </div>
  );
}