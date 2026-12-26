// «Личный штаб» — точка входа Cloudflare Worker (Static Assets + API).
// Запросы /api/* уходят в обработчик из functions/api/[[path]].js,
// всё остальное отдаётся как статика из корня репозитория (бинддинг ASSETS).

import { onRequest } from './functions/api/[[path]].js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const rest = url.pathname.replace(/^\/api\/?/, '');
      const path = rest ? rest.split('/').map((s) => decodeURIComponent(s)) : [];
      return onRequest({ request, env, params: { path } });
    }
    return env.ASSETS.fetch(request);
  },
};
