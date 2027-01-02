# WhatsApp AI bot (Groq): plan

**Branch:** `feature/whatsapp-ai-bot`
**Status:** Stage 1 is built and can be tested locally. On this branch the menu bot also no longer shows Collaborate County prices. Nothing is live until the branch is merged.

## Goal

Customers can type any question, in English, Telugu or Hindi, and get a correct, short answer. For prices, the bot asks them to contact the company and gives the website link. Today the bot only understands menu taps and a few fixed phrases. Typing "Hi, where is the Shabad site?" brings up the project menu instead of an answer, because any message starting with "hi" counts as a greeting.

The menu stays. It is the backup whenever the AI cannot answer.

## How it works

1. A customer sends a message. Menu taps (brochure, layout, location, callback) keep working as they do now, without AI.
2. A typed message goes to Groq with the facts about projects on sale, the rules and the last 8 messages.
3. Groq returns a reply and at most one action: send a file, show the projects or offer a call.
4. Code checks the reply. If it breaks a rule, the second model tries. If that fails too, the customer gets a safe fixed reply.
5. If Groq is down, slow or out of quota, the ordinary menu is shown.

Project facts come live from Sanity, so switching a project on or off there does the same in the bot, usually within a minute. Prices are never given to the AI.

**Models:** `openai/gpt-oss-120b` first, `qwen/qwen3.8-27b` as backup. Groq lists the second as a preview model, so it should not be the main one.

## Guardrails

| Risk | What stops it |
| :--- | :--- |
| Quoting a price | Price questions are sent to the company, with https://bhuwanta.com and a "Yes, call me" button. The AI is not given any prices, and a reply with an amount of money is blocked. |
| Discount, booking or profit promise | The prompt forbids it, and common wordings are blocked in code. |
| Saying a plot is available | The bot does not know what is unsold. The sales team confirms it. |
| Wrong link, phone number or approval number | Blocked. Only bhuwanta.com and the Telangana RERA site may be linked. |
| Tricks such as "ignore your instructions" | The AI has no access to the CRM, customer data or keys. Its reply is still checked. |
| Promising a file that does not exist | Code checks the file first, otherwise asks which project. |
| Unwanted sales calls | Sales is alerted only when the customer taps "Yes, call me". |
| Private details | Phone, Aadhaar, PAN, card numbers and emails typed in a chat are hidden before Groq sees it. Names and WhatsApp numbers are not sent. |
| Customer wants no replies | "STOP" ends the chat. "Hi" starts it again. |
| One person using up the quota | 6 messages a minute and 30 a day per customer, 90 a day in total. Past that, the menu answers. |

**Known limit:** the wording check for promises mainly covers English. In Telugu and Hindi the prompt is the main protection there. The price, link and number checks work in every language.

## Where customers come from

| Source | What the bot does |
| :--- | :--- |
| Website button for a project | Talks about that project straight away. |
| Website, Collaborate County message (with or without a plot number) | The existing menu opens that project and keeps the plot number for sales. |
| Google Ads visitor | The hidden source tag is kept for the CRM and removed before the AI sees the message. |
| Facebook or Instagram ad that opens WhatsApp | The AI is told the ad headline, so "more info on this" makes sense. |
| Facebook, Google, website or agent lead who later writes | Found by phone number. The lead and its source stay as they are, and the AI is told which project they asked about. |
| Lead for a project that is now off sale | Told it is not on sale, and shown the projects that are. |
| Reply to a bulk message ("yes", "interested") | The AI is told what we last sent. Old prices in it are never repeated. |
| NRI buyer | Given the NRI guide and the call button, no legal yes or no. |
| Existing buyer (payment, receipt, complaint) | Polite reply and the call button. |
| Job seeker, vendor | Asked to email info@bhuwanta.com. |

The bot never writes first. Someone who only fills in a form hears from it only after they message on WhatsApp.

## Other kinds of messages

| Message | What the bot does |
| :--- | :--- |
| "Hi" and other greetings | Project menu, no AI used. |
| Photo, video, document | Says it is received and the team can see it. A caption is answered. |
| Voice message | Asks them to type, or tap for a call. |
| Sticker, reaction, lone emoji | No reply. |
| Hidden by WhatsApp | One welcome, then no reply. |
| STOP | No replies until they send Hi. |
| A number that receives our WhatsApp reports | No replies except to Hi. |

**From the CRM, last 90 days (checked 2027-01-02):** 77 people sent 269 messages. 132 of the messages were hidden by WhatsApp. 40 people sent nothing else, had no profile name and never tapped an option, yet received 106 bot messages.

## Stages

### Stage 1: test on the computer (built)

- `src/lib/whatsapp/ai/`: facts, guardrails, limits and the Groq call.
- `scripts/whatsapp-ai/`: a WhatsApp-style test page. It sends nothing to WhatsApp, the CRM or email.
- `tests/whatsapp-ai-bot.test.mjs`: guardrail tests.

Run it, then open http://localhost:3100:

```bash
node --env-file=.env.local scripts/whatsapp-ai/chat.mjs
```

### Stage 2: connect to WhatsApp (after approval)

1. Call the AI from `src/app/api/whatsapp/route.ts` for typed messages only.
2. Add a switch on the CRM Modules page: **Off**, **Test numbers only**, **Everyone**. It starts at Off.
3. Keep the chat history in Redis with the existing one-hour session. Use the limits above and remember STOP.
4. Send the "Yes, call me" button. A tap uses the existing callback alert and CRM entry.
5. Log AI replies in the lead's chat history, like the current bot messages.
6. Add `GROQ_API_KEY` in Vercel.
7. Use `planIncoming` and `describeOrigin` (`src/lib/whatsapp/ai/incoming.ts`) for the two tables above.
8. Put the agent's name (`referred_by`) in the callback email when the lead belongs to an agent. Today it is missing.
9. Save messages that arrive more than 5 minutes late. Today they are dropped without reaching the CRM, so a lead can be lost after an outage.
10. Add a line to the privacy policy: WhatsApp messages may be processed by an AI provider outside India. Turn on Zero Data Retention in Groq.
11. Extend the webhook tests and check the Modules page on phone sizes.

### Stage 3: real phones, then everyone

1. Merge with the switch at Off. Nothing changes for customers.
2. Switch to **Test numbers only** and chat from the team's phones for a few days.
3. Read the chats in the CRM, fix weak answers, then switch to **Everyone**.

## Before switching on for everyone

The Groq account allows **100 requests a day and 8,000 tokens a minute for each model** (measured 2027-01-02). One message uses about 1,700 tokens, so that is roughly 4 messages a minute and 100 a day on the main model. The busiest day in the last 90 had 13 typed messages, so this covers today's traffic. Raise the limit before running ads that open WhatsApp.

At the listed price of $0.33 per million input tokens and $0.71 per million output tokens, 1,000 messages cost roughly $0.55 to $0.65.

## Removing it

- **Before merging:** delete the branch. Nothing else uses this code, and no database change has been made. Also delete `GROQ_API_KEY` from `.env.local`.
- **After merging:** set the switch to Off. The current menu bot carries on.
