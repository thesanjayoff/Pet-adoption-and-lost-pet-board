import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/index.js';
import { closeDb } from '../server/db.js';
import { resetRateLimits } from '../server/modules/moderation.js';
import { resetHarvestTracker } from '../server/modules/relay.js';

function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uyir-api-'));
  const dbPath = path.join(dir, 'api.db');
  const { app, db } = createApp({ dbPath, seed: true });
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        db,
        close: () => new Promise((r) => server.close(() => { db.close(); r(); })),
      });
    });
  });
}

async function jsonReq(baseUrl, method, urlPath, body = null, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, opts);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

test('API security: contact details and hidden details never leak without poster approval', async () => {
  resetRateLimits();
  resetHarvestTracker();
  const srv = await startServer();
  try {
    // 1. Public list never exposes contact or hidden detail secret
    const list = await jsonReq(srv.baseUrl, 'GET', '/api/posts?type=lost');
    assert.equal(list.status, 200);
    assert.equal(list.data.total, 14);
    const serialized = JSON.stringify(list.data);
    assert.ok(!serialized.includes('Demo contact +91-90000-55000'));
    assert.ok(!serialized.includes('crescent scar'));
    assert.ok(!serialized.includes('hidden_detail_enc'));
    assert.ok(!serialized.includes('contact_enc'));

    // 2. Login as poster via OTP flow
    const otpReq = await jsonReq(srv.baseUrl, 'POST', '/api/auth/otp/request', { phone: '+919000000021' });
    assert.equal(otpReq.status, 200);
    assert.ok(otpReq.data.devCode);
    const posterLogin = await jsonReq(srv.baseUrl, 'POST', '/api/auth/otp/verify', {
      challengeId: otpReq.data.challengeId,
      code: otpReq.data.devCode,
    });
    assert.equal(posterLogin.status, 200);
    const posterToken = posterLogin.data.token;

    // 3. Create a fresh lost post with secret contact & hidden detail
    const created = await jsonReq(
      srv.baseUrl,
      'POST',
      '/api/posts',
      {
        type: 'lost',
        species: 'dog',
        areaId: 'banyan-circle',
        titleEn: 'Security Test Dog',
        descriptionEn: 'Lost near Banyan Circle park during evening walk.',
        contact: 'SECRET-OWNER-PHONE-9999988888',
        hiddenDetailQuestionEn: 'Which ear has a notch?',
        hiddenDetail: 'SECRET-LEFT-EAR-NOTCH',
      },
      { Authorization: `Bearer ${posterToken}` }
    );
    assert.equal(created.status, 201);
    const postId = created.data.post.id;
    assert.ok(!JSON.stringify(created.data).includes('9999988888'));
    assert.ok(!JSON.stringify(created.data).includes('SECRET-LEFT-EAR-NOTCH'));

    // 4. Claimant sends relay message without hidden detail -> rejected
    const badRelay = await jsonReq(srv.baseUrl, 'POST', `/api/posts/${postId}/relay`, {
      message: 'I found your dog near the shop',
      hiddenDetailAnswer: '',
    });
    assert.equal(badRelay.status, 400);

    // 5. Claimant sends valid relay message
    const relay = await jsonReq(srv.baseUrl, 'POST', `/api/posts/${postId}/relay`, {
      claimantLabel: 'Helpful Neighbour',
      hiddenDetailAnswer: 'Left ear notch',
      message: 'Found near Banyan Circle gate, safe with water.',
    });
    assert.equal(relay.status, 201);
    const { threadId, claimantToken } = relay.data;

    // 6. Guessing threadId with NO token -> 403 Forbidden
    const guess = await jsonReq(srv.baseUrl, 'GET', `/api/threads/${threadId}`);
    assert.equal(guess.status, 403);

    // 7. Claimant checks thread BEFORE poster approval -> NO contact released, NO secret detail
    const before = await jsonReq(srv.baseUrl, 'GET', `/api/threads/${threadId}`, null, {
      'x-thread-token': claimantToken,
    });
    assert.equal(before.status, 200);
    assert.equal(before.data.thread.contactReleased, false);
    assert.equal(before.data.thread.releasedContact, null);
    assert.equal(before.data.thread.ownerHiddenDetailRef, undefined);
    assert.ok(!JSON.stringify(before.data).includes('9999988888'));

    // 8. Claimant trying to self-approve -> 403 Forbidden
    const selfApprove = await jsonReq(srv.baseUrl, 'POST', `/api/threads/${threadId}/decide`, { decision: 'approved' }, {
      'x-thread-token': claimantToken,
    });
    assert.equal(selfApprove.status, 403);

    // 9. Poster approves -> contact released ONLY for this thread to this claimant
    const approved = await jsonReq(srv.baseUrl, 'POST', `/api/threads/${threadId}/decide`, { decision: 'approved', note: 'Meet at public library gate.' }, {
      Authorization: `Bearer ${posterToken}`,
    });
    assert.equal(approved.status, 200);
    const after = await jsonReq(srv.baseUrl, 'GET', `/api/threads/${threadId}`, null, {
      'x-thread-token': claimantToken,
    });
    assert.equal(after.status, 200);
    assert.equal(after.data.thread.contactReleased, true);
    assert.equal(after.data.thread.releasedContact, 'SECRET-OWNER-PHONE-9999988888');
    // Secret hidden detail stays poster-only!
    assert.equal(after.data.thread.ownerHiddenDetailRef, undefined);

    // 10. Public post endpoint STILL does not reveal contact!
    const pub = await jsonReq(srv.baseUrl, 'GET', `/api/posts/${postId}`);
    assert.ok(!JSON.stringify(pub.data).includes('9999988888'));

    // 11. Role permissions: regular user cannot access moderation queue
    const deniedMod = await jsonReq(srv.baseUrl, 'GET', '/api/moderation/queue', null, {
      Authorization: `Bearer ${posterToken}`,
    });
    assert.equal(deniedMod.status, 403);

    // 12. Admin/Moderator CAN access moderation queue and audit chain is valid
    const modOtp = await jsonReq(srv.baseUrl, 'POST', '/api/auth/otp/request', { phone: '+919000000002' });
    const modLogin = await jsonReq(srv.baseUrl, 'POST', '/api/auth/otp/verify', {
      challengeId: modOtp.data.challengeId,
      code: modOtp.data.devCode,
    });
    const queue = await jsonReq(srv.baseUrl, 'GET', '/api/moderation/queue', null, {
      Authorization: `Bearer ${modLogin.data.token}`,
    });
    assert.equal(queue.status, 200);
    assert.equal(queue.data.auditChain.valid, true);
    assert.ok(queue.data.items.some((m) => m.kind === 'scam_flag'));
    assert.ok(queue.data.items.some((m) => m.kind === 'duplicate_image'));

    // 13. Unverified adoption post is held for moderation
    const pendingAdopt = await jsonReq(
      srv.baseUrl,
      'POST',
      '/api/posts',
      {
        type: 'adoptable',
        species: 'cat',
        areaId: 'lotus-park',
        titleEn: 'Rehome gentle cat',
        descriptionEn: 'Needs a calm indoor home with netting.',
        contact: 'relay-only',
      },
      { Authorization: `Bearer ${posterToken}` }
    );
    assert.equal(pendingAdopt.status, 201);
    assert.equal(pendingAdopt.data.moderationState, 'pending');

    // 14. DPDP export and account deletion
    const exp = await jsonReq(srv.baseUrl, 'GET', '/api/privacy/export', null, {
      Authorization: `Bearer ${posterToken}`,
    });
    assert.equal(exp.status, 200);
    assert.ok(exp.data.posts.length >= 1);

    const del = await jsonReq(srv.baseUrl, 'DELETE', '/api/privacy/account', null, {
      Authorization: `Bearer ${posterToken}`,
    });
    assert.equal(del.status, 200);
    assert.equal(del.data.ok, true);
  } finally {
    await srv.close();
    closeDb();
  }
});

