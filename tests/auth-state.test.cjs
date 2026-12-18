const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.SMART_SHEET_TEST_URL || 'http://localhost:3000';
const localKey = 'smart-sheet-builder-v53b-local-test';
const sessionKey = 'smart-sheet-builder-v53b-session';
const owner = 'masterprintlabcorp@gmail.com';
const password = 'test-only-password';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  try {
    const revealAccess = async page => {
      if (await page.locator('.access-bar').evaluate(bar => !bar.classList.contains('is-open'))) {
        await page.getByRole('button', { name: 'Show account and export access', exact: true }).click();
        await page.locator('.access-bar.is-open').waitFor();
      }
    };
    async function createPage(server = false, identity = 'owner') {
      const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message));
      await page.route('**/api/**', route => {
        const url = new URL(route.request().url());
        if (!server) return route.fulfill({ status: 501, json: { configured: false, message: 'Supabase env vars are not configured' } });
        const guest = { label: 'Guest trial', signedIn: false, remaining: 2, limit: 2, used: 0, plan: 'guest' };
        const isAdmin = identity !== 'basic', canManageLibrary = identity === 'owner';
        const user = { label: isAdmin ? 'Admin' : 'Basic account', email: canManageLibrary ? owner : identity === 'basic' ? 'mpl.smartsheetbuilder@gmail.com' : 'other-admin@example.test', signedIn: true, unlimited: true, remaining: null, limit: null, used: 12, plan: isAdmin ? 'admin' : 'free', isAdmin, canManageLibrary };
        if (url.pathname === '/api/auth/me') return route.fulfill({ json: { configured: true, usage: user } });
        if (url.pathname === '/api/export/status') return route.fulfill({ json: { configured: true, usage: route.request().headers().authorization ? user : guest } });
        if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/register') return route.fulfill({ json: { configured: true, session: { accessToken: 'mock-validated-token', user: { email: owner } }, usage: user } });
        if (url.pathname === '/api/library') return route.fulfill({ json: { configured: true, canManageLibrary, designs: [], categories: [] } });
        if (url.pathname === '/api/export/consume') return route.fulfill({ json: { configured: true, allowed: true, usage: user } });
        return route.fulfill({ json: { configured: true, usage: guest } });
      });
      await page.goto(base); await page.waitForFunction(text => document.querySelector('.usage-card')?.textContent.includes(text), server ? 'Server protected' : 'Local test mode'); await revealAccess(page);
      return page;
    }
    const entry = page => page.frameLocator('iframe').locator('#openDesignLibrary');
    const workspace = page => page.locator('.builder-workspace.is-open');
    async function closeLibrary(page) { await page.getByRole('button', { name: 'Close Design Library' }).click(); }
    async function enterCredentials(page, email = owner) {
      if (await page.getByLabel('Full name', { exact: true }).count()) await page.getByLabel('Full name', { exact: true }).fill('Test Registrant');
      await page.getByLabel('Email', { exact: true }).fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.locator('.auth-form button[type=submit]').click();
    }
    async function exportRequest(page) {
      return page.frames().find(f => f.url().includes('builder.html')).evaluate(() => new Promise(resolve => {
        const requestId = crypto.randomUUID();
        function done(e) { if (e.data?.requestId === requestId) { removeEventListener('message', done); resolve(e.data); } }
        addEventListener('message', done);
        parent.postMessage({ type: 'SMART_SHEET_EXPORT_REQUEST', requestId, exportKind: 'png' }, location.origin);
      }));
    }
    const local = await createPage();
    const accessBar = local.locator('.access-bar');
    const accessHandle = local.locator('.access-reveal-handle');
    await accessHandle.click(); assert.equal(await accessBar.evaluate(bar => bar.classList.contains('is-open')), true, 'desktop click keeps the hover-revealed access bar available');
    await accessHandle.evaluate(handle => handle.blur());
    await local.mouse.move(700, 400); await local.waitForTimeout(700); assert.equal(await accessBar.evaluate(bar => bar.classList.contains('is-open')), false, 'leaving the reveal area hides the access bar');
    const hiddenBuilder = await local.locator('iframe').boundingBox(); assert.equal(hiddenBuilder.y, 0, 'hidden access bar reserves no builder height');
    await accessHandle.hover(); await local.locator('.access-bar.is-open').waitFor();
    await local.mouse.move(700, 400); await local.waitForTimeout(700); assert.equal(await accessBar.evaluate(bar => bar.classList.contains('is-open')), false, 'pointer leave closes after the short delay');
    await accessHandle.focus(); await local.locator('.access-bar.is-open').waitFor(); await local.keyboard.press('Tab');
    assert(await local.getByRole('button', { name: 'Sign in', exact: true }).evaluate(button => button === document.activeElement), 'keyboard enters the revealed access controls');
    assert.equal(await accessBar.evaluate(bar => bar.classList.contains('is-open')), true, 'focus keeps the access bar open');
    await local.setViewportSize({ width: 375, height: 812 }); await accessHandle.dispatchEvent('pointerdown', { pointerType: 'touch' }); await accessHandle.dispatchEvent('click'); assert.equal(await accessBar.evaluate(bar => bar.classList.contains('is-open')), false, 'mobile handle toggles closed');
    await accessHandle.dispatchEvent('pointerdown', { pointerType: 'touch' }); await accessHandle.dispatchEvent('click'); await local.locator('.access-bar.is-open').waitFor();
    await local.evaluate(({ localKey, owner, password }) => localStorage.setItem(localKey, JSON.stringify({ guestExportsUsed: 0, currentEmail: owner, accounts: { [owner]: { email: owner, password, plan: 'admin', exportsUsed: 0 } } })), { localKey, owner, password });
    await local.reload(); await revealAccess(local); await local.getByRole('button', { name: 'Sign out', exact: true }).waitFor();
    assert.match(await local.locator('.usage-card').innerText(), /Admin\nPreview only/);
    await entry(local).click(); await workspace(local).waitFor(); assert.equal(await local.locator('.access-modal').count(), 0);
    await local.getByText('Manage library', { exact: false }).click();
    assert(await local.locator('.library-admin-fields').evaluate(el => el.disabled), 'local admin has management identity without a server bypass');
    await closeLibrary(local);
    for (let i = 0; i < 6; i++) assert.equal((await exportRequest(local)).allowed, false, 'offline preview cannot bypass server authorization');
    await local.getByRole('button', { name: 'Close account' }).click();
    await revealAccess(local); await local.getByRole('button', { name: 'Account & exports', exact: true }).click(); assert.equal(await local.locator('.auth-form').count(), 0);
    await local.getByRole('button', { name: 'Close account' }).click();
    await revealAccess(local); await local.getByRole('button', { name: 'Sign out', exact: true }).click();
    assert.equal(await local.evaluate(k => JSON.parse(localStorage.getItem(k)).currentEmail, localKey), '');
    await entry(local).click(); await local.locator('.auth-form').waitFor();
    assert.equal(await local.getByLabel('Email', { exact: true }).inputValue(), '');
    assert.equal(await local.getByLabel('Password', { exact: true }).inputValue(), '');
    assert(!/env vars|Supabase/.test(await local.locator('.access-modal').innerText()));
    await enterCredentials(local); await workspace(local).waitFor();
    await closeLibrary(local); await local.reload(); await revealAccess(local); await local.getByRole('button', { name: 'Sign out', exact: true }).waitFor();
    await entry(local).click(); await workspace(local).waitFor(); await closeLibrary(local);
    await revealAccess(local); await local.getByRole('button', { name: 'Sign out', exact: true }).click(); await local.reload(); await revealAccess(local);
    await local.locator('.usage-card').getByText('Local test mode').waitFor(); assert.equal(await local.getByRole('button', { name: 'Sign out', exact: true }).count(), 0);
    assert.equal((await exportRequest(local)).allowed, false, 'offline guest cannot authorize official exports');
    await local.getByRole('button', { name: 'Close account' }).click(); await entry(local).click();
    await local.getByRole('tab', { name: 'Create account', exact: true }).click();
    await enterCredentials(local, 'new-user@example.test'); await workspace(local).waitFor(); await closeLibrary(local);
    assert.match(await local.locator('.usage-card').innerText(), /Preview only/, 'offline accounts cannot mint server-backed credits');
    assert.equal((await exportRequest(local)).allowed, false);
    await local.close();

    const server = await createPage(true);
    await entry(server).click(); await server.locator('.auth-form').waitFor(); await enterCredentials(server); await workspace(server).waitFor();
    await closeLibrary(server); await server.reload(); await revealAccess(server); await server.getByRole('button', { name: 'Sign out', exact: true }).waitFor();
    await entry(server).click(); await workspace(server).waitFor(); assert.equal(await server.locator('.access-modal').count(), 0);
    await closeLibrary(server); await revealAccess(server); await server.getByRole('button', { name: 'Sign out', exact: true }).click();
    assert.equal(await server.evaluate(k => localStorage.getItem(k), sessionKey), null);
    await entry(server).click(); await server.locator('.auth-form').waitFor(); await server.getByRole('tab', { name: 'Create account', exact: true }).click();
    await enterCredentials(server); await workspace(server).waitFor(); await server.close();
    for (const identity of ['basic', 'other']) {
      const page = await createPage(true, identity);
      await entry(page).click(); await enterCredentials(page, identity === 'basic' ? 'mpl.smartsheetbuilder@gmail.com' : 'other-admin@example.test');
      await workspace(page).waitFor();
      assert.equal(await page.locator('.library-admin').count(), 0);
      assert.equal(await page.getByText('Show hidden', { exact: true }).count(), 0);
      await closeLibrary(page); await revealAccess(page);
      assert.match(await page.locator('.usage-card').innerText(), identity === 'basic' ? /Basic account\nUnlimited/ : /Admin\nUnlimited/);
      for (let i = 0; i < 7; i++) assert((await exportRequest(page)).allowed);
      await revealAccess(page); await page.getByRole('button', { name: 'Account & exports', exact: true }).click();
      const account = await page.locator('.access-modal').innerText();
      assert.match(account, /Unlimited/); if (identity === 'basic') assert(!account.includes('Admin'));
      await page.getByRole('button', { name: 'Close account' }).click();
      await page.reload(); await revealAccess(page); await page.getByRole('button', { name: 'Sign out', exact: true }).waitFor();
      await entry(page).click(); await workspace(page).waitFor();
      assert.equal(await page.locator('.library-admin').count(), 0);
      await closeLibrary(page); await revealAccess(page); await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await entry(page).click(); await page.locator('.auth-form').waitFor();
      await page.close();
    }
    assert.deepEqual(errors, []);
    console.log('Auth checks passed: local owner direct library access and refresh, guest gate, login/register continuation, sign-out persistence, empty credentials/account summary, guest two-total limit, offline registered accounts cannot mint credits, mocked Supabase owner/basic-unlimited/other-admin display and library permissions, login/register/session restore/sign-out.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
