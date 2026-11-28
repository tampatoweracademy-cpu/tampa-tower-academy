import { defineConfig } from 'vitest/config';

// Worker code uses only standard Web APIs (Request, Response, crypto.subtle),
// so its tests run in plain Node with the AI and rate-limit bindings mocked.
// Widget rendering tests opt into jsdom with a file-level comment.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
