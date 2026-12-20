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

function pollySpeaker(client = new PollyClient({})) {
  const say = (Text, lang, VoiceId, Engine) => client.send(new SynthesizeSpeechCommand({
    Text, OutputFormat: 'mp3', VoiceId, Engine, LanguageCode: lang === 'en' ? 'en-IN' : 'hi-IN',
  }));
  return async function speak(text, lang) {
    let r;
    try {
      r = await say(text, lang, 'Kajal', 'neural'); // natural Hindi / Indian-English neural voice
    } catch {
      r = await say(text, lang, 'Aditi', 'standard'); // fallback where neural isn't available
    }
    const bytes = await r.AudioStream.transformToByteArray();
    return { audioBase64: Buffer.from(bytes).toString('base64'), contentType: 'audio/mpeg' };
  };
}

const openMeteo = { fetch: (lat, lon) => fetchForecast(lat, lon) };

module.exports = { dynamoStore, snsNotifier, pollySpeaker, openMeteo };
