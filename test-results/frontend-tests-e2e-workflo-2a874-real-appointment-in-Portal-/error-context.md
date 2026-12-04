# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: frontend\tests\e2e\workflows.spec.js >> Section 8: Cross-Portal Workflows & Strict Data Isolation >> 1. Booking workflow across portals (Patient books KMCH -> Doctor sees real appointment in Portal)
- Location: frontend\tests\e2e\workflows.spec.js:46:3

# Error details

```
Error: browserType.launch: Executable doesn't exist at C:\Users\romar\AppData\Local\ms-playwright\chromium_headless_shell-1255\chrome-headless-shell-win64\chrome-headless-shell.exe
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     npx playwright install                                 ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```