'use strict';
/*
 * Xeron — social website server
 * Pure Node.js (no dependencies). Run:  node server.js  (then open http://localhost:3000)
 * Data is stored in ./data/db.json and uploaded media in ./data/uploads/
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const INDEX_FILE = path.join(ROOT, 'index.html');
const PORT = process.env.PORT || 3000;
const MAX_BODY = 12 * 1024 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ============================ storage ============================ */
const EMPTY = () => ({ users: [], posts: [], groups: [], stories: [], friendReqs: [], notifs: [], chats: [], chatGames: [], lessons: [], games: [], tracks: [], sessions: [] });
let db = EMPTY();
try {
  if (fs.existsSync(DB_FILE)) db = Object.assign(EMPTY(), JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
} catch (e) { console.error('could not read db.json — starting empty:', e.message); }
function persist() {
  try {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  } catch (e) { console.error('persist failed:', e.message); }
}

/* ============================ helpers ============================ */
const now = () => Date.now();
const uid = p => p + crypto.randomBytes(6).toString('hex');
const str = v => (typeof v === 'string' ? v : '');
const clean = (v, max) => str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max || 500);
const COLORS = [['#6c5ce7', '#00c2ff'], ['#f59e0b', '#ef4444'], ['#10b981', '#3b82f6'], ['#ec4899', '#8b5cf6'], ['#0ea5e9', '#22c55e'], ['#f43f5e', '#f59e0b'], ['#14b8a6', '#6366f1'], ['#a855f7', '#ec4899']];
const STORY_PAL = [['#7c3aed', '#06b6d4'], ['#f59e0b', '#ef4444'], ['#10b981', '#3b82f6'], ['#ec4899', '#8b5cf6'], ['#0ea5e9', '#22c55e'], ['#f43f5e', '#f59e0b']];
const COVER_COUNT = 12;
let uidCounter = 0;

function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return salt + ':' + hash;
}
function checkPw(pw, stored) {
  try {
    const parts = String(stored || '').split(':');
    if (parts.length !== 2) return false;
    const h = crypto.scryptSync(String(pw), parts[0], 32).toString('hex');
    const a = Buffer.from(h, 'hex'), b = Buffer.from(parts[1], 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) { return false; }
}
const pubUser = u => { const { pw, saved, ...rest } = u; return rest; };
const findUser = id => db.users.find(u => u.id === id);
const findPost = id => db.posts.find(p => p.id === id);
const findGroup = id => db.groups.find(g => g.id === id);

/* ============================ uploads ============================ */
const MIME_EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/webm': 'weba', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/ogg': 'ogv', 'video/quicktime': 'mov'
};
const EXT_MIME = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  webm: 'video/webm', weba: 'audio/webm', m4a: 'audio/mp4', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav',
  mp4: 'video/mp4', ogv: 'video/ogg', mov: 'video/quicktime'
};
function saveDataUrl(dataUrl, kind) {
  if (typeof dataUrl !== 'string' || dataUrl.length > 12 * 1024 * 1024) return null;
  const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(;[^,]*)?;base64,([\s\S]+)$/i.exec(dataUrl);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (kind === 'image' && !mime.startsWith('image/')) return null;
  if (kind === 'audio' && !mime.startsWith('audio/')) return null;
  if (kind === 'video' && !mime.startsWith('video/')) return null;
  if (kind === 'music' && !mime.startsWith('audio/')) return null;
  const ext = MIME_EXT[mime];
  if (!ext) return null;
  const buf = Buffer.from(m[3], 'base64');
  const max = kind === 'audio' ? 1.4 * 1024 * 1024 : (kind === 'video' || kind === 'music') ? 6.5 * 1024 * 1024 : 3.5 * 1024 * 1024;
  if (buf.length > max) throw new Error(kind === 'audio' ? 'long' : kind === 'video' ? 'vid_big' : kind === 'music' ? 'track_big' : 'image');
  const name = (kind === 'audio' ? 'a_' : kind === 'video' ? 'v_' : kind === 'music' ? 'm_' : 'i_') + crypto.randomBytes(8).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return '/uploads/' + name;
}

