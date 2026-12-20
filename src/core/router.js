'use strict';
const { HttpError } = require('./service');

function createRouter(service, { speak } = {}) {
  return async function route(method, path, body) {
    try {
      method = String(method).toUpperCase();
      if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      const p = path.replace(/\/+$/, '').split('/').filter(Boolean);
      const is = (m, n, first) => method === m && p.length === n && p[0] === first;

      if (method === 'OPTIONS') return { status: 204, body: null };
      if (is('GET', 1, 'areas')) return { status: 200, body: await service.areas() };

      if (is('GET', 1, 'shelters')) return { status: 200, body: await service.listShelters() };
      if (is('POST', 1, 'shelters')) return { status: 201, body: await service.addShelter(body) };
      if (is('POST', 3, 'shelters') && p[2] === 'beds') return { status: 200, body: await service.setBeds(p[1], body) };

      if (is('GET', 1, 'workers')) return { status: 200, body: await service.listWorkers() };
      if (is('POST', 1, 'workers')) return { status: 201, body: await service.addWorker(body) };
      if (is('DELETE', 2, 'workers')) return { status: 200, body: await service.removeWorker(p[1]) };
      if (is('GET', 3, 'workers') && p[2] === 'bulletin') return { status: 200, body: await service.bulletin(p[1]) };

      if (is('POST', 2, 'ivr') && p[1] === 'call') return { status: 200, body: await service.ivrCall(body) };
      if (is('POST', 1, 'broadcast')) return { status: 200, body: await service.broadcast() };
      if (is('GET', 1, 'log')) return { status: 200, body: await service.listLog() };

      if (is('POST', 1, 'speak')) {
        if (!speak) return { status: 501, body: { error: 'Voice is only available when deployed on AWS' } };
        const t = String(body.text || '').slice(0, 1500);
        if (!t.trim()) throw new HttpError(400, 'text is required');
        return { status: 200, body: await speak(t, body.lang === 'en' ? 'en' : 'hi') };
      }
      return { status: 404, body: { error: 'Not found' } };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      console.error(err);
      return { status: 500, body: { error: 'Something went wrong' } };
    }
  };
}

module.exports = { createRouter };
