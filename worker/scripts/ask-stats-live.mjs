// Asks a deployed Worker the questions in tests/fixtures/rag/stats_questions.jsonl, to see
// how well the real model turns words into searches (F13 Session 9). Each question costs
// about 30 neurons and one of the network's daily questions, and they are paced for the
// limit of 10 a minute.
//
//   node scripts/ask-stats-live.mjs https://api-staging.courtofalltime.win [first] [count]

import { readFileSync } from "node:fs";

const [url, first = "0", count = "100"] = process.argv.slice(2);
if (!url || /\/\/api\.courtofalltime/.test(url)) throw new Error("Give a staging or local Worker's address.");
const file = new URL("../../tests/fixtures/rag/stats_questions.jsonl", import.meta.url);
const cases = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line)).slice(Number(first), Number(first) + Number(count));
const origin = new URL(url).origin.replace("//api-", "//");
let clientId = crypto.randomUUID();
let right = 0;
for (const [i, c] of cases.entries()) {
  if (i) await new Promise((resolve) => setTimeout(resolve, 6500));
  if (i % 9 === 0) clientId = crypto.randomUUID();
  const started = Date.now();
  const response = await fetch(url + "/v1/ask", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ question: c.question, clientId }) });
  const text = await response.text();
  if (!response.ok) { console.log("stopped: " + text); process.exitCode = 1; break; }
  const events = Object.fromEntries(text.split("\n\n").filter(Boolean).map((b) => { const [e, d] = b.split("\n"); return [e.slice(7), JSON.parse(d.slice(6))]; }));
  const answer = events.token?.text ?? "(no answer)";
  const refused = /\b(can't answer|can't help|no match|isn't in|not in the|no player)\b/i.test(answer);
  const ok = c.refuse ? refused : !refused && (c.any ? c.answer.some((a) => answer.includes(a)) : c.answer.every((a) => answer.includes(a)));
  if (ok) right += 1;
  console.log((ok ? "ok    " : "CHECK ") + c.question + "\n  searched: " + (events.meta?.searched ?? "-") + "\n  " + answer + "\n  " + Math.round(events.done?.neurons ?? 0) + " neurons, " + (Date.now() - started) + " ms, grounded " + events.done?.grounded + "\n");
}
console.log(right + " of " + cases.length + " as expected");
