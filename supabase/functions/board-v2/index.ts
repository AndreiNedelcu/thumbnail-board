// Thumbnail Board v2 API. Each part owns one module that exports `routes`:
//   { 'GET /search': async ({ req, url, body, store, env, fetcher }) => value }
// A route returns a JSON value (200) or a Response, or throws a Problem. POST always needs the owner's token; a GET with { owner: true, run } too.
import { SupabaseStore } from '../_shared/store.mjs';
import { serve } from './router.mjs';
import { routes as search } from './search.mjs';
import { routes as capture } from './capture.mjs';
import { routes as inbox } from './inbox.mjs';
import { routes as inspire } from './inspire.mjs';

const store = new SupabaseStore(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
Deno.serve(serve({
  store,
  authToken: Deno.env.get('TB_AUTH_TOKEN'),
  env: { youtubeKey: Deno.env.get('YOUTUBE_API_KEY') },
  routes: { ...search, ...capture, ...inbox, ...inspire },
}));
