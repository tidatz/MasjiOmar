import { createInterface } from 'node:readline/promises';
import { emitKeypressEvents } from 'node:readline';
import { stdin, stdout } from 'node:process';

export async function promptText(label) {
  const rl = createInterface({ input: stdin, output: stdout });
  try { return (await rl.question(label)).trim(); }
  finally { rl.close(); }
}

export async function promptPassword(label) {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Use an interactive terminal for hidden password entry, or supply JSON through --json-stdin.');
  stdout.write(label);
  emitKeypressEvents(stdin);
  const priorRaw = stdin.isRaw;
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise((resolve, reject) => {
    let value = '';
    function done(error) {
      stdin.off('keypress', onKey);
      stdin.setRawMode(Boolean(priorRaw));
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    }
    function onKey(string, key = {}) {
      if (key.ctrl && key.name === 'c') return done(new Error('Cancelled.'));
      if (key.name === 'return' || key.name === 'enter') return done();
      if (key.name === 'backspace') { value = Array.from(value).slice(0, -1).join(''); return; }
      if (key.ctrl || key.meta || key.name === 'escape') return;
      if (typeof string === 'string' && !/[\u0000-\u001f\u007f]/.test(string) && value.length < 129) value += string;
    }
    stdin.on('keypress', onKey);
  });
}

export async function jsonFromStdin() {
  let text = '';
  for await (const chunk of stdin) {
    text += chunk.toString();
    if (Buffer.byteLength(text) > 16384) throw new Error('Setup input is too large.');
  }
  let value;
  try { value = JSON.parse(text); }
  catch { throw new Error('Setup JSON could not be parsed.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Supply a JSON object on stdin.');
  return value;
}

export async function setupInput(reset = false) {
  if (process.argv.includes('--json-stdin')) return await jsonFromStdin();
  if (!stdin.isTTY) throw new Error('Open an interactive terminal, or use --json-stdin with {email,name,password}.');
  const name = reset ? undefined : await promptText('Jina la Super Admin: ');
  const email = await promptText('Barua pepe ya Super Admin: ');
  const password = await promptPassword('Nenosiri jipya (herufi 12–128, limefichwa): ');
  const confirmation = await promptPassword('Rudia nenosiri: ');
  if (password !== confirmation) throw new Error('Manenosiri hayafanani. Jaribu tena.');
  return { name, email, password };
}
