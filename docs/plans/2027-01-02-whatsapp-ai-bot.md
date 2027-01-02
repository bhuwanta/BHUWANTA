# WhatsApp AI bot (Gemini, then Groq): plan

**Branch:** `feature/whatsapp-ai-bot`
**Status:** Stages 1 and 2 are built on this branch. The switch is Off, and nothing is live until the branch is merged.

## Goal

Customers can type any question, in English, Telugu or Hindi, and get a correct, short answer. For prices, the bot asks them to contact the company and gives the website link. Today the bot only understands menu taps and a few fixed phrases. Typing "Hi, where is the Shabad site?" brings up the project menu instead of an answer, because any message starting with "hi" counts as a greeting.

The menu stays. It is the backup whenever the AI cannot answer.

## How it works

1. A customer sends a message. Menu taps (brochure, layout, location, callback) keep working as they do now, without AI.
2. A typed message goes to Gemini with the facts about projects on sale, the rules and the last 8 messages. If Gemini cannot answer, Groq is asked.
3. The AI returns a reply and at most one action: send a file, show the projects or offer a call.
4. Code checks the reply, including its script (Telugu, Hindi or English letters) and that it promises a call only beside the "Yes, call me" button. If it breaks a rule, the next model tries. If all of them fail, the customer gets a safe fixed reply.
5. If both are down, slow (25 seconds in total), out of quota or without a key, the ordinary menu is shown.

Project facts come live from Sanity, so switching a project on or off there does the same in the bot, usually within a minute. Prices are never given to the AI.

**Models, tried in this order:** Gemini `gemini-3.5-flash-lite`, then Groq `openai/gpt-oss-120b`, `qwen/qwen3.8-27b` and `openai/gpt-oss-20b`, then Gemini `gemini-3.1-flash-lite`, which was the weakest in our Telugu and Hindi test. Each has its own limit, so the next one takes over when one runs out. A service without a key is skipped.

**One API key per service.** Google counts limits per project and Groq per account, so more keys would not add requests, and [Groq's usage policy](https://console.groq.com/docs/legal/ai-policy) forbids using several accounts to get around them. To answer more customers, upgrade a plan.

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
| Private details | Phone, Aadhaar, PAN, card numbers and emails typed in a chat are hidden before an AI service sees it. WhatsApp names and numbers are not sent. |
| Customer wants no replies | "STOP" ends the chat. "Hi" starts it again. |
| One person using up the quota | 6 messages a minute and 30 a day per customer. Past that, or when every AI limit is reached, the menu answers. |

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

- `src/lib/whatsapp/ai/`: facts, guardrails, limits and the AI calls (`providers.ts` holds the services and their order).
- `scripts/whatsapp-ai/`: a WhatsApp-style test page. It sends nothing to WhatsApp, the CRM or email.
- `tests/whatsapp-ai-bot.test.mjs`: guardrail tests.

Run it, then open http://localhost:3100:

```bash
node --env-file=.env.local scripts/whatsapp-ai/chat.mjs
```

### Stage 2: connect to WhatsApp (built)

- **Modules → Smart Bot:** an on/off switch, requests used and left for each AI model, and a key box each for Gemini and Groq.
- **Off:** the menu bot answers everyone. **On:** the AI answers typed messages, and the menu bot answers when the AI cannot.
- **Keys:** only the Super Admin can add, change or remove them. Each is checked with its service, stored encrypted in `crm_settings` (same encryption as the SMTP passwords) and shown only by its last four characters. Without a saved key, `GEMINI_API_KEY` or `GROQ_API_KEY` from the server settings is used, if set.
- **Usage numbers:** Groq sends them with each answer; "Check now" asks for fresh ones and uses one request per Groq model. Google does not send them, so the bot counts its own Gemini answers against the free plan. Gemini resets at midnight US Pacific time (1:30 pm in India, 12:30 pm in summer). Groq gives requests back little by little.
- **Callback emails** now name the agent the lead belongs to, from both bots.
- **Late messages** (over 5 minutes) are now saved in the CRM, without a reply.
- **Privacy policy:** says an AI provider outside India may process WhatsApp messages.

### Stage 3: real phones, then everyone

1. Merge with the switch Off. The menu bot carries on, without prices.
2. Create new Gemini and Groq keys and save them in Modules. Turn on billing for the Gemini key and Zero Data Retention in Groq. On [Google's free plan](https://aistudio.google.com/docs/terms), reviewers may read the chats, so use it only for made-up messages.
3. Switch on, and chat from the team's phones. Switch off at once if something looks wrong.
4. Read the chats in the CRM for a few days and fix weak answers.

## Before switching on for everyone

The Gemini free plan allows **500 requests a day and 15 a minute** for each of the two models. The Groq account allows **100 requests a day and 8,000 tokens a minute for each model** (measured 2027-01-02), so about 300 answers a day across the three. One message uses about 2,000 tokens, so roughly 4 a minute on each model. That is about 1,300 answers a day in total. The busiest day in the last 90 had 13 typed messages. Upgrade before running ads that open WhatsApp.

At the listed price of $0.33 per million input tokens and $0.71 per million output tokens, 1,000 messages cost roughly $0.55 to $0.65.

## Removing it

- **Before merging:** delete the branch. Also delete the `whatsapp_smart_bot` row in `crm_modules`, the `gemini_api_key` and `groq_api_key` rows in `crm_settings` if keys were saved, and `GROQ_API_KEY` from `.env.local`.
- **After merging:** set the switch to Off. The current menu bot carries on.
