=== Claude Ask Box ===
Contributors: karl
Tags: ai, chatbot, claude, ask, faq
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

An AI ask box for your site, powered by Claude. Train it on your own service, drop in a shortcode, done.

== Description ==

Claude Ask Box adds a simple question box to any page via the `[claude_askbox]` shortcode. Visitors type a question; Claude answers using knowledge you provide in the admin — so the AI knows *your* service, not just the internet.

**Two ways to connect:**

* **Your own Anthropic API key** — pay Anthropic directly for what you use.
* **Managed plan** — no API key needed. Subscribe monthly, enter your license key, and questions are answered through our service.

**Train the AI on your site:**

* *About your service* — a description that anchors every answer.
* *AI Knowledge* — add unlimited knowledge entries (pricing, FAQs, policies, hours…). Published entries are automatically included in the AI's context.
* *Skills* — site-specific instruction blocks you can add, edit and toggle (e.g. "always suggest booking a consultation"). Each site running the plugin has its own skills.

**Other features:**

* Follow-up questions (configurable conversation memory)
* Per-visitor rate limiting
* Model choice (Opus / Sonnet / Haiku) and answer-length cap
* Safe output rendering, nonces, and capability checks throughout

== Usage ==

1. Install and activate.
2. Go to **Claude Ask Box → Settings**, pick a connection mode, and enter your API key or license key.
3. Add training under **Claude Ask Box → AI Training / AI Knowledge / Skills**.
4. Put `[claude_askbox]` on any page.

Shortcode options: `[claude_askbox title="Questions?" placeholder="Ask about our services…" button="Send"]`

== Frequently Asked Questions ==

= Where does my API key go? =

It is stored in your WordPress options table and sent only to api.anthropic.com over HTTPS.

= How does the managed plan work? =

Your site sends questions to our relay service with your license key. We validate your subscription, forward the request to Claude with our own API key, and return the answer. Your subscription covers the AI usage.

== Changelog ==

= 1.0.0 =
* Initial release.
