// ExcellCore vendor mail: send a mail from the signed-in person's own Gmail (Google Workspace) through the Gmail API.
// Each person connects once ("Connect Gmail": Google sign-in, permission gmail.send only); the Google refresh token stays on the server
// (mail_accounts, read only by this function). Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (a Google Cloud "Internal" OAuth client whose
// redirect URI is this function's address). No other import, so it can be tested on its own.

export const MAIL_ROLES = ['Super Admin', 'Admin', 'Project Manager', 'RM', 'Vendor Manager'];
export const GMAIL_SCOPE = 'openid email https://www.googleapis.com/auth/gmail.send';
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

const enc = new TextEncoder();
export function b64(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? enc.encode(input) : input;
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const b64url = (input: string | Uint8Array) => b64(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const wrap76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();
/* a header value with Hindi or other non-ASCII text */
export const encHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');

/* "Name <a@b.com>, c@d.in; e@f.com" (lines, commas or semicolons) -> the valid addresses as "Name <a@b.com>, c@d.in, e@f.com"; bad ones listed */
export function addrList(raw: any): { list: string[]; bad: string[] } {
  // split on , ; or a new line, but not inside "quotes" or <angle brackets> ("Ram, K" <r@z.com>)
  const parts: string[] = []; let cur = '', q = false, ang = false;
  for (const ch of String(raw ?? '')) {
    if (ch === '"' && !ang) q = !q; else if (ch === '<' && !q) ang = true; else if (ch === '>' && !q) ang = false;
    if (!q && !ang && /[,;\n\r]/.test(ch)) { if (cur.trim()) parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  const list: string[] = [], bad: string[] = [];
  for (const p of parts) {
    const m = /^(.*)<\s*([^>]+?)\s*>$/.exec(p), addr = (m ? m[2] : p).trim(), name = m ? m[1].trim().replace(/^"|"$/g, '') : '';
    if (!EMAIL_RE.test(addr)) { bad.push(p); continue; }
    list.push(name ? `${encHeader(name).includes('=?') ? encHeader(name) : '"' + name.replace(/"/g, '') + '"'} <${addr}>` : addr);
  }
  return { list, bad };
}

/* the whole mail as the Gmail API wants it (RFC 2822, base64url): HTML body + attachments (base64) */
export function buildMime(m: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; html: string; attachments?: { name: string; type?: string; base64: string }[] }, boundary = 'ec_' + crypto.randomUUID().replace(/-/g, '')) {
  const L: string[] = [];
  L.push('MIME-Version: 1.0', 'To: ' + m.to.join(', '));
  if (m.cc?.length) L.push('Cc: ' + m.cc.join(', '));
  if (m.bcc?.length) L.push('Bcc: ' + m.bcc.join(', '));
  L.push('Subject: ' + encHeader(m.subject.replace(/[\r\n]+/g, ' ')));
  const att = m.attachments || [];
  if (!att.length) {
    L.push('Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(m.html)));
  } else {
    L.push(`Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(m.html)));
    for (const a of att) {
      const fn = String(a.name || 'attachment').replace(/[\r\n"\\/]+/g, '_'), fnh = /^[\x20-\x7e]*$/.test(fn) ? `"${fn}"` : `"${encHeader(fn)}"`;
      L.push(`--${boundary}`, `Content-Type: ${a.type || 'application/octet-stream'}; name=${fnh}`, `Content-Disposition: attachment; filename=${fnh}`, 'Content-Transfer-Encoding: base64', '', wrap76(String(a.base64).replace(/\s+/g, '')));
    }
    L.push(`--${boundary}--`);
  }
  return L.join('\r\n');
}

/* the payload part of a Google id_token (it comes straight from Google's token endpoint, so it is not checked again) */
export function idTokenEmail(idToken?: string): string {
  try { const p = String(idToken || '').split('.')[1]; return String(JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')))?.email || ''); } catch { return ''; }
}

const page = (title: string, msg: string, ok: boolean) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>
<body style="font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;background:#f5f6fa">
<div style="background:#fff;padding:28px 34px;border-radius:12px;box-shadow:0 4px 18px #0001;max-width:440px;text-align:center">
<h2 style="color:${ok ? '#16794c' : '#b42318'};margin-top:0">${title}</h2><p>${msg}</p><p style="color:#666">You can close this window and go back to ExcellCore.</p></div>
<script>try{window.opener&&window.opener.postMessage({excellcoreGmail:${ok ? 'true' : 'false'}},'*')}catch(e){}setTimeout(function(){window.close()},${ok ? 2500 : 15000})</script></body></html>`;
const escH = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);

export async function handleMail(action: string, body: any, ctx: any): Promise<{ status: number; body?: any; html?: string }> {
  const { user, db, fetch: F, env } = ctx, redirect = env.redirect;
  const cid = env.GOOGLE_CLIENT_ID, csec = env.GOOGLE_CLIENT_SECRET;

  // Google comes back here after "Connect Gmail" (a plain page; who it is comes from the state saved when the sign-in began)
  if (action === 'callback') {
    if (body.error) return { status: 200, html: page('Gmail not connected', 'Google said: ' + escH(body.error) + '.', false) };
    const st = await db.takeState(String(body.state || ''));
    if (!st) return { status: 200, html: page('Gmail not connected', 'This sign-in link has expired or was already used. Press Connect Gmail again.', false) };
    const r = await F('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: String(body.code || ''), client_id: cid, client_secret: csec, redirect_uri: redirect, grant_type: 'authorization_code' }).toString() });
    const t = await r.json().catch(() => ({}));
    if (!r.ok || !t.refresh_token) return { status: 200, html: page('Gmail not connected', 'Google did not give permission to send (' + escH(t.error_description || t.error || 'HTTP ' + r.status) + '). Press Connect Gmail again and allow sending.', false) };
    if (!String(t.scope || '').includes('gmail.send')) return { status: 200, html: page('Gmail not connected', 'The permission to send mail was not ticked. Press Connect Gmail again and allow "Send email on your behalf".', false) };
    const email = idTokenEmail(t.id_token);
    await db.saveAccount(st.user_id, email, t.refresh_token);
    return { status: 200, html: page('Gmail connected', 'ExcellCore will send your vendor mails from <b>' + escH(email || 'your Gmail') + '</b>.', true) };
  }

  if (!user) return { status: 401, body: { error: 'Sign in again.' } };
  if (action === 'status') { const a = await db.getAccount(user.id); return { status: 200, body: { connected: !!a, email: a?.email || '', configured: !!(cid && csec) } }; }
  if (!MAIL_ROLES.includes(user.role)) return { status: 403, body: { error: 'Your login cannot send vendor mails.' } };
  if (!cid || !csec) return { status: 400, body: { error: 'Gmail sending is not set up yet: a Super Admin adds GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the Supabase secrets (see README).' } };

  if (action === 'connect') {
    const state = ctx.uuid(); await db.saveState(state, user.id);
    const q = new URLSearchParams({ client_id: cid, redirect_uri: redirect, response_type: 'code', scope: GMAIL_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
    if (user.email) q.set('login_hint', user.email);
    return { status: 200, body: { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString() } };
  }
  if (action === 'disconnect') {
    const a = await db.getAccount(user.id);
    if (a) { try { await F('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(a.refresh_token), { method: 'POST' }); } catch { /* already gone */ } await db.deleteAccount(user.id); }
    return { status: 200, body: { ok: true } };
  }

  if (action === 'send') {
    const a = await db.getAccount(user.id); if (!a) return { status: 400, body: { error: 'Connect your Gmail first (Connect Gmail).' } };
    const m = body.mail || {}, to = addrList(m.to), cc = addrList(m.cc), bcc = addrList(m.bcc);
    if (!to.list.length) return { status: 400, body: { error: 'No valid To address' + (to.bad.length ? ': ' + to.bad.join(', ') : '') + '.' } };
    if (!String(m.subject || '').trim() || !String(m.html || '').trim()) return { status: 400, body: { error: 'The mail has no subject or text.' } };
    const atts = (Array.isArray(m.attachments) ? m.attachments : []).slice(0, 5);
    if (atts.reduce((s: number, x: any) => s + String(x.base64 || '').length, 0) > 18e6) return { status: 400, body: { error: 'The attachment is too large (over about 13 MB).' } };
    const log = { project_id: String(body.project_id || ''), service: String(body.service || ''), list_name: String(body.list || ''), vendor_code: String(body.vendor_code || ''),
      vendor_name: String(body.vendor_name || ''), to_email: to.list.join(', '), cc: cc.list.join(', '), subject: String(m.subject), sent_by: user.id, sent_by_name: user.name || user.email || '',
      sent_from: a.email, vars: body.vars && typeof body.vars === 'object' ? body.vars : {} };
    // an access token for this send (the refresh token itself never leaves the server)
    const tr = await F('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cid, client_secret: csec, refresh_token: a.refresh_token, grant_type: 'refresh_token' }).toString() });
    const tk = await tr.json().catch(() => ({}));
    if (!tr.ok || !tk.access_token) {
      const err = tk.error === 'invalid_grant' ? 'Your Gmail connection has expired or was removed. Press Connect Gmail again.' : 'Google refused the sign-in (' + (tk.error_description || tk.error || 'HTTP ' + tr.status) + ').';
      if (tk.error === 'invalid_grant') await db.deleteAccount(user.id);
      await db.logMail({ ...log, status: 'Error', error: err }); return { status: 200, body: { ok: false, error: err } };
    }
    const raw = b64url(buildMime({ to: to.list, cc: cc.list, bcc: bcc.list, subject: String(m.subject), html: String(m.html), attachments: atts }));
    const sr = await F('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { Authorization: 'Bearer ' + tk.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw }) });
    const sd = await sr.json().catch(() => ({}));
    if (!sr.ok) {
      const err = 'Gmail did not send it: ' + (sd?.error?.message || 'HTTP ' + sr.status) + (sr.status === 429 ? ' (daily sending limit reached)' : '');
      await db.logMail({ ...log, status: 'Error', error: err }); return { status: 200, body: { ok: false, error: err } };
    }
    await db.logMail({ ...log, status: 'Sent', gmail_id: sd.id || null });
    return { status: 200, body: { ok: true, id: sd.id, from: a.email, bad_cc: cc.bad, bad_bcc: bcc.bad } };
  }
  return { status: 400, body: { error: 'Unknown action.' } };
}
