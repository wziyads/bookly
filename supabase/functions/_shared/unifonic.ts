// Sign-in codes through Unifonic (Plan 11). Everything the send-sms Edge Function decides lives here, free of Deno APIs
// and written in erasable TypeScript only, so Node's test runner (type stripping) can run it as is.
// Unifonic: POST https://el.cloud.unifonic.com/rest/SMS/messages, form fields AppSid, SenderID, Recipient (international
// digits, no + or 00), Body; JSON reply {"success": true|false, "errorCode": "ER-00", "message": …, "data": {"MessageID": …}}.

export const UNIFONIC_URL = 'https://el.cloud.unifonic.com/rest/SMS/messages';
export const DEFAULT_SENDER = 'Bookly';
// Auth gives an HTTP hook 5 seconds in all, cold start included; a code Auth has given up on must not arrive later.
export const UNIFONIC_TIMEOUT_MS = 3000;

// Unifonic's codes look like ER-04; anything else (it could be a number or a message) is not repeated.
const SAFE_CODE = /^[A-Za-z]{1,8}-?[0-9]{1,6}$/;

/** The sign-in text: short Arabic, one Unicode SMS segment (70 characters at most). */
export function signInText(code: string): string {
  return `رمز الدخول إلى Bookly: ${code}\nلا تشاركه مع أحد`;
}

/**
 * A Saudi mobile number as Unifonic takes it ("9665XXXXXXXX"); null for anything else. Supabase Auth sends the number
 * without the + ("9665XXXXXXXX"), the app's own records keep it ("+9665XXXXXXXX"); both are accepted.
 */
export function toRecipient(phone: unknown): string | null {
  if (typeof phone !== 'string') return null;
  const m = /^\+?(9665[0-9]{8})$/.exec(phone);
  return m ? m[1] : null;
}

export type UnifonicMessage = { appSid: string; sender: string; recipient: string; body: string };

/** The form Unifonic's send endpoint takes (application/x-www-form-urlencoded). */
export function unifonicForm(m: UnifonicMessage): URLSearchParams {
  return new URLSearchParams({ AppSid: m.appSid, SenderID: m.sender, Recipient: m.recipient, Body: m.body, responseType: 'JSON' });
}

export type UnifonicResult = { ok: boolean; messageId?: string; error?: string };

/**
 * Unifonic's reply: sent (with its message id), or the error code alone; its message can repeat the number.
 * With the HTTP status, anything outside 2xx is a failure whatever the body says.
 */
export function readUnifonic(json: unknown, status?: number): UnifonicResult {
  const r = (json !== null && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const httpOk = status === undefined || (status >= 200 && status <= 299);
  if (httpOk && (r.success === true || r.success === 'true')) {
    const data = (r.data !== null && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
    const id = data.MessageID;
    return typeof id === 'number' || typeof id === 'string' ? { ok: true, messageId: String(id) } : { ok: true };
  }
  if (typeof r.errorCode === 'string' && SAFE_CODE.test(r.errorCode) && r.success !== true && r.success !== 'true') {
    return { ok: false, error: `unifonic:${r.errorCode}` };
  }
  return { ok: false, error: httpOk ? 'unifonic:unknown' : `unifonic:http_${status}` };
}

/** The base64 part of Auth's hook secret ("v1,whsec_<base64>"), the form the Standard Webhooks library takes. */
export function hookSecret(raw: string | undefined): string | undefined {
  const s = (raw ?? '').trim().replace(/^v1,/, '').replace(/^whsec_/, '');
  return s === '' ? undefined : s;
}

export type HookHeaders = Record<string, string>;

export type SendSmsDeps = {
  /** Checks the Standard Webhooks signature, returns the parsed event, throws when it does not match. Absent: no secret. */
  verify?: (payload: string, headers: HookHeaders) => unknown;
  /** Posts the form to Unifonic: its HTTP status and JSON reply (null when not JSON); throws when it cannot be reached. */
  send: (form: URLSearchParams) => Promise<{ status: number; body: unknown }>;
  appSid?: string;
  sender?: string;
};

/** What the function answers Auth; `reason` is for the function's log and never carries the number, the code or a key. */
export type HookReply = { status: number; body: Record<string, unknown>; reason?: string };

// Auth shows the app an error and the person tries again; the message stays generic.
const failed = (reason: string): HookReply => ({ status: 500, body: { error: { http_code: 500, message: 'sms_failed' } }, reason });

/** Supabase Auth's Send SMS hook: verify, then text the code to the number through Unifonic. */
export async function handleSendSms(payload: string, headers: HookHeaders, deps: SendSmsDeps): Promise<HookReply> {
  if (!deps.verify) return failed('hook_secret_missing');
  let event: unknown;
  try {
    event = deps.verify(payload, headers);
  } catch {
    return { status: 401, body: { error: { http_code: 401, message: 'invalid_signature' } }, reason: 'invalid_signature' };
  }
  if (!deps.appSid) return failed('unifonic_key_missing');

  const e = (event !== null && typeof event === 'object' ? event : {}) as { user?: { phone?: unknown }; sms?: { otp?: unknown } };
  const otp = e.sms?.otp;
  if (typeof otp !== 'string' || !/^[0-9]{4,10}$/.test(otp)) return failed('bad_payload');
  const recipient = toRecipient(e.user?.phone);
  if (recipient === null) return failed('invalid_phone');

  let reply: { status: number; body: unknown };
  try {
    reply = await deps.send(unifonicForm({ appSid: deps.appSid, sender: deps.sender || DEFAULT_SENDER, recipient, body: signInText(otp) }));
  } catch {
    return failed('unifonic_unreachable');
  }
  const result = readUnifonic(reply.body, reply.status);
  if (!result.ok) return failed(result.error ?? 'unifonic:unknown');
  return { status: 200, body: {} };
}
