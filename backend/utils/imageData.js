const maxImageSize = 5 * 1024 * 1024;

function parseValidatedImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
  if (!match) return null;

  const buffer = Buffer.from(match[2], 'base64');
  if (
    buffer.length === 0 ||
    buffer.length > maxImageSize ||
    buffer.toString('base64') !== match[2]
  ) {
    return null;
  }

  const format = match[1].toLowerCase();
  if (format === 'jpeg' && !(buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) {
    return null;
  }
  if (format === 'png' && !buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    return null;
  }
  if (
    format === 'webp' &&
    !(buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP')
  ) {
    return null;
  }

  return {
    buffer,
    extension: format === 'jpeg' ? '.jpg' : `.${format}`,
    mimeType: format === 'jpeg' ? 'image/jpeg' : `image/${format}`,
  };
}

module.exports = { parseValidatedImageDataUrl };
