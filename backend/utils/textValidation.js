const DISALLOWED_CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

function validateTextField(value, label, maxLength = 200) {
  if (typeof value !== 'string') return null;
  if (Array.from(value).length > maxLength) {
    return `${label} must be ${maxLength} characters or fewer.`;
  }
  if (DISALLOWED_CONTROL_CHARACTERS.test(value)) {
    return `${label} cannot contain control characters.`;
  }
  return null;
}

function validateTextFields(fields, maxLength = 200) {
  for (const [label, value] of fields) {
    const error = validateTextField(value, label, maxLength);
    if (error) return error;
  }
  return null;
}

module.exports = { validateTextField, validateTextFields };
