import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleSendSms, hookSecret, readUnifonic, signInText, toRecipient, unifonicForm, UNIFONIC_TIMEOUT_MS, UNIFONIC_URL,
} from './unifonic.ts';
import type { SendSmsDeps } from './unifonic.ts';

const KEY = 'test-app-sid-not-real';
const PHONE = '+966512345678';
const CODE = '561166';
const event = (phone: unknown = PHONE.slice(1), otp: unknown = CODE) => ({ user: { id: 'u1', phone }, sms: { otp } });
const ACCEPTED = { success: true, message: '', errorCode: 'ER-00', data: { MessageID: 42000348806924, Status: 'Sent', Recipient: '966512345678' } };
const REFUSED = { success: false, message: 'Dest num 966512345678 is too short', errorCode: 'ER-04', data: {} };

/** A hook with a signature check that passes (or not) and a Unifonic that answers `reply`; records what was sent. */
function hook(opts: { signed?: boolean; reply?: unknown; status?: number; unreachable?: boolean; payload?: unknown } & Partial<SendSmsDeps> = {}) {
  const sent: URLSearchParams[] = [];
  const deps: SendSmsDeps = {
    verify: (payload: string) => {
      if (opts.signed === false) throw new Error('No matching signature found');
      return JSON.parse(payload);
    },
    send: async (form: URLSearchParams) => {
      sent.push(form);
      if (opts.unreachable) throw new Error('connection refused');
      return { status: opts.status ?? 200, body: opts.reply ?? ACCEPTED };
    },
    appSid: KEY,
    sender: undefined,
  };
  if ('verify' in opts) deps.verify = opts.verify;
  if ('appSid' in opts) deps.appSid = opts.appSid;
  if ('sender' in opts) deps.sender = opts.sender;
  const run = () => handleSendSms(JSON.stringify(opts.payload ?? event()), { 'webhook-id': 'msg_1' }, deps);
  return { sent, run };
}
const FAILED = { error: { http_code: 500, message: 'sms_failed' } };

test('the sign-in text is short Arabic: the code, then "do not share it", in one Unicode segment', () => {
  assert.equal(signInText('123456'), 'رمز الدخول إلى Bookly: 123456\nلا تشاركه مع أحد');
  assert.ok(signInText('1234567890').length <= 70);
});

test('a Saudi mobile becomes international digits; anything else is refused', () => {
  assert.equal(toRecipient('+966512345678'), '966512345678');
  assert.equal(toRecipient('966512345678'), '966512345678'); // Supabase Auth sends the number without the +
  for (const bad of ['+96651234567', '+9665123456789', '+966412345678', '0512345678', '00966512345678', '+15551234567',
    '+966 512 345 678', ' +966512345678', '+966512345678\n', '', null, undefined, 966512345678]) {
    assert.equal(toRecipient(bad), null, String(bad));
  }
});

test("Unifonic's form: AppSid, SenderID, Recipient, Body, JSON reply", () => {
  const form = unifonicForm({ appSid: KEY, sender: 'Bookly', recipient: '966512345678', body: signInText('123456') });
  assert.deepEqual([...form.entries()], [
    ['AppSid', KEY], ['SenderID', 'Bookly'], ['Recipient', '966512345678'], ['Body', signInText('123456')], ['responseType', 'JSON'],
  ]);
  assert.equal(new URLSearchParams(form.toString()).get('Body'), signInText('123456'), 'Arabic survives the encoding');
  assert.equal(UNIFONIC_URL, 'https://el.cloud.unifonic.com/rest/SMS/messages');
});

test("reading Unifonic's reply: success with the message id, or the error code only", () => {
  assert.deepEqual(readUnifonic(ACCEPTED), { ok: true, messageId: '42000348806924' });
  assert.deepEqual(readUnifonic({ ...ACCEPTED, success: 'true' }), { ok: true, messageId: '42000348806924' });
  assert.deepEqual(readUnifonic(REFUSED), { ok: false, error: 'unifonic:ER-04' });
  assert.deepEqual(readUnifonic({ ...REFUSED, errorCode: '966512345678' }), { ok: false, error: 'unifonic:unknown' });
  for (const junk of [null, undefined, 'oops', 42, [], {}, { success: 'false' }, { success: 1 }]) {
    assert.deepEqual(readUnifonic(junk), { ok: false, error: 'unifonic:unknown' }, JSON.stringify(junk));
  }
});

test('an HTTP status outside 2xx is a failure, whatever the body says', () => {
  assert.deepEqual(readUnifonic(ACCEPTED, 200), { ok: true, messageId: '42000348806924' });
  assert.deepEqual(readUnifonic(ACCEPTED, 500), { ok: false, error: 'unifonic:http_500' });
  assert.deepEqual(readUnifonic(REFUSED, 400), { ok: false, error: 'unifonic:ER-04' });
  assert.deepEqual(readUnifonic(null, 503), { ok: false, error: 'unifonic:http_503' });
});

