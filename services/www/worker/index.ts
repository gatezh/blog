// The api has no hostname: the contact form posts same-origin, and the deploy
// checks read /api/health. wrangler.jsonc runs this only for the paths in
// assets.run_worker_first, and the request reaches the API unchanged (Origin, the
// visitor's CF-Connecting-IP for the rate limit, any version override).
export default {
  fetch(request, env) {
    return env.API.fetch(request);
  },
} satisfies ExportedHandler<Env>;
