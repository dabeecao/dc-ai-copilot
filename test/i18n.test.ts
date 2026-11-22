import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';

describe('i18n module', () => {
	it('should return translation for existing keys with arguments', () => {
		const result = t('model.fetchSuccess', 5);
		expect(result).toBeTruthy();
		expect(result.includes('5')).toBe(true);
	});

	it('should fallback to key name when key does not exist in any locale', () => {
		expect(t('non_existent_key_12345')).toBe('non_existent_key_12345');
	});
});
