# Security Policy

## Reporting a Vulnerability

WaveFlare is a client-side browser extension — it has no backend, no database, and no server. All processing happens locally in the user's browser.

If you believe you've found a security vulnerability, **please do not open a public GitHub issue**. Instead, report it privately:

1. Go to **[https://mak-thevar.dev/contact](https://mak-thevar.dev/contact)**
2. Use the subject line: **"WaveFlare security report"**
3. Include:
   - A description of the vulnerability
   - Steps to reproduce
   - The potential impact

You will receive a response within 48 hours. If the vulnerability is confirmed, a fix will be prioritized and a new version published.

## Scope

The following are considered security issues:
- Any way the extension leaks audio data or browsing history
- Cross-site scripting via the extension's UI
- Privilege escalation beyond the declared permissions

The following are **not** security issues:
- The extension not working on a specific website (that's a bug, not a security issue — see [CONTRIBUTING.md](./CONTRIBUTING.md))
- DRM circumvention (the extension visualizes audio locally; it does not record or download anything)

## Best Practices for Users

- Only install WaveFlare from the [official Chrome Web Store listing](https://chromewebstore.google.com/detail/agaakblcgfcmhelmfaemhjihhddhpgog).
- The extension does not and will never request `<all_urls>` access. It only runs on supported music sites.
- No analytics or tracking is active by default. Usage analytics are optional and contain no personal data.
