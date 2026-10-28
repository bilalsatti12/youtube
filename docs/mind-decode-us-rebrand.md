# Mind Decode US creative strategy update

Verified on 28 October 2026 against the existing local Studio at port 3457. This continues Milestones 1 and 1.5 using the same services, SQLite database, dashboard, Creative Memory and Manual Google Flow workflow.

## Canonical profile and identity

The creator confirmed that **Mind Decode US is a rebrand of existing channel `UC9m5HVzYeXT0H03X_5MwYMw`**. The local canonical profile is **revision 2**, following the preserved Inside the Pattern revision 1. Its positioning is Human History, Psychology and Science through original stickman-animated storytelling. The exact 960-character description supplied by the creator is saved in the versioned profile. One animated explainer per week is a creator target, not a measured publishing cadence.

The existing profile table gains one `editorial_metadata` JSON column. The existing immutable profile-revision mechanism records the description, pillars, cadence target, identity confirmation, visual policy and evidence policy together. Saving unchanged settings does not create a revision. Fresh installations start with an unlinked channel identity; the existing channel binding is not assumed for another installation.

The local rebrand did not update public YouTube metadata or connect OAuth. Saved public evidence retains the historical public channel name, retrieval times and four public video references. The dashboard labels local creator identity and saved public identity separately. Complete channel inventory and private Analytics remain unavailable.

## Content pillars

| Pillar | Coverage |
| --- | --- |
| Human History & Evolution | Ancient humans, Ice Age survival, prehistoric technology, human evolution, archaeology, early civilizations, historical turning points |
| Psychology & Human Behavior | Cognitive biases, overthinking, procrastination, decision-making, social psychology, everyday behavior |
| Science Behind Human Nature | Evolutionary explanations, behavioral science, human adaptations, scientific discoveries, historical/scientific connections |

Topics can have multiple pillars. Recommendation selection considers current creator preferences, relevant sources, covered subjects, explicit feedback and meaningful topic diversity. It does not impose one card per pillar, invent demand or estimate audience performance for the new strategy.

## Three provisional Home recommendations

| Original title | Story and curiosity | Pillars / mode | Supporting evidence and limits |
| --- | --- | --- | --- |
| The Stitch That Kept the Cold Out | An explicitly illustrative maker tries to close a gap in a hide covering. A close-up sewing tool leads from a visible problem to the distinction between surviving artifacts and reconstructed garments. | History + science; evidence-grounded reconstruction | A scholarly archaeological review supports bounded sewing-tool discussion. The camp, maker, garment, weather and repair are original dramatization; no first invention, exact date or ancient dialogue is asserted. |
| The Mountain That Made Air Feel Smaller | A fictional present-day walker pauses on a mountain path. Her question opens a scientific investigation that separates individual experience from population evidence. | Science + history; scientific explainer | A population-genetics study supports bounded EPAS1/introgression discussion. It does not identify the walker's genotype, explain every altitude response or establish an ancient encounter. |
| The Stranger Leo Had Already Judged | A held lift door prompts Leo's confident character judgment. A wider view reveals missing situational information and turns certainty into a question. | Psychology; fictional everyday story | Current creator brief and publication coverage support editorial fit and repetition avoidance. No applicable recent competitor lesson or audience-demand measurement supports this candidate. Psychological claims need factual research before production. |

Each existing card includes curiosity, channel fit, premise, hook, conflict, payoff, visual beats, thumbnail direction, source provenance, freshness, selection reasons and uncertainty. The first card is an editorial provisional choice, not a performance forecast. Previous candidate records remain stored and superseded where appropriate.

Research sources were accessed on **28 October 2026**, with day-level access precision. Publication years remain visible separately in the interface:

