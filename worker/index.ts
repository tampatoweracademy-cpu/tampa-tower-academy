// Tampa Tower Worker entry point.
//
// Static files in ./dist (the Astro build) are served by Workers Static Assets
// without running this code. Because wrangler.jsonc sets
// assets.run_worker_first = ["/api/*"], only /api/* requests reach this script;
// anything else that does reach it is passed through to the static assets.

import { handleChat, handleConfig, handleSession, json } from './chat';
import type { Env } from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    try {
      if (pathname === '/api/chat') return await handleChat(request, env);
      if (pathname === '/api/chat/session') return await handleSession(request, env);
      if (pathname === '/api/chat/config') {
        if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { allow: 'GET' });
        return handleConfig(env);
      }
      if (pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    } catch (err) {
      console.error('api: unhandled error', { path: pathname, error: err instanceof Error ? err.name : 'unknown' });
      return json({ error: 'internal_error' }, 500);
    }

    return env.ASSETS.fetch(request);
  },
};