/* ============================ sessions ============================ */
const DAY = 86400000;
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function currentUser(req) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  const s = db.sessions.find(x => x.token === sid);
  if (!s) return null;
  if (s.expires < now()) { db.sessions = db.sessions.filter(x => x.token !== sid); return null; }
  return findUser(s.userId) || null;
}
function createSession(user, remember) {
  const token = crypto.randomBytes(24).toString('hex');
  const ttl = remember ? 30 * DAY : 12 * 60 * 60 * 1000;
  db.sessions.push({ token, userId: user.id, expires: now() + ttl, remember: !!remember });
  if (db.sessions.length > 2000) db.sessions = db.sessions.slice(-2000);
  return { token, ttl, remember: !!remember };
}
function cookieHeader(session) {
  const parts = ['sid=' + session.token, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (session.remember) parts.push('Max-Age=' + Math.floor(session.ttl / 1000));
  return parts.join('; ');
}

/* ============================ state ============================ */
function stateFor(user) {
  const sid = user ? user.id : null;
  const canSee = p => {
    if (!p.group) return true;
    if (!sid) return false;
    const g = db.groups.find(x => x.id === p.group);
    return !!(g && g.members.includes(sid));
  };
  return {
    users: db.users.map(pubUser),
    posts: db.posts.filter(canSee),
    groups: db.groups,
    stories: db.stories,
    friendReqs: sid ? db.friendReqs.filter(r => r.from === sid || r.to === sid) : [],
    notifs: sid ? db.notifs.filter(n => n.to === sid) : [],
    chats: sid ? db.chats.filter(c => c.users.includes(sid)) : [],
    chatGames: sid && db.chatGames ? db.chatGames.filter(g => g.users.includes(sid)) : [],
    saved: user ? (user.saved || []) : [],
    lessons: db.lessons,
    games: db.games,
    tracks: db.tracks || [],
    session: sid,
    serverTime: now()
  };
}

/* ============================ SSE ============================ */
const streams = new Set();
function broadcast(type) {
  const msg = 'data: ' + JSON.stringify({ t: now(), type: type || 'update' }) + '\n\n';
  for (const res of streams) { try { res.write(msg); } catch (e) { /* ignore */ } }
}
setInterval(() => { const m = 'data: ' + JSON.stringify({ t: now(), type: 'tick' }) + '\n\n'; for (const res of streams) { try { res.write(m); } catch (e) {} } }, 10000).unref();

/* ============================ business logic ============================ */
function addNotif(to, from, type, extra, postId) {
  if (!to || to === from) return null;
  if (type === 'like' || type === 'follow' || type === 'game') {
    db.notifs = db.notifs.filter(n => !(n.to === to && n.from === from && n.type === type && (n.postId || null) === (postId || null)));
  }
  const n = { id: uid('n'), to, from, type, extra: extra || '', postId: postId || null, gid: null, createdAt: now(), read: false };
  db.notifs.unshift(n);
  if (db.notifs.length > 800) db.notifs.length = 800;
  return n;
}
function areFriends(a, b) { const u = findUser(a); return !!(u && u.friends && u.friends.includes(b)); }
function pendingReq(a, b) { return db.friendReqs.find(r => r.from === a && r.to === b); }
function makeFriends(a, b) {
  if (a === b) return;
  const A = findUser(a), B = findUser(b);
  if (!A || !B) return;
  if (!A.friends.includes(b)) A.friends.push(b);
  if (!B.friends.includes(a)) B.friends.push(a);
  db.friendReqs = db.friendReqs.filter(r => !((r.from === a && r.to === b) || (r.from === b && r.to === a)));
}
function getChat(userId, otherId, create) {
  let c = db.chats.find(x => x.users.includes(userId) && x.users.includes(otherId));
  if (!c && create) { c = { id: uid('ch'), users: [userId, otherId], msgs: [], read: {} }; db.chats.unshift(c); }
  return c;
}
function validCover(c) {
  if (!c || typeof c !== 'object') return null;
  if (typeof c.art === 'number' && isFinite(c.art)) return { art: Math.floor(c.art) };
  if (typeof c.k === 'number' && c.k >= 0 && c.k < COVER_COUNT) return { k: Math.floor(c.k) };
  return null;
}
function canSeePost(u, p) {
  if (!p.group) return true;
  const g = findGroup(p.group);
  if (!g) return false;
  return g.members.includes(u.id);
}

function doAct(user, body) {
  const type = str(body.type);
  const me = user;
  const res = {};

  /* ---------- posts ---------- */
  if (type === 'post-create') {
    const text = clean(body.text, 280);
    const media = body.media ? saveDataUrl(body.media, /^data:video\//i.test(String(body.media)) ? 'video' : 'image') : null;
    const groupId = body.group ? str(body.group) : null;
    if (!text && !media) throw new Error(body.media ? (/^data:video\//i.test(String(body.media)) ? 'vid_big' : 'image') : 'empty');
    if (groupId) {
      const g = findGroup(groupId);
      if (!g || !g.members.includes(me.id)) throw new Error('forbidden');
    }
    db.posts.unshift({ id: uid('p'), author: me.id, text, media, group: groupId, createdAt: now(), likes: [], comments: [], shares: 0 });
    res.id = db.posts[0].id;
  }
  else if (type === 'post-delete') {
    const p = findPost(str(body.id));
    if (!p) throw new Error('notfound');
    if (p.author !== me.id) throw new Error('forbidden');
    db.posts = db.posts.filter(x => x.id !== p.id);
    db.users.forEach(u => { if (u.saved) u.saved = u.saved.filter(x => x !== p.id); });
  }
  else if (type === 'post-like') {
    const p = findPost(str(body.id));
    if (!p) throw new Error('notfound');
    const i = p.likes.indexOf(me.id);
    if (i >= 0) p.likes.splice(i, 1);
    else { p.likes.push(me.id); if (p.author !== me.id) addNotif(p.author, me.id, 'like', '', p.id); }
  }
  else if (type === 'post-save') {
    const p = findPost(str(body.id));
    if (!p) throw new Error('notfound');
    me.saved = me.saved || [];
    const i = me.saved.indexOf(p.id);
    if (i >= 0) me.saved.splice(i, 1); else me.saved.unshift(p.id);
  }
  else if (type === 'post-comment') {
    const p = findPost(str(body.postId));
    if (!p) throw new Error('notfound');
    const text = clean(body.text, 300);
    if (!text) throw new Error('empty');
    p.comments.push({ id: uid('c'), author: me.id, text, createdAt: now() });
    if (p.author !== me.id) addNotif(p.author, me.id, 'comment', text, p.id);
  }
  else if (type === 'post-share') {
    const p = findPost(str(body.id));
    if (!p) throw new Error('notfound');
    p.shares = (p.shares || 0) + 1;
  }

  /* ---------- stories ---------- */
  else if (type === 'story-create') {
    const text = clean(body.text, 120);
    const isVid = /^data:video\//i.test(String(body.media || ''));
    const media = body.media ? saveDataUrl(body.media, isVid ? 'video' : 'image') : null;
    if (!text && !media) throw new Error(body.media ? (isVid ? 'vid_big' : 'image') : 'empty');
    const c = STORY_PAL[Math.max(0, Math.min(STORY_PAL.length - 1, parseInt(body.color, 10) || 0))] || STORY_PAL[0];
    const st = { id: uid('s'), author: me.id, text, c1: c[0], c2: c[1], createdAt: now(), views: 0, viewers: [], likes: [] };
    if (media) { st.media = media; st.mediaType = isVid ? 'video' : 'image'; }
    db.stories.unshift(st);
    if (db.stories.length > 200) db.stories.length = 200;
    res.id = st.id;
  }
  else if (type === 'story-view') {
    const s = db.stories.find(x => x.id === str(body.id));
    if (s) {
      s.views = (s.views || 0) + 1;
      if (!Array.isArray(s.viewers)) s.viewers = [];
      if (!s.viewers.includes(me.id)) s.viewers.push(me.id);
      if (!Array.isArray(s.likes)) s.likes = [];
    }
  }
  else if (type === 'story-like') {
    const s = db.stories.find(x => x.id === str(body.id));
    if (!s) throw new Error('notfound');
    if (!Array.isArray(s.likes)) s.likes = [];
    const i = s.likes.indexOf(me.id);
    if (i >= 0) s.likes.splice(i, 1); else s.likes.push(me.id);
    res.liked = i < 0; res.likes = s.likes.length;
  }

  /* ---------- follow / friends ---------- */
  else if (type === 'follow') {
    const target = findUser(str(body.id));
    if (!target || target.id === me.id) throw new Error('notfound');
    const i = me.following.indexOf(target.id);
    if (i >= 0) {
      me.following.splice(i, 1);
      target.followers = target.followers.filter(x => x !== me.id);
      res.following = false;
    } else {
      me.following.push(target.id);
      if (!target.followers.includes(me.id)) target.followers.push(me.id);
      addNotif(target.id, me.id, 'follow');
      res.following = true;
    }
  }
  else if (type === 'friend-add') {
    const target = findUser(str(body.id));
    if (!target || target.id === me.id) throw new Error('notfound');
    if (areFriends(me.id, target.id)) { res.status = 'friends'; return res; }
    const sent = pendingReq(me.id, target.id);
    if (sent) {
      db.friendReqs = db.friendReqs.filter(r => r.id !== sent.id);
      res.status = 'canceled';
    } else {
      const inc = pendingReq(target.id, me.id);
      if (inc) {
        makeFriends(target.id, me.id);
        addNotif(target.id, me.id, 'friendAccept');
        res.status = 'accepted';
      } else {
        db.friendReqs.push({ id: uid('r'), from: me.id, to: target.id, at: now() });
        addNotif(target.id, me.id, 'friend');
        res.status = 'sent';
      }
    }
  }
  else if (type === 'friend-accept') {
    const r = db.friendReqs.find(x => x.id === str(body.id));
    if (!r || r.to !== me.id) throw new Error('notfound');
    makeFriends(r.from, r.to);
    addNotif(r.from, me.id, 'friendAccept');
  }
  else if (type === 'friend-decline') {
    const r = db.friendReqs.find(x => x.id === str(body.id));
    if (!r || r.to !== me.id) throw new Error('notfound');
    db.friendReqs = db.friendReqs.filter(x => x.id !== r.id);
  }
  else if (type === 'unfriend') {
    const other = findUser(str(body.id));
    if (!other) throw new Error('notfound');
    me.friends = me.friends.filter(x => x !== other.id);
    other.friends = other.friends.filter(x => x !== me.id);
    db.friendReqs = db.friendReqs.filter(r => !((r.from === me.id && r.to === other.id) || (r.from === other.id && r.to === me.id)));
  }

  /* ---------- groups ---------- */
  else if (type === 'group-create') {
    const name = clean(body.name, 40);
    if (!name) throw new Error('empty');
    const desc = clean(body.desc, 120);
    const cover = validCover(body.cover) || { k: 0 };
    const g = { id: 'g' + crypto.randomBytes(4).toString('hex'), name, desc, cover, members: [me.id], createdBy: me.id, createdAt: now() };
    db.groups.unshift(g);
    res.id = g.id;
  }
  else if (type === 'group-join') {
    const g = findGroup(str(body.id));
    if (!g) throw new Error('notfound');
    if (!g.members.includes(me.id)) {
      g.members.push(me.id);
      if (g.createdBy && g.createdBy !== me.id) {
        const n = addNotif(g.createdBy, me.id, 'groupJoin', g.name);
        if (n) n.gid = g.id;
      }
    }
  }
  else if (type === 'group-leave') {
    const g = findGroup(str(body.id));
    if (!g) throw new Error('notfound');
    g.members = g.members.filter(m => m !== me.id);
  }

  /* ---------- profile ---------- */
  else if (type === 'profile-save') {
    if (body.name !== undefined) {
      const name = clean(body.name, 40);
      if (!name) throw new Error('empty');
      me.name = name;
    }
    if (body.handle !== undefined) {
      const handle = clean(body.handle, 20).replace(/[^A-Za-z0-9_]/g, '');
      if (!handle || handle.length < 3) throw new Error('handle');
      const clash = db.users.some(u => u.id !== me.id && u.handle.toLowerCase() === handle.toLowerCase());
      if (clash) throw new Error('handle_taken');
      me.handle = handle;
    }
    if (body.bio !== undefined) {
      const bio = clean(body.bio, 90);
      me.bio = { ar: bio, fr: bio, en: bio };
    }
    if (body.cover !== undefined && body.cover !== null) {
      if (body.cover && typeof body.cover === 'object' && body.cover.img) {
        const saved = saveDataUrl(body.cover.img, 'image');
        if (!saved) throw new Error('image');
        me.cover = { img: saved };
      } else {
        const c = validCover(body.cover);
        if (c) me.cover = c;
      }
    }
    if (body.avatar !== undefined) {
      if (body.avatar === null || body.avatar === '') me.avatar = null;
      else {
        const saved = saveDataUrl(body.avatar, 'image');
        if (!saved) throw new Error('image');
        me.avatar = saved;
      }
    }
    if (body.newPw !== undefined && body.newPw !== '') {
      const np = String(body.newPw);
      if (np.length < 4) throw new Error('short_pw');
      if (!checkPw(body.curPw || '', me.pw)) throw new Error('bad_pw');
      me.pw = hashPw(np);
    }
  }

  /* ---------- music (tracks) ---------- */
  else if (type === 'track-create') {
    const title = clean(body.title, 80);
    if (!title) throw new Error('empty');
    if (!Array.isArray(db.tracks)) db.tracks = [];
    const audio = body.audio ? saveDataUrl(body.audio, 'music') : null;
    const cover = body.cover ? saveDataUrl(body.cover, 'image') : null;
    if (body.cover && !cover) throw new Error('image');
    const url = clean(body.url || '', 300);
    if (!audio && !url) throw new Error(body.audio ? 'track_big' : 'empty');
    const tr = { id: uid('tr'), author: me.id, title, artist: clean(body.artist || '', 60), url, audio, cover, shares: 0, createdAt: now() };
    db.tracks.unshift(tr);
    if (db.tracks.length > 300) db.tracks.length = 300;
    res.id = tr.id;
  }
  else if (type === 'track-delete') {
    const tr = (db.tracks || []).find(x => x.id === str(body.id));
    if (!tr) throw new Error('notfound');
    if (tr.author !== me.id) throw new Error('forbidden');
    db.tracks = db.tracks.filter(x => x.id !== tr.id);
  }
  else if (type === 'track-share') {
    const tr = (db.tracks || []).find(x => x.id === str(body.id));
    if (!tr) throw new Error('notfound');
    tr.shares = (tr.shares || 0) + 1;
    res.url = tr.url || '';
    res.shares = tr.shares;
  }

  /* ---------- lessons / games ---------- */
  else if (type === 'lesson-create') {
    const title = clean(body.title, 60);
    const desc = clean(body.desc, 120);
    const html = str(body.html);
    if (!title) throw new Error('empty');
    if (!html.trim()) throw new Error('empty');
    if (html.length > 300000) throw new Error('long');
    const l = { id: uid('ls'), title, desc, html, author: me.id, createdAt: now() };
    db.lessons.unshift(l);
    res.id = l.id;
  }
  else if (type === 'lesson-delete') {
    const l = db.lessons.find(x => x.id === str(body.id));
    if (!l) throw new Error('notfound');
    if (l.author !== me.id) throw new Error('forbidden');
    db.lessons = db.lessons.filter(x => x.id !== l.id);
  }
  else if (type === 'game-create') {
    const name = clean(body.name, 50);
    const desc = clean(body.desc, 120);
    const html = str(body.html);
    if (!name) throw new Error('empty');
    if (!html.trim()) throw new Error('empty');
    if (html.length > 300000) throw new Error('long');
    const g = { id: uid('gm'), name, desc, html, cover: { k: Math.floor(Math.random() * COVER_COUNT) }, author: me.id, createdAt: now() };
    db.games.unshift(g);
    res.id = g.id;
  }
  else if (type === 'game-delete') {
    const g = db.games.find(x => x.id === str(body.id));
    if (!g) throw new Error('notfound');
    if (g.author !== me.id) throw new Error('forbidden');
    db.games = db.games.filter(x => x.id !== g.id);
  }

  /* ---------- chats ---------- */
  else if (type === 'chat-read') {
    const other = findUser(str(body.with));
    if (!other || other.id === me.id) throw new Error('notfound');
    const c = getChat(me.id, other.id, true);
    c.read = c.read || {};
    c.read[me.id] = now();
  }
  else if (type === 'chat-send') {
    const other = findUser(str(body.with));
    if (!other || other.id === me.id) throw new Error('notfound');
    const text = clean(body.text, 500);
    if (!text) throw new Error('empty');
    const c = getChat(me.id, other.id, true);
    c.msgs.push({ id: uid('m'), from: me.id, text, at: now() });
    if (c.msgs.length > 500) c.msgs = c.msgs.slice(-500);
    c.read = c.read || {};
    c.read[me.id] = now();
  }
  else if (type === 'chat-audio') {
    const other = findUser(str(body.with));
    if (!other || other.id === me.id) throw new Error('notfound');
    const dur = Math.max(1, Math.min(30, Math.round(Number(body.dur) || 0)));
    const url = saveDataUrl(body.audio, 'audio');
    if (!url) throw new Error('mic');
    const c = getChat(me.id, other.id, true);
    c.msgs.push({ id: uid('m'), from: me.id, audio: url, dur, at: now() });
    if (c.msgs.length > 500) c.msgs = c.msgs.slice(-500);
    c.read = c.read || {};
    c.read[me.id] = now();
  }

  /* ---------- chat games (play with a friend inside the chat) ---------- */
  else if (type === 'chat-game-start') {
    const other = findUser(str(body.with));
    if (!other || other.id === me.id) throw new Error('notfound');
    db.chatGames = db.chatGames || [];
    getChat(me.id, other.id, true);
    let g = db.chatGames.find(x => x.users.includes(me.id) && x.users.includes(other.id));
    let fresh = false;
    if (!g) {
      g = { id: uid('cg'), users: [me.id, other.id], xUser: me.id, board: new Array(9).fill(''), turn: me.id, status: 'playing', winner: null, line: null, moves: 0, createdAt: now(), updatedAt: now() };
      db.chatGames.push(g);
      fresh = true;
    } else if (g.status !== 'playing') {
      g.board = new Array(9).fill(''); g.xUser = me.id; g.turn = me.id;
      g.status = 'playing'; g.winner = null; g.line = null; g.moves = 0; g.updatedAt = now();
      fresh = true;
    }
    if (fresh) addNotif(other.id, me.id, 'game');
    res.id = g.id; res.fresh = fresh;
  }
  else if (type === 'chat-game-move') {
    const g = (db.chatGames || []).find(x => x.id === str(body.id));
    if (!g) throw new Error('notfound');
    if (!g.users.includes(me.id)) throw new Error('forbidden');
    if (g.status !== 'playing') throw new Error('ended');
    if (g.turn !== me.id) throw new Error('turn');
    const i = parseInt(body.cell, 10);
    if (!(i >= 0 && i < 9) || g.board[i]) throw new Error('cell');
    g.board[i] = g.xUser === me.id ? 'x' : 'o';
    g.moves = (g.moves || 0) + 1;
    const WINS = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    const w = WINS.find(w => g.board[w[0]] && g.board[w[0]] === g.board[w[1]] && g.board[w[1]] === g.board[w[2]]);
    if (w) { g.status = 'won'; g.winner = me.id; g.line = w; g.turn = null; }
    else if (g.moves >= 9) { g.status = 'draw'; g.winner = null; g.line = null; g.turn = null; }
    else { g.turn = g.users.find(u => u !== me.id); }
    g.updatedAt = now();
    res.status = g.status; res.winner = g.winner || null;
  }
  else if (type === 'chat-game-reset') {
    const g = (db.chatGames || []).find(x => x.id === str(body.id));
    if (!g) throw new Error('notfound');
    if (!g.users.includes(me.id)) throw new Error('forbidden');
    const prevX = g.xUser;
    const nextX = g.users.find(u => u !== prevX) || me.id;
    g.board = new Array(9).fill(''); g.xUser = nextX; g.turn = nextX;
    g.status = 'playing'; g.winner = null; g.line = null; g.moves = 0; g.updatedAt = now();
  }
  else if (type === 'chat-game-close') {
    const g = (db.chatGames || []).find(x => x.id === str(body.id));
    if (!g) throw new Error('notfound');
    if (!g.users.includes(me.id)) throw new Error('forbidden');
    db.chatGames = db.chatGames.filter(x => x.id !== g.id);
  }

  /* ---------- notifications ---------- */
  else if (type === 'notif-read') {
    const n = db.notifs.find(x => x.id === str(body.id));
    if (n && n.to === me.id) n.read = true;
  }
  else if (type === 'notif-read-all') {
    db.notifs.forEach(n => { if (n.to === me.id) n.read = true; });
  }

  else if (type === 'ping') { /* keep-alive / typing, no-op */ }
  else throw new Error('unknown');

  return res;
}

/* ============================ HTTP ============================ */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('big')); try { req.destroy(); } catch (e) {} return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('json')); }
    });
    req.on('error', () => reject(new Error('io')));
  });
}
function serveIndex(req, res) {
  fs.readFile(INDEX_FILE, (err, buf) => {
    if (err) { res.writeHead(500, { 'Content-Type': 'text/plain' }); return res.end('index.html missing'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}
function serveRootFile(res, name, type, cache) {
  const file = path.join(ROOT, name);
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  const buf = fs.readFileSync(file);
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': cache || 'no-cache' });
  res.end(buf);
}
const ROOT_STATIC = {
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8', 'no-cache'],
  '/sw.js': ['sw.js', 'application/javascript; charset=utf-8', 'no-cache'],
  '/icon-192.png': ['icon-192.png', 'image/png', 'public, max-age=86400'],
  '/icon-512.png': ['icon-512.png', 'image/png', 'public, max-age=86400'],
  '/icon-180.png': ['icon-180.png', 'image/png', 'public, max-age=86400']
};
function serveUpload(req, res, name) {
  if (!/^[A-Za-z0-9_.\-]+$/.test(name)) return json(res, 404, { error: 'notfound' });
  const file = path.join(UPLOAD_DIR, name);
  if (!file.startsWith(UPLOAD_DIR) || !fs.existsSync(file)) return json(res, 404, { error: 'notfound' });
  const stat = fs.statSync(file);
  const type = EXT_MIME[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : stat.size - 1;
      if (isNaN(start) || isNaN(end) || start > end || end >= stat.size) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size });
        return res.end();
      }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': 'bytes ' + start + '-' + end + '/' + stat.size, 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = decodeURIComponent(url.pathname);

  try {
    /* ---- static ---- */
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) return serveIndex(req, res);
    if (req.method === 'GET' && ROOT_STATIC[pathname]) { const [f, type, cache] = ROOT_STATIC[pathname]; return serveRootFile(res, f, type, cache); }
    if (req.method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && pathname.startsWith('/uploads/')) return serveUpload(req, res, pathname.slice('/uploads/'.length));

    /* ---- API ---- */
    if (req.method === 'GET' && pathname === '/api/state') {
      return json(res, 200, stateFor(currentUser(req)));
    }
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n');
      res.write('data: ' + JSON.stringify({ t: now(), type: 'hello' }) + '\n\n');
      streams.add(res);
      req.on('close', () => streams.delete(res));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/signup') {
      const b = await readBody(req);
      const name = clean(b.name, 40);
      const handle = clean(b.handle, 20).replace(/[^A-Za-z0-9_]/g, '');
      const pw = str(b.pw);
      const bio = clean(b.bio, 90);
      if (!name || !handle) return json(res, 400, { error: 'empty' });
      if (handle.length < 3) return json(res, 400, { error: 'handle' });
      if (pw.length < 4) return json(res, 400, { error: 'short_pw' });
      if (pw.length > 200) return json(res, 400, { error: 'long' });
      if (db.users.some(u => u.handle.toLowerCase() === handle.toLowerCase())) return json(res, 400, { error: 'handle_taken' });
      const c = COLORS[Math.floor(Math.random() * COLORS.length)];
      const user = {
        id: uid('u'), name, handle, pw: hashPw(pw), bio: { ar: bio, fr: bio, en: bio }, c1: c[0], c2: c[1],
        verified: false, cover: { k: Math.floor(Math.random() * COVER_COUNT) },
        following: [], followers: [], friends: [], saved: [], join: now()
      };
      db.users.push(user);
      const session = createSession(user, true);
      persist(); broadcast('user');
      res.setHeader('Set-Cookie', cookieHeader(session));
      return json(res, 200, { state: stateFor(user) });
    }
    if (req.method === 'POST' && pathname === '/api/login') {
      const b = await readBody(req);
      const handle = clean(b.handle, 20).replace(/^@/, '');
      const pw = str(b.pw);
      const user = db.users.find(u => u.handle.toLowerCase() === handle.toLowerCase());
      if (!user || !checkPw(pw, user.pw)) return json(res, 400, { error: 'credentials' });
      const session = createSession(user, b.remember !== false);
      persist();
      res.setHeader('Set-Cookie', cookieHeader(session));
      return json(res, 200, { state: stateFor(user) });
    }
    if (req.method === 'POST' && pathname === '/api/logout') {
      const sid = parseCookies(req).sid;
      if (sid) { db.sessions = db.sessions.filter(s => s.token !== sid); persist(); }
      res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
      return json(res, 200, { state: stateFor(null) });
    }
    if (req.method === 'POST' && pathname === '/api/act') {
      const user = currentUser(req);
      if (!user) return json(res, 401, { error: 'auth' });
      const b = await readBody(req);
      if (!b || typeof b !== 'object') return json(res, 400, { error: 'json' });
      let result;
      try { result = doAct(user, b); }
      catch (e) {
        const code = e && e.message ? e.message : 'error';
        if (code === 'big') return json(res, 413, { error: 'big' });
        return json(res, 400, { error: code });
      }
      persist();
      broadcast(b.type);
      return json(res, 200, { state: stateFor(user), result: result || {} });
    }

    return json(res, 404, { error: 'notfound' });
  } catch (e) {
    const msg = e && e.message;
    if (msg === 'big') return json(res, 413, { error: 'big' });
    if (msg === 'json') return json(res, 400, { error: 'json' });
    console.error('request error:', e);
    try { json(res, 500, { error: 'server' }); } catch (e2) {}
  }
});

server.listen(PORT, () => {
  console.log('Xeron server running on http://localhost:' + PORT);
});
