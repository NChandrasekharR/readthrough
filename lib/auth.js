// Username and password sign-in. Passwords are salted and hashed with scrypt before they leave this file.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { query } from './db.js';

const derive = promisify(scrypt), COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DAYS = 30, MIN = 10, MAX = 200, TRIES = 8;
const sha = (t) => createHash('sha256').update(t).digest('hex');

async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password.normalize('NFKC'), salt, 32, COST)).toString('base64')}`;
}
async function matches(password, stored) {
  // Unknown usernames do the same work, so the answer takes as long either way.
  const [salt, key] = (stored || `${Buffer.alloc(16).toString('base64')}.${Buffer.alloc(32).toString('base64')}`).split('.').map((x) => Buffer.from(x, 'base64'));
  return timingSafeEqual(await derive(password.normalize('NFKC'), salt, 32, COST), key) && !!stored;
}

const NAME = '__Host-bounce';
export const readCookie = (header) => (header || '').split(/;\s*/).find((c) => c.startsWith(NAME + '='))?.slice(NAME.length + 1) || '';
const cookie = (value, age) => `${NAME}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

async function startLogin(username) {
  const token = randomBytes(32).toString('base64url');
  await query('delete from app.logins where expires_at < now()');
  await query('insert into app.logins (token_hash, username) values ($1, $2)', [sha(token), username]);
  return { data: { username }, cookie: cookie(token, DAYS * 86400) };
}

export async function signIn({ username, password }) {
  const name = text(username, 60).trim().toLowerCase();
  const [row] = await query('select password_hash, locked_until > now() as locked from app.editors where username = $1', [name]);
  if (row?.locked) return { data: { error: 'locked' } };
  if (!(await matches(text(password, MAX), row?.password_hash))) {
    if (row) await query(`update app.editors set
      locked_until = case when failed_attempts + 1 >= $2 then now() + interval '15 minutes' end,
      failed_attempts = case when failed_attempts + 1 >= $2 then 0 else failed_attempts + 1 end where username = $1`, [name, TRIES]);
    return { data: { error: 'wrong_login' } };
  }
  await query('update app.editors set failed_attempts = 0, locked_until = null where username = $1', [name]);
  return startLogin(name);
}

export async function signOut(_, token) {
  if (token) await query('delete from app.logins where token_hash = $1', [sha(token)]);
  return { data: true, cookie: cookie('', 0) };
}

export async function setupInfo({ code }) {
  const [row] = await query('select username from app.editors where setup_hash = $1 and setup_expires_at > now()', [sha(text(code, 100))]);
  return { data: row || { error: 'setup_closed' } };
}

// The code works once. Choosing a password also signs out every other device.
export async function finishSetup({ code, password }) {
  const pw = text(password, MAX + 1);
  if (pw.length < MIN || pw.length > MAX) return { data: { error: 'password_length' } };
  const [row] = await query(`update app.editors set password_hash = $2, setup_hash = null, setup_expires_at = null, failed_attempts = 0, locked_until = null
    where setup_hash = $1 and setup_expires_at > now() returning username`, [sha(text(code, 100)), await hashPassword(pw)]);
  if (!row) return { data: { error: 'setup_closed' } };
  await query('delete from app.logins where username = $1', [row.username]);
  return startLogin(row.username);
}
