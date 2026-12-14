/** Worker entry. Only the default handler may be exported from the main module. */
import { handle, type Env } from './publik';

export default {
  fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    return handle(req, env, ctx);
  },
};
