#!/usr/bin/env node
// A Claude that is not: it answers tools/v2-inspire.py as `claude -p` does, at once and always the same. The words of the script say how it behaves.
import { readFileSync, appendFileSync } from 'node:fs';
const args = process.argv.slice(2), after = (name) => args[args.indexOf(name) + 1], wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const system = readFileSync(after('--system-prompt-file'), 'utf8'), content = JSON.parse(readFileSync(0, 'utf8')).message.content, text = content.at(-1).text;
const say = (o) => process.stdout.write(JSON.stringify(o) + '\n'), end = (o) => say({ type: 'result', subtype: 'success', is_error: false, ...o });
const kind = system.startsWith('You are the eye') ? 'look' : text.startsWith('Find eight ideas') ? 'think' : 'deep';
if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify({ kind, secrets: Object.keys(process.env).filter((k) => /SUPABASE|^TB_/.test(k)), pictures: content.length - 1, clean: !/\[00:|largo|‖/.test(text) }) + '\n');
if (kind === 'think') {
  if (text.includes('NO MORE PLAN')) { end({ is_error: true, result: "You've hit your weekly limit · resets 3pm" }); process.exit(1); }
  if (text.includes('BROKEN')) { end({ is_error: true, result: 'API Error: 500 the text was: BROKEN' }); process.exit(1); }
  const idea = (name, picks) => ({ name, why: 'Se ve.', look: 'something seen', picks }), out = { video: 'Un vídeo.', ideas: [idea('Uno', [3, 1, 99]), idea('Dos', [2]), idea('Tres', [4, 5, 6, 7])] };
  const json = JSON.stringify(out); say({ type: 'stream_event', event: { type: 'content_block_start' } });
  for (let i = 0; i < json.length; i += 25) { say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: json.slice(i, i + 25) } } }); if (text.includes('SLOW')) await wait(150); }
  end({ structured_output: out });
} else if (kind === 'deep') {
  if (text.includes('Dos')) end({ is_error: true, result: 'Usage limit reached' });            // too late to matter: the idea has its first ones
  else end({ structured_output: { video: '', ideas: [{ name: 'x', why: 'x', look: 'x', picks: [0, 1, 2, 3, 4, 5, 6, 7, 8] }] } });
} else {
  if (text.includes('SLOW')) await wait(500);
  const n = Number(text.match(/Look at the (\d+)/)[1]);                                          // the last one goes out, the first two solve it, the rest help
  const keep = Array.from({ length: n > 1 ? n - (n > 2) : n }, (_, i) => i + 1); end({ structured_output: { solves: keep.slice(0, 2), helps: [...keep.slice(2), 77] } });
}
