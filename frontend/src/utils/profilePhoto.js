import api from '../api/client';

export function getProfilePhotoUrl(profilePhotoUrl) {
  return profilePhotoUrl ? new URL(profilePhotoUrl, api.defaults.baseURL).toString() : '';
}
