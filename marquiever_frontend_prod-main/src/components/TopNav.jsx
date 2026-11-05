
import { useEffect, useState } from 'react';
import { ChevDown } from './icons';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';

function AccountImage({ src, name, role, className = '' }) {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [src]);

  const initial = (
    name?.trim()?.[0] || (role === 'creator' ? 'C' : 'B')
  ).toUpperCase();

  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-600 text-white font-bold ${className}`}>
      {src && !imageError ? (
        <img
          src={src}
          alt={name || 'Account'}
          className="w-full h-full object-cover"
          onError={() => setImageError(true)}
        />
      ) : (
        initial
      )}
    </span>
  );
}

export default function TopNav({ active = 'Creators' }) {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);

  const isCreator = user?.role === 'creator';

  useEffect(() => {
    let cancelled = false;

    api.myProfile()
      .then(({ data }) => {
        if (!cancelled) setProfile(data);
      })
      .catch((error) => {
        console.error('Failed to load account profile:', error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const name =
    profile?.companyName ||
    profile?.name ||
    profile?.displayName ||
    'Account';

  // Confirm these field names against your actual profile API response.
  const imageUrl = isCreator
    ? profile?.avatarUrl
    : profile?.logo;

  const links = [
    'Dashboard',
    'Creators',
    'Campaigns',
    'Messages',
    'Notifications',
    'Brand Profile',
  ];

  const badge = { Messages: 6, Notifications: 12 };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-line">
      <div className="max-w-[1400px] mx-auto px-6 h-16 flex items-center gap-8">
        {/* Left: logged-in account logo/profile photo */}
        <AccountImage
          src={imageUrl}
          name={name}
          role={user?.role}
          className="w-10 h-10"
        />

        <nav className="hidden lg:flex items-center gap-7 ml-2">
          {links.map((label) => (
            <a
              key={label}
              href="#"
              className={`relative text-sm font-medium transition ${
                active === label
                  ? 'text-brand-600'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {label}

              {badge[label] && (
                <span className="absolute -top-2 -right-4 bg-pink-500 text-white text-[10px] font-bold rounded-full min-w-[16px] h-4 px-1 inline-flex items-center justify-center">
                  {badge[label]}
                </span>
              )}

              {active === label && (
                <span className="absolute -bottom-[21px] left-0 right-0 h-0.5 bg-brand-600 rounded-full" />
              )}
            </a>
          ))}
        </nav>

        {/* Right: account identity */}
        <div className="ml-auto flex items-center gap-3">
          <AccountImage
            src={imageUrl}
            name={name}
            role={user?.role}
            className="w-9 h-9 text-sm"
          />

          <div className="hidden sm:block leading-tight">
            <div className="text-sm font-semibold text-ink">
              {name}
            </div>
            <div className="text-[11px] text-muted">
              {user?.phone || user?.email || ''}
            </div>
          </div>

          <ChevDown className="w-4 h-4 text-muted" />
        </div>
      </div>
    </header>
  );
}
