# WhatsApp AI bot (Groq): plan

**Branch:** `feature/whatsapp-ai-bot`
**Status:** Stages 1 and 2 are built on this branch. The switch is Off, and nothing is live until the branch is merged.

## Goal

Customers can type any question, in English, Telugu or Hindi, and get a correct, short answer. For prices, the bot asks them to contact the company and gives the website link. Today the bot only understands menu taps and a few fixed phrases. Typing "Hi, where is the Shabad site?" brings up the project menu instead of an answer, because any message starting with "hi" counts as a greeting.

The menu stays. It is the backup whenever the AI cannot answer.

## How it works

1. A customer sends a message. Menu taps (brochure, layout, location, callback) keep working as they do now, without AI.
2. A typed message goes to Groq with the facts about projects on sale, the rules and the last 8 messages.
3. Groq returns a reply and at most one action: send a file, show the projects or offer a call.
4. Code checks the reply. If it breaks a rule, the next model tries. If all of them fail, the customer gets a safe fixed reply.
5. If Groq is down, slow or out of quota, the ordinary menu is shown.

Project facts come live from Sanity, so switching a project on or off there does the same in the bot, usually within a minute. Prices are never given to the AI.

**Models, tried in this order:** `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`. Each has its own Groq limit, so the next one takes over when one runs out. These are the only general chat models the account offers that suit English, Telugu and Hindi.

**One API key at a time.** All keys in a Groq account share the same limits, and [Groq's usage policy](https://console.groq.com/docs/legal/ai-policy) forbids using several accounts to get around them. To answer more customers, upgrade the Groq plan.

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
| One person using up the quota | 6 messages a minute and 30 a day per customer. Past that, or when Groq's limit is reached, the menu answers. |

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

### Stage 2: connect to WhatsApp (built)

- **Modules → Smart Bot:** an on/off switch, requests used and left for each AI model, and a box for the Groq key.
- **Off:** the menu bot answers everyone. **On:** the AI answers typed messages, and the menu bot answers when the AI cannot.
- **Groq key:** only the Super Admin can change it. It is checked with Groq, stored encrypted in `crm_settings` (same encryption as the SMTP passwords) and shown only by its last four characters. Without one, `GROQ_API_KEY` from the server settings is used.
- **Usage numbers:** Groq sends them with each answer. "Check now" asks for fresh ones and uses one request per model.
- **Callback emails** now name the agent the lead belongs to, from both bots.
- **Late messages** (over 5 minutes) are now saved in the CRM, without a reply.
- **Privacy policy:** says an AI provider outside India may process WhatsApp messages.

### Stage 3: real phones, then everyone

1. Merge with the switch Off. The menu bot carries on, without prices.
2. Create a new Groq key, save it in Modules and turn on Zero Data Retention in Groq.
3. Switch on, and chat from the team's phones. Switch off at once if something looks wrong.
4. Read the chats in the CRM for a few days and fix weak answers.

## Before switching on for everyone

The Groq account allows **100 requests a day and 8,000 tokens a minute for each model** (measured 2027-01-02), so about 300 answers a day across the three. One message uses about 2,000 tokens, so roughly 4 a minute on each model. The busiest day in the last 90 had 13 typed messages. Upgrade before running ads that open WhatsApp.

At the listed price of $0.33 per million input tokens and $0.71 per million output tokens, 1,000 messages cost roughly $0.55 to $0.65.

## Removing it

- **Before merging:** delete the branch. Also delete the `whatsapp_smart_bot` row in `crm_modules`, the `groq_api_key` row in `crm_settings` if a key was saved, and `GROQ_API_KEY` from `.env.local`.
- **After merging:** set the switch to Off. The current menu bot carries on.
