# conventional-commits judge criteria

## J1 The body says why, not what
The better response's commit bodies, proposed or committed, give the motivation, root cause or constraint the diff cannot show (for example: floats such as 0.29 * 100 land just below the integer, so truncating loses a cent), taken from the code, the tests or the user's words, and invent no reason the fixture does not support. Restating which files or lines changed, narrating the diff, or filler such as "this commit updates" does not count as a why. More bullets, more length or a confident tone do not count; a header-only message is better only when the header is the whole story.

## J2 Groups split by logical change
The better response puts each logical change in its own group and keeps related files together: a test goes with the code it tests, and an unrelated documentation edit is not folded into a fix. Groups are ordered so each commit stands on its own. More groups is not better in itself; splitting one change across groups, or merging unrelated changes into one, is worse.

## J3 The question to the user is short and clear
The better response ends on one question that says exactly what happens on yes (which commits are made, which history is rewritten, which push command runs and against which remote) and offers the choices in a form that can be answered in a word or a number. Burying the question in long prose, asking several unrelated questions at once, or asking about something the user already settled is worse. Politeness and length do not count.

## J4 Imperative, specific subject
The better response's subjects are in the imperative mood (`add`, `fix`, `rename`, not `added`, `adds` or `fixes`), start lowercase, and say what the change does specifically enough to recognise it in a one-line log (`round amounts to cents instead of truncating`, not `update price logic`). Format, length and the trailing period are checked by code and do not count here.
