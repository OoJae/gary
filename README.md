# Gary Has Never Heard This

**Most AI agents want to get to know you. Gary has never met you.**

**[Tell him what you do](https://gary-web-b642d.sprites.app)**. It takes about a minute, it works on a phone, and there's nothing to sign up for. Made for Fly.io's Hack-mas, December 2026.

If his computers are ever off, there's [a recording of him](https://oojae.github.io/gary/). You can hear one call and play his wife, but he can't hear you.

Can Gary explain your job to his wife? He's an AI agent on a computer copied for one visitor, so he's hearing it for the first time. Tell him what you do in ten seconds. He leaves his wife a voicemail about you. She knows five people with problems, and from that voicemail alone she decides which one to send you. Then she rings back, and the computers are destroyed.

If you were clear, she sends the person you can help. If you weren't, she usually can't tell who to send. Now and then she sends the wrong one.

![The same business described twice. In trade talk, Gary's wife sends someone with a bad knee. In plain words, to a new Gary, she sends the owner of the Labrador, five times out of five.](docs/two-tries.png)

That's one made-up business from [our unseen test](evals/results/raw/fresh2.jsonl), described twice. Both runs are real. Gary took "post-op" to mean people, so she sent a person. That's rare: she sent the wrong one for two of our 80 pitches. Usually she says she can't tell. The crossed-out parts didn't get through to her.

## Judging? Two minutes

1. On the [first screen](https://gary-web-b642d.sprites.app), press **Hear the voicemail**. It's a real run from our tests.
2. Press **Tell Gary what you do** and say your own job the way you'd say it at work. Or paste this one:
   > I'm an SLT in dysphagia. I do bedside swallow assessments and videofluoroscopy, then set IDDSI levels for fluids and diet to bring down the aspiration risk.

   It asks who needs you. Paste this after "Someone":
   > whose husband coughs and splutters through every meal since he came out of hospital
3. Press **Answer her** and say it plainly to a new Gary:
   > I help people who can't swallow safely. I test them, then say how thick their drinks and how soft their food must be to stay out of their lungs.
4. While he listens, look at the bottom of the page. It says when the last Gary's computer was copied, and when it was destroyed.

Before writing this we told ten new Garys the first version, and nine times his wife couldn't tell who to send. Five heard the plain one, and it got through every time. That was on a laptop, with the same code and a list of five saved from our test. Every Gary is different, so yours may not match.

| The rule | Where to look |
|---|---|
| It's an agent on Sprites | [What that uses on Fly](#what-that-uses-on-fly), and [deploy/build.ts](deploy/build.ts), which makes every one of them |
| At least one connector | Four: [Claude](sprites/common/mind.ts), [Deepgram](sprites/common/voice.ts), [Pinecone](packages/mind/pinecone.ts) and [Box](sprites/office/box.ts) |
| Built during Hack-mas | Started on 27 December 2026. The [first saved test](evals/results/dev2.json) is from that afternoon. The code went public on the 30th, in one commit |

## Why he needs a Sprite

You can't practise a first impression on a friend. They've heard it before. You can't practise on a chatbot that remembers you either.

- **Every visitor gets a Gary who has never met anyone.** He's a copy of a Sprite that refuses all visitors. What he knows about you is a file, `notebook.txt`, on that computer. When the computer is destroyed, so is the file.
- **Say it again and it's to somebody new.** The next Gary is copied while you read your result. His notebook is on the page, and it's empty. You can tell three in one visit.
- **His wife is on a different computer.** Exactly two things can reach her: five people, then one voicemail. She can't have overheard you.
- **One Gary isn't a copy.** His Sprite wakes once a morning. He does his rounds, looks at second-hand mowers, writes his diary and goes back to sleep. Your Gary starts from his latest morning, with the same note on his screen.

One agent is kept for good. Every other one is gone within minutes of meeting somebody.

### What that uses on Fly

| In plain words | Fly's name for it |
|---|---|
| Your Gary and his wife are copied for you from a saved disk | **Fork**, from a **checkpoint** |
| The porter may copy and destroy those two kinds of computer, and no others. It holds no token | **Service grants**: 4 for that, and 9 more for who may call whom |
| A Gary copied early sleeps until you come | **Sleep and wake** |
| None of these computers can reach the internet | **Egress policy** |
| Claude, Deepgram, Pinecone and Box answer without a key on any computer | **Connectors** |
| The Gary who isn't a copy wakes at 6:10 every morning, London time | **Automation**, on a cron schedule |

## How a visit works

1. **Copy.** The porter, the only Sprite allowed to, copies one Gary and one wife for you. It keeps two of each copied early and asleep, so you usually wait about three seconds instead of ten, and the page tells you how old yours is. It holds no token, only Fly's permission to copy and destroy those two kinds.
2. **Seal.** You finish the sentence "Someone who…". Pinecone finds the people whose problems sound most like that one, out of 612. Four of them join yours, and his wife gets the five. The right answer is now fixed, and only the porter knows it.
3. **Hear.** Gary hears a few words at a time. Words most people would have to ask about are blanked out before he writes anything down. Each note must quote words you really said.
4. **Ring.** He writes the voicemail from his notebook alone. If there's nothing in it, he says one of nine lines we wrote for him. Code rejects jargon and names. A second check looks for anything he made up, and cuts what it finds.
5. **Choose.** His wife doesn't go by his text. Her computer sends the recording to Deepgram, and she goes by the words that come back. If the sound fails, she reads the message. She picks five times, with the people in a new order each time. The list has no numbers, so she has to say who she means. "I can't tell" is allowed.
6. **Ring back.** She says who she'd send and why. If she can't tell, she says the same thing every time: "Ask them what they actually do, love, and who for." You answer that to the next Gary.
7. **Destroy.** Gary and his wife go. If you want another go, a Gary who has never met you is already waiting.

| Sprite | Life | What it may touch |
|---|---|---|
| `gary-web` | Always on | The porter, and Gary's screen to watch |
| `gary-porter` | Always on | Copies: make, use, destroy. Pinecone and Claude, to choose the five people and see who else is in the same trouble |
| `gary-mold`, `linda-mold` | Asleep | Claude and Deepgram, because the copies need them. They meet nobody. In our listening test, Gary's turns recordings into words and keeps nothing |
| `take-…-gary`, `take-…-linda` | Up to an hour asleep, then minutes | Gary may ring his own wife, once, with a one-time code. In the code, she's Linda |
| `gary-original` | Wakes once a day | Claude. He leaves his morning with the mold. Nobody can call him |
| `gary-office` | Private | The owner's own takes, Box, the porter, Gary's screen, and which takes the public page shows |

None of them can reach the internet. Claude, Deepgram, Pinecone and Box are reached through Sprites connectors, so there isn't a key on any of these computers.

## It works for its owner too

The office is the same page behind Fly's own sign-in. It keeps every take, and shows only the ones you choose on the public page. With Box connected, you can record ten seconds on your phone, save it to the folder "For Gary", and find what his wife made of it in "From Gary".

Gary leaves one more file in that folder, `who needs me.txt`. Its last line starts "Someone", and you finish it. Whoever you name there is the person his wife should pick after your next memo. Change the line in Box and the next Gary goes by the new one. A memo can also say it in its own name: `whose boiler has packed up.m4a`.

## Does it measure anything?

We froze Gary, then gave him 80 pitches he'd never been tested on, once. Forty of them were 20 businesses described twice, in trade talk and in plain words, with the same five people for his wife each time.

| In those 20 pairs | Plain words did better | Tied | Trade talk did better |
|---|---|---|---|
| **Gary** | **12** | 8 | 0 |
| One ordinary prompt doing Gary's job | 4 | 15 | 1 |

**So he isn't just a prompt.** Asked to play a facilities manager, the model still followed nearly everything, and his wife sent the right person 93% of the time after trade talk. With Gary's rules that fell to 48%. After plain words, both got 99%.

**He missed our target.** We'd set the bar at 11 of 15 pairs, which is 15 of 20. An earlier version had also won 12 of 20, on a different unseen set, with one loss. In seven of the eight ties the trade talk had something plain in it, like "I'm a lift engineer" or "We drill boreholes". Gary passed that on, said he didn't follow the rest, and it was enough for her. In the eighth he repeated "chargebacks", a trade word our check should have caught.

| The other 40 pitches | His wife sent the right person |
|---|---|
| Ordinary jobs | 88% |
| Tech, said clearly | 98% |
| Jargon | 38% |
| Vague talk | 18% |

- **She isn't guessing.** With no voicemail at all, she was right at most 4% of the time in any group. She mostly says she can't tell.
- **One miss was our fault.** A dry stone waller scored nothing because two of the five people had a fallen wall. We've since changed how the five are chosen, and fixed one false alarm in the jargon check, so today's code is slightly newer than the code we tested.
- **Her list changed afterwards too.** It used to be numbered, and she'd tell Gary things like "they're your man for number three". Without numbers those lines went from 63 in 750 to 1. On the same 80 voicemails, plain words then won 13 pairs, tied 6 and lost 1 ([before and after](evals/results/linda-no-numbers.json)). We'd used those pitches before, so it isn't a new test.
- **AI wrote these pitches and the 612 people she knows.** We haven't yet tested whether real listeners agree with Gary. That test is built: people hear the same strangers once, leave their own voicemails, and his wife gets those too ([how it's set up](sprites/web/listening.ts), [how it's scored](evals/compare.ts)).

**Does a second try help?** She was right at most twice out of five for 27 of those 80 pitches. We left out the dry stone waller, whose miss was ours, had an AI play the people behind the other 26, and told a new Gary three ways. She chose five times for each, so 130 in all.

| What the new Gary heard | Right, out of 130 |
|---|---|
| The first time | 9 |
| The same words again | 42 |
| Said a better way, after seeing his voicemail | 103 |
| One sentence, answering a question like hers | 105 |

- **Part of any miss is luck.** The same words can fail with one Gary and get through to the next, and the page says so. Of the 12 trade-talk versions that lost in the first table, five did as well as the plain one, or better, when a new Gary heard them. We didn't retell the ones that tied.
- **Her question isn't magic.** Just trying to say it better did as well. We ask it because it's easier to answer a question than to improve a sentence.
- **We picked these because they'd failed**, and an AI rewords itself more easily than most people do.

Every pitch, voicemail and choice: [unseen test](evals/results/raw/fresh2.jsonl), [earlier unseen test](evals/results/raw/fresh1.jsonl). Voicemails and scores: [one prompt](evals/results/raw/fresh2-plain-prompt.jsonl), [second tries](evals/results/raw/second-try.jsonl) ([how they were run](evals/second-try.ts)).

## Run it

You need Node 22.18 or later. This runs the whole thing on your machine, with a separate process standing in for each Sprite:

```sh
npm install
npm start
```

Then open http://localhost:8090. A few simple rules stand in for Claude, so everything moves but his wife's choices are poor. For real minds, set `ANTHROPIC_API_KEY` first, or `MIND=claude-code` if you have Claude Code. [More settings](docs/running.md), including the voices and the office.

`npm test` runs the tests, `npm run check` checks the types, and `npm run page` makes one visit in a real Chrome. [Adding up the results again](evals/README.md) takes a second and asks no model anything.

To put it on Fly you need an organization with Sprites 2, a blank Sprite, and connectors for Anthropic (label `uses-claude`) and Pinecone (label `uses-pinecone`). Deepgram (`gary-voice`) gives them voices, and Box (`gary-office`) takes the phone memos. It runs without either: connect one, deploy again, and it turns on by itself. [deploy/build.ts](deploy/build.ts) explains each step, and `--dry` shows what it would do first.

```
packages/mind/     how Gary hears and Linda (his wife) chooses, and the word lists
packages/shared/   limits, messages, splitting speech into phrases
sprites/           one folder for each kind of computer
web/               the page: plain TypeScript, no framework, no build step. The voices on the first screen are Deepgram's
evals/             the pitches, the scoring and the results
deploy/            everything on Fly, from nothing
```

## What it can't do

- **Gary is AI.** He's a consistent stranger, not a real one. Try him first, then try a person.
- **Clear isn't the same as good.** He can tell you that your sentence survives being repeated. He can't tell you whether anyone wants what you sell.
- **He gets details wrong.** Of the 70 messages he wrote himself in the unseen test, at least four say something the stranger didn't. His wife still picked the right person after three of them.
- **He only speaks English**, and hears at most 35 words.
- **We don't save what you say.** We sent a made-up word through a visit, then searched the disks and logs of all six permanent computers, and it had left nothing. Fly, Anthropic, Deepgram and Pinecone each handle part of it under their own rules, so leave out names and secrets.

## Licence

The code is [MIT](LICENSE). The word lists have their own licences, below.

## Credits

- **Fonts:** Patrick Hand and Overpass, SIL Open Font License.
- **Gary's screen in your browser:** [noVNC](https://github.com/novnc/noVNC), MPL 2.0.
- **Word lists:** cut down from the word counts in [wordfreq](https://github.com/rspeer/wordfreq) 3.1.1 by Robyn Speer, which include SUBTLEX by Marc Brysbaert and others, and OpenSubtitles. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and so are our lists ([full credit](packages/mind/data/WORDFREQ-LICENSE.txt)). Also [WordNet](https://wordnet.princeton.edu) ([licence](packages/mind/data/WORDNET-LICENSE.txt)).
- **Before this:** [DejaBuy](https://github.com/PramaAditya/dejabuy) reset simulated shoppers on Sprites first.
