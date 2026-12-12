import { useEffect, useState } from 'react';
import { Camera, Save } from 'lucide-react';
import api from '../../api/client';
import { getProfilePhotoUrl } from '../../utils/profilePhoto';
import { useLanguage } from '../../i18n/useLanguage';

const maxPhotoSize = 5 * 1024 * 1024;
const allowedPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'];

export default function ProfilePage({
  user,
  memberProfile,
  onProfilePhotoSaved,
  onUsernameSaved,
  onRecoveryEmailSaved,
  onNotify,
}) {
  const { t } = useLanguage();
  const [selectedPhoto, setSelectedPhoto] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState('');
  const [username, setUsername] = useState(user.username || '');
  const [savingUsername, setSavingUsername] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState(user.email || '');
  const [savingRecoveryEmail, setSavingRecoveryEmail] = useState(false);

  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    let active = true;
    api.get('/auth/admin/recovery-email')
      .then((response) => {
        if (active) setRecoveryEmail(response.data.email || '');
      })
      .catch((error) => {
        if (active) {
          onNotify('error', error.response?.data?.error || 'Failed to load the Admin recovery email.');
        }
      });
    return () => {
      active = false;
    };
  }, [onNotify, user.id, user.role]);

  const profileFields = [
    [t('Full name'), user.full_name],
    [t('Role'), t(user.role.replace(/_/g, ' '))],
    ...(memberProfile
      ? [
          [t('Member code'), memberProfile.member_code],
          [t('Employee ID'), memberProfile.employee_id],
          [t('Department'), memberProfile.department],
          [t('Phone'), memberProfile.phone],
        ]
      : []),
  ].filter(([, value]) => value);

  const savedPhotoUrl = getProfilePhotoUrl(user.profile_photo_url, user.profile_photo_version);
  const visiblePhotoUrl = selectedPhoto || (
    failedPhotoUrl === user.profile_photo_url ? '' : savedPhotoUrl
  );

  const handlePhotoSelect = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!allowedPhotoTypes.includes(file.type) || file.size > maxPhotoSize) {
      setSelectedPhoto('');
      onNotify('error', 'Choose a JPEG, PNG, or WebP image no larger than 5 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedPhoto(reader.result);
        setFailedPhotoUrl('');
      } else {
        onNotify('error', 'Unable to read the selected image.');
      }
    };
    reader.onerror = () => onNotify('error', 'Unable to read the selected image.');
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    if (!selectedPhoto) return;

    setSavingPhoto(true);
    try {
      const response = await api.post('/users/profile-photo', {
        imageData: selectedPhoto,
      });
      const profilePhotoUrl = response.data.user?.profile_photo_url
        || response.data.profile_photo_url;
      if (typeof profilePhotoUrl !== 'string' || !profilePhotoUrl) {
        throw new Error('The saved profile photo URL was not returned by the server.');
      }
      onProfilePhotoSaved({
        ...response.data.user,
        profile_photo_url: profilePhotoUrl,
      });
      setSelectedPhoto('');
      onNotify('success', 'Profile photo updated successfully.');
    } catch (error) {
      onNotify(
        'error',
        error.response?.data?.error || error.message || 'Failed to update your profile photo.'
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleSaveRecoveryEmail = async (event) => {
    event.preventDefault();
    setSavingRecoveryEmail(true);
    try {
      const response = await api.put('/auth/admin/recovery-email', { email: recoveryEmail });
      setRecoveryEmail(response.data.email);
      onRecoveryEmailSaved(response.data.email);
      onNotify('success', 'Admin recovery email updated successfully.');
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to update the Admin recovery email.');
    } finally {
      setSavingRecoveryEmail(false);
    }
  };

  const handleSaveUsername = async (event) => {
    event.preventDefault();
    const normalizedUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/.test(normalizedUsername)) {
      onNotify(
        'error',
        'Username must be 3–32 characters and contain only letters, numbers, dots, underscores, or hyphens.'
      );
      return;
    }

    setSavingUsername(true);
    try {
      const response = await api.patch(`/users/${user.id}/username`, {
        username: normalizedUsername,
      });
      setUsername(response.data.username);
      onUsernameSaved(response.data.username);
      onNotify('success', response.data.message);
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to update your username.');
    } finally {
      setSavingUsername(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5">
        <h2 className="text-xl font-bold text-slate-900">{t('My Profile')}</h2>
        <p className="mt-1 text-sm text-slate-500">{t('Your account and membership details.')}</p>
      </div>
      <form onSubmit={handleSaveProfile} className="mb-6 flex flex-wrap items-center gap-4 border-b border-slate-100 pb-6">
        <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-3xl font-bold text-blue-900 ring-4 ring-blue-50">
          {visiblePhotoUrl ? (
            <img
              src={visiblePhotoUrl}
              alt={`Profile photo of ${user.full_name}`}
              className="h-full w-full object-cover"
              onError={() => {
                if (selectedPhoto) setSelectedPhoto('');
                else setFailedPhotoUrl(user.profile_photo_url);
              }}
            />
          ) : (
            user.full_name?.charAt(0)?.toUpperCase() || '?'
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="profile-photo-upload"
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Camera size={17} />
            {user.profile_photo_url ? t('Change Photo') : t('Upload Photo')}
          </label>
          <input
            id="profile-photo-upload"
            type="file"
            accept="image/*"
            onChange={handlePhotoSelect}
            className="sr-only"
          />
          <button
            type="submit"
            disabled={!selectedPhoto || savingPhoto}
            className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savingPhoto ? t('Saving…') : t('Save Profile')}
          </button>
          <p className="basis-full text-xs text-slate-500">{t('JPEG, PNG, or WebP. Maximum file size: 5 MB.')}</p>
        </div>
      </form>
      <form
        onSubmit={handleSaveUsername}
        className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5"
      >
        <label htmlFor="profile-username" className="mb-2 block text-sm font-semibold text-slate-800">
          {t('Username')}
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id="profile-username"
            type="text"
            required
            minLength={3}
            maxLength={32}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          <button
            type="submit"
            disabled={savingUsername || username.trim().toLowerCase() === user.username}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save size={15} />
            {savingUsername ? t('Saving…') : t('Save Username')}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Use this username the next time you sign in. It is saved in lowercase.
        </p>
      </form>
      {user.role === 'admin' && (
        <form
          onSubmit={handleSaveRecoveryEmail}
          className="mb-6 rounded-xl border border-sky-100 bg-sky-50/60 p-4 sm:p-5"
        >
          <div className="mb-3">
            <h3 className="font-semibold text-slate-900">Admin recovery email</h3>
            <p className="mt-1 text-sm text-slate-600">
              Used to receive the verification code when resetting your Admin password.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="admin-recovery-email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={recoveryEmail}
              onChange={(event) => setRecoveryEmail(event.target.value)}
              placeholder="admin@example.com"
              aria-label="Admin recovery email"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100"
            />
            <button
              type="submit"
              disabled={savingRecoveryEmail}
              className="rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {savingRecoveryEmail ? 'Saving…' : 'Save Recovery Email'}
            </button>
          </div>
        </form>
      )}
      <dl className="grid gap-4 sm:grid-cols-2">
        {profileFields.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-slate-50 px-4 py-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className="mt-1 text-sm font-medium capitalize text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
