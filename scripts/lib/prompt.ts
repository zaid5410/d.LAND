import { createInterface } from "node:readline";

// Prompts for the account scripts (ticket 21). A password is read from a
// hidden prompt, never from the command line, where it would be kept in the
// shell history and shown in the process list.
//
// On a terminal, typed password characters are not echoed. When input is
// piped (for example in a script), each answer is one line of input.

export class PromptCancelled extends Error {
  override name = "PromptCancelled";
}

export interface Prompter {
  ask(question: string): Promise<string>;
  askHidden(question: string): Promise<string>;
  close(): void;
}

/** Applies typed keys to the hidden answer so far. Exported for tests. */
export function applyKeys(answer: string, keys: string): { answer: string; done: boolean; cancelled: boolean } {
  let current = answer;
  for (const key of keys) {
    if (key === "\r" || key === "\n") return { answer: current, done: true, cancelled: false };
    // Ctrl-C, or Ctrl-D on an empty line.
    if (key === "\u0003" || (key === "\u0004" && current === "")) return { answer: "", done: true, cancelled: true };
    if (key === "\u0004") return { answer: current, done: true, cancelled: false };
    if (key === "\u007f" || key === "\b") {
      current = [...current].slice(0, -1).join("");
      continue;
    }
    // Other control keys (arrows, escape sequences) are ignored.
    if (key < " ") continue;
    current += key;
  }
  return { answer: current, done: false, cancelled: false };
}

function hiddenFromTerminal(question: string, input: NodeJS.ReadStream, output: NodeJS.WriteStream): Promise<string> {
  return new Promise((resolve, reject) => {
    output.write(question);
    let answer = "";
    const finish = (): void => {
      input.setRawMode(false);
      input.pause();
      input.off("data", onData);
      output.write("\n");
    };
    const onData = (chunk: Buffer | string): void => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      // An escape sequence (an arrow key, for example) is dropped whole.
      const result = applyKeys(answer, text.startsWith("\u001b") ? "" : text);
      answer = result.answer;
      if (!result.done) return;
      finish();
      if (result.cancelled) reject(new PromptCancelled("cancelled"));
      else resolve(answer);
    };
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

/** A prompter on stdin, writing questions to stderr so stdout stays clean. */
export function createPrompter(input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr): Prompter {
  if (input.isTTY) {
    return {
      ask: (question) =>
        new Promise((resolve) => {
          const rl = createInterface({ input, output, terminal: true });
          rl.question(question, (answer) => {
            rl.close();
            resolve(answer);
          });
        }),
      askHidden: (question) => hiddenFromTerminal(question, input, output),
      close: () => input.pause(),
    };
  }
  // Piped input: one answer per line, nothing echoed.
  const rl = createInterface({ input, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const next = async (question: string): Promise<string> => {
    output.write(`${question}\n`);
    const line = await lines.next();
    if (line.done) throw new PromptCancelled("the input ended before every question was answered");
    return line.value;
  };
  return { ask: next, askHidden: next, close: () => rl.close() };
}
