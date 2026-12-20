'use strict';
const { createService } = require('../core/service');
const { createRouter } = require('../core/router');
const { dynamoStore, snsNotifier, pollySpeaker, openMeteo } = require('../aws/adapters');

const service = createService({
  store: dynamoStore(process.env.TABLE_NAME),
  notifier: snsNotifier(process.env.TOPIC_ARN),
  weather: openMeteo,
});
const route = createRouter(service, { speak: pollySpeaker() });

const HEADERS = {
  'content-type': 'application/json',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type',
};

// API Gateway HTTP API (payload v2)
exports.api = async (event) => {
  let body = {};
  if (event.body) {
    try {
      body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body);
    } catch {
      return { statusCode: 400, headers: HEADERS, body: JSON.stringify({ error: 'Body must be JSON' }) };
    }
  }
  const res = await route(event.requestContext?.http?.method || 'GET', event.rawPath || '/', body);
  return { statusCode: res.status, headers: HEADERS, body: res.body === null ? '' : JSON.stringify(res.body) };
};

// EventBridge, every evening at 6 PM IST
exports.nightly = async () => {
  const r = await service.broadcast();
  console.log(JSON.stringify({ msg: 'nightly broadcast', sent: r.sent, skipped: r.skipped, failed: r.failed }));
  return { sent: r.sent, skipped: r.skipped, failed: r.failed };
};
