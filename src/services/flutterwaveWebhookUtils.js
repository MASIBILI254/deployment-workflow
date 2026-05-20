import crypto from 'node:crypto';

export const getRawBodyString = (body) => {
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  if (typeof body === 'string') return body;
  try {
    return JSON.stringify(body);
  } catch {
    return '';
  }
};

export const getFlutterwaveWebhookSecret = () =>
  process.env.FLUTTERWAVE_WEBHOOK_SECRET || process.env.FLUTTERWAVE_SECRET_KEY || '';

export const validateFlutterwaveSignature = (rawBody, signature) => {
  const secret = getFlutterwaveWebhookSecret();
  if (!secret || !signature) {
    return false;
  }

  const normalizedSignature = String(signature).trim();
  const expectedHash = crypto
    .createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(normalizedSignature, 'utf8'),
      Buffer.from(expectedHash, 'utf8')
    );
  } catch {
    return false;
  }
};

export const parseWebhookPayload = (body) => {
  if (typeof body === 'object' && !Buffer.isBuffer(body)) {
    return body;
  }

  const rawBody = getRawBodyString(body);
  if (!rawBody) {
    return null;
  }

  try {
    return JSON.parse(rawBody);
  } catch {
    return null;
  }
};
