# Security policy

## Supported versions

Security fixes apply to the `main` branch and the live deployment at [starship.marcoscamara.com](https://starship.marcoscamara.com).

| Version | Supported |
| --- | --- |
| `main` (live) | Yes |
| Older commits | No |

## Reporting a vulnerability

Report security issues privately through [GitHub Security Advisories](https://github.com/MarcosCamara01/starship-3d/security/advisories/new). Do not open a public GitHub issue or pull request for an unpatched vulnerability.

Include the following details in your report:

- The affected file, endpoint, or dependency
- Clear reproduction steps or a minimal proof of concept
- The expected impact on visitors or infrastructure

You will receive an acknowledgement within 7 days. Once a fix is verified, we will coordinate disclosure and credit you if you wish.

## Scope

This project is a static single-page web application with an optional Vercel rewrite proxy for cookieless PostHog EU analytics.

### In scope

- Cross-site scripting (XSS) or DOM injection in `index.html` or `src/`
- Proxy abuse, path-traversal, or open-redirect issues in the `/ingest` rewrite rules in `vercel.json`
- Unintended cookie setting, personal data leakage, or query and hash capture in `src/analytics.ts` and `src/analyticsEvents.ts`
- Exploitable vulnerabilities in direct production dependencies listed in `package.json`

### Out of scope

- Self-XSS or attacks requiring physical access to a user's browser
- Client-side performance degradation or GPU memory exhaustion on low-end hardware during 3D rendering
- Issues in third-party PostHog or Vercel infrastructure outside this repository's configuration
- Technical inaccuracies or estimated figures in the Starship V3 3D model (report those as regular bug reports)
