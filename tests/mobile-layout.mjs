/** Browser regression checks. Pass a Playwright Browser and a deployed base URL.
 * Opens isolated contexts; never submits payment or contact details.
 */
export async function checkMobileLayout(browser, baseUrl) {
  const results = [];
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  for (const width of [320, 375, 390, 430, 768, 1440]) {
    const phone = width < 768;
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      async function fits(label) {
        const result = await page.evaluate(() => ({
          layout: document.documentElement.clientWidth,
          content: document.documentElement.scrollWidth,
          x: window.scrollX,
        }));
        require(result.content <= result.layout + 1, `${width}px ${label}: document overflows ${JSON.stringify(result)}`);
        require(Math.abs(result.x) <= 1, `${width}px ${label}: page moved sideways`);
      }
      await page.goto(baseUrl + '/');
      await page.locator('.thy-edit__product').first().waitFor();
      await fits('home');
      const lenis = await page.evaluate(() => document.documentElement.classList.contains('lenis'));
      if (phone) require(!lenis, `${width}px: phone should use native touch scrolling`);
      await page.evaluate(() => window.scrollTo({ left: 150, top: 200, behavior: 'instant' }));
      await fits('attempted sideways scroll');
      const rail = page.locator('.thy-edit__track');
      const railMoves = await rail.evaluate(el => el.scrollWidth > el.clientWidth + 1);
      if (railMoves) {
        await page.getByRole('button', { name: 'Next product', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('.thy-edit__track').scrollLeft > 1);
        await fits('carousel next');
      }
      await page.getByRole('button', { name: 'Open cart: 0 items', exact: true }).click();
      await page.getByRole('dialog', { name: 'Shopping cart' }).waitFor();
      for (let frame = 0; frame < 8; frame++) { await fits('cart animation'); await page.waitForTimeout(40); }
      await page.getByRole('button', { name: 'Close cart', exact: true }).click();
      for (let frame = 0; frame < 9; frame++) { await fits('cart close animation'); await page.waitForTimeout(40); }
      if (width <= 860) {
        await page.getByRole('button', { name: 'Open navigation menu' }).click();
        await page.getByRole('dialog', { name: 'Navigation menu' }).waitFor();
        await fits('navigation menu');
        await page.getByRole('button', { name: 'Close menu', exact: true }).click();
        await page.getByRole('dialog', { name: 'Navigation menu' }).waitFor({ state: 'detached' });
        await fits('menu closed');
      }
      await page.getByRole('button', { name: 'Search products', exact: true }).click();
      await page.getByRole('dialog', { name: 'Search', exact: true }).waitFor();
      await fits('search input');
      await page.getByRole('button', { name: 'Close search', exact: true }).click();
      for (const path of ['/products', '/product/word-piece', '/cart', '/checkout']) {
        await page.goto(baseUrl + path);
        if (path === '/products') await page.locator('[data-product-handle]').first().waitFor();
        if (path === '/product/word-piece') await page.getByRole('heading', { name: /^WORD Piece$/i }).waitFor();
        await page.locator('footer').waitFor();
        await fits(path);
        await page.evaluate(() => window.scrollTo({ left: 150, top: 600, behavior: 'instant' }));
        await fits(path + ' after scroll');
      }
      results.push({ width, phone, carouselScrollable: railMoves, passed: true });
    } finally { await context.close(); }
  }
  return results;
}
