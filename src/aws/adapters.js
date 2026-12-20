'use strict';
// AWS implementations. The AWS SDK v3 ships with the Lambda nodejs20.x runtime: nothing to install.

const { DynamoDBClient, GetItemCommand, PutItemCommand, DeleteItemCommand, ScanCommand } = require('@aws-sdk/client-dynamodb');
const { SNSClient, PublishCommand, SubscribeCommand } = require('@aws-sdk/client-sns');
const { PollyClient, SynthesizeSpeechCommand } = require('@aws-sdk/client-polly');
const { fetchForecast } = require('../core/weather');

/** One table, items keyed "kind#id", the object stored as JSON. Logs expire after 7 days. */
function dynamoStore(tableName, client = new DynamoDBClient({})) {
  return {
    async get(kind, id) {
      const r = await client.send(new GetItemCommand({ TableName: tableName, Key: { pk: { S: `${kind}#${id}` } } }));
      return r.Item ? JSON.parse(r.Item.data.S) : null;
    },
    async put(kind, obj) {
      const Item = { pk: { S: `${kind}#${obj.id}` }, kind: { S: kind }, data: { S: JSON.stringify(obj) } };
      if (kind === 'log') Item.expiresAt = { N: String(Math.floor(Date.now() / 1000) + 7 * 86400) };
      await client.send(new PutItemCommand({ TableName: tableName, Item }));
    },
    async remove(kind, id) {
      await client.send(new DeleteItemCommand({ TableName: tableName, Key: { pk: { S: `${kind}#${id}` } } }));
    },
    async list(kind) {
      const out = [];
      let ExclusiveStartKey;
      do {
        const r = await client.send(new ScanCommand({
          TableName: tableName,
          FilterExpression: '#k = :k',
          ExpressionAttributeNames: { '#k': 'kind' },
          ExpressionAttributeValues: { ':k': { S: kind } },
          ExclusiveStartKey,
        }));
        for (const it of r.Items || []) out.push(JSON.parse(it.data.S));
        ExclusiveStartKey = r.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return out;
    },
  };
}

/**
 * Email copy of the bulletin for the NGO or family. One topic; each address subscribes with a
 * filter policy on its own address, so it only receives bulletins meant for it.
 */
function snsNotifier(topicArn, client = new SNSClient({})) {
  return {
    async subscribe(email) {
      await client.send(new SubscribeCommand({
        TopicArn: topicArn, Protocol: 'email', Endpoint: email,
        Attributes: { FilterPolicy: JSON.stringify({ to: [email] }) },
      }));
    },
    async send(worker, b) {
      await client.send(new PublishCommand({
        TopicArn: topicArn,
        Subject: `ColdCall: ${b.cold.label}, ${b.fog.label}`.replace(/[^\x20-\x7e]/g, '').slice(0, 99),
        Message: `For ${worker.name} (${worker.phone}), ${b.area.name}\n\n${b.textHi}\n\n${b.text}\n\nForecast: ${b.forecast.source}`,
        MessageAttributes: { to: { DataType: 'String', StringValue: worker.contactEmail } },
      }));
    },
  };
}

/**
 * The bulletin voice: a warm, gentle Indian woman's voice.
 * 1. Kiara, Polly's generative Hindi + Indian-English female voice (most natural). Generative voices
 *    are not offered in Mumbai, so this one call goes to Singapore (ap-southeast-1).
 * 2. Kajal, neural, in the Lambda's own region, slowed slightly with SSML for a calmer delivery.
 * 3. Kajal without SSML, then Aditi (standard) as the last resort.
 */
const GENERATIVE_REGION = process.env.POLLY_GENERATIVE_REGION || 'ap-southeast-1';

function escapeSsml(t) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function pollySpeaker(local = new PollyClient({}), generative = new PollyClient({ region: GENERATIVE_REGION })) {
  return async function speak(text, lang) {
    const LanguageCode = lang === 'en' ? 'en-IN' : 'hi-IN';
    const attempts = [
      () => generative.send(new SynthesizeSpeechCommand({ Text: text, OutputFormat: 'mp3', VoiceId: 'Kiara', Engine: 'generative', LanguageCode })),
      () => local.send(new SynthesizeSpeechCommand({
        Text: `<speak><prosody rate="90%">${escapeSsml(text)}</prosody></speak>`, TextType: 'ssml',
        OutputFormat: 'mp3', VoiceId: 'Kajal', Engine: 'neural', LanguageCode,
      })),
      () => local.send(new SynthesizeSpeechCommand({ Text: text, OutputFormat: 'mp3', VoiceId: 'Kajal', Engine: 'neural', LanguageCode })),
      () => local.send(new SynthesizeSpeechCommand({ Text: text, OutputFormat: 'mp3', VoiceId: 'Aditi', Engine: 'standard', LanguageCode })),
    ];
    let lastError;
    for (const attempt of attempts) {
      try {
        const r = await attempt();
        const bytes = await r.AudioStream.transformToByteArray();
        return { audioBase64: Buffer.from(bytes).toString('base64'), contentType: 'audio/mpeg' };
      } catch (err) {
        lastError = err;
        console.warn('voice fallback:', err.name || err.message);
      }
    }
    throw lastError;
  };
}

const openMeteo = { fetch: (lat, lon) => fetchForecast(lat, lon) };

module.exports = { dynamoStore, snsNotifier, pollySpeaker, openMeteo };
