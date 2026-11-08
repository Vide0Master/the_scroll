import { expect, test } from '@playwright/test';
import { isLowEndDevice } from '../../../services/frontend-service/src/scripts/device';

test.describe('isLowEndDevice', () => {
	test('a normal desktop is not low-end', () => {
		expect(isLowEndDevice({ hardwareConcurrency: 12, deviceMemory: 8 })).toBe(false);
	});

	test('the data saver switch makes it low-end', () => {
		expect(isLowEndDevice({ hardwareConcurrency: 8, connection: { saveData: true } })).toBe(
			true,
		);
	});

	test('2 GB of memory or fewer makes it low-end', () => {
		expect(isLowEndDevice({ deviceMemory: 2 })).toBe(true);
		expect(isLowEndDevice({ deviceMemory: 4 })).toBe(false);
	});

	test('2 cores or fewer makes it low-end', () => {
		expect(isLowEndDevice({ hardwareConcurrency: 2 })).toBe(true);
		expect(isLowEndDevice({ hardwareConcurrency: 4 })).toBe(false);
	});

	test('a browser that reports nothing counts as normal', () => {
		expect(isLowEndDevice({})).toBe(false);
	});
});
