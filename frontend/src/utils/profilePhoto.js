export function getProfilePhotoUrl(profilePhotoUrl, cacheVersion) {
  if (!profilePhotoUrl) return '';
  const url = new URL(profilePhotoUrl, window.location.origin);
  if (cacheVersion != null) url.searchParams.set('v', String(cacheVersion));
  return url.toString();
}