test('API enforces demo counts, anti-sale blocking, and CSP headers', async () => {
  resetRateLimits();
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.ok(res.headers.get('content-security-policy'));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    const lost = await jsonReq(srv.baseUrl, 'GET', '/api/posts?type=lost');
    const found = await jsonReq(srv.baseUrl, 'GET', '/api/posts?type=found');
    const adopt = await jsonReq(srv.baseUrl, 'GET', '/api/posts?type=adoptable');
    const rescuers = await jsonReq(srv.baseUrl, 'GET', '/api/rescuers');
    const comm = await jsonReq(srv.baseUrl, 'GET', '/api/community-animals');

    assert.equal(lost.data.total, 14);
    assert.equal(found.data.total, 8); // 9 seeded, 1 duplicate repost flagged in mod queue
    assert.equal(adopt.data.total, 29); // 31 seeded, 2 pending unverified review
    assert.equal(rescuers.data.rescuers.length, 3);
    assert.equal(comm.data.records.length, 2);

    // Anti-sale blocking
    const sale = await jsonReq(srv.baseUrl, 'POST', '/api/posts', {
      type: 'adoptable',
      species: 'dog',
      areaId: 'banyan-circle',
      titleEn: 'Puppy for sale ₹12000',
      descriptionEn: 'Pure line breeder litter available now.',
      contact: '9000000099',
    });
    assert.equal(sale.status, 400);
    assert.ok(sale.data.error.toLowerCase().includes('prohibited'));
  } finally {
    await srv.close();
    closeDb();
  }
});
