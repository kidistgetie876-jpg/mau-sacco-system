export function getProfilePhotoUrl(profilePhotoUrl) {
  return profilePhotoUrl ? new URL(profilePhotoUrl, window.location.origin).toString() : '';
}
