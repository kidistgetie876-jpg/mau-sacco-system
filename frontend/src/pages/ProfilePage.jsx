import { useState } from 'react';
import { Camera } from 'lucide-react';
import api from '../api/client';
import { getProfilePhotoUrl } from '../utils/profilePhoto';
import { useLanguage } from '../i18n/useLanguage';

const maxPhotoSize = 5 * 1024 * 1024;
const allowedPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'];

export default function ProfilePage({ user, memberProfile, onProfilePhotoSaved, onNotify, onNavigate }) {
  const { t } = useLanguage();
  const [selectedPhoto, setSelectedPhoto] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState('');

  const profileFields = [
    [t('Full name'), user.full_name],
    [t('Username'), user.username],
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

  const savedPhotoUrl = getProfilePhotoUrl(user.profile_photo_url);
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
      onProfilePhotoSaved(response.data.profile_photo_url);
      setSelectedPhoto('');
      onNotify('success', 'Profile photo updated successfully.');
      onNavigate('dashboard');
    } catch (error) {
      onNotify('error', error.response?.data?.error || 'Failed to update your profile photo.');
    } finally {
      setSavingPhoto(false);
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
