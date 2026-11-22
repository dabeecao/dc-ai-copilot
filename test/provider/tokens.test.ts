import { describe, expect, it } from 'vitest';
import { estimateTokenCount } from '../../src/provider/tokens';

describe('tokens module', () => {
	describe('estimateTokenCount', () => {
		it('should estimate token count for raw strings', () => {
			// 16 chars / 4.0 = 4 tokens
			expect(estimateTokenCount('Hello World 1234', 4.0)).toBe(4);
			expect(estimateTokenCount('A', 4.0)).toBe(1);
			expect(estimateTokenCount('', 4.0)).toBe(1);
		});

		it('should handle custom charsPerToken ratio', () => {
			// 10 chars / 2.0 = 5 tokens
			expect(estimateTokenCount('0123456789', 2.0)).toBe(5);
		});
	});
});
