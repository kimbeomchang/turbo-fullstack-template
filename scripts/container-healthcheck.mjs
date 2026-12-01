import { get } from 'node:http';

const port = Number(process.env.PORT ?? 3000);
let hostname = process.env.HOST?.trim() ?? '127.0.0.1';
if (hostname === '0.0.0.0') hostname = '127.0.0.1';
if (hostname === '::') hostname = '::1';
const signal = AbortSignal.timeout(2000);

try {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const response = await new Promise((resolve, reject) => {
    get({ hostname, port, path: '/api/health', agent: false, signal }, resolve).on('error', reject);
  });
  if (response.statusCode !== 200) {
    response.destroy();
    throw new Error(`Expected HTTP 200, received ${response.statusCode}`);
  }

  response.setEncoding('utf8');
  let json = '';
  for await (const chunk of response) json += chunk;
  const body = JSON.parse(json);
  if (body?.success !== true || body.error !== null || body.data?.status !== 'ok') {
    throw new Error('Expected health response with success true, error null, and data.status "ok"');
  }
} catch (error) {
  console.error('Health check failed:', signal.aborted ? signal.reason.message : error);
  process.exitCode = 1;
}