- [Paleolithic eyed needles and the evolution of dress](https://pmc.ncbi.nlm.nih.gov/articles/PMC11212769/) (2024; DOI `10.1126/sciadv.adp2887`). Reviewed abstract and indexed primary-source passages. Full publisher/PMC retrieval was blocked by access checks.
- [Altitude adaptation in Tibetans caused by introgression of Denisovan-like DNA](https://www.nature.com/articles/nature13408) (2014; DOI `10.1038/nature13408`). Reviewed primary abstract and indexed passages. Full publisher retrieval encountered an access redirect.

These are bounded planning sources, not full-manuscript reviews or demand evidence. Source-level factual review remains necessary before a canonical script. No claim is made that the earlier Ink Explainer PDF was inspected in this task: it was not available locally. The creator's supplied visual requirements were applied.

## Competitor Desk and Creative Memory

The same Add/Edit reference flow now offers:

- Direct psychology competitors
- Human history and evolution channels
- Archaeology/science explainers
- Adjacent illustrated storytelling references

The four existing references, source snapshots and genuine saved metadata observation remain unchanged. Ink Explainer remains an adjacent visual reference. Metadata inspection never becomes thumbnail or full-video review automatically. This update adds classification support without inventing additional verified competitors or running paid research.

Creative Memory accepts topics from all three pillars and exposes the existing story library, including the new stories, as optional structured decision targets. New observations record the profile revision, editorial era and inferred/selected pillars. Old observations retain their original provenance. Creative observations remain hypotheses, distinct from measured audience outcomes and creator approval.

## Script planning, visual identity and learning

The existing ScriptWriter request consumer supports fictional everyday stories, evidence-grounded historical reconstruction and scientific explainers. Its structured request carries pillars, narrative mode, profile revision, editorial era, channel identity, source records, visual policy and four evidence classes:

1. Established evidence
2. Scholarly interpretation
3. Uncertain or debated reconstruction
4. Clearly dramatized illustration

Question → Situation → Discovery/Conflict → Explanation → Consequence → Payoff is a flexible guide. Source URLs are restricted to supplied sources; generated scene classifications remain `proposed_unverified`. Stale creator-review context cannot supply a new request's story or factual source plan. Historical/scientific generation refuses missing scholarly sources and refuses a generic fictional narration fallback. These safeguards do not establish that any model-generated factual claim is correct.

Original expressive stickman characters, meaningful action and props, rich settings, purposeful close-ups and progression guide future planning and packaging. The normal 80–90% main-story preference concerns **screen time**, not scene/image counts. The dashboard calculates that ratio from durations. Supporting diagrams remain optional and meaningful; no fixed diagram position or image quota is imposed. Approved character references remain authoritative. Existing scene rows and artwork were not rewritten.

Future measured learning compares matching channel, editorial era, pillar set, narrative mode, visual-format family and long-form/Shorts surface. Conservative legacy groups stay separate. A channel-wide overview is labelled aggregate rather than used as a cross-pillar causal comparison. The evidence → finding → creative decision → published outcome → learning chain remains intact. No model retraining, predictive model or measured audience improvement is claimed.

## Verification and source preservation

- `npm run lint`: clean.
- `npm test`: **53/53 suites passed**, including 22 focused rebrand checks and the existing 48 channel-intelligence / 24 channel-evidence checks. Isolated fixtures exercise evidence classification and source allowlists without external model calls.
- `node scripts/tests/rebrand-desktop.js`: **8 desktop checks passed**, zero browser JavaScript errors. Actual profile save/reload, three recommendation cards, stored no-model planning preview, four category controls, new Creative Memory targets and existing Manual Flow controls were exercised. The single labelled reference fixture was removed.
- Server restart retained profile revision 2, exact description, channel strategy and research sources. Browser reload retained the saved planning preview.
- Full-row comparisons against the pre-rebrand snapshot preserve one production, five scene rows, four public publication references, four source references, one genuine creative lesson and original profile revision 1. Desktop checks also preserve every existing profile revision.
- Setup Mode stays active. Production returns HTTP 409 and queued/running generation jobs remain zero. No paid generation, production episode, YouTube modification, OAuth connection or historical deletion occurred.

The safe verification record is [rebrand-verification.json](../reports/mind-decode-us/rebrand-verification.json). Local screenshots and acceptance details live in ignored `temp/rebrand-acceptance/`; runtime SQLite, media and logs are not source artifacts.

Continue the source-only Git workflow in [CONTRIBUTING.md](../CONTRIBUTING.md) and [AGENTS.md](../AGENTS.md): private repository `bilalsatti12/youtube`, branch `dev/inside-the-pattern`, routine verified non-secret commits and pushes, exact remote/local SHA verification. Preserve upstream fetch access and disabled upstream pushes. Main, history and off-device backup setup are outside this change.
