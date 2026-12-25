import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

function extractScripts(html) {
  const scripts = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html))) {
    scripts.push({ attrs: match[1], body: match[2] });
  }
  return scripts;
}

function runHeadRedirectScript(scriptBody, href) {
  const url = new URL(href);
  let replaced = null;
  const location = {
    href: url.href,
    origin: url.origin,
    protocol: url.protocol,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    replace(target) {
      replaced = target;
    },
  };
  vm.runInNewContext(scriptBody, { location, URL });
  return replaced;
}

describe('web-reader/index.html CSP and subfolder redirect (#56)', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

  it('defines a strict Content-Security-Policy without unsafe-inline scripts and matches any inline script hash', () => {
    const metaMatch = html.match(
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i,
    );
    expect(metaMatch).not.toBeNull();
    const csp = metaMatch[1];

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("img-src 'self' blob: data:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain("worker-src 'self'");

    const scriptSrcMatch = csp.match(/script-src\s+([^;]+)/i);
    expect(scriptSrcMatch).not.toBeNull();
    const scriptSrc = scriptSrcMatch[1];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");

    const scripts = extractScripts(html);
    expect(scripts.some((s) => /\bsrc=["']\.\/boot\.js["']/.test(s.attrs))).toBe(true);

    for (const s of scripts) {
      if (/\bsrc=/.test(s.attrs)) continue;
      const hash = crypto.createHash('sha256').update(s.body, 'utf8').digest('base64');
      expect(scriptSrc).toContain(`'sha256-${hash}'`);
    }
  });

  it('normalizes subfolder URLs safely without protocol-relative open redirects', () => {
    const scripts = extractScripts(html);
    const inlineHeadScript = scripts.find((s) => !/\bsrc=/.test(s.attrs));
    expect(inlineHeadScript).toBeDefined();

    // Subfolder without trailing slash redirects cleanly
    expect(runHeadRedirectScript(inlineHeadScript.body, 'https://host.example/avreader')).toBe(
      'https://host.example/avreader/',
    );
    // Subfolder containing a dot (e.g. /reader-v1.2) still redirects cleanly
    expect(runHeadRedirectScript(inlineHeadScript.body, 'https://host.example/reader-v1.2?x=1#top')).toBe(
      'https://host.example/reader-v1.2/?x=1#top',
    );
    // Already has trailing slash or index.html -> no redirect
    expect(runHeadRedirectScript(inlineHeadScript.body, 'https://host.example/avreader/')).toBeNull();
    expect(runHeadRedirectScript(inlineHeadScript.body, 'https://host.example/avreader/index.html')).toBeNull();
    // Local server root and subfolder both work
    expect(runHeadRedirectScript(inlineHeadScript.body, 'http://127.0.0.1:8080/')).toBeNull();
    expect(runHeadRedirectScript(inlineHeadScript.body, 'http://localhost:8080/reader')).toBe(
      'http://localhost:8080/reader/',
    );
    // Protocol-relative open redirect attempt stays on the same origin!
    const safeTarget = runHeadRedirectScript(
      inlineHeadScript.body,
      'https://host.example//evil.example/app',
    );
    expect(safeTarget).toBe('https://host.example/evil.example/app/');
    expect(new URL(safeTarget).origin).toBe('https://host.example');
  });

  it('caches boot.js in the service worker app shell', () => {
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    expect(sw).toContain("'./boot.js'");
  });
});
