import { describe, expect, it } from 'vitest';
import { isPhone } from '../../src/lib/native';
import { toAiError, useLeft } from '../../src/lib/ai';
import { pickParts } from '../../site.config';

describe('the downloaded app', () => {
  it('tells phones and tablets from computers', () => {
    const nav = (userAgent: string, maxTouchPoints = 0) => ({ userAgent, maxTouchPoints });
    expect(isPhone(nav('Mozilla/5.0 (Linux; Android 16; Pixel 9)'))).toBe(true);
    expect(isPhone(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)'))).toBe(true);
    expect(isPhone(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5))).toBe(true);
    expect(isPhone(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'))).toBe(false);
    expect(isPhone(nav('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10))).toBe(false);
  });

  it('shows publik use as a share, never as money', () => {
    expect(useLeft({ state: 'claimed', planLeft: 82, prepaidLeft: 40 })).toBe('82% of your plan left · 40% prepaid left');
    expect(useLeft({ state: 'claimed', planLeft: 0 })).toBe('0% of your plan left');
    expect(useLeft({ state: 'claimed', planLeft: null, prepaidLeft: null })).toBeNull();
  });

  it('keeps the website’s 402 message on the website', async () => {
    const res = new Response(JSON.stringify({ error: { message: 'x', top_up_url: 'https://publikhq.com/add' } }), { status: 402 });
    const e = await toAiError(res, 'publik');
    expect(e.kind).toBe('credit');
    expect(e.link).toBe('https://publikhq.com/add');
  });

  it('keeps each page part where it belongs', () => {
    const html = '<p>a</p>\n  <!--@app-->\n  <p>app</p>\n  <!--@/app-->\n  <!--@web-->\n  <p>web</p>\n  <!--@/web-->\n<p>b</p>';
    expect(pickParts(html, true)).toBe('<p>a</p>\n  <p>app</p>\n<p>b</p>');
    expect(pickParts(html, false)).toBe('<p>a</p>\n  <p>web</p>\n<p>b</p>');
  });
});
