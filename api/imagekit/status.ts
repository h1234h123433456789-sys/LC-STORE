import type { IncomingMessage, ServerResponse } from 'http';

function isImageKitConfigured(): boolean {
  const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '');
  const publicKey = (process.env.IMAGEKIT_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
  if (!urlEndpoint || !publicKey || !privateKey) return false;
  return /^https:\/\/[a-zA-Z0-9.-]+/i.test(urlEndpoint);
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  res.statusCode = 200;
  res.end(JSON.stringify({ configured: isImageKitConfigured() }));
}
