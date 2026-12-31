# Checking the numbers

The main README's first two tables can be added up again from the raw results, in about a second. It asks no model anything and needs no account:

```sh
npm install
node evals/run.ts --name fresh2 --file fresh2.json
node evals/plain-prompt.ts --from fresh2
```

| In the main README | Comes from | Added up by |
|---|---|---|
| Gary: 12 better, 8 tied, 0 worse, and 88, 98, 38, 18, 48 and 99% | `results/raw/fresh2.jsonl` | `run.ts`, as above |
| One ordinary prompt: 4, 15 and 1, and 93 and 99% | `results/raw/fresh2-plain-prompt.jsonl` | `plain-prompt.ts`, as above |
| The earlier unseen test, also 12 of 20 | `results/raw/fresh1.jsonl` | `run.ts --name fresh1 --file fresh.json` |
| Her list without numbers: 13, 6 and 1 | `results/linda-no-numbers.json` | Only the totals are here |

Added up like this, the published summaries in `results/` are left as they were. One column the main README doesn't use, how often the single prompt said a word Gary's rule stops, is worked out with today's rule, so it has moved by one or two since.

## Asking again

To run a test afresh, give it a name that isn't in `results/raw`. It asks Claude through Claude Code, a good many times for each pitch, so it takes a while:

```sh
node evals/run.ts --name mine --file fresh2.json
```

That finds the five people by shared words. The published run found them by meaning, as the site does: start `python3 evals/pinecone-local.py` first and add `--pinecone http://127.0.0.1:8099`. It needs `torch` and `transformers`, and the model `intfloat/multilingual-e5-large` already downloaded.

You won't get exactly the same numbers. Gary and his wife don't say the same thing twice, and today's Gary is slightly newer than the one we tested.

## What the names mean

- `pitches.json` is what Gary was built on. `dev2` to `dev8` are versions of him, tried on it. Doing well there proves little.
- `fresh.json` is the first unseen set. `fresh1` is the one real run on it. `fresh1-dev7` and `fresh1-dev8` are later versions on the same pitches, so they weren't unseen any more.
- `fresh2.json` is the second unseen set, and `fresh2` is the run in the main README.
