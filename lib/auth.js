// Username and password sign-in. Passwords are salted and hashed with scrypt before they leave this file.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { query } from './db.js';

const derive = promisify(scrypt), COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DAYS = 30, MIN = 10, MAX = 200;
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

const NAME = '__Host-bounce', DEVICE = '__Host-bounce-device';
const pick = (header, name) => (header || '').split(/;\s*/).find((c) => c.startsWith(name + '='))?.slice(name.length + 1) || '';
const cookie = (value, age) => `${NAME}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// Keyed with the database address, the one secret the server already has.
const sign = (t) => createHmac('sha256', process.env.DATABASE_URL || '').update(t).digest('base64url').slice(0, 32);
// Remembers that someone has signed in as this writer on this device. It opens nothing. It sends them to the app
// instead of the landing page (see vercel.json), and keeps strangers' wrong guesses from holding them up.
export const deviceCookie = (username) => `${DEVICE}=${username}.${sign('device:' + username)}; Path=/; Max-Age=${400 * 86400}; HttpOnly; Secure; SameSite=Lax`;

// Who's asking: the sign-in cookie, the device, and a keyed hash of the network address (the /64 for IPv6).
export function visitor(headers) {
  const jar = headers.get('cookie'), device = pick(jar, DEVICE);
  const ip = headers.get('x-real-ip') || (headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  return { token: pick(jar, NAME), who: sign('visitor:' + (ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip)),
    knows: (username) => device === `${username}.${sign('device:' + username)}` };
}

async function startLogin(username) {
  const token = randomBytes(32).toString('base64url');
  await query('delete from app.logins where expires_at < now()');
  await query('insert into app.logins (token_hash, username) values ($1, $2)', [sha(token), username]);
  return { data: { username }, cookies: [cookie(token, DAYS * 86400), deviceCookie(username)] };
}

export async function signIn({ username, password }, { who, knows }) {
  const name = text(username, 60).trim().toLowerCase();
  const [{ ok }] = await query('select app.may_sign_in($1, $2, $3) as ok', [who, name, knows(name)]);
  if (!ok) return { data: { error: 'locked' } };
  const [row] = await query('select password_hash from app.editors where username = $1', [name]);
  if (!(await matches(text(password, MAX), row?.password_hash))) return { data: { error: 'wrong_login' } };
  await query("delete from app.tries where kind = 'sign_in' and who = $1 and name = $2", [who, name]);
  return startLogin(name);
}

export async function signOut(_, { token }) {
  if (token) await query('delete from app.logins where token_hash = $1', [sha(token)]);
  return { data: true, cookies: [cookie('', 0)] };
}

export async function setupInfo({ code }) {
  const [row] = await query('select username from app.editors where setup_hash = $1 and setup_expires_at > now()', [sha(text(code, 100))]);
  return { data: row || { error: 'setup_closed' } };
}

// The code works once. Choosing a password also signs out every other device.
export async function finishSetup({ code, password }) {
  const pw = text(password, MAX + 1);
  if (pw.length < MIN || pw.length > MAX) return { data: { error: 'password_length' } };
  const [row] = await query(`update app.editors set password_hash = $2, setup_hash = null, setup_expires_at = null
    where setup_hash = $1 and setup_expires_at > now() returning username`, [sha(text(code, 100)), await hashPassword(pw)]);
  if (!row) return { data: { error: 'setup_closed' } };
  await query('delete from app.logins where username = $1', [row.username]);
  await query("delete from app.tries where kind = 'sign_in' and name = $1", [row.username]);
  return startLogin(row.username);
}

// `website` is a field people can't see. Bots fill it in, and get the same answer as everyone else.
export async function joinWaitlist({ email, writes, website }, { who }) {
  const to = text(email, 300).trim().toLowerCase();
  if (to.length > 254 || !/^[^\s@<>"(),;:]+@[^\s@<>"(),;:.]+(\.[^\s@<>"(),;:.]+)+$/.test(to)) return { data: { error: 'email' } };
  if (website) return { data: { joined: true } };
  const [{ ok }] = await query('select app.join_waitlist($1, $2, $3) as ok', [who, to, text(writes, 300).trim()]);
  return { data: ok ? { joined: true } : { error: 'slow_down' } };
}
