// Cloudflare Pages Function: every /api/... request goes to server/api.js.
// Needs a D1 database bound with the variable name DB (Settings -> Bindings).
import { handle } from '../../server/api.js';

export const onRequest = (ctx) => handle(ctx.request, ctx.env);