test('the Unifonic call gives up after 3 seconds (Auth allows 5 in all, cold start included)', () => {
  assert.equal(UNIFONIC_TIMEOUT_MS, 3000);
});

test("the hook secret: Auth's v1,whsec_ prefix is dropped; empty is no secret", () => {
  assert.equal(hookSecret('v1,whsec_abc+/9='), 'abc+/9=');
  assert.equal(hookSecret('whsec_abc'), 'abc');
  assert.equal(hookSecret(' v1,whsec_abc \n'), 'abc');
  assert.equal(hookSecret(''), undefined);
  assert.equal(hookSecret(undefined), undefined);
});

test('a signed request sends the code to the number through Unifonic as Bookly and answers {}', async () => {
  const h = hook();
  const reply = await h.run();
  assert.deepEqual(reply, { status: 200, body: {} });
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].get('AppSid'), KEY);
  assert.equal(h.sent[0].get('SenderID'), 'Bookly');
  assert.equal(h.sent[0].get('Recipient'), '966512345678');
  assert.equal(h.sent[0].get('Body'), signInText(CODE));

  const plus = hook({ payload: event(PHONE), sender: 'BooklyKSA' });
  assert.equal((await plus.run()).status, 200);
  assert.equal(plus.sent[0].get('Recipient'), '966512345678');
  assert.equal(plus.sent[0].get('SenderID'), 'BooklyKSA');
});

test('a forged request (bad signature) is refused with 401 and nothing is sent', async () => {
  const h = hook({ signed: false });
  assert.deepEqual(await h.run(), { status: 401, body: { error: { http_code: 401, message: 'invalid_signature' } }, reason: 'invalid_signature' });
  assert.equal(h.sent.length, 0);
  const noKey = hook({ signed: false, appSid: undefined });
  assert.equal((await noKey.run()).status, 401, 'the signature is checked first');
  assert.equal(noKey.sent.length, 0);
});

test('missing secrets: an error for Auth, nothing sent', async () => {
  const noHookSecret = hook({ verify: undefined });
  assert.deepEqual(await noHookSecret.run(), { status: 500, body: FAILED, reason: 'hook_secret_missing' });
  assert.equal(noHookSecret.sent.length, 0);
  for (const appSid of [undefined, '']) {
    const noKey = hook({ appSid });
    assert.deepEqual(await noKey.run(), { status: 500, body: FAILED, reason: 'unifonic_key_missing' });
    assert.equal(noKey.sent.length, 0);
  }
});

test('a number that is not a Saudi mobile, or no code, is refused before Unifonic', async () => {
  for (const [payload, reason] of [[event('15551234567'), 'invalid_phone'], [event(''), 'invalid_phone'], [{ sms: { otp: CODE } }, 'invalid_phone'],
    [event(undefined, ''), 'bad_payload'], [event(undefined, 'abc123'), 'bad_payload'], [{ user: { phone: '966512345678' } }, 'bad_payload']] as const) {
    const h = hook({ payload });
    assert.deepEqual(await h.run(), { status: 500, body: FAILED, reason }, JSON.stringify(payload));
    assert.equal(h.sent.length, 0);
  }
});

test('Unifonic refuses or cannot be reached: an error for Auth, so the app says try again', async () => {
  assert.deepEqual(await hook({ reply: REFUSED }).run(), { status: 500, body: FAILED, reason: 'unifonic:ER-04' });
  assert.deepEqual(await hook({ reply: 'not json' }).run(), { status: 500, body: FAILED, reason: 'unifonic:unknown' });
  assert.deepEqual(await hook({ unreachable: true }).run(), { status: 500, body: FAILED, reason: 'unifonic_unreachable' });
  assert.deepEqual(await hook({ status: 502, reply: ACCEPTED }).run(), { status: 500, body: FAILED, reason: 'unifonic:http_502' });
  assert.deepEqual(await hook({ status: 400, reply: REFUSED }).run(), { status: 500, body: FAILED, reason: 'unifonic:ER-04' });
  assert.deepEqual(await hook({ status: 503, reply: null }).run(), { status: 500, body: FAILED, reason: 'unifonic:http_503' });
});

test('privacy: no reply or log reason carries the number, the code or the key', async () => {
  const cases = [hook(), hook({ signed: false }), hook({ verify: undefined }), hook({ appSid: undefined }), hook({ reply: REFUSED }),
    hook({ reply: { ...REFUSED, errorCode: '966512345678' } }), hook({ unreachable: true }), hook({ payload: event('15551234567') })];
  for (const h of cases) {
    const reply = await h.run();
    const text = JSON.stringify(reply);
    for (const secret of ['512345678', '5551234567', CODE, KEY]) assert.ok(!text.includes(secret), `${text} has ${secret}`);
  }
});
