# Running it on your own computer

`npm start` runs the porter, the page, and a Gary and a Linda for each visit, as ordinary processes. It opens on http://localhost:8090, nobody else on your network can reach it, and Ctrl-C stops it and throws away what it wrote.

Put any of these in front of `npm start`:

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY=...` | Real minds, on your account. One visit is about a dozen small questions to Haiku |
| `MIND=claude-code` | Real minds through Claude Code, if you have it. Slower: about a minute and a half a visit |
| `MIND=pretend` | A few simple rules in place of a mind. This is what you get without either of the two above |
| `PORT=8090` | Where the page is |
| `LISTEN_ON=0.0.0.0` | Lets your phone in, and everyone else on the same Wi-Fi |
| `SPARES=2` | Keeps two of each copied early, as it does on Fly. Otherwise each one is started when you ask |
| `PACE=0` | Gary hears it all at once, instead of at the speed you'd say it |

Three more things can be tried without an account, each with a stand-in from `evals/`:

| To try | Start this first | Then |
|---|---|---|
| Voices (on a Mac) | `node evals/voice-local.ts 8098` | `GATEWAY_LIST=http://127.0.0.1:8098/list VOICE=on npm start` |
| Your own office, with Box | `node evals/box-local.ts /tmp/gary-box 8097` | `OFFICE=on BOX_URL=http://127.0.0.1:8097 npm start` |
| Finding people by meaning | `python3 evals/pinecone-local.py 8099` | `PINECONE_URL=http://127.0.0.1:8099 npm start` |

The last one needs Python with `torch` and `transformers`, and the model `intfloat/multilingual-e5-large` already downloaded.

Every other setting is written by [deploy/build.ts](../deploy/build.ts) for the computers on Fly, or used by the tests.
