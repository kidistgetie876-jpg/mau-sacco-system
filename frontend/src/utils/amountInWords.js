const ones = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];

const tens = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
];

const scales = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];

function underThousand(value) {
  const words = [];
  let remainder = value;

  if (remainder >= 100) {
    words.push(`${ones[Math.floor(remainder / 100)]} hundred`);
    remainder %= 100;
  }

  if (remainder >= 20) {
    const unit = remainder % 10;
    words.push(`${tens[Math.floor(remainder / 10)]}${unit ? `-${ones[unit]}` : ''}`);
  } else if (remainder > 0) {
    words.push(ones[remainder]);
  }

  return words.join(' ');
}

function integerToWords(value) {
  if (value === 0) return ones[0];

  const chunks = [];
  let remainder = value;
  let scaleIndex = 0;
  while (remainder > 0) {
    const chunk = remainder % 1000;
    if (chunk > 0) {
      const scale = scales[scaleIndex];
      chunks.unshift(`${underThousand(chunk)}${scale ? ` ${scale}` : ''}`);
    }
    remainder = Math.floor(remainder / 1000);
    scaleIndex += 1;
  }

  return chunks.join(' ');
}

export function amountInWords(value) {
  const amount = Number(value);
  const totalCents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(totalCents)) {
    throw new RangeError('Receipt amount must be a non-negative, safely representable ETB amount.');
  }

  const birr = Math.floor(totalCents / 100);
  const cents = totalCents % 100;
  return `${integerToWords(birr)} birr${cents ? ` and ${integerToWords(cents)} cents` : ''} only`;
}
