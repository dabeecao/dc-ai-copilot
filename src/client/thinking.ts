/**
 * State machine that peels `<think>` and `<thinking>`
 * blocks out of a plain-text `delta.content` stream and routes them to the
 * thinking callback.
 *
 * Reasoning models (e.g. DeepSeek-R1/Qwen and some OpenAI-compatible proxies) stream
 * their chain-of-thought inline inside `delta.content` wrapped in these tags
 * instead of populating `reasoning_content`. Without this, the reasoning
 * monologue renders as plain text — leaking out of the collapsible thinking
 * block in Copilot Chat.
 *
 * The parser is stateful across chunks: a tag may straddle two SSE chunks, so
 * we deliberately hold back any trailing substring that looks like the prefix
 * of an open/close tag and wait for the next chunk.
 */
const OPEN_THINKING_TAG = /<think>|<thinking>/iu;
const CLOSE_THINKING_TAG = /<\/think\s*>|<\/thinking\s*>/iu;
const OPEN_THINKING_TAGS = ['<think>', '<thinking>'];
const CLOSE_THINKING_TAGS = ['</think>', '</thinking>'];

export class ThinkingTagParser {
	/** Text not yet classified (its tail may be a partial tag). */
	private pending = '';
	/** Whether we are currently inside a thinking block. */
	private inside = false;

	constructor(
		private readonly onThinking: (text: string) => void,
		private readonly onContent: (text: string) => void,
	) {}

	/** Feed the next text chunk. */
	push(text: string): void {
		this.pending += text;
		this.scan();
	}

	/** Flush remaining text when the stream ends (e.g. context-limit mid-think). */
	finish(): void {
		this.emit(this.pending);
		this.pending = '';
	}

	private scan(): void {
		for (;;) {
			const tagRe = this.inside ? CLOSE_THINKING_TAG : OPEN_THINKING_TAG;
			const match = tagRe.exec(this.pending);
			if (!match) {
				const partialAt = findPartialTagStart(this.pending, this.inside);
				// Emit everything before a suspected truncated tag, keep the tail.
				if (partialAt > 0) {
					this.emit(this.pending.slice(0, partialAt));
					this.pending = this.pending.slice(partialAt);
					return;
				}
				// The whole remainder may be a partial tag — wait for the next chunk.
				if (partialAt === 0) {
					return;
				}
				this.emit(this.pending);
				this.pending = '';
				return;
			}

			this.emit(this.pending.slice(0, match.index));
			this.pending = this.pending.slice(match.index + match[0].length);
			this.inside = !this.inside;
		}
	}

	private emit(text: string): void {
		if (!text) {
			return;
		}
		if (this.inside) {
			this.onThinking(text);
		} else {
			this.onContent(text);
		}
	}
}

/**
 * If `pending` ends with a (possibly truncated) open/close tag, return the
 * index where that suspected tag begins; otherwise return -1.
 */
function findPartialTagStart(pending: string, inside: boolean): number {
	const tags = inside ? CLOSE_THINKING_TAGS : OPEN_THINKING_TAGS;

	const at = pending.lastIndexOf('<');
	if (at === -1) return -1;
	const tail = pending.slice(at).toLowerCase();
	if (inside && /^<\/think(?:ing)?\s+$/u.test(tail)) return at;
	return tags.some((tag) => tag.startsWith(tail)) ? at : -1;
}
