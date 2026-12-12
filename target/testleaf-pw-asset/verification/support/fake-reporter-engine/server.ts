import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Minimal deterministic stand-in for the real Reporter Engine REST API,
 * covering only the endpoints src/reporting/adapters/reporter-engine.adapter.ts
 * calls. Used for integration testing without a live (VPN-internal) instance.
 * Run-scoped calls (400 otherwise) must carry an executionId/reportId it
 * issued from /tests/start, so results that can't be attributed to a run fail.
 */

export interface FakeReporterEngineHandle {
  port: number;
  baseUrl: string;
  requests: RecordedRequest[];
  /** Invalidates every issued token, as if they expired mid-run. */
  revokeTokens(): void;
  /** Makes an endpoint (e.g. '/api/tests/step') respond with this status until reset with `undefined`. */
  setFailure(path: string, status: number | undefined): void;
  close(): Promise<void>;
}

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/** Multipart artifact uploads carry the run id as a form field rather than JSON. */
function runIdOf(body: unknown): unknown {
  if (typeof body === 'string') {
    return /name="reportId"\r\n\r\n([^\r]+)/.exec(body)?.[1];
  }
  const fields = body as { executionId?: unknown; reportId?: unknown } | null;
  return fields?.executionId ?? fields?.reportId;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Pass port 0 to let the OS pick a free port; the handle reports the actual one. */
export async function startFakeReporterEngine(
  port: number,
  credentials: { username: string; password: string } = { username: 'admin@example.com', password: 'admin123' },
): Promise<FakeReporterEngineHandle> {
  const tokens = new Set<string>();
  const runIds = new Set<string>();
  const requests: RecordedRequest[] = [];
  const failures = new Map<string, number>();

  const server = createServer((req, res) => {
    void handleRequest(req, res).catch((error: unknown) => {
      sendJson(res, 500, { success: false, error: error instanceof Error ? error.message : 'Internal error' });
    });
  });

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const method = req.method ?? 'GET';
    const rawBody = await readBody(req);
    const contentType = req.headers['content-type'] ?? '';
    const parsedBody = contentType.includes('application/json') && rawBody ? JSON.parse(rawBody) : rawBody;
    requests.push({ method, path: url.pathname, body: parsedBody });

    const forcedStatus = failures.get(url.pathname);
    if (forcedStatus !== undefined) {
      sendJson(res, forcedStatus, { success: false, error: 'Forced failure' });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/login') {
      const body = parsedBody as { username?: string; password?: string };
      if (body.username === credentials.username && body.password === credentials.password) {
        const token = randomUUID();
        tokens.add(token);
        sendJson(res, 200, { success: true, token, user: { id: 1, username: body.username, role: 'admin' } });
        return;
      }
      sendJson(res, 401, { success: false, error: 'Invalid credentials' });
      return;
    }

    const authHeader = req.headers.authorization?.replace('Bearer ', '');
    if (!authHeader || !tokens.has(authHeader)) {
      sendJson(res, 401, { success: false, error: 'Access denied. No token provided.' });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/tests/start') {
      const reportId = randomUUID();
      const executionId = randomUUID();
      runIds.add(reportId).add(executionId);
      sendJson(res, 200, {
        success: true,
        reportId,
        data: { executionId, startTime: new Date().toISOString() },
      });
      return;
    }

    const runId = runIdOf(parsedBody);
    if (typeof runId !== 'string' || !runIds.has(runId)) {
      sendJson(res, 400, { success: false, error: 'Unknown or missing executionId/reportId' });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/tests/batch/results') {
      sendJson(res, 200, { success: true, message: 'Batch results reported successfully' });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/tests/step') {
      sendJson(res, 200, { success: true, message: 'Test step added successfully' });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/tests/artifact') {
      sendJson(res, 200, { success: true, artifactUrl: `/api/tests/artifacts/${randomUUID()}.png`, artifactId: randomUUID() });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/tests/complete') {
      sendJson(res, 200, { success: true, message: 'Test execution completed successfully' });
      return;
    }

    sendJson(res, 404, { success: false, error: 'Not found' });
  }

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const actualPort = (server.address() as AddressInfo).port;

  return {
    port: actualPort,
    baseUrl: `http://127.0.0.1:${actualPort}/api`,
    requests,
    revokeTokens: () => tokens.clear(),
    setFailure: (path, status) => {
      if (status === undefined) {
        failures.delete(path);
      } else {
        failures.set(path, status);
      }
    },
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    }),
  };
}
