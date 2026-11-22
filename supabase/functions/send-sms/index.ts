// Supabase Auth's Send SMS hook (Plan 11): sign-in codes go out through Unifonic with the sender name Bookly.
// Secrets, set by the owner: SEND_SMS_HOOK_SECRET (Auth's "v1,whsec_…"), UNIFONIC_APP_SID, optional SMS_SENDER.
// Auth calls this before anyone has a token, so it runs without JWT verification (config.toml); the Standard Webhooks
// signature is the lock. The decisions live in ../_shared/unifonic.ts (tested with Node); this file only wires Deno.
// The log carries a reason code only, never the number, the code or a key.
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { handleSendSms, hookSecret, UNIFONIC_TIMEOUT_MS, UNIFONIC_URL } from '../_shared/unifonic.ts';
import type { HookHeaders } from '../_shared/unifonic.ts';

function verifier(): ((payload: string, headers: HookHeaders) => unknown) | undefined {
  const secret = hookSecret(Deno.env.get('SEND_SMS_HOOK_SECRET'));
  if (!secret) return undefined;
  try {
    const wh = new Webhook(secret);
    return (payload, headers) => wh.verify(payload, headers);
  } catch {
    return undefined; // a secret that is not base64: treated as missing, nothing is sent
  }
}

async function sendToUnifonic(form: URLSearchParams): Promise<{ status: number; body: unknown }> {
  const res = await fetch(UNIFONIC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form,
    signal: AbortSignal.timeout(UNIFONIC_TIMEOUT_MS),
  });
  let body: unknown = null; // Unifonic answers JSON for refusals too (HTTP 4xx); anything else reads as no answer
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

Deno.serve(async (req) => {
  const reply = await handleSendSms(await req.text(), Object.fromEntries(req.headers), {
    verify: verifier(),
    send: sendToUnifonic,
    appSid: Deno.env.get('UNIFONIC_APP_SID'),
    sender: Deno.env.get('SMS_SENDER'),
  });
  if (reply.reason) console.error(`send-sms: ${reply.reason}`);
  // Auth needs JSON on every answer, errors included.
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
});
