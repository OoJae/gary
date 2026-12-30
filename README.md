# Gary Has Never Heard This

**Most AI agents want to get to know you. Gary has never met you.**

**[Tell him what you do](https://gary-web-b642d.sprites.app)**. It works on a phone, and there's nothing to sign up for.

Tell Gary what you do in ten seconds. He's an AI stranger on a computer copied for one visitor, so he's hearing it for the first time. He leaves his wife Linda a voicemail about you. Linda knows five people with problems, and from that voicemail alone she decides which one to send you. Then the computers are destroyed.

If you were clear, she sends the person you can help. If you weren't, you find out who you get instead.

> **They said:** "Hyperlocal climate intelligence and predictive analytics for agribusiness stakeholders."
> **Gary told Linda:** "Met someone today who told me all about their work. It could have been another language, love. I didn't follow it."
> **Linda:** couldn't tell who to send, five times out of five.
>
> **The same business:** "We send farmers a text when frost is coming, so they can cover their crops in time."
> **Gary told Linda:** "Met someone today who texts farmers a warning before frost comes, so the farmers can save their crops."
> **Linda:** sent the woman who lost her strawberries to a cold night, five times out of five.

Both are real runs, from [our practice results](evals/results/raw/dev8.jsonl).

## Why he needs a Sprite

You can't practise a first impression on a friend. They've heard it before. You can't practise on a chatbot that remembers you either.

- **Every visitor gets a Gary who has never met anyone.** He's a copy of a Sprite that refuses all visitors. What he knows about you is a file, `notebook.txt`, on that computer. When the computer is destroyed, so is the file.
- **The next one is ready as you read your result.** His notebook is beside the last one on the page, and it's empty.
- **Linda is on a different computer.** Exactly two things can reach her: five people, then one voicemail. She can't have overheard you.
- **One Gary isn't a copy.** His Sprite wakes once a morning. He does his rounds, looks at second-hand mowers, writes his diary and goes back to sleep. Your Gary starts from his latest morning, with the same note on his screen.

One agent is kept for good. Every other one lasts a few minutes.

## How a visit works

1. **Copy.** The porter, the only Sprite allowed to, copies one Gary and one Linda for you. It keeps two of each copied early and asleep, so you don't wait ten seconds, and the page tells you how old yours is. It holds no token, only Fly's permission to copy and destroy those two kinds.
2. **Seal.** You finish the sentence "Someone who…". Pinecone finds the people whose problems sound most like that one, out of 612. Four of them join yours, and Linda gets the five. The right answer is now fixed, and only the porter knows it.
3. **Hear.** Gary hears a few words at a time. Words most people would have to ask about are blanked out before the model sees them. Each note must quote words you really said.
4. **Ring.** He writes the voicemail from his notebook alone. Code rejects jargon and names. A second check looks for anything he made up, and cuts it.
5. **Choose.** Linda listens and picks five times, with the people in a new order each time. The list has no numbers, so she has to say who she means. "I can't tell" is allowed.
6. **Destroy.**

| Sprite | Life | What it may touch |
|---|---|---|
| `gary-web` | Always on | The porter, and Gary's screen to watch |
| `gary-porter` | Always on | Copies: make, use, destroy |
| `gary-mold`, `linda-mold` | Asleep | Nothing. They refuse visitors |
| `take-…-gary`, `take-…-linda` | Minutes | Gary may ring his own Linda, once, with a one-time code |
| `gary-original` | Wakes once a day | Leaves his morning with the mold. Nobody can call him |
| `gary-office` | Private | The owner's own takes |

None of them can reach the internet. Claude, Deepgram, Pinecone and Box are reached through Sprites connectors, so there isn't a key on any of these computers.

## It works for its owner too

The office is the same page behind Fly's own sign-in. It keeps every take, and shows only the ones you choose on the public page. With Box connected, you can record ten seconds on your phone, save it to "For Gary", and find what Linda made of it in "From Gary".

## Does it measure anything?

We froze Gary, then gave him 80 pitches he'd never been tested on, once. Forty of them were 20 businesses described twice, in trade talk and in plain words, with the same five people for Linda each time.

| In those 20 pairs | Plain words did better | Tied | Trade talk did better |
|---|---|---|---|
| **Gary** | **12** | 8 | 0 |
| One ordinary prompt doing Gary's job | 4 | 15 | 1 |

**So he isn't just a prompt.** Asked to play a facilities manager, the model still followed nearly everything, and Linda sent the right person 93% of the time after trade talk. With Gary's rules that fell to 48%. After plain words, both got 99%.

**He missed our target.** We'd set the bar at 11 of 15 pairs, which is 15 of 20. An earlier version had also won 12 of 20, on a different unseen set, with one loss. In all eight ties the trade talk had something plain in it, like "I'm a lift engineer" or "We drill boreholes". Gary passed that on, said he didn't follow the rest, and it was enough for Linda.

| The other 40 pitches | Linda sent the right person |
|---|---|
| Ordinary jobs | 88% |
| Tech, said clearly | 98% |
| Jargon | 38% |
| Vague talk | 18% |

- **Linda isn't guessing.** With no voicemail at all, she was right at most 4% of the time in any group. She mostly says she can't tell.
- **One miss was our fault.** A dry stone waller scored nothing because two of the five people had a fallen wall. We've since changed how the five are chosen, and fixed one false alarm in the jargon check, so today's code is slightly newer than the code we tested.
- **Linda's list changed afterwards too.** It used to be numbered, and she'd tell Gary things like "they're your man for number three". Without numbers those lines went from 63 in 750 to 1. On the same 80 voicemails, plain words then won 13 pairs, tied 6 and lost 1 ([before and after](evals/results/linda-no-numbers.json)). We'd used those pitches before, so it isn't a new test.
- **AI wrote these pitches and Linda's 612 people.** We haven't yet tested whether real listeners agree with Gary. That test is built: people hear the same strangers once, leave their own voicemails, and Linda gets those too ([how it's set up](sprites/web/listening.ts), [how it's scored](evals/compare.ts)).

Every pitch, voicemail and choice: [unseen test](evals/results/raw/fresh2.jsonl), [one prompt](evals/results/raw/fresh2-plain-prompt.jsonl), [earlier unseen test](evals/results/raw/fresh1.jsonl).

## Run it

You need Node 22.18 or later. This runs the whole thing on your machine, with a separate process standing in for each Sprite:

```sh
npm install
FLEET=local MIND=pretend PORTER_HOME=/tmp/porter PORT=8093 node sprites/porter/main.ts &
PORTER_URL=http://127.0.0.1:8093 WEB_HOME=/tmp/web PORT=8090 node sprites/web/main.ts
```

Then open http://localhost:8090. `MIND=pretend` uses a few simple rules in place of Claude, so everything moves but Linda's choices are poor. If you have Claude Code, `MIND=claude-code` gives them real minds.

`npm test` runs the tests, and `npm run check` checks the types.

To put it on Fly you need an organization with Sprites 2, a blank Sprite, and connectors for Anthropic (label `uses-claude`) and Pinecone (label `uses-pinecone`). Deepgram (`gary-voice`) and Box (`gary-office`) are optional: connect either one, deploy again, and the voices or the phone memos turn on by themselves. [deploy/build.ts](deploy/build.ts) explains each step, and `--dry` shows what it would do first.

```
packages/mind/     how Gary hears and Linda chooses, and the word lists
packages/shared/   limits, messages, splitting speech into phrases
sprites/           one folder for each kind of computer
web/               the page: plain TypeScript, no framework, no build step
evals/             the pitches, the scoring and the results
deploy/            everything on Fly, from nothing
```

## What it can't do

- **Gary is AI.** He's a consistent stranger, not a real one. Try him first, then try a person.
- **Clear isn't the same as good.** He can tell you that your sentence survives being repeated. He can't tell you whether anyone wants what you sell.
- **He only speaks English**, and hears at most 35 words.
- **We don't save what you say.** We sent a made-up word through a visit, then searched the disks and logs of all six permanent computers, and it had left nothing. Fly, Anthropic, Deepgram and Pinecone each handle part of it under their own rules, so leave out names and secrets.

## Licence

The code is [MIT](LICENSE). The word lists have their own licences, below.

## Credits

- **Fonts:** Patrick Hand and Overpass, SIL Open Font License.
- **Gary's screen in your browser:** [noVNC](https://github.com/novnc/noVNC), MPL 2.0.
- **Word lists:** built with [wordfreq](https://github.com/rspeer/wordfreq) (CC BY-SA 4.0, and so are the lists made from it) and [WordNet](https://wordnet.princeton.edu) ([licence](packages/mind/data/WORDNET-LICENSE.txt)).
- **Before this:** [DejaBuy](https://github.com/PramaAditya/dejabuy) reset simulated shoppers on Sprites first.
